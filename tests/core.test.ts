import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Vault } from 'obsidian'
import {
  entry,
  merge,
  encode,
  decode,
  append,
  thoughts,
  choices,
  band,
  defaults,
  autoDue,
  due,
  quiet,
  uid,
  validName,
  newJournal,
  DAY,
  latestUser,
  type Message,
  type Prompt,
} from '../src/core'
import { Store } from '../src/storage'
import { Anthropic, generate, context, followUp, DEFAULT_MODEL, URL } from '../src/provider'

const a = uid(),
  b = uid(),
  now = new Date(2027, 0, 1, 10, 0, 0)
const personal = newJournal('Personal')
const prompt: Prompt = { id: uid(), text: 'How is the garden?', band: 'morning' }
const sample = entry('Personal', a, 'New roses 🌹', prompt, now)
const replies = sample.messages
const questions = Array.from({ length: 20 }, (_, i) => ({
  text: 'Garden detail ' + i + '?',
  band: i === 0 ? 'evening' : i === 1 ? 'morning' : 'any',
}))
const response = (body: unknown) => ({
  status: 200,
  text: JSON.stringify({
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body) }],
  }),
})
const key = 'synthetic-secret-test'
const mock = () => new Anthropic(key, DEFAULT_MODEL, async () => response({ questions }))

