import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { PassThrough } from 'node:stream'
import { loadConfig } from '../src/config.js'
import { createSessionStore } from '../src/sessions.js'
import { Pairing } from '../src/pairing.js'
import { Bot } from '../src/bot.js'
import { askPairCode, startPairRepl } from '../src/terminal.js'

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

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmdgw-p-'))
  fs.writeFileSync(
    path.join(dir, 'config.json'),
    JSON.stringify({ workdir: dir, dataDir: path.join(dir, 'data'), replyChunkSize: 600, language: 'id' })
  )
  const config = loadConfig(path.join(dir, 'config.json'))
  const sessions = createSessionStore(path.join(config.dataDir, 'sessions.json'))
  const pairing = new Pairing({ dir: config.dataDir })
  const bot = new Bot({ config, sessions, pairing, log: () => {} })
  const calls = []
  bot.runner = {
    run: async ({ sessionId }) => {
      calls.push({ sessionId })
      return { ok: true, text: 'jawaban', sessionId: sessionId || `s${calls.length}` }
    },
  }
  return { config, sessions, pairing, bot, calls }
}

const mkReply = () => {
  const out = []
  const r = async (c) => {
    out.push(...(Array.isArray(c) ? c : [c]))
  }
  r.typing = () => {}
  r.out = out
  return r
}

// Ambil kode dari balasan chat
function codeFrom(out) {
  return (out.join('\n').match(/Kode pairing kamu: ([A-Z0-9]{4,12})/) || [])[1] || null
}

// Buat input tiruan untuk readline. Ditulis bertahap seperti orang mengetik,
// karena readline hanya menunggu satu baris per prompt.
function fakeIO(lines, delay = 15) {
  const input = new PassThrough()
  const output = new PassThrough()
  let written = ''
  output.on('data', (d) => (written += d.toString()))
  let timer = null
  let done = false
  const feed = (i = 0) => {
    if (done || i >= lines.length) return
    if (input.writableEnded || input.destroyed) {
      done = true
      return
    }
    input.write(lines[i] + '\n')
    timer = setTimeout(() => feed(i + 1), delay)
  }
  timer = setTimeout(() => feed(0), delay)
  return { input, output, read: () => written, stop: () => clearTimeout(timer) }
}

// ---------- alur baru: kode dikirim ke chat, dimasukkan di terminal ----------
{
  const { pairing, bot } = fresh()
  check('belum ada owner', !pairing.hasOwner())

  const r = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, userName: 'Boss', text: '/pair', reply: r })
  const code = codeFrom(r.out)
  check('chat menerima kode pairing', !!code, r.out.join(' '))
  check('chat menjelaskan langkah terminal', r.out.join(' ').includes('terminal'))

  // salah dulu
  const io1 = fakeIO(['SALAH1'])
  const bad = await askPairCode({ pairing, log: () => {}, input: io1.input, output: io1.output, maxAttempts: 1 })
  check('kode salah gagal', !bad.ok)
  check('gagal tanpa mengangkat owner', !pairing.hasOwner())

  // kode benar di terminal
  const io2 = fakeIO([code])
  const good = await askPairCode({ pairing, log: () => {}, input: io2.input, output: io2.output, maxAttempts: 3 })
  check('kode benar berhasil', good.ok === true)
  check('owner terangkat', pairing.hasOwner() && pairing.isOwner('telegram', 1))
  check('hasil menandai owner', good.owner === true)
}

// ---------- status owner terlihat di chat ----------
{
  const { pairing, bot } = fresh()
  const r1 = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, userName: 'Boss', text: '/pair', reply: r1 })
  const io = fakeIO([codeFrom(r1.out)])
  await askPairCode({ pairing, log: () => {}, input: io.input, output: io.output })

  const r2 = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: '/status', reply: r2 })
  check('/status mengenali owner', /Akses\s*: owner/.test(r2.out.join(' ')))

  const r3 = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: '/pair', reply: r3 })
  check('/pair saat sudah owner ditolak', r3.out.join(' ').includes('sudah owner'))
}

