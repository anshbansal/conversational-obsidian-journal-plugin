// Launch only disposable Windows Obsidian profiles. Never connect to an existing session.
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile, mkdir, mkdtemp, cp, readdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const exe =
  process.env.OBSIDIAN_EXE || join(process.env.LOCALAPPDATA, 'Programs', 'Obsidian', 'Obsidian.exe')
const id = 'conversational-journal'
await mkdir('.sandbox', { recursive: true })
const dir = await mkdtemp(resolve('.sandbox/run-'))
async function setup(name) {
  const root = join(dir, name),
    profile = join(root, 'profile'),
    vault = join(root, 'Test-' + name)
  const vaultId = randomBytes(8).toString('hex')
  await mkdir(profile, { recursive: true })
  const zip = unzipSync(await readFile('dist/' + id + '.zip'))
  const folder = join(vault, '.obsidian', 'plugins', id)
  await mkdir(folder, { recursive: true })
  for (const file of ['manifest.json', 'styles.css', 'main.js'])
    await writeFile(join(folder, file), zip[id + '/' + file])
  await writeFile(join(vault, '.obsidian', 'community-plugins.json'), JSON.stringify([id]))
  await writeFile(
    join(profile, 'obsidian.json'),
    JSON.stringify({
      updateDisabled: true,
      vaults: { [vaultId]: { path: vault, ts: Date.now(), open: true } },
    }),
  )
  return { profile, vault, vaultId }
}
async function run(instance, fn) {
  const { profile, vault } = instance
  await unlink(join(profile, 'DevToolsActivePort')).catch(() => {})
  const child = spawn(
    exe,
    ['--user-data-dir=' + profile, '--remote-debugging-port=0', '--disable-background-networking'],
    {
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, APPDATA: profile, LOCALAPPDATA: profile },
    },
  )
  let browser, page
  try {
    let port
    for (let n = 0; n < 150 && !port; n++) {
      await delay(100)
      try {
        port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
      } catch {}
    }
    assert.ok(port, 'No isolated Obsidian debug port')
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
    const ctx = browser.contexts()[0]
    page = ctx.pages()[0] || (await ctx.waitForEvent('page'))
    page.setDefaultTimeout(8000)
    await page.waitForFunction((name) => document.title.includes(name), vault.split('\\').pop())
    const trust = page.getByRole('button', { name: /trust.*author|trust.*enable/i }).first()
    await Promise.race([trust.waitFor(), page.locator('.cj-form,.cj-chat').first().waitFor()])
    if (await trust.isVisible()) await trust.click()
    await fn(page)
  } catch (e) {
    if (
      page &&
      (await page
        .title()
        .then((x) => x.includes('Test-'))
        .catch(() => false))
    ) {
      console.log((await page.locator('body').innerText()).slice(-1300))
      await page.screenshot({ path: join(dir, 'failed.png') })
    }
    throw e
  } finally {
    if (browser) {
      const cdp = await browser.newBrowserCDPSession()
      await cdp.send('Browser.close').catch(() => {})
      await browser.close()
    }
    for (let i = 0; i < 30 && child.exitCode === null; i++) await delay(100)
    if (child.exitCode === null) child.kill()
  }
}
const win = await setup('Windows')

