import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { loadConfig } from '../src/config.js'
import { createSessionStore, sessionsFileFor } from '../src/sessions.js'
import { Pairing } from '../src/pairing.js'
import { Bot } from '../src/bot.js'

let pass = 0
let fail = 0
function check(name, cond, extra = '') {
  if (cond) {
    pass++
    console.log(`ok   ${name}`)
  } else {
    fail++
    console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`)
  }
}

function workspace(language = 'id') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmdgw-state-'))
  fs.writeFileSync(
    path.join(dir, 'config.json'),
    JSON.stringify({ workdir: dir, dataDir: path.join(dir, 'data'), replyChunkSize: 600, language })
  )
  return loadConfig(path.join(dir, 'config.json'))
}

function botFor(config) {
  const { file, legacy } = sessionsFileFor(config.dataDir, config.workdir)
  const sessions = createSessionStore(file, { legacy })
  const pairing = new Pairing({ dir: config.dataDir })
  const bot = new Bot({ config, sessions, pairing, log: () => {} })
  bot.runner = { bin: 'cmd', run: async () => ({ ok: true, text: 'ok', sessionId: 's1' }) }
  return { bot, sessions, pairing }
}

const mkReply = () => {
  const out = []
  const r = async (c) => out.push(...(Array.isArray(c) ? c : [c]))
  r.typing = () => {}
  r.out = out
  return r
}

const say = (bot, text) =>
  bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', userName: 'Aku', text, reply: mkReply(), context: { self: true } })

// ---------- state bertahan antar instance Bot ----------
{
  const config = workspace()
  const first = botFor(config)
  await say(first.bot, '/model foo/bar')
  await say(first.bot, '/effort high')
  await say(first.bot, '/yolo on')
  await say(first.bot, '/trust on')
  await say(first.bot, '/config theme=dark')
  await say(first.bot, 'pesan satu')
  first.sessions.flush()

  // instance baru: state harus dibaca dari disk
  const second = botFor(config)
  const st = second.bot.state('wa:1')
  check('model bertahan setelah restart', st.model === 'foo/bar')
  check('effort bertahan setelah restart', st.effort === 'high')
  check('yolo bertahan setelah restart', st.yolo === true)
  check('trust bertahan setelah restart', st.trust === true)
  check('config per chat bertahan', st.config.theme === 'dark')
  check('sesi bertahan setelah restart', second.sessions.get('wa:1')?.sessionId === 's1')
}

// ---------- /stop tidak menghapus konteks ----------
{
  const config = workspace()
  const { bot, sessions } = botFor(config)
  await say(bot, 'pesan satu')
  check('sesi tersimpan setelah pesan', sessions.get('wa:1')?.sessionId === 's1')

  // Windows memakai taskkill, Linux/macOS memakai SIGTERM. Keduanya menelan
  // error proses hilang, jadi tidak perlu stub dan hasilnya sama di dua OS.
  check('/stop tanpa proses = false', bot.cancel('wa:1') === false)

  bot.running.set('wa:1', { pid: 424242 })
  const r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/stop', reply: r, context: { self: true } })
  check('/stop melaporkan pembatalan', r.out.join(' ').length > 0, r.out.join(' '))
  check('/stop tidak menghapus sesi', sessions.get('wa:1')?.sessionId === 's1')
}

// ---------- sesi terpisah per folder kerja ----------
{
  const a = workspace()
  const b = workspace()
  check('file sesi berbeda per workdir', sessionsFileFor(a.dataDir, a.workdir).file !== sessionsFileFor(b.dataDir, b.workdir).file)

  const first = botFor(a)
  await say(first.bot, 'pesan di A')
  first.sessions.flush()

  const second = botFor(b)
  check('workdir lain tidak memakai sesi A', !second.sessions.get('wa:1'))
}

// ---------- migrasi sessions.json lama ----------
{
  const config = workspace()
  const legacy = path.join(config.dataDir, 'sessions.json')
  fs.mkdirSync(config.dataDir, { recursive: true })
  fs.writeFileSync(legacy, JSON.stringify({ chats: { 'wa:1': { sessionId: 'lama', updatedAt: '2026-01-01T00:00:00.000Z' } } }))
  const { file } = sessionsFileFor(config.dataDir, config.workdir)
  const store = createSessionStore(file, { legacy })
  check('migrasi sesi lama terbaca', store.get('wa:1')?.sessionId === 'lama')
}

// ---------- i18n ----------
{
  const en = botFor(workspace('en')).bot
  const id = botFor(workspace('id')).bot
  const r1 = mkReply()
  await en.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/new', reply: r1, context: { self: true } })
  const r2 = mkReply()
  await id.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/new', reply: r2, context: { self: true } })
  check('balasan default bahasa Inggris', /New context/.test(r1.out.join(' ')), r1.out.join(' '))
  check('bahasa Indonesia tersedia', /Konteks baru/.test(r2.out.join(' ')), r2.out.join(' '))
}

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
