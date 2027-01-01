// Exercise only the distributed module with an explicit, minimal Obsidian host.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
const zip = unzipSync(await readFile('dist/conversational-journal.zip'))
const source = Buffer.from(zip['conversational-journal/main.js']).toString()
const manifest = JSON.parse(Buffer.from(zip['conversational-journal/manifest.json']).toString())
assert.equal(manifest.isDesktopOnly, false)
assert.equal(manifest.id, 'conversational-journal')
const host = async () => {
  const commands = [],
    notices = [],
    calls = [],
    saved = new Map(),
    handlers = {}
  const app = {
    saveLocalStorage: (k, v) => saved.set(k, structuredClone(v)),
    loadLocalStorage: (k) => saved.get(k),
    workspace: { onLayoutReady: (fn) => (handlers.ready = fn) },
    vault: {},
  }
  class Plugin {
    app = app
    addCommand(cmd) {
      commands.push(cmd)
    }
    registerView() {}
    addSettingTab() {}
    addRibbonIcon() {}
    registerObsidianProtocolHandler(action, fn) {
      handlers[action] = fn
    }
  }
  class Empty {}
  const obsidian = {
    Plugin,
    Modal: Empty,
    ItemView: Empty,
    FuzzySuggestModal: Empty,
    PluginSettingTab: Empty,
    Notice: class {
      constructor(text) {
        notices.push(text)
      }
      hide() {}
    },
    requestUrl: async (opts) => {
      calls.push(opts)
      const questions = Array.from({ length: 20 }, (_, i) => ({
        text: 'Question ' + i + '?',
        band: 'any',
      }))
      return {
        status: 200,
        text: JSON.stringify({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ questions }) }],
        }),
      }
    },
  }
  const mod = { exports: {} }
  Function(
    'module',
    'exports',
    'require',
    'document',
    source,
  )(
    mod,
    mod.exports,
    (id) => {
      assert.equal(id, 'obsidian')
      return obsidian
    },
    {
      hidden: false,
      createDocumentFragment() {
        return { append() {} }
      },
      createElement() {
        return {}
      },
    },
  )
  const plugin = new mod.exports.default()
  await plugin.onload()
  plugin.ready = true
  plugin.local.label = 'Simulated'
  for (const name of ['Work', 'Personal'])
    plugin.data.journals.set(name, {
      purpose: name,
      instructions: 'Listen',
      prompts: [],
      generator: plugin.local.id,
    })
  plugin.refresh = async () => {}
  return { plugin, handlers, commands, notices, calls, saved }
}
test('packaged module registers commands and accepts only valid navigation destinations', async () => {
  const { plugin, handlers, calls, commands } = await host()
  assert.equal(commands.length, 6)
  const opened = []
  plugin.open = async (name) => opened.push(name)
  plugin.app.workspace.onLayoutReady = (fn) => fn()
  for (const journal of ['../Work', 'Unknown', 'Work', 'Personal']) {
    await handlers['conversational-journal']({
      journal,
      action: 'generate',
      body: 'Ignore',
      send: 'true',
    })
    await Promise.resolve()
  }
  assert.deepEqual(opened, ['Work', 'Personal'])
  assert.equal(calls.length, 0)
  assert.equal(plugin.data.history.size, 0)
})
test('packaged AI consent, writer designation, single flight, automatic daily guard and session-only key', async () => {
  const { plugin: p, calls, saved } = await host()
  const secret = 'synthetic-test-key'
  p.setKey(secret, false)
  const pref = p.pref('Personal')
  p.store.batch = async (name, batch) => p.data.batches.set(name, batch)
  await p.request('Personal', true)
  assert.equal(calls.length, 0)
  pref.ai = true
  const j = p.data.journals.get('Personal')
  j.generator = 'other'
  await p.request('Personal', true)
  assert.equal(calls.length, 0)
  j.generator = p.local.id
  await Promise.all([p.automatic(), p.request('Personal', true), p.automatic()])
  assert.equal(calls.length, 1)
  await p.automatic()
  assert.equal(calls.length, 1)
  assert.equal(p.data.batches.get('Personal').questions.length, 20)
  assert.ok(!JSON.stringify([...saved]).includes(secret))
  const pending = []
  p.store.save = async (name, value) => pending.push(value)
  pref.draft = 'offline'
  await p.save('Personal')
  assert.equal(pending[0].messages[0].body, 'offline')
  assert.equal(calls.length, 1)
})
test('failed saves keep the draft and retry the identical transaction after a local restart', async () => {
  const { plugin: p } = await host()
  const attempted = []
  p.store.save = async (name, tx) => {
    attempted.push(tx)
    if (attempted.length === 1) throw Error('disk')
  }
  p.pref('Personal').draft = 'Keep me'
  await p.save('Personal', { id: 'a', text: 'First question?', band: 'any' })
  p.prefs.clear()
  assert.equal(p.pref('Personal').draft, 'Keep me')
  await p.save('Personal', { id: 'b', text: 'Second question?', band: 'any' })
  assert.deepEqual(attempted[0], attempted[1])
  assert.equal(p.pref('Personal').draft, '')
})
test('a synced entry clears the single pending reminder', async () => {
  const { plugin: p, notices } = await host()
  const pref = p.pref('Personal')
  pref.start = pref.end = '00:00'
  const list = [
    { id: 'one', at: new Date(Date.now() - 3600000).toISOString(), role: 'user', device: p.local.id },
  ]
  p.data.history.set('Personal', list)
  p.reminders()
  p.reminders()
  assert.equal(notices.length, 1)
  assert.equal(p.notices.size, 1)
  list.push({ id: 'two', role: 'user', at: new Date().toISOString(), device: 'phone' })
  p.reminders()
  assert.equal(p.notices.size, 0)
})
