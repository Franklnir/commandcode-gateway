import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { loadConfig } from '../src/config.js'
import { createSessionStore, sessionsFileFor } from '../src/sessions.js'
import { Pairing } from '../src/pairing.js'
import { Bot } from '../src/bot.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmdgw-smoke-'))
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
  workdir: dir,
  dataDir: path.join(dir, 'data'),
  maxTurns: 3,
  timeoutMs: 180000,
}))

const config = loadConfig(path.join(dir, 'config.json'))
const { file, legacy } = sessionsFileFor(config.dataDir, config.workdir)
const sessions = createSessionStore(file, { legacy })
const pairing = new Pairing({ dir: config.dataDir })
const bot = new Bot({ config, sessions, pairing, log: (m) => console.log('[log]', m) })

const reply = async (c) => console.log(Array.isArray(c) ? c.join('\n') : c)
reply.typing = () => () => {}

// Self-chat: scan QR = autentikasi, tidak ada kode pairing.
const say = (text) =>
  bot.handle({
    provider: 'whatsapp',
    chatKey: 'wa:628111',
    userId: '628111',
    userName: 'Aku',
    text,
    reply,
    context: { self: true },
  })

console.log('--- pesan pertama (tanpa kode) ---')
await say('ingat angka 11. balas: siap')

console.log('--- pesan kedua (harus ingat konteks) ---')
await say('angka tadi berapa?')

console.log('--- /status ---')
await say('/status')

console.log('\nowner:', pairing.getOwner()?.userId, '| via:', pairing.getOwner()?.via)
console.log('sessions:', JSON.stringify(sessions.all(), null, 2))
