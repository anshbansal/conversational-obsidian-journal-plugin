import { ItemView, Modal, Notice, Platform, setIcon, type WorkspaceLeaf } from 'obsidian'
import type JournalPlugin from './main'
import {
  band,
  choices,
  day,
  newJournal,
  validName,
  validJournal,
  type Message,
  type Prompt,
} from './core'
import { DEFAULT_MODEL } from './provider'

export const VIEW = 'conversational-journal-chat'
function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls = '', text = '') {
  const el = parent.ownerDocument.createElement(tag)
  if (cls) el.className = cls
  el.textContent = text
  parent.append(el)
  return el
}
function button(el: HTMLElement, label: string, fn: () => unknown, icon?: string, cls = '') {
  const b = add(el, 'button', cls, label)
  b.type = 'button'
  if (icon) {
    b.textContent = ''
    setIcon(b, icon)
    b.title = label
    b.setAttribute('aria-label', label)
    b.classList.add('cj-icon')
  }
  b.onclick = () => fn()
  return b
}
function field(parent: HTMLElement, label: string, value: string, type = 'text') {
  const wrap = add(parent, 'label', 'cj-field', label)
  const input = add(wrap, 'input')
  input.type = type
  input.value = value
  return input
}
function area(parent: HTMLElement, label: string, value: string, limit: number) {
  const wrap = add(parent, 'label', 'cj-field', label)
  const el = add(wrap, 'textarea')
  el.value = value
  el.maxLength = limit
  return el
}
function check(parent: HTMLElement, label: string, checked: boolean) {
  const wrap = add(parent, 'label', 'cj-toggle')
  const box = add(wrap, 'input')
  box.type = 'checkbox'
  box.checked = checked
  add(wrap, 'span', '', label)
  return box
}
export class NameDialog extends Modal {
  constructor(
    private p: JournalPlugin,
    private device: boolean,
  ) {
    super(p.app)
  }
  onOpen() {
    const root = this.contentEl,
      p = this.p
    root.classList.add('cj-form')
    add(root, 'h2', '', this.device ? 'Name this device' : 'Create a journal')
    add(
      root,
      'p',
      '',
      this.device
        ? 'This label appears beside entries. You can change it later.'
        : 'Use letters, numbers, spaces, dashes or underscores. The name becomes a folder.',
    )
    const input = field(root, this.device ? 'Device name' : 'Journal name', '')
    input.placeholder = this.device ? (Platform.isMobile ? 'My phone' : 'My computer') : 'Work'
    input.maxLength = 48
    const submit = button(
      root,
      this.device ? 'Start writing' : 'Create',
      async () => {
        const name = input.value.trim().normalize('NFC')
        if (!name) {
          new Notice('Enter a name.')
          return
        }
        if (
          !this.device &&
          (!validName(name) || p.names().some((n) => n.toLowerCase() === name.toLowerCase()))
        ) {
          new Notice('Choose a different, unused journal name.')
          return
        }
        submit.disabled = true
        try {
          if (this.device) {
            await p.store.label(name)
            p.local.label = name
            p.persist()
          } else await p.store.journal(name, newJournal(name))
          await p.reload()
          this.close()
          await p.open(this.device ? p.current : name)
          p.tick()
        } catch {
          new Notice('Could not save the name. Check for a conflicting folder or write error.')
        } finally {
          submit.disabled = false
        }
      },
      undefined,
      'mod-cta',
    )
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) submit.click()
    }
    input.focus()
  }
}