// ---------- user lain minta akses ----------
{
  const { pairing, bot } = fresh()
  const r1 = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, userName: 'Boss', text: '/pair', reply: r1 })
  const io = fakeIO([codeFrom(r1.out)])
  await askPairCode({ pairing, log: () => {}, input: io.input, output: io.output })

  const acc = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:9', userId: 9, userName: 'Tamu', text: '/access', reply: acc })
  const guestCode = (acc.out.join(' ').match(/([A-Z0-9]{6})\n/) || [])[1]
  check('/access mengirim kode ke chat', !!guestCode)
  check('belum punya akses', !pairing.isApproved('telegram', 9))

  const blocked = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:9', userId: 9, text: 'halo', reply: blocked })
  check('tanpa akses ditolak', blocked.out.join(' ').includes('Akses belum diberikan'))

  // owner memberi akses dari terminal dengan kode tamu
  const io2 = fakeIO([guestCode])
  const res = await askPairCode({ pairing, log: () => {}, input: io2.input, output: io2.output })
  check('kode tamu diterima di terminal', res.ok === true)
  check('tamu tidak jadi owner', pairing.isOwner('telegram', 9) === false)
  check('tamu mendapat akses', pairing.isApproved('telegram', 9))

  const ok = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:9', userId: 9, text: 'halo', reply: ok })
  check('tamu bisa chat setelah approve', ok.out.join(' ').includes('jawaban'))

  const reuse = fakeIO([guestCode])
  const again = await askPairCode({ pairing, log: () => {}, input: reuse.input, output: reuse.output, maxAttempts: 1 })
  check('kode sekali pakai', !again.ok)
}

// ---------- input terminal: kosong, batal, format salah ----------
{
  const { pairing } = fresh()
  const e = fakeIO([''])
  check('input kosong → gagal', !(await askPairCode({ pairing, log: () => {}, input: e.input, output: e.output })).ok)

  const c = fakeIO(['batal'])
  const cancel = await askPairCode({ pairing, log: () => {}, input: c.input, output: c.output })
  check('batal → gagal', !cancel.ok && cancel.reason === 'dibatalkan')

  const f = fakeIO(['!!', '   ', 'QUIT'])
  f.input.end()
  const fmt = await askPairCode({ pairing, log: () => {}, input: f.input, output: f.output, maxAttempts: 3 })
  check('format salah tidak crash', !fmt.ok)

  const gone = new PassThrough()
  gone.end()
  const closed = await askPairCode({ pairing, log: () => {}, input: gone, output: new PassThrough(), maxAttempts: 1 })
  check('input ditutup tidak crash', !closed.ok)
}

// ---------- percobaan berulang dibatasi ----------
{
  const { pairing } = fresh()
  const io = fakeIO(['AAAAAA', 'BBBBBB', 'CCCCCC'])
  const res = await askPairCode({
    pairing,
    log: () => {},
    input: io.input,
    output: io.output,
    maxAttempts: 2,
  })
  io.input.end()
  check('berhenti setelah batas percobaan', !res.ok && res.reason === 'terlalu banyak percobaan')
}

// ---------- REPL: masukkan kode kapan saja ----------
{
  const { pairing, bot } = fresh()
  const r = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:7', userId: 7, userName: 'Boss', text: '/pair', reply: r })
  const code = codeFrom(r.out)

  const io = fakeIO([code])
  const rl = startPairRepl({ pairing, log: () => {}, input: io.input, output: io.output })
  await new Promise((res) => setTimeout(res, 80))
  rl.close()
  check('REPL mengangkat owner dari kode', pairing.isOwner('telegram', 7))
  check('REPL memberi konfirmasi', io.read().includes('Berhasil'))
}