class FakeVault {
  files = new Map<string, string>()
  dirs = new Set<string>()
  failAfterCommit = false
  getFiles() {
    return [...this.files.keys()].map((path) => ({ path }))
  }
  getFileByPath(path: string) {
    return this.files.has(path) ? { path } : null
  }
  getFolderByPath(path: string) {
    return this.dirs.has(path) ? { path } : null
  }
  async createFolder(path: string) {
    this.dirs.add(path)
  }
  async read(f: { path: string }) {
    return this.files.get(f.path)!
  }
  async create(path: string, text: string) {
    if (this.files.has(path)) throw Error('already exists')
    this.files.set(path, text)
    if (this.failAfterCommit) throw Error('lost confirmation')
  }
  async process(f: { path: string }, fn: (s: string) => string) {
    const raw = await this.read(f)
    await new Promise((resolve) => setTimeout(resolve, 2))
    this.files.set(f.path, fn(raw))
  }
  asStore(id = a) {
    return new Store(this as unknown as Vault, id)
  }
}
test('exact Markdown payloads, backslashes, CRLF, delimiters, emoji, whitespace', () => {
  for (const body of [
    '',
    '  ## Title\n\n~~~\n<!-- /cj1 -->\n<!-- cj1 {} -->\n~~~\n  ',
    '😺 हिंदी 你好 🪶\n\t1.\r\n\\r\\n\r\\\\\n\n',
    ' code ' + String.fromCharCode(96).repeat(5) + '\n\n\n',
  ]) {
    const m = { ...replies[1], body }
    assert.deepEqual(decode(encode(m).replace(/\n/g, '\r\n'), a), [m])
    assert.deepEqual(decode(encode(m), b), [])
  }
  assert.deepEqual(decode(encode(replies[0]).slice(0, -10), a), [])
})
test('safe name rules and local day paths prevent escaping journal or writer', async () => {
  for (const name of [
    '..',
    'CON',
    'Devices',
    'a/b',
    'x\\z',
    'a:b',
    'LPT1',
    'NUL',
    'COM¹',
    'Test.',
    ' x',
    'foo ',
  ])
    assert.ok(!validName(name))
  assert.ok(validName('काम 1'))
  assert.equal(sample.path, 'Journals/Personal/Entries/2027/01/2027-01-01.' + a + '.md')
  const v = new FakeVault()
  await assert.rejects(v.asStore(b).save('Personal', sample))
  await assert.rejects(v.asStore().save('Work', sample))
  assert.equal(v.files.size, 0)
})
test('retry after lost commit and concurrent writes preserve one copy per ID', async () => {
  const v = new FakeVault(),
    store = v.asStore()
  v.failAfterCommit = true
  await assert.rejects(store.save('Personal', sample))
  v.failAfterCommit = false
  await Promise.all([
    store.save('Personal', sample),
    store.save('Personal', sample),
    ...Array.from({ length: 10 }, (_, i) =>
      store.save('Personal', entry('Personal', a, 'No. ' + i, undefined, now)),
    ),
  ])
  const raw = v.files.get(sample.path)!
  assert.equal(append(raw, replies), raw)
  assert.equal(decode(raw, a).length, 12)
  assert.equal((await store.read()).history.get('Personal')!.length, 12)
})
test('deterministic merge resolves same-time parents and filters thoughts', () => {
  const extra: Message = {
    ...replies[0],
    id: uid(),
    role: 'assistant',
    reply: replies[1].id,
    body: 'Explore?',
  }
  const list = merge([extra, ...replies, ...replies].reverse())
  assert.deepEqual(
    list.map((m) => m.role),
    ['question', 'user', 'assistant'],
  )
  assert.equal(thoughts(list), 'New roses 🌹')
  assert.equal(latestUser(list)?.id, replies[1].id)
  const older = entry('Personal', b, 'Older', undefined, new Date(+now - 1)).messages[0]
  assert.deepEqual(merge([extra, older, ...replies]), merge([older, ...replies, extra]))
})
test('overnight, daytime and disabled quiet windows, primary writer and grace period', () => {
  const at = (h: number, m = 0) => new Date(2027, 0, 1, h, m)
  assert.ok(quiet(at(22), '22:00', '08:00'))
  assert.ok(quiet(at(7, 59), '22:00', '08:00'))
  assert.ok(!quiet(at(8), '22:00', '08:00'))
  assert.ok(quiet(at(12), '11:30', '13:00'))
  assert.ok(!quiet(at(12), '00:00', '00:00'))
  const p = defaults()
  assert.ok(!due(p, undefined, a, at(11)))
  assert.ok(!due(p, replies[1], a, at(10, 29)))
  assert.ok(due(p, replies[1], a, at(10, 30)))
  assert.ok(!due(p, replies[1], b, at(10, 39)))
  assert.ok(due(p, replies[1], b, at(10, 40)))
  assert.ok(!due({ ...p, paused: true }, replies[1], a, at(11)))
})
test('AI refresh uses only one journal and local rotation makes no extra request', async () => {
  const v = new FakeVault(),
    store = v.asStore()
  await store.journal('Personal', personal)
  await store.journal('Work', newJournal('Work'))
  await store.save('Personal', sample)
  await store.save('Work', entry('Work', a, 'PROJECT ORBIT launch', undefined, now))
  v.files.set('Journals/Personal/Entries/unrelated.md', encode({ ...replies[1], body: 'UNRELATED' }))
  const snapshot = await store.read()
  let calls = 0
  const provider = new Anthropic(key, DEFAULT_MODEL, async (options) => {
    calls++
    assert.equal(options.url, URL)
    assert.equal(options.headers['x-api-key'], key)
    assert.doesNotMatch(options.body, /PROJECT ORBIT|UNRELATED|synthetic-secret|Work/)
    const payload = JSON.parse(options.body)
    assert.equal(payload.output_config.format.type, 'json_schema')
    assert.equal(payload.tools, undefined)
    assert.deepEqual(JSON.parse(payload.messages[0].content), {
      purpose: personal.purpose,
      instructions: personal.instructions,
      entries: ['New roses 🌹'],
      recentQuestions: [prompt.text],
    })
    return response({ questions })
  })
  const batch = await generate(provider, personal, snapshot.history.get('Personal')!, now)
  await store.batch('Personal', batch)
  assert.equal(band(now), 'morning')
  assert.equal(choices(personal, replies, batch, now)[0].band, 'morning')
  assert.equal(choices(personal, replies, batch, new Date(2027, 0, 1, 19))[0].band, 'evening')
  assert.equal(
    choices(personal, [{ ...replies[0], body: questions[1].text }], batch, now)[0].band,
    'any',
  )
  assert.ok(choices(personal, replies, batch, new Date(+now + 8 * DAY))[0].id.startsWith('local-'))
  assert.equal(calls, 1)
  assert.ok(!JSON.stringify([...v.files]).includes(key))
})
test('empty initial batch, new entries, daily limit and restart backoff', async () => {
  const p = defaults()
  assert.ok(autoDue(p, undefined, [], now))
  assert.deepEqual(context(personal, [], now).data.entries, [])
  const batch = await generate(mock(), personal, [], now)
  assert.ok(!autoDue(p, batch, replies, now))
  assert.ok(!autoDue(p, batch, [], new Date(+now + DAY)))
  assert.ok(autoDue(p, batch, replies, new Date(+now + DAY)))
  assert.ok(!autoDue({ ...p, attempted: +now }, undefined, replies, now))
  assert.ok(!autoDue(p, await generate(mock(), personal, replies, now), replies, new Date(+now + DAY)))
})
test('recent context is bounded by age, count and length without slicing text', () => {
  const messages = [
    entry('Personal', a, 'Expired', undefined, new Date(+now - 3 * DAY - 1)).messages[0],
    ...Array.from(
      { length: 30 },
      () => entry('Personal', a, 'x'.repeat(550), undefined, now).messages[0],
    ),
    entry('Personal', a, 'y'.repeat(12001), undefined, now).messages[0],
    ...replies,
  ]
  const { data } = context(personal, messages, now)
  assert.equal(data.entries.length, 22)
  assert.ok(data.entries.join('').length <= 12000)
  assert.equal(data.entries[0].length, 550)
  assert.equal(data.entries.at(-1), 'New roses 🌹')
  assert.ok(!data.entries.includes('Expired'))
})
test('Explore sends exactly one exchange and instructions, requires a stored user message', async () => {
  let calls = 0
  const provider = new Anthropic(key, DEFAULT_MODEL, async (options) => {
    calls++
    const req = JSON.parse(options.body)
    assert.deepEqual(JSON.parse(req.messages[0].content), {
      instructions: personal.instructions,
      question: prompt.text,
      answer: 'New roses 🌹',
    })
    return response('Which color stood out?')
  })
  await assert.rejects(followUp(provider, personal, [], replies[1].id))
  assert.equal(
    await followUp(
      provider,
      personal,
      [...replies, ...entry('Personal', a, 'Private extra').messages],
      replies[1].id,
    ),
    'Which color stood out?',
  )
  assert.equal(calls, 1)
})
test('malformed, duplicate, incomplete, wrong-band and failed responses preserve last valid file', async () => {
  const v = new FakeVault(),
    store = v.asStore()
  const batch = await generate(mock(), personal, [], now)
  await store.batch('Personal', batch)
  for (const value of [
    response('no JSON'),
    response({ questions: [] }),
    response({ questions: Array(20).fill(questions[0]) }),
    response({ questions: [...questions.slice(1), { text: 'Different?', band: 'never' }] }),
    response({ questions: [...questions.slice(1), { text: '', band: 'any' }] }),
    { status: 200, text: '{}' },
    { status: 429, text: key },
    { status: 401, text: key },
    { status: 500, text: key },
    null,
  ]) {
    const bad = new Anthropic(key, DEFAULT_MODEL, async () => {
      if (!value) throw Error(key)
      return value
    })
    await assert.rejects(
      async () => store.batch('Personal', await generate(bad, personal, [], now)),
      (e: Error) => !e.message.includes(key),
    )
  }
  v.files.set('Journals/Personal/Questions/' + uid() + '.json', '{')
  assert.equal((await store.read()).batches.get('Personal')?.id, batch.id)
})