export class Options extends Modal {
  constructor(
    private p: JournalPlugin,
    private name: string,
  ) {
    super(p.app)
  }
  onOpen() {
    const root = this.contentEl,
      p = this.p,
      name = this.name
    const j = p.data.journals.get(name)!,
      pref = p.pref(name)
    root.classList.add('cj-form')
    add(root, 'h2', '', name + ' settings')
    add(
      root,
      'p',
      '',
      'Purpose, instructions, prompts and the generator selection sync with this journal.',
    )
    const purpose = area(root, 'Purpose', j.purpose, 1500)
    const instructions = area(root, 'AI instructions', j.instructions, 3000)
    const prompts = area(root, 'Your prompts · one per line', j.prompts.join('\n'), 15050)
    add(root, 'h3', '', 'Reminders on this device')
    const paused = check(root, 'Pause reminders', pref.paused)
    const minutes = field(root, 'Minutes after the last entry', String(pref.minutes), 'number')
    minutes.min = '1'
    minutes.max = '10080'
    const row = add(root, 'div', 'cj-row')
    const start = field(row, 'Quiet from', pref.start, 'time'),
      end = field(row, 'Until', pref.end, 'time')
    add(
      root,
      'p',
      '',
      'Set equal times to disable quiet hours. Reminders appear inside Obsidian while active.',
    )
    button(root, 'Copy reminder link', () => void copyLink(p, name))
    add(root, 'h3', '', 'This installation')
    const label = field(root, 'Device name · ' + p.local.id.slice(0, 6), p.local.label)
    label.maxLength = 48
    add(root, 'h3', '', 'Optional AI · Anthropic')
    add(
      root,
      'p',
      '',
      'Generation sends this journal’s purpose, instructions, recent questions and selected verbatim entries from the last 72 hours to Anthropic. Saving with a key on the generator enables initial and daily generation. Explore sends only the chosen exchange and instructions. API charges may apply.',
    )
    const ai = check(root, 'Enable AI for ' + name + ' on this device', pref.ai)
    const generator = check(root, 'Generate batches on this device', j.generator === p.local.id)
    add(
      root,
      'p',
      '',
      j.generator
        ? 'Current generator · ' + p.label(j.generator)
        : 'No generator selected. Choose one device, typically Windows.',
    )
    const model = field(root, 'Model for this device', p.local.model)
    const key = field(root, 'Anthropic API key for this device', '', 'password')
    key.placeholder = p.apiKey ? 'Key set · leave blank to keep' : 'Enter an API key'
    key.autocomplete = 'off'
    const remember = check(root, 'Use Obsidian secret storage on this device', p.local.remember)
    remember.disabled = !p.hasStorage
    add(
      root,
      'p',
      '',
      p.hasStorage
        ? 'Otherwise the key stays in memory until reload. Other plugins can access Obsidian secrets.'
        : 'Secret storage unavailable. Re-enter your key after each restart.',
    )
    if (p.apiKey)
      button(root, 'Forget API key', () => {
        p.setKey('', p.local.remember)
        p.setKey('', false)
        key.value = ''
        key.placeholder = 'Enter an API key'
        remember.checked = false
        new Notice('Key cleared.')
      })
    const save = button(
      root,
      'Save settings',
      async () => {
        const next = {
          purpose: purpose.value,
          instructions: instructions.value,
          prompts: prompts.value
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          generator: generator.checked ? p.local.id : j.generator === p.local.id ? '' : j.generator,
        }
        const m = Number(minutes.value),
          id = model.value.trim() || DEFAULT_MODEL
        if (
          !validJournal(next) ||
          !label.value.trim() ||
          !Number.isInteger(m) ||
          m < 1 ||
          m > 10080 ||
          !start.value ||
          !end.value ||
          !/^[\w.-]{1,100}$/.test(id)
        ) {
          new Notice(
            'Check the device name, interval (1–10080), times, model and prompts (50 max, 300 characters each).',
          )
          return
        }
        if (JSON.stringify(p.data.journals.get(name)) !== JSON.stringify(j)) {
          new Notice('Journal settings changed elsewhere. Reopen to review them.')
          return
        }
        const token = key.value.trim() || p.apiKey
        if (
          token &&
          (!token.startsWith('sk-ant-') ||
            token.startsWith('sk-ant-sid') ||
            token.startsWith('sk-ant-oat') ||
            /\s/.test(token))
        ) {
          new Notice('Use an Anthropic API key from the developer console.')
          return
        }
        save.disabled = true
        try {
          if (JSON.stringify(next) !== JSON.stringify(j)) await p.store.journal(name, next, true)
          if (label.value.trim() !== p.local.label) await p.store.label(label.value.trim())
          p.local.label = label.value.trim()
          p.local.model = id
          if (p.local.remember && !remember.checked) p.setKey('', true)
          p.setKey(token, remember.checked)
          key.value = ''
          Object.assign(pref, {
            ai: ai.checked,
            paused: paused.checked,
            minutes: m,
            start: start.value,
            end: end.value,
          })
          p.remember(name)
          await p.reload()
          this.close()
          if (ai.checked && !token) new Notice('Enter an API key to use AI. Offline writing is ready.')
          p.tick()
        } catch {
          new Notice('Could not save settings. Check vault access or select session-only key storage.')
        } finally {
          save.disabled = false
        }
      },
      undefined,
      'mod-cta cj-apply',
    )
  }
  onClose() {
    this.contentEl.replaceChildren()
  }
}
async function copyLink(p: JournalPlugin, name: string) {
  const uri =
    'obsidian://conversational-journal?vault=' +
    encodeURIComponent(p.app.vault.getName()) +
    '&journal=' +
    encodeURIComponent(name)
  try {
    await navigator.clipboard.writeText(uri)
    new Notice('Reminder link copied.')
  } catch {
    const dialog = new Modal(p.app)
    const input = field(dialog.contentEl, 'Copy this reminder link', uri)
    dialog.open()
    input.select()
  }
}
export class Chat extends ItemView {
  name = ''
  private input!: HTMLTextAreaElement
  private send!: HTMLButtonElement
  private header!: HTMLElement
  private feed!: HTMLElement
  private suggestion!: HTMLElement
  private status!: HTMLElement
  private prompt?: Prompt
  private reply?: string
  private stamp = ''
  private scrollEnd = true
  constructor(
    leaf: WorkspaceLeaf,
    private p: JournalPlugin,
  ) {
    super(leaf)
  }
  getViewType() {
    return VIEW
  }
  getDisplayText() {
    return 'Journal'
  }
  getIcon() {
    return 'book-heart'
  }
  async onOpen() {
    const root = this.contentEl
    root.replaceChildren()
    root.classList.add('cj-chat')
    this.header = add(root, 'div', 'cj-top cj-row')
    this.feed = add(root, 'div', 'cj-feed')
    this.feed.setAttribute('role', 'log')
    const foot = add(root, 'div', 'cj-foot')
    this.suggestion = add(foot, 'div', 'cj-question')
    this.input = add(foot, 'textarea', 'cj-input')
    this.input.placeholder = 'Write what’s on your mind…'
    this.input.setAttribute('aria-label', 'Journal entry')
    this.input.rows = 2
    this.input.oninput = () => {
      const pref = this.p.pref(this.name)
      pref.draft = this.input.value
      pref.activeId = pref.draft ? this.prompt?.id : undefined
      this.p.remember(this.name)
      this.resizeInput()
      this.send.disabled = !pref.draft.trim()
      this.status.textContent = pref.draft ? 'Local draft' : ''
    }
    this.input.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        this.send.click()
      }
    }
    const actions = add(foot, 'div', 'cj-row')
    this.status = add(actions, 'span', 'cj-status')
    this.status.setAttribute('aria-live', 'polite')
    this.send = button(
      actions,
      'Save entry',
      () => this.p.save(this.name, this.prompt, this.reply),
      undefined,
      'mod-cta',
    )
    const viewport = window.visualViewport
    if (viewport) {
      const fit = () => {
        const rect = root.getBoundingClientRect()
        const inset = Math.max(0, rect.bottom - viewport.height - viewport.offsetTop)
        root.style.setProperty('--cj-inset', Math.min(inset, rect.height * 0.7) + 'px')
      }
      viewport.addEventListener('resize', fit)
      viewport.addEventListener('scroll', fit)
      this.register(() => {
        viewport.removeEventListener('resize', fit)
        viewport.removeEventListener('scroll', fit)
      })
      fit()
    }
    this.p.views.add(this)
    this.draw()
  }
  async onClose() {
    this.p.views.delete(this)
  }
  private resizeInput() {
    this.input.style.height = 'auto'
    this.input.style.height = Math.max(54, this.input.scrollHeight + 2) + 'px'
  }
  select(name: string) {
    if (this.name !== name) {
      this.name = name
      this.reply = undefined
      this.prompt = undefined
      this.stamp = ''
      this.scrollEnd = true
      this.status.textContent = ''
    }
    this.draw()
    this.input.focus()
  }
  saved() {
    this.prompt = undefined
    this.reply = undefined
    this.scrollEnd = true
    this.status.textContent = 'Saved locally'
  }
  offer(m: Message) {
    this.reply = m.id
    this.prompt = { text: m.body, id: m.id, band: 'any' }
    this.p.pref(this.name).free = false
    this.p.pref(this.name).activeId = m.id
    this.p.remember(this.name)
    this.scrollEnd = true
    this.draw()
    this.input.focus()
  }
  rotateIfNeeded() {
    if (this.name && !this.p.pref(this.name).draft) this.question()
  }
  private question(next = false) {
    const p = this.p,
      name = this.name,
      root = this.suggestion,
      pref = p.pref(name)
    const j = p.data.journals.get(name)
    if (!j) return
    const b = p.data.batches.get(name),
      list = p.history(name)
    const pool = choices(j, list, b)
    if (pref.draft && pref.activeId && !this.prompt && !pref.pending && !pref.free) {
      const question = list.find((m) => m.role === 'assistant' && m.id === pref.activeId)
      this.prompt =
        pool.find((q) => q.id === pref.activeId) ?? b?.questions.find((q) => q.id === pref.activeId)
      if (question) {
        this.reply = question.id
        this.prompt = { text: question.body, id: question.id, band: 'any' }
      }
      if (!this.prompt) pref.free = true
    }
    const stamp = [band(new Date()), b?.id, pool[0]?.id, pool[0]?.text, latestId(list)].join('|')
    if (next) {
      const index = pool.findIndex((q) => q.id === this.prompt?.id)
      this.prompt = pool[(index + 1) % pool.length]
      this.reply = undefined
      pref.free = false
      pref.activeId = pref.draft ? this.prompt.id : undefined
      p.remember(name)
    } else if (pref.pending) {
      const q = pref.pending.messages.find((m) => m.role === 'question')
      const parent = list.find((m) => m.role === 'assistant' && m.id === pref.pending!.messages[0].reply)
      this.prompt = q
        ? { text: q.body, id: q.id, band: 'any' }
        : parent
          ? { text: parent.body, id: parent.id, band: 'any' }
          : undefined
    } else if (pref.free) this.prompt = undefined
    else if (!this.prompt || (!this.reply && !pref.draft && stamp !== this.stamp)) this.prompt = pool[0]
    this.stamp = stamp
    root.replaceChildren()
    if (pref.pending && !this.prompt) return
    if (!this.prompt) {
      button(root, 'Show a question', () => this.question(true), undefined, 'cj-link')
      return
    }
    add(root, 'div', 'cj-prompt', this.prompt.text)
    if (pref.pending) return
    button(root, 'Another question', () => this.question(true), 'refresh-cw')
    button(
      root,
      'Dismiss question',
      () => {
        this.prompt = undefined
        this.reply = undefined
        pref.free = true
        delete pref.activeId
        p.remember(name)
        this.question()
        this.input.focus()
      },
      'x',
    )
  }
  draw() {
    const p = this.p
    if (!p.ready || !p.local.label || !p.current) {
      this.input.disabled = this.send.disabled = true
      this.input.value = ''
      this.feed.replaceChildren()
      this.header.replaceChildren()
      this.suggestion.replaceChildren()
      this.status.textContent = 'Waiting for setup'
      return
    }
    if (!p.data.journals.has(this.name)) {
      this.select(p.current)
      return
    }
    const name = this.name,
      list = p.history(name),
      pref = p.pref(name)
    const top = this.header
    top.replaceChildren()
    const select = add(top, 'select', 'cj-select')
    select.setAttribute('aria-label', 'Switch journal')
    for (const n of p.names()) add(select, 'option', '', n).value = n
    select.value = name
    select.onchange = () => void p.open(select.value)
    button(top, 'Create journal', () => new NameDialog(p, false).open(), 'plus')
    button(
      top,
      'Open latest note',
      () => p.note(p.data.paths.get(name + '/' + latestId(list))),
      'file-text',
    ).disabled = !list.length
    button(
      top,
      pref.paused ? 'Resume reminders' : 'Pause reminders',
      () => p.toggle(name),
      pref.paused ? 'bell-off' : 'bell',
    )
    button(top, 'Journal settings', () => new Options(p, name).open(), 'settings')
    const feed = this.feed
    const bottom = this.scrollEnd || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 55
    this.scrollEnd = false
    const old = feed.scrollTop
    feed.replaceChildren()
    const inner = add(feed, 'div', 'cj-inner')
    if (!list.length) {
      const welcome = add(inner, 'div', 'cj-welcome')
      setIcon(add(welcome, 'div'), 'book-heart')
      add(welcome, 'h2', '', name)
      add(welcome, 'p', '', 'Start with a question or write freely. Your words are saved in this vault.')
    }
    let prev = ''
    const byId = new Map(list.map((m) => [m.id, m]))
    for (const m of list) {
      const date = new Date(m.at)
      if (day(date) !== prev) {
        add(
          inner,
          'div',
          'cj-date',
          date.toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
        )
        prev = day(date)
      }
      const block = add(inner, 'article', 'cj-message cj-' + m.role)
      const meta = add(block, 'div', 'cj-meta')
      add(meta, 'strong', '', m.role === 'user' ? 'You' : m.role === 'question' ? 'Question' : 'Claude')
      add(
        meta,
        'span',
        '',
        date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) +
          ' · ' +
          p.label(m.device),
      )
      const parent = m.reply && byId.get(m.reply)
      if (parent && parent.role !== 'question')
        add(block, 'div', 'cj-quote', '↳ ' + parent.body.slice(0, 100))
      add(block, 'div', 'cj-body', m.body)
      if (m.role === 'user') {
        const row = add(block, 'div', 'cj-row')
        button(row, 'Open note', () => p.note(p.data.paths.get(name + '/' + m.id)), undefined, 'cj-link')
        if (pref.ai)
          button(
            row,
            'Explore this further',
            () => p.request(name, true, m.id),
            undefined,
            'cj-link',
          ).disabled = p.busy
      } else if (m.role === 'assistant') {
        button(block, 'Answer', () => this.offer(m), undefined, 'cj-link').disabled = !!pref.pending
      }
    }
    this.question()
    this.input.disabled = false
    this.input.readOnly = !!pref.pending
    if (this.input.value !== pref.draft) this.input.value = pref.draft
    this.resizeInput()
    this.send.textContent = p.saving.has(name) ? 'Saving…' : pref.pending ? 'Retry save' : 'Save entry'
    this.send.disabled = p.saving.has(name) || !pref.draft.trim()
    if (pref.pending) this.status.textContent = p.saving.has(name) ? 'Saving locally' : 'Draft kept'
    else if (pref.draft) this.status.textContent = 'Local draft'
    else if (this.status.textContent !== 'Saved locally')
      this.status.textContent = p.busy ? 'Waiting for Claude…' : ''
    feed.scrollTop = bottom ? feed.scrollHeight : old
  }
}
function latestId(list: Message[]) {
  return list[list.length - 1]?.id ?? ''
}
