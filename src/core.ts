export const ROOT = 'Journals'
export const DAY = 86400000
export const bands = ['morning', 'afternoon', 'evening', 'any'] as const
export type Band = (typeof bands)[number]
export type Prompt = { id: string; text: string; band: Band }
export type Batch = { id: string; created: string; expires: string; questions: Prompt[]; seen: string[] }
export type Message = {
  id: string
  at: string
  device: string
  role: 'user' | 'question' | 'assistant'
  body: string
  reply?: string
  prompt?: string
}
export type Journal = { purpose: string; instructions: string; prompts: string[]; generator: string }
export type Pending = { path: string; messages: Message[] }
export type Preferences = {
  ai: boolean
  paused: boolean
  minutes: number
  start: string
  end: string
  draft: string
  free: boolean
  activeId?: string
  pending?: Pending
  reminded?: string
  attempted?: number
  failed?: number
}
export const defaults = (): Preferences => ({
  ai: false,
  paused: false,
  minutes: 30,
  start: '22:00',
  end: '08:00',
  draft: '',
  free: false,
})
export const newJournal = (name: string): Journal => ({
  purpose:
    name === 'Personal'
      ? 'A private space to notice everyday moments and feelings.'
      : 'Reflect on ' + name + '.',
  instructions: 'Be a quiet, curious listener. Ask gently and leave room for uncertainty.',
  prompts: [],
  generator: '',
})
export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
export const validId = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s)
export function validName(name: string) {
  return (
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,47}$/u.test(name) &&
    name === name.trim() &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|devices)$/i.test(name)
  )
}
export function base(name: string) {
  if (!validName(name)) throw Error('Invalid journal')
  return ROOT + '/' + name
}
export function validJournal(j: Journal) {
  return (
    j &&
    typeof j.purpose === 'string' &&
    j.purpose.length <= 1500 &&
    typeof j.instructions === 'string' &&
    j.instructions.length <= 3000 &&
    Array.isArray(j.prompts) &&
    j.prompts.length <= 50 &&
    j.prompts.every((s) => typeof s === 'string' && !!s.trim() && s.length <= 300) &&
    (j.generator === '' || validId(j.generator))
  )
}
export const day = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
export function logPath(name: string, device: string, date: Date) {
  if (!validId(device)) throw Error('Invalid device')
  const key = day(date)
  return (
    base(name) + '/Entries/' + key.slice(0, 4) + '/' + key.slice(5, 7) + '/' + key + '.' + device + '.md'
  )
}
export function entry(
  name: string,
  device: string,
  body: string,
  question?: Prompt,
  now = new Date(),
): Pending {
  const at = now.toISOString()
  const messages: Message[] = []
  if (question)
    messages.push({ id: uid(), at, device, role: 'question', body: question.text, prompt: question.id })
  messages.push({ id: uid(), at, device, role: 'user', reply: messages[0]?.id, body })
  return { path: logPath(name, device, now), messages }
}
export function encode({ body, ...meta }: Message) {
  // A line in the payload can never become a delimiter, even after LF/CRLF conversion.
  const literal = body
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .split('\n')
    .map((line) => '    ' + line)
    .join('\n')
  return (
    '## ' +
    meta.role +
    ' · ' +
    meta.at +
    '\n<!-- cj1 ' +
    JSON.stringify(meta) +
    ' -->\n\n' +
    literal +
    '\n<!-- /cj1 -->\n\n'
  )
}
function iso(v: unknown) {
  return typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v
}
export function decode(raw: string, device: string) {
  const messages: Message[] = []
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const match = /^<!-- cj1 (.+) -->$/.exec(lines[i])
    if (!match) continue
    try {
      const m = JSON.parse(match[1])
      if (
        !validId(m.id) ||
        !iso(m.at) ||
        m.device !== device ||
        !['user', 'assistant', 'question'].includes(m.role) ||
        (m.reply !== undefined && !validId(m.reply)) ||
        lines[i + 1] !== ''
      )
        continue
      let n = i + 2
      const content: string[] = []
      while (lines[n]?.startsWith('    ')) content.push(lines[n++].slice(4))
      if (lines[n] !== '<!-- /cj1 -->' || !content.length) continue
      messages.push({
        ...m,
        body: content.join('\n').replace(/\\([r\\])/g, (_, s) => (s === 'r' ? '\r' : '\\')),
      })
      i = n
    } catch {
      /* Incomplete or unknown records are never interpreted as input. */
    }
  }
  return messages
}
export function append(raw: string, messages: Message[]) {
  const ids = new Set(decode(raw, messages[0].device).map((m) => m.id))
  const extra = messages
    .filter((m) => !ids.has(m.id))
    .map(encode)
    .join('')
  return extra ? raw + (raw && !raw.endsWith('\n\n') ? '\n\n' : '') + extra : raw
}
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export function merge(all: Message[]) {
  const sorted = [...all].sort((a, b) => cmp(a.at, b.at) || cmp(a.id, b.id) || cmp(a.body, b.body))
  const byId = new Map<string, Message>()
  for (const m of sorted) if (!byId.has(m.id)) byId.set(m.id, m)
  const result: Message[] = [],
    visited = new Set<string>()
  // Resolve parents before children at equal times or under clock skew. Bound cycles.
  for (const m of byId.values()) {
    const stack: Message[] = []
    let p: Message | undefined = m
    while (p && !visited.has(p.id)) {
      visited.add(p.id)
      stack.push(p)
      p = p.reply ? byId.get(p.reply) : undefined
    }
    while (stack.length) result.push(stack.pop()!)
  }
  return result
}
export const thoughts = (history: Message[]) =>
  history
    .filter((m) => m.role === 'user')
    .map((m) => m.body)
    .join('\n\n')
