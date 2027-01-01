import type { Vault } from 'obsidian'
import {
  ROOT,
  base,
  Serial,
  append,
  decode,
  merge,
  validBatch,
  validJournal,
  validName,
  validId,
  cmp,
  day,
  uid,
  type Batch,
  type Journal,
  type Message,
  type Pending,
} from './core'

export type Snapshot = {
  journals: Map<string, Journal>
  labels: Map<string, string>
  history: Map<string, Message[]>
  paths: Map<string, string>
  batches: Map<string, Batch>
}
export const empty = (): Snapshot => ({
  journals: new Map(),
  labels: new Map(),
  history: new Map(),
  paths: new Map(),
  batches: new Map(),
})
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
const log = /^Entries\/(\d{4})\/(\d\d)\/\1-\2-\d\d\.([a-f0-9]{32})\.md$/
export class Store {
  private queue = new Serial()
  constructor(
    private vault: Vault,
    private device: string,
  ) {
    if (!validId(device)) throw Error('Invalid device')
  }
  private async folders(path: string) {
    const parts = path.split('/')
    for (let n = 1; n < parts.length; n++) {
      const dir = parts.slice(0, n).join('/')
      if (!this.vault.getFolderByPath(dir)) {
        try {
          await this.vault.createFolder(dir)
        } catch (e) {
          if (!this.vault.getFolderByPath(dir)) throw e
        }
      }
    }
  }
  private write(path: string, content: string, replace = false) {
    return this.queue.run(async () => {
      await this.folders(path)
      const file = this.vault.getFileByPath(path)
      if (replace && file) await this.vault.modify(file, content)
      else await this.vault.create(path, content)
    })
  }
  journal(name: string, j: Journal, replace = false) {
    if (!validJournal(j)) throw Error('Invalid settings')
    return this.write(base(name) + '/journal.json', json(j), replace)
  }
  label(name: string) {
    return this.write(ROOT + '/Devices/' + this.device + '.json', json({ name }), true)
  }
  batch(name: string, b: Batch) {
    if (!validBatch(b)) throw Error('Invalid batch')
    return this.write(base(name) + '/Questions/' + b.id + '.json', json(b))
  }
  save(name: string, p: Pending) {
    return this.queue.run(async () => {
      const prefix = base(name) + '/'
      if (
        !p.path.startsWith(prefix) ||
        log.exec(p.path.slice(prefix.length))?.[3] !== this.device ||
        !p.messages.length ||
        p.messages.some((m) => m.device !== this.device || !validId(m.id))
      )
        throw Error('Foreign log')
      await this.folders(p.path)
      const file = this.vault.getFileByPath(p.path)
      if (file) await this.vault.process(file, (raw) => append(raw, p.messages))
      else await this.vault.create(p.path, append('', p.messages))
    })
  }
  async export(name: string, body: string) {
    base(name)
    const path = 'Journal Exports/' + name + ' ' + day(new Date()) + ' ' + uid().slice(0, 10) + '.md'
    await this.write(path, body)
    return path
  }
  async read() {
    const result = empty()
    const files = this.vault
      .getFiles()
      .filter((f) => f.path.startsWith(ROOT + '/'))
      .sort((a, b) => cmp(a.path, b.path))
    for (const f of files) {
      const [, name, ...rest] = f.path.split('/')
      const path = rest.join('/')
      if (name === 'Devices' && /^[a-f0-9]{32}\.json$/.test(path)) {
        const raw = await this.vault.read(f)
        try {
          const label = JSON.parse(raw).name
          if (typeof label === 'string' && label.trim() && label.length <= 64)
            result.labels.set(path.slice(0, -5), label)
        } catch {}
      }
      if (!validName(name)) continue
      if (path === 'journal.json') {
        const raw = await this.vault.read(f)
        try {
          const j = JSON.parse(raw)
          if (validJournal(j)) result.journals.set(name, j)
        } catch {}
      } else if (/^Questions\/[a-f0-9]{32}\.json$/.test(path)) {
        const raw = await this.vault.read(f)
        try {
          const b: Batch = JSON.parse(raw)
          const old = result.batches.get(name)
          if (
            validBatch(b) &&
            path === 'Questions/' + b.id + '.json' &&
            (!old || b.created + b.id > old.created + old.id)
          )
            result.batches.set(name, b)
        } catch {}
      } else {
        const match = log.exec(path)
        if (!match) continue
        const list = result.history.get(name) ?? []
        for (const m of decode(await this.vault.read(f), match[3])) {
          list.push(m)
          result.paths.set(name + '/' + m.id, f.path)
        }
        result.history.set(name, list)
      }
    }
    for (const [name, list] of result.history) result.history.set(name, merge(list))
    return result
  }
}
