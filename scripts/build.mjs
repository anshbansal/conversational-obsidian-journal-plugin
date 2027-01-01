import { build } from 'esbuild'
import { zipSync, unzipSync } from 'fflate'
import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const id = 'conversational-journal'
const dir = 'dist/' + id
await mkdir(dir, { recursive: true })
const { metafile } = await build({
  entryPoints: ['src/main.ts'],
  outfile: dir + '/main.js',
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2021',
  minify: true,
  external: ['obsidian'],
  metafile: true,
})
assert.deepEqual(
  [...new Set(Object.values(metafile.outputs).flatMap((x) => x.imports.map((i) => i.path)))],
  ['obsidian'],
)
for (const file of ['manifest.json', 'styles.css']) await copyFile(file, dir + '/' + file)
const files = ['main.js', 'manifest.json', 'styles.css']
assert.deepEqual((await readdir(dir)).sort(), files)
const entries = {}
for (const name of files) entries[id + '/' + name] = new Uint8Array(await readFile(dir + '/' + name))
const zip = zipSync(entries, { level: 9, mtime: new Date(2020, 0, 1) })
assert.deepEqual(unzipSync(zip), entries)
await writeFile(dir + '.zip', zip)
console.log('Verified all 3 files and host-only imports:', dir + '.zip', zip.length, 'bytes')
