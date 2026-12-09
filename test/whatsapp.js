import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WhatsAppAdapter } from '../src/adapters/whatsapp.js'

let pass = 0
let fail = 0
function check(name, cond) {
  if (cond) {
    pass++
    console.log(`ok   ${name}`)
  } else {
    fail++
    console.log(`FAIL ${name}`)
  }
}

const SELF = '6289531832365'

function make(mode = 'self-chat', opts = {}) {
  const seen = []
  const bot = {
    handle: async (payload) => {
      seen.push(payload)
    },
  }
  const config = {
    whatsapp: {
      enabled: true,
      mode,
      authDir: path.join(os.tmpdir(), 'x'),
      mediaDir: opts.mediaDir ?? null,
      groups: opts.groups ?? false,
      mentionOnly: opts.mentionOnly ?? true,
    },
  }
  const a = new WhatsAppAdapter({ config, bot, log: () => {} })
  let sentCounter = 0
  a.sock = {
    sendMessage: async () => ({ key: { id: `out-${++sentCounter}` } }),
    sendPresenceUpdate: async () => {},
  }
  a.ownIds = new Set([SELF])
  a.B = opts.B || {}
  return { a, seen }
}

function msg({ jid, fromMe = false, id = 'm1', text = 'halo', participant }) {
  return {
    key: { remoteJid: jid, fromMe, id, participant },
    message: { conversation: text },
    pushName: 'Tester',
  }
}

// ---------- self-chat ----------
{
  const { a, seen } = make('self-chat')
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true }))
  check('self-chat: pesan ke diri sendiri diproses', seen.length === 1)
  check('self-chat: userId = nomor sendiri', seen[0]?.userId === SELF)
  check('self-chat: chatKey stabil', seen[0]?.chatKey === `wa:${SELF}`)
}

{
  const { a, seen } = make('self-chat')
  await a.onMessage(msg({ jid: '628111111111@s.whatsapp.net', fromMe: false }))
  check('self-chat: DM orang lain diabaikan', seen.length === 0)
}

{
  const { a, seen } = make('self-chat')
  await a.onMessage(msg({ jid: '123456789-987654@g.us', fromMe: false }))
  check('self-chat: grup diabaikan', seen.length === 0)
}

{
  const { a, seen } = make('self-chat')
  // LID format (WhatsApp baru) untuk nomor sendiri
  a.ownIds.add('98765432101234')
  await a.onMessage(msg({ jid: '98765432101234@lid', fromMe: true }))
  check('self-chat: format @lid dikenali', seen.length === 1)
}

{
  const { a, seen } = make('self-chat')
  // balasan bot harus diabaikan supaya tidak loop
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'in-1' }))
  const first = seen.length
  check('pesan masuk pertama diproses', first === 1)

  // bot membalas lewat objek reply dari adapter
  await seen[0].reply('jawaban bot')
  const sentId = [...a.sentIds][0]
  check('reply mencatat id pesan keluar', !!sentId)

  // WhatsApp mengirim balik pesan kita sendiri sebagai fromMe → harus diabaikan
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true, id: sentId }))
  check('self-chat: echo balasan bot diabaikan', seen.length === first)

  // pesan baru dari HP tetap diproses
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'in-2' }))
  check('self-chat: pesan baru tetap diproses', seen.length === first + 1)
}

{
  const { a, seen } = make('self-chat')
  await a.onMessage({
    key: { remoteJid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'm2' },
    message: { imageMessage: { caption: '' } },
  })
  check('pesan tanpa teks diabaikan', seen.length === 0)
}

// ---------- bot mode ----------
{
  const { a, seen } = make('bot')
  await a.onMessage(msg({ jid: '628111111111@s.whatsapp.net', fromMe: false }))
  check('bot: DM orang lain diproses', seen.length === 1)
  check('bot: userId = pengirim', seen[0]?.userId === '628111111111')
}

{
  const { a, seen } = make('bot')
  await a.onMessage(msg({ jid: '628111111111@s.whatsapp.net', fromMe: true }))
  check('bot: pesan fromMe diabaikan', seen.length === 0)
}