// ---------- REPL: perintah users / pending ----------
{
  const { pairing } = fresh()
  const io = fakeIO(['help', 'pending', 'users', 'quit'])
  const rl = startPairRepl({ pairing, log: () => {}, input: io.input, output: io.output })
  await new Promise((res) => setTimeout(res, 80))
  if (!rl.closed) rl.close()
  const text = io.read()
  check('REPL help', text.includes('<kode>'))
  check('REPL pending kosong', text.includes('Tidak ada permintaan'))
  check('REPL users kosong', text.includes('Belum ada user'))
}

// ---------- sesi tetap jalan ----------
{
  const { pairing, bot, calls } = fresh()
  const r1 = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: '/pair', reply: r1 })
  const io = fakeIO([codeFrom(r1.out)])
  await askPairCode({ pairing, log: () => {}, input: io.input, output: io.output })

  const r = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: 'pesan 1', reply: r })
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: 'pesan 2', reply: r })
  check('pesan kedua resume sesi', calls[1].sessionId === 's1')

  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: '/new', reply: r })
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: 'pesan 3', reply: r })
  check('/new memutus konteks', calls[2].sessionId === undefined)
}

// ---------- keamanan file ----------
{
  const { config, pairing, bot } = fresh()
  const r = mkReply()
  await bot.handle({ provider: 'telegram', chatKey: 'tg:1', userId: 1, text: '/pair', reply: r })
  const file = path.join(config.dataDir, 'pairing.json')
  if (process.platform === 'win32') {
    // Windows tidak punya mode POSIX; yang penting file ada dan tidak plaintext.
    check('pairing.json dibuat', fs.existsSync(file))
  } else {
    const mode = fs.statSync(file).mode & 0o777
    check('pairing.json mode 0600', mode === 0o600, mode.toString(8))
  }
  const raw = fs.readFileSync(file, 'utf8')
  check('kode tidak tersimpan plaintext', !raw.includes(codeFrom(r.out)))
}

// ---------- self-chat: tanpa kode, langsung jalan ----------
{
  const { pairing, bot, calls } = fresh()
  check('self-chat: belum ada owner', !pairing.hasOwner())

  const r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', userName: 'Aku', text: 'halo', reply: r, context: { self: true } })
  check('self-chat: pesan pertama langsung dijawab', r.out.join(' ').includes('jawaban'))
  check('self-chat: owner otomatis dari scan QR', pairing.hasOwner() && pairing.isOwner('whatsapp', '628111'))
  check('self-chat: tidak meminta kode', !r.out.join(' ').includes('Kode pairing'))

  const r2 = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: 'lagi', reply: r2, context: { self: true } })
  check('self-chat: pesan kedua resume sesi', calls[1].sessionId === 's1')

  const r3 = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/status', reply: r3, context: { self: true } })
  check('self-chat: /status jalan', r3.out.join(' ').includes('self-chat'))

  const r4 = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/new', reply: r4, context: { self: true } })
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: 'baru', reply: r4, context: { self: true } })
  check('self-chat: /new memutus konteks', calls[2].sessionId === undefined)
}

// ---------- mode bot tetap butuh izin ----------
{
  const { pairing, bot } = fresh()
  const r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628999', userId: '628999', userName: 'Orang', text: 'halo', reply: r })
  check('mode bot: orang asing ditolak', r.out.join(' ').includes('Akses belum diberikan'))
  check('mode bot: tidak otomatis jadi owner', !pairing.hasOwner())
}

