import { Anthropic, DEFAULT_MODEL, generate, ProviderError } from '../src/provider'
import { entry, newJournal, uid } from '../src/core'

async function secret() {
  const input = process.stdin
  if (!input.isTTY) throw Error('Interactive terminal required')
  process.stdout.write(
    'One paid synthetic Claude request. Enter your workspace API key (hidden), or press Enter to cancel. ',
  )
  input.setRawMode(true)
  input.setEncoding('utf8')
  input.resume()
  try {
    return await new Promise<string>((resolve) => {
      let value = ''
      const receive = (chunk: string) => {
        for (const char of chunk) {
          if (char === '\r' || char === '\n' || char === '\x03') {
            input.off('data', receive)
            resolve(char === '\x03' ? '' : value.trim())
            return
          }
          if (char === '\b' || char === '\x7f') value = value.slice(0, -1)
          else if (char >= ' ') value += char
        }
      }
      input.on('data', receive)
    })
  } finally {
    input.setRawMode(false)
    input.pause()
    process.stdout.write('\n')
  }
}
async function main() {
  const key = await secret()
  if (!key) return
  if (!/^sk-ant-(?!sid|oat)\S+$/.test(key)) throw new ProviderError('Use a developer API key.')
  const provider = new Anthropic(key, process.env.CLAUDE_MODEL || DEFAULT_MODEL, async (opts) => {
    const res = await fetch(opts.url, {
      method: 'POST',
      headers: opts.headers,
      body: opts.body,
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
    })
    return { status: res.status, text: await res.text() }
  })
  const journal = newJournal('Personal')
  journal.instructions += ' Include a question about the specific plant when it is mentioned.'
  const history = entry(
    'Personal',
    uid(),
    'My balcony basil grew two bright green leaves this morning.',
  ).messages
  const batch = await generate(provider, journal, history)
  console.log(batch.questions.map((q) => q.text).join('\n'))
  if (!batch.questions.some((q) => /\bbasil\b/i.test(q.text)))
    throw new ProviderError('Valid batch, but expected a specific basil question. Review output.')
  console.log('PASS 20 distinct questions, including a personalized basil question.')
}
main().catch((e) => {
  console.error(
    e instanceof ProviderError ? e.message : 'Use an interactive terminal and check connectivity.',
  )
  process.exitCode = 1
})