{
  const { a, seen } = make('bot')
  await a.onMessage(msg({ jid: '123456789-987654@g.us', fromMe: false }))
  check('bot: grup diabaikan', seen.length === 0)
}

{
  const { a, seen } = make('bot')
  await a.onMessage(msg({ jid: 'status@broadcast', fromMe: false }))
  check('status broadcast diabaikan', seen.length === 0)
}

// ---------- reply lewat adapter ----------
{
  const { a, seen } = make('self-chat')
  const sent = []
  a.sock.sendMessage = async (_jid, payload) => {
    sent.push(payload.text)
    return { key: { id: `o${sent.length}` } }
  }
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true }))
  await seen[0].reply(['bagian 1', 'bagian 2'])
  check('reply mengirim tiap bagian', sent.length === 2 && sent[0] === 'bagian 1')
  check('id pesan keluar dicatat untuk echo guard', a.sentIds.size === 2)
}

// ---------- id echo dibatasi ----------
{
  const { a } = make('self-chat')
  for (let i = 0; i < 600; i++) a.remember(`id-${i}`)
  check('echo id dibatasi 512', a.sentIds.size === 512)
  check('id terlama dibuang', !a.sentIds.has('id-0') && a.sentIds.has('id-599'))
}

// ---------- media masuk ----------
{
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-media-'))
  const downloaded = []
  const B = {
    downloadMediaMessage: async () => {
      downloaded.push(1)
      return Buffer.from('data-gambar')
    },
  }
  const { a, seen } = make('self-chat', { mediaDir, B })
  const img = {
    key: { remoteJid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'img-1' },
    message: { imageMessage: { caption: 'lihat ini', mimetype: 'image/png' } },
    pushName: 'Tester',
  }
  await a.onMessage(img)
  check('media: gambar memicu unduhan', downloaded.length === 1)
  check('media: prompt berisi caption', seen[0]?.text.includes('lihat ini'))
  const file = fs.readdirSync(mediaDir)
  check('media: file tersimpan', file.length === 1)
  check('media: ekstensi dari mimetype', file[0].endsWith('.png'), file[0])
  check('media: path dilampirkan ke prompt', seen[0]?.text.includes(mediaDir), seen[0]?.text)
}

{
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-media-'))
  const B = { downloadMediaMessage: async () => Buffer.from('doc') }
  const { a, seen } = make('self-chat', { mediaDir, B })
  await a.onMessage({
    key: { remoteJid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'doc-1' },
    message: { documentMessage: { fileName: '../../etc/passwd', mimetype: 'application/pdf' } },
  })
  const files = fs.readdirSync(mediaDir)
  check('media: nama file dibersihkan', files.length === 1 && !files[0].includes('..'), files.join(','))
  check('media: tidak menulis ke luar folder', !fs.existsSync('/etc/passwd-x'))
  check('media: dokumen tanpa caption tetap diproses', seen.length === 1)
}

{
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-media-'))
  const B = {
    downloadMediaMessage: async () => {
      throw new Error('media kedaluwarsa')
    },
  }
  const { a, seen } = make('self-chat', { mediaDir, B })
  const logs = []
  a.log = (m) => logs.push(m)
  await a.onMessage({
    key: { remoteJid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'img-err' },
    message: { imageMessage: { caption: 'gagal unduh' } },
  })
  check('media: error unduh tidak crash', seen.length === 1)
  check('media: caption tetap dipakai', seen[0]?.text.includes('gagal unduh'))
  check('media: error dicatat', logs.some((l) => l.includes('gagal unduh')))
}

{
  const { a, seen } = make('self-chat', { mediaDir: null })
  await a.onMessage({
    key: { remoteJid: `${SELF}@s.whatsapp.net`, fromMe: true, id: 'img-nomedia' },
    message: { imageMessage: { caption: 'tanpa mediaDir' } },
  })
  check('media: mediaDir null → caption saja', seen.length === 1 && seen[0].text === 'tanpa mediaDir')
}

// ---------- grup ----------
{
  const { a, seen } = make('bot', { groups: false })
  await a.onMessage(msg({ jid: '123456789-987654@g.us', fromMe: false, participant: '628111@s.whatsapp.net' }))
  check('grup: default nonaktif diabaikan', seen.length === 0)
}