// ---------- fitur chat lengkap ----------
{
  const { pairing, bot, calls } = fresh()
  const say = (text) =>
    bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', userName: 'Aku', text, reply: mkReply(), context: { self: true } })

  const st = bot.state('wa:628111')
  check('state awal kosong', st.model === null && st.effort === null && st.plan === false)

  let r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/model foo/bar', reply: r, context: { self: true } })
  check('/model mengubah model chat', st.model === 'foo/bar' && r.out.join(' ').includes('foo/bar'))

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/model reset', reply: r, context: { self: true } })
  check('/model reset mengosongkan', st.model === null)

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/effort high', reply: r, context: { self: true } })
  check('/effort diterima', st.effort === 'high')

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/effort ngawur', reply: r, context: { self: true } })
  check('/effort tidak valid ditolak', st.effort === 'high' && r.out.join(' ').includes('tidak dikenal'))

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/plan', reply: r, context: { self: true } })
  check('/plan mengaktifkan', st.plan === true)

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/plan off', reply: r, context: { self: true } })
  check('/plan off mematikan', st.plan === false)

  // Status menampilkan model & mode
  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/status', reply: r, context: { self: true } })
  const statusText = r.out.join(' ')
  check('/status menampilkan model', /Model\s*:/.test(statusText))
  check('/status menampilkan effort', /Effort\s*:/.test(statusText))
  check('/status menampilkan kerja', /Kerja\s*:/.test(statusText))

  // /help memuat daftar perintah baru
  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/help', reply: r, context: { self: true } })
  const help = r.out.join(' ')
  check('/help memuat /model', help.includes('/model'))
  check('/help memuat /effort', help.includes('/effort'))
  check('/help memuat /cmd', help.includes('/cmd'))
  check('/help memuat /stop', help.includes('/stop'))
  check('/help memuat shell !', help.includes('!'))

  // state plan diteruskan ke runner
  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: '/plan', reply: r, context: { self: true } })
  const before = bot.runner.run
  let seen = null
  bot.runner.run = async (opts) => {
    seen = opts
    return { ok: true, text: 'ok', sessionId: 'zz' }
  }
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:628111', userId: '628111', text: 'rencanakan', reply: mkReply(), context: { self: true } })
  bot.runner.run = before
  check('plan diteruskan ke runner', seen?.plan === true)
}

// ---------- /stop tanpa proses ----------
{
  const { bot } = fresh()
  const r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/stop', reply: r, context: { self: true } })
  check('/stop tanpa proses aman', r.out.join(' ').includes('Tidak ada'))
}

// ---------- shell ! jalan di folder kerja ----------
{
  const { bot, config } = fresh()
  const r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '!echo halo-shell', reply: r, context: { self: true } })
  check('shell ! menghasilkan output', r.out.join(' ').includes('halo-shell'), r.out.join(' '))
}

// ---------- ! di folder kerja (bukan home) ----------
{
  const { bot, config } = fresh()
  const r = mkReply()
  const command = process.platform === 'win32' ? '!cd' : '!pwd'
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: command, reply: r, context: { self: true } })
  check('shell berjalan di workdir', r.out.join(' ').toLowerCase().includes(path.basename(config.workdir).toLowerCase()), r.out.join(' '))
}

// ---------- /models, /config, /trust ----------
{
  const { bot, sessions } = fresh()
  bot.runCli = async (args) => ({ ok: true, text: `cli:${args.join(' ')}` })

  let r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/models', reply: r, context: { self: true } })
  check('/models memakai --list-models', r.out.join(' ').includes('cli:--list-models'), r.out.join(' '))

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/config theme=dark compact-mode=fast', reply: r, context: { self: true } })
  const st = bot.state('wa:1')
  check('/config menyimpan per chat', st.config.theme === 'dark' && st.config['compact-mode'] === 'fast')

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/config reset', reply: r, context: { self: true } })
  check('/config reset mengosongkan', Object.keys(st.config).length === 0)

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/trust on', reply: r, context: { self: true } })
  check('/trust on', bot.state('wa:1').trust === true)

  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/trust off', reply: r, context: { self: true } })
  check('/trust off', bot.state('wa:1').trust === false)

  // yolo per chat benar-benar diteruskan ke runner
  r = mkReply()
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: '/yolo on', reply: r, context: { self: true } })
  let seen = null
  const before = bot.runner.run
  bot.runner.run = async (opts) => {
    seen = opts
    return { ok: true, text: 'ok', sessionId: 'z' }
  }
  await bot.handle({ provider: 'whatsapp', chatKey: 'wa:1', userId: '1', text: 'halo', reply: mkReply(), context: { self: true } })
  bot.runner.run = before
  check('/yolo on diteruskan ke runner', seen?.yolo === true)

  sessions.flush()
}

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