export const latestUser = (history: Message[]) => [...history].reverse().find((m) => m.role === 'user')
export function band(date: Date): Band {
  const h = date.getHours()
  return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'afternoon' : 'evening'
}
export function validBatch(b: Batch) {
  return (
    b &&
    validId(b.id) &&
    iso(b.created) &&
    iso(b.expires) &&
    b.expires > b.created &&
    Array.isArray(b.seen) &&
    b.seen.every(validId) &&
    Array.isArray(b.questions) &&
    b.questions.length === 20 &&
    new Set(b.questions.map((q) => q?.id)).size === 20 &&
    new Set(b.questions.map((q) => q?.text?.toLowerCase())).size === 20 &&
    b.questions.every(
      (q) =>
        validId(q.id) &&
        bands.includes(q.band) &&
        typeof q.text === 'string' &&
        !!q.text.trim() &&
        q.text.length <= 240 &&
        !/[\r\n]/.test(q.text),
    )
  )
}
const builtins: Prompt[] = [
  ['morning', 'What was on your mind when you woke up?'],
  ['afternoon', 'Which moment from today is still with you?'],
  ['evening', 'What would you like to remember about today?'],
  ['any', 'What feels worth writing down right now?'],
  ['any', 'What small detail caught your attention?'],
  ['any', 'What have you been turning over in your mind?'],
].map(([time, text], i) => ({ id: 'local-' + i, text, band: time as Band }))
export function choices(j: Journal, history: Message[], batch?: Batch, now = new Date()) {
  const ai = batch && Date.parse(batch.expires) > +now ? batch.questions : []
  const custom = j.prompts.map((text, i): Prompt => ({ text, id: 'custom-' + i, band: 'any' }))
  const pool = [...custom, ...ai]
  if (pool.length < 2) pool.push(...builtins)
  const recent = history
    .filter((m) => m.role !== 'user')
    .slice(-20)
    .map((m) => m.body.toLowerCase())
  const weight = (q: Prompt) => (q.band === band(now) ? 0 : q.band === 'any' ? 1 : 2)
  const ranked = (pool.length ? pool : builtins).slice().sort((a, b) => weight(a) - weight(b))
  const fresh = ranked.filter((q) => !recent.includes(q.text.toLowerCase()))
  return fresh.length >= 2
    ? fresh
    : ranked.sort(
        (a, b) => recent.lastIndexOf(a.text.toLowerCase()) - recent.lastIndexOf(b.text.toLowerCase()),
      )
}
export function quiet(date: Date, start: string, end: string) {
  const time = date.toTimeString().slice(0, 5)
  return start < end ? time >= start && time < end : start > end && (time >= start || time < end)
}
export function due(p: Preferences, last: Message | undefined, device: string, now = new Date()) {
  return (
    !!last &&
    !p.paused &&
    !quiet(now, p.start, p.end) &&
    +now - Date.parse(last.at) >= (p.minutes + (last.device === device ? 0 : 10)) * 60000
  )
}
export function autoDue(
  pref: Preferences,
  batch: Batch | undefined,
  history: Message[],
  now = new Date(),
) {
  if (pref.attempted && day(new Date(pref.attempted)) === day(now)) return false
  if (!batch) return true
  return (
    day(new Date(batch.created)) !== day(now) &&
    history.some(
      (m) => m.role === 'user' && Date.parse(m.at) >= +now - 3 * DAY && !batch.seen.includes(m.id),
    )
  )
}
export class Serial {
  private tail = Promise.resolve()
  run<T>(task: () => Promise<T>) {
    const next = this.tail.then(task)
    this.tail = next.then(
      () => {},
      () => {},
    )
    return next
  }
}