{
  const { a, seen } = make('bot', { groups: true })
  await a.onMessage({
    key: { remoteJid: '123-456@g.us', fromMe: false, id: 'g1', participant: '628111@s.whatsapp.net' },
    message: { extendedTextMessage: { text: '@6289531832365 tolong cek repo' } },
    pushName: 'Anggota',
  })
  check('grup: mention diproses', seen.length === 1)
  check('grup: mention dibuang dari prompt', seen[0]?.text.trim() === 'tolong cek repo', seen[0]?.text)
  check('grup: chatKey memakai jid grup', seen[0]?.chatKey === 'wa:123-456@g.us')
  check('grup: userId = pengirim', seen[0]?.userId === '628111')
}

{
  const { a, seen } = make('bot', { groups: true, mentionOnly: true })
  await a.onMessage(msg({ jid: '123-456@g.us', fromMe: false, participant: '628111@s.whatsapp.net', text: 'halo semua' }))
  check('grup: tanpa mention diabaikan', seen.length === 0)
}

{
  const { a, seen } = make('bot', { groups: true, mentionOnly: true })
  await a.onMessage(msg({ jid: '123-456@g.us', fromMe: false, participant: '628111@s.whatsapp.net', text: '/status' }))
  check('grup: slash command tanpa mention diterima', seen.length === 1)
}

{
  const { a, seen } = make('bot', { groups: true, mentionOnly: false })
  await a.onMessage(msg({ jid: '123-456@g.us', fromMe: false, participant: '628111@s.whatsapp.net', text: 'tanpa mention' }))
  check('grup: mentionOnly=false menerima semua', seen.length === 1)
}

// ---------- progress: pesan status diedit, bukan spam ----------
{
  const { a, seen } = make('self-chat')
  const sent = []
  a.sock.sendMessage = async (_jid, payload) => {
    sent.push(payload)
    return { key: { id: `p${sent.length}` } }
  }
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true }))
  const progress = seen[0].reply.progress('⏳ mulai')
  await new Promise((r) => setTimeout(r, 20))
  progress.update('⏳ baca_file')
  await new Promise((r) => setTimeout(r, 1700))
  progress.update('⏳ tulis_file')
  await new Promise((r) => setTimeout(r, 1700))
  await progress.finish('✅ selesai')

  check('progress: satu pesan awal', sent[0]?.text === '⏳ mulai')
  check('progress: update memakai edit', sent.slice(1).every((p) => p.edit && p.edit.id === 'p1'), JSON.stringify(sent.slice(1)))
  check('progress: teks terakhir selesai', sent[sent.length - 1]?.text === '✅ selesai')
}

// ---------- media keluar ----------
{
  const { a, seen } = make('self-chat')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-out-'))
  const file = path.join(dir, 'foto.png')
  fs.writeFileSync(file, 'x')
  const sent = []
  a.sock.sendMessage = async (_jid, payload) => {
    sent.push(payload)
    return { key: { id: `m${sent.length}` } }
  }
  const { resolveWithin } = await import('../src/media.js')
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true }))
  await seen[0].reply.file(resolveWithin(dir, 'foto.png'), 'ini fotonya')

  check('media keluar: gambar terkirim', !!sent[0]?.image)
  check('media keluar: caption ikut', sent[0]?.caption === 'ini fotonya')
}

{
  const { a, seen } = make('self-chat')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-out-'))
  fs.writeFileSync(path.join(dir, 'data.pdf'), 'x')
  const sent = []
  a.sock.sendMessage = async (_jid, payload) => {
    sent.push(payload)
    return { key: { id: `d${sent.length}` } }
  }
  const { resolveWithin } = await import('../src/media.js')
  await a.onMessage(msg({ jid: `${SELF}@s.whatsapp.net`, fromMe: true }))
  await seen[0].reply.file(resolveWithin(dir, 'data.pdf'))

  check('media keluar: dokumen terkirim', !!sent[0]?.document)
  check('media keluar: nama file ikut', sent[0]?.fileName === 'data.pdf')
  check('media keluar: mimetype ikut', sent[0]?.mimetype === 'application/pdf')
}

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