const phone = await setup('Narrow')
const click = (page, label) => page.getByRole('button', { name: label, exact: true }).first().click()
const input = (p) => p.locator('.cj-input')
const journal = (a, ...path) => join(a.vault, 'Journals', ...path)
const sync = (a, b) => cp(journal(a), journal(b), { recursive: true })
const uid = () => randomBytes(16).toString('hex')
const qid = uid()
const batch = {
  id: qid,
  created: new Date().toISOString(),
  expires: new Date(Date.now() + 86400000).toISOString(),
  seen: [],
  questions: Array.from({ length: 20 }, (_, i) => ({
    id: uid(),
    text: 'What about the garden ' + (i + 1) + '?',
    band: 'any',
  })),
}
async function onboard(p) {
  await p.locator('.cj-form input').first().fill('Desk')
  await click(p, 'Start writing')
  await input(p).waitFor()
}
async function submit(p, text) {
  await input(p).fill(text)
  await click(p, 'Save entry')
  await p.getByText('Saved locally', { exact: true }).waitFor()
  assert.equal(await input(p).inputValue(), '')
}
async function command(p, name) {
  await p.keyboard.press('Control+p')
  await p.locator('.prompt-input').fill('Conversational Journal: ' + name)
  await p.locator('.suggestion-item').first().click()
}
async function verify(p) {
  await p.locator('.cj-input').waitFor()
  await p.waitForFunction(() => document.querySelectorAll('.cj-user').length === 2)
  assert.deepEqual(await p.locator('.cj-user .cj-body').allTextContents(), [
    'Rose petals\n# Pink',
    'A quiet morning',
  ])
  assert.deepEqual(await p.locator('.cj-question.cj-message .cj-body').allTextContents(), [
    'What about the garden 2?',
  ])
  assert.equal(await p.locator('.cj-user .cj-meta').filter({ hasText: 'Pocket' }).count(), 1)
  assert.equal(await p.locator('.cj-user .cj-meta').filter({ hasText: 'Desk' }).count(), 1)
}
await run(win, async (p) => {
  await onboard(p)
  await input(p).fill('Personal draft')
  await click(p, 'Another question')
  await click(p, 'Dismiss question')
  await click(p, 'Create journal')
  await p.locator('.cj-form input').first().fill('Work')
  await click(p, 'Create')
  await p.waitForFunction(() => document.querySelector('.cj-select')?.value === 'Work')
  assert.equal(await input(p).inputValue(), '')
  await input(p).fill('Work draft')
  await p.locator('.cj-select').selectOption('Personal')
  await p.waitForFunction(() => document.querySelector('.cj-input')?.value === 'Personal draft')
  await p.locator('.cj-chat').screenshot({ path: join(dir, 'desktop.png') })
  console.log('PASS Windows Obsidian startup, create, switch, refresh, dismiss, draft isolation')
})
await mkdir(journal(win, 'Personal', 'Questions'), { recursive: true })
await writeFile(journal(win, 'Personal', 'Questions', qid + '.json'), JSON.stringify(batch))
await sync(win, phone)
await run(phone, async (p) => {
  await onboard(p)
  assert.equal(await input(p).inputValue(), '')
  await p.getByText('What about the garden 1?', { exact: true }).waitFor()
  await p.addStyleTag({
    content:
      '.cj-chat.view-content{width:320px!important;height:350px!important;max-width:100%!important;}',
  })
  await input(p).focus()
  const fits = await p.locator('.cj-chat').evaluate((el) => {
    const outer = el.getBoundingClientRect(),
      button = el.querySelector('.mod-cta').getBoundingClientRect()
    return (
      outer.width <= 320 &&
      el.scrollWidth <= el.clientWidth + 1 &&
      button.bottom <= outer.bottom + 1 &&
      button.right <= outer.right + 1
    )
  })
  assert.ok(fits, '320 × 350 keyboard-sized layout')
  await p.locator('.cj-chat').screenshot({ path: join(dir, 'narrow.png') })
  await input(p).fill('Answer in progress')
  await click(p, 'Another question')
  await p.locator('.cj-select').selectOption('Work')
  await p.waitForFunction(() => document.querySelector('.cj-input')?.value === '')
  await p.locator('.cj-select').selectOption('Personal')
  await p.waitForFunction(() => document.querySelector('.cj-input')?.value === 'Answer in progress')
  await p.getByText('What about the garden 2?', { exact: true }).waitFor()
  await submit(p, 'Rose petals\n# Pink')
  await click(p, 'Journal settings')
  await p.locator('.cj-field').filter({ hasText: 'Device name' }).locator('input').fill('Pocket')
  await click(p, 'Save settings')
  await p.locator('.cj-user .cj-meta').filter({ hasText: 'Pocket' }).waitFor()
  console.log('PASS cached answer, narrow layout, device rename')
})
await run(win, async (p) => {
  await p.waitForFunction(() => document.querySelector('.cj-input')?.value === 'Personal draft')
  await submit(p, 'A quiet morning')
  assert.equal(await p.locator('.cj-user').count(), 1)
  assert.equal(await p.locator('.cj-message.cj-question').count(), 0)
  console.log('PASS restart, free writing while disconnected')
})
await run(phone, async (p) => {
  await p.locator('.cj-user').waitFor()
  assert.equal(await p.locator('.cj-user').count(), 1)
  await sync(win, phone)
  await verify(p)
  console.log('PASS external changes, ordered user messages and question')
})
await sync(phone, win)
await run(win, async (p) => {
  await verify(p)
  await p.locator('.cj-chat').screenshot({ path: join(dir, 'conversation.png') })
  await command(p, 'Export my thoughts')
  await p.waitForFunction(() =>
    document.querySelector(
      '.workspace-leaf.mod-active .markdown-source-view,.workspace-leaf.mod-active .markdown-reading-view',
    ),
  )
  const exports = join(win.vault, 'Journal Exports')
  const names = await readdir(exports)
  assert.equal(names.length, 1)
  assert.equal(await readFile(join(exports, names[0]), 'utf8'), 'Rose petals\n# Pink\n\nA quiet morning')
  console.log('PASS merged second vault, exact user-only export')
})
console.log('Windows smoke test passed.', dir)
