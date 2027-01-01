import { Plugin, Notice, requestUrl, PluginSettingTab, FuzzySuggestModal } from 'obsidian'
import {
  ROOT,
  Serial,
  defaults,
  uid,
  validId,
  newJournal,
  latestUser,
  thoughts,
  logPath,
  due,
  autoDue,
  entry,
  cmp,
  type Preferences,
  type Prompt,
  type Journal,
  type Message,
} from './core'
import { Store, empty } from './storage'
import { DEFAULT_MODEL, Anthropic, ProviderError, generate, followUp } from './provider'
import { Chat, NameDialog, Options, VIEW } from './ui'

const NS = 'conversational-journal:'
type Local = { id: string; label: string; last: string; model: string; remember: boolean }
export default class JournalPlugin extends Plugin {
  local!: Local
  store!: Store
  data = empty()
  prefs = new Map<string, Preferences>()
  views = new Set<Chat>()
  saving = new Set<string>()
  busy = false
  ready = false
  private stopped = false
  private scans = new Serial()
  private notices = new Map<string, { id: string; notice: Notice }>()
  private key = ''
  private timer = 0
  private opening = false
  private startup?: Promise<void>
  get current() {
    return this.data.journals.has(this.local.last) ? this.local.last : this.names()[0]
  }
  get secretId() {
    return 'conversational-journal-' + this.local.id
  }
  get hasStorage() {
    return !!this.app.secretStorage
  }
  get apiKey() {
    if (!this.local.remember) return this.key
    try {
      return this.app.secretStorage?.getSecret(this.secretId) ?? ''
    } catch {
      return ''
    }
  }
  setKey(value: string, remember: boolean) {
    if (remember && this.hasStorage) {
      this.app.secretStorage.setSecret(this.secretId, value)
      this.key = ''
    } else this.key = value
    this.local.remember = remember && this.hasStorage && !!value
    this.persist()
  }
  persist() {
    this.app.saveLocalStorage(NS + 'device', this.local)
  }
  pref(name: string) {
    if (!this.prefs.has(name))
      this.prefs.set(name, { ...defaults(), ...this.app.loadLocalStorage(NS + 'journal:' + name) })
    return this.prefs.get(name)!
  }
  remember(name: string) {
    try {
      this.app.saveLocalStorage(NS + 'journal:' + name, this.pref(name))
    } catch {
      new Notice('Local storage is full. Keep this tab open and copy your draft before closing.')
    }
  }
  history(name: string) {
    return this.data.history.get(name) ?? []
  }
  names() {
    const last = (n: string) => latestUser(this.history(n))?.at ?? ''
    return [...this.data.journals.keys()].sort((a, b) => cmp(last(b), last(a)) || cmp(a, b))
  }
  label(id: string) {
    const label = this.data.labels.get(id)
    return (label || 'Device') + ' · ' + id.slice(0, 6)
  }
  async onload() {
    this.local = this.app.loadLocalStorage(NS + 'device') ?? {
      id: uid(),
      label: '',
      last: 'Personal',
      model: DEFAULT_MODEL,
      remember: false,
    }
    if (!validId(this.local.id)) throw Error('Cannot load local writer identity')
    this.persist()
    this.store = new Store(this.app.vault, this.local.id)
    this.registerView(VIEW, (leaf) => new Chat(leaf, this))
    this.addSettingTab(new JournalSettings(this))
    const run = (fn: () => unknown) => () => {
      if (this.check()) fn()
    }
    this.addRibbonIcon(
      'book-heart',
      'New journal entry',
      run(() => this.pick()),
    )
    const actions: [string, string, () => unknown][] = [
      ['new-entry', 'New entry', () => this.pick()],
      ['resume', 'Resume last journal', () => this.open(this.current)],
      ['create', 'Create journal', () => new NameDialog(this, false).open()],
      ['generate', 'Generate questions', () => this.request(this.current, true)],
      ['pause', 'Pause or resume reminders', () => this.toggle(this.current)],
      ['export', 'Export my thoughts', () => this.export(this.current)],
    ]
    for (const [id, name, fn] of actions) this.addCommand({ id, name, callback: run(fn) })
    this.registerObsidianProtocolHandler('conversational-journal', (params) => {
      this.app.workspace.onLayoutReady(async () => {
        await this.startup
        if (this.stopped) return
        if (!this.ready || !this.local.label || !this.data.journals.has(params.journal)) {
          new Notice('Journal unavailable. Check the device and journal name.')
          return
        }
        await this.open(params.journal)
      })
    })
    this.app.workspace.onLayoutReady(() => {
      if (!this.stopped) this.startup = this.start()
    })
  }
  private async start() {
    const v = this.app.vault
    try {
      if (!v.getFileByPath(ROOT + '/Personal/journal.json'))
        await this.store.journal('Personal', newJournal('Personal'))
      await this.reload()
      if (!this.names().length) throw Error()
      if (this.local.label && !this.data.labels.has(this.local.id))
        await this.store.label(this.local.label)
    } catch {
      new Notice(
        'Journal setup failed. Check Journals/ permissions and Personal/journal.json, then reload the plugin.',
      )
      return
    }
    if (this.stopped) return
    this.ready = true
    const changed = (file: { path: string }, old?: string) => {
      if (!file.path.startsWith(ROOT + '/') && !old?.startsWith(ROOT + '/') && file.path !== ROOT) return
      window.clearTimeout(this.timer)
      this.timer = window.setTimeout(() => void this.refresh(), 300)
    }
    this.registerEvent(v.on('create', changed))
    this.registerEvent(v.on('modify', changed))
    this.registerEvent(v.on('delete', changed))
    this.registerEvent(v.on('rename', changed))
    this.registerInterval(window.setInterval(() => this.tick(), 60000))
    this.registerDomEvent(document, 'visibilitychange', () => {
      if (!document.hidden) void this.refresh().then(() => this.tick())
    })
    this.draw()
    if (!this.local.label) new NameDialog(this, true).open()
    else this.tick()
  }
  onunload() {
    this.stopped = true
    window.clearTimeout(this.timer)
    for (const n of this.notices.values()) n.notice.hide()
    this.key = ''
  }
  check() {
    if (!this.ready) {
      new Notice('Journals are still loading.')
      return false
    }
    if (!this.local.label) {
      new NameDialog(this, true).open()
      return false
    }
    if (!this.current) {
      new Notice('No valid journals found. Check journal.json.')
      return false
    }
    return true
  }
  async reload() {
    await this.scans.run(async () => {
      const next = await this.store.read()
      this.data = next
      this.draw()
      this.reminders()
    })
  }
  async refresh() {
    try {
      await this.reload()
    } catch {
      new Notice('Could not refresh journal files. Check folder access.')
    }
  }
  draw() {
    for (const view of this.views) view.draw()
  }
  pick() {
    if (this.names().length === 1) void this.open(this.current)
    else new Picker(this).open()
  }
  async open(name: string) {
    if (!this.data.journals.has(name) || this.opening) return
    this.opening = true
    try {
      this.local.last = name
      this.persist()
      const w = this.app.workspace
      let leaf = w.getLeavesOfType(VIEW)[0]
      if (!leaf) {
        leaf = w.getLeaf('tab')
        await leaf.setViewState({ type: VIEW, active: true })
      }
      await w.revealLeaf(leaf)
      if (leaf.view instanceof Chat) leaf.view.select(name)
      this.clearNotice(name)
    } catch {
      new Notice('Unable to open the journal tab.')
    } finally {
      this.opening = false
    }
  }
  async note(path?: string) {
    const file = path && this.app.vault.getFileByPath(path)
    if (!file) {
      new Notice('Save an entry to open its note.')
      return
    }
    try {
      await this.app.workspace.getLeaf('tab').openFile(file)
    } catch {
      new Notice('Unable to open this note.')
    }
  }
  async export(name: string) {
    const body = thoughts(this.history(name))
    if (!body) {
      new Notice('No thoughts to export yet.')
      return
    }
    try {
      await this.note(await this.store.export(name, body))
    } catch {
      new Notice('Could not create a new export. Check folder access.')
    }
  }
  async save(name: string, prompt?: Prompt, reply?: string) {
    const pref = this.pref(name)
    if (!pref.draft.trim() || this.saving.has(name) || !this.data.journals.has(name)) return
    if (!pref.pending) {
      pref.pending = entry(name, this.local.id, pref.draft, reply ? undefined : prompt)
      if (reply) pref.pending.messages[0].reply = reply
      this.remember(name)
    }
    this.saving.add(name)
    this.draw()
    try {
      await this.store.save(name, pref.pending)
      pref.draft = ''
      pref.free = false
      delete pref.pending
      delete pref.activeId
      this.remember(name)
      for (const v of this.views) if (v.name === name) v.saved()
      await this.refresh()
    } catch {
      new Notice('Save not confirmed. Your draft is here. Retry uses the same entry ID.')
    } finally {
      this.saving.delete(name)
      this.draw()
    }
  }
  toggle(name: string) {
    const p = this.pref(name)
    p.paused = !p.paused
    this.remember(name)
    this.reminders()
    this.draw()
    new Notice(name + ' reminders ' + (p.paused ? 'paused.' : 'resumed.'))
  }
  clearNotice(name: string) {
    this.notices.get(name)?.notice.hide()
    this.notices.delete(name)
  }
  reminders() {
    if (!this.ready || !this.local.label || this.stopped) return
    for (const name of this.notices.keys()) if (!this.data.journals.has(name)) this.clearNotice(name)
    for (const name of this.names()) {
      const p = this.pref(name),
        last = latestUser(this.history(name))
      if (!last || !due(p, last, this.local.id) || this.notices.get(name)?.id !== last.id)
        this.clearNotice(name)
      if (!last || document.hidden || !due(p, last, this.local.id) || p.reminded === last.id) continue
      p.reminded = last.id
      this.remember(name)
      const frag = document.createDocumentFragment()
      const button = document.createElement('button')
      button.textContent = 'Write in ' + name
      button.onclick = () => void this.open(name)
      frag.append(button)
      this.notices.set(name, { id: last.id, notice: new Notice(frag, 0) })
    }
  }
  tick() {
    if (!this.ready || this.stopped || !this.local.label || document.hidden) return
    this.reminders()
    for (const v of this.views) v.rotateIfNeeded()
    void this.automatic()
  }
  private async automatic() {
    for (const name of this.names()) {
      if (this.stopped || this.busy) return
      const j = this.data.journals.get(name),
        p = this.pref(name)
      if (
        j?.generator === this.local.id &&
        p.ai &&
        this.apiKey &&
        autoDue(p, this.data.batches.get(name), this.history(name))
      )
        await this.request(name, false)
    }
  }
  async request(name: string, manual: boolean, answerId?: string) {
    const j = this.data.journals.get(name),
      p = this.pref(name)
    const warn = (s: string) => {
      if (manual) new Notice(s)
    }
    if (!j || !p.ai || !this.apiKey) {
      warn('Enable AI for this journal and add an API key in journal settings.')
      return
    }
    if (!answerId && j.generator !== this.local.id) {
      warn('Only the designated device can generate questions.')
      return
    }
    if (this.busy) {
      warn('A Claude request is already running.')
      return
    }
    if (p.failed && Date.now() - p.failed < 60000) {
      warn('Please wait one minute after a failed request.')
      return
    }
    this.busy = true
    if (!answerId) {
      p.attempted = Date.now()
      this.remember(name)
    }
    this.draw()
    const provider = new Anthropic(this.apiKey, this.local.model, (options) => requestUrl(options))
    try {
      const history = this.history(name)
      if (answerId) {
        const body = await followUp(provider, j, history, answerId)
        if (this.stopped || !p.ai) return
        const now = new Date()
        const message: Message = {
          body,
          role: 'assistant',
          device: this.local.id,
          id: uid(),
          at: now.toISOString(),
          reply: answerId,
        }
        await this.store.save(name, { path: logPath(name, this.local.id, now), messages: [message] })
        for (const v of this.views) if (v.name === name) v.offer(message)
      } else {
        const batch = await generate(provider, j, history)
        if (this.stopped || !p.ai || this.data.journals.get(name)?.generator !== this.local.id) return
        await this.store.batch(name, batch)
        new Notice('20 questions ready for ' + name + '.')
      }
      delete p.failed
      await this.refresh()
    } catch (e) {
      p.failed = Date.now()
      new Notice(
        (e instanceof ProviderError ? e.message : 'Could not save the response.') +
          ' Your existing entries and questions are unchanged.',
      )
    } finally {
      this.busy = false
      this.remember(name)
      this.draw()
    }
  }
}
class Picker extends FuzzySuggestModal<string> {
  constructor(private plugin: JournalPlugin) {
    super(plugin.app)
    this.setPlaceholder('Find a journal…')
  }
  getItems() {
    return this.plugin.names()
  }
  getItemText(name: string) {
    return name
  }
  onChooseItem(name: string) {
    void this.plugin.open(name)
  }
}
class JournalSettings extends PluginSettingTab {
  constructor(private p: JournalPlugin) {
    super(p.app, p)
  }
  display() {
    this.containerEl.replaceChildren()
    this.containerEl.createEl('h2', { text: 'Conversational Journal' })
    for (const name of this.p.names()) {
      const b = this.containerEl.createEl('button', { text: 'Configure ' + name })
      b.onclick = () => {
        if (this.p.check()) new Options(this.p, name).open()
      }
    }
    this.containerEl.createEl('p', { text: 'You can also open settings from each journal tab.' })
  }
}
