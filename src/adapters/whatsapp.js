import fs from 'node:fs'
import path from 'node:path'
import QRCode from 'qrcode-terminal'

const MAX_ECHO_IDS = 512
const PROGRESS_MIN_MS = 1500

export class WhatsAppAdapter {
  constructor({ config, bot, log }) {
    this.config = config
    this.bot = bot
    this.log = log
    this.sock = null
    this.stopped = false
    this.reconnectDelay = 2000
    this.mode = config.whatsapp.mode || 'self-chat'
    this.groups = !!config.whatsapp.groups
    this.mentionOnly = config.whatsapp.mentionOnly !== false
    this.sentIds = new Set()
    this.ownIds = new Set()
    // Media disimpan di folder kerja agent agar bisa langsung dibaca cmd.
    this.mediaDir = config.whatsapp.mediaDir ? path.resolve(config.whatsapp.mediaDir) : null
  }

  remember(id) {
    if (!id) return
    this.sentIds.add(id)
    while (this.sentIds.size > MAX_ECHO_IDS) {
      this.sentIds.delete(this.sentIds.values().next().value)
    }
  }

  async start() {
    fs.mkdirSync(this.config.whatsapp.authDir, { recursive: true })
    this.B = await import('@whiskeysockets/baileys')
    // Simpan sinyal "siap" pertama: tersambung, atau QR sudah tampil.
    this.ready = new Promise((resolve) => {
      this.markReady = resolve
    })
    await this.connect()
    // Jangan menahan startup selamanya kalau jaringan bermasalah.
    return Promise.race([
      this.ready,
      new Promise((resolve) => setTimeout(resolve, 30000).unref?.()),
    ])
  }

  async connect() {
    const { makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion } = this.B
    const { state, saveCreds } = await useMultiFileAuthState(this.config.whatsapp.authDir)
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }))

    const sock = makeWASocket({
      version,
      auth: state,
      printQRInTerminal: false,
      browser: Browsers.ubuntu('Command Code Gateway'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      logger: makeSilentLogger(),
    })
    this.sock = sock

    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', (u) => {
      const { connection, lastDisconnect, qr } = u
      if (qr) {
        this.log('WhatsApp: scan QR di bawah')
        QRCode.generate(qr, { small: true }, (code) => process.stdout.write('\n' + code + '\n'))
        this.markReady?.()
        this.markReady = null
      }
      if (connection === 'open') {
        this.reconnectDelay = 2000
        const id = withoutDevice(sock.user?.id)
        this.ownIds.clear()
        if (id) this.ownIds.add(id)
        if (sock.user?.lid) this.ownIds.add(withoutDevice(sock.user.lid))
        this.log(`WhatsApp: tersambung sebagai ${id || 'unknown'} (mode ${this.mode})`)
        if (this.mode === 'self-chat') {
          this.log('Buka chat "Pesan ke diri sendiri" (Message yourself) lalu kirim pesan.')
        }
        this.markReady?.()
        this.markReady = null
      }
      if (connection === 'close') {
        const status = lastDisconnect?.error?.output?.statusCode
        if (this.stopped) return
        if (status === DisconnectReason.loggedOut) {
          this.log('WhatsApp: sesi logout. Hapus data/wa-auth lalu jalankan lagi untuk scan QR baru.')
          return
        }
        // 515 = WhatsApp minta restart setelah pairing. Normal.
        this.log(`WhatsApp: koneksi terputus (${status}), reconnect dalam ${this.reconnectDelay}ms`)
        setTimeout(() => this.connect().catch((e) => this.log(`wa reconnect error: ${e.message}`)), this.reconnectDelay)
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60000)
      }
    })

    // 'append' juga perlu: pesan self-chat dari HP sering tiba sebagai append.
    sock.ev.on('messages.upsert', (ev) => {
      if (ev.type !== 'notify' && ev.type !== 'append') return
      for (const msg of ev.messages) {
        this.onMessage(msg).catch((err) => this.log(`wa handle error: ${err.message}`))
      }
    })
  }

  ownId() {
    return this.ownIds.values().next().value || null
  }

  mentioned(msg) {
    const m = msg.message || {}
    const ctx =
      m.extendedTextMessage?.contextInfo ||
      m.imageMessage?.contextInfo ||
      m.videoMessage?.contextInfo ||
      m.documentMessage?.contextInfo ||
      null
    const me = this.ownId()
    if (!me) return false
    const mentioned = ctx?.mentionedJid || []
    if (mentioned.some((jid) => withoutDevice(jid) === me || String(jid).startsWith(me))) return true
    // Sebagian klien hanya menyisipkan "@nomor" di teks tanpa mentionedJid.
    const text = m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || ''
    return String(text).includes(`@${me}`)
  }

  async onMessage(msg) {
    if (!msg.message) return
    const jid = msg.key.remoteJid
    if (!jid || jid === 'status@broadcast' || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return

    const chatNumber = withoutDevice(jid)
    const fromMe = !!msg.key.fromMe
    const isGroup = jid.endsWith('@g.us')

    if (this.mode === 'self-chat') {
      if (!this.ownIds.has(chatNumber)) return
      if (fromMe && this.sentIds.has(msg.key.id)) return
    } else {
      if (fromMe) return
      if (isGroup) {
        if (!this.groups) return
        if (this.mentionOnly && !this.mentioned(msg) && !isCommand(msg)) return
      }
    }

    const { text, media } = await this.extract(msg)
    if (!text.trim() && !media) return

    const sender = isGroup
      ? withoutDevice(msg.key.participant || '')
      : fromMe
        ? chatNumber
        : withoutDevice(msg.key.participant || jid)
    const userId = sender || chatNumber
    const userName = msg.pushName || (fromMe ? 'owner' : userId)
    const chatKey = `wa:${isGroup ? jid : chatNumber}`

    let prompt = isGroup ? stripMentions(text, this.ownIds) : text.trim()
    if (media) {
      const note = `[Lampiran diterima: ${media.type} → ${media.path}]`
      prompt = prompt ? `${note}\n\n${prompt}` : note
    }

    const reply = this.makeReply(jid)
    await this.bot.handle({
      provider: 'whatsapp',
      chatKey,
      userId,
      userName,
      text: prompt,
      reply,
      context: { isGroup, jid, self: fromMe && !isGroup, group: isGroup },
    })
  }

  makeReply(jid) {
    const sock = this.sock
    const reply = async (content) => {
      const parts = Array.isArray(content) ? content : [content]
      for (const part of parts) {
        const sent = await sock.sendMessage(jid, { text: part })
        this.remember(sent?.key?.id)
      }
    }

    reply.typing = () => {
      let stopped = false
      const send = () => {
        if (stopped) return
        sock.sendPresenceUpdate('composing', jid).catch(() => {})
      }
      send()
      const t = setInterval(send, 6000)
      t.unref?.()
      return () => {
        stopped = true
        clearInterval(t)
        sock.sendPresenceUpdate('paused', jid).catch(() => {})
      }
    }

    // Satu pesan status yang diedit selama agent bekerja, bukan spam.
    reply.progress = (initial) => {
      let key = null
      let last = initial || ''
      let lastSent = 0
      let pending = null
      let closed = false
      let first = null

      const flush = async (text) => {
        if (closed) return
        last = text
        lastSent = Date.now()
        try {
          if (!key) {
            const sent = await sock.sendMessage(jid, { text })
            key = sent?.key
            this.remember(key?.id)
          } else {
            await sock.sendMessage(jid, { text, edit: key })
          }
        } catch (err) {
          // Baileys tanpa dukungan edit → biarkan pesan status terakhir.
          this.log(`progress edit gagal: ${err.message}`)
          closed = true
        }
      }

      // Pesan status pertama langsung tampil, tanpa menunggu tool pertama.
      first = flush(last).catch(() => {})

      const schedule = (text) => {
        if (closed || text === last || pending) return
        const wait = Math.max(0, PROGRESS_MIN_MS - (Date.now() - lastSent))
        pending = setTimeout(() => {
          pending = null
          flush(text).catch(() => {})
        }, wait)
        pending.unref?.()
      }

      return {
        update: (text) => schedule(text),
        finish: (text) => {
          if (closed) return Promise.resolve()
          if (pending) {
            clearTimeout(pending)
            pending = null
          }
          return first.finally(() => flush(text))
        },
      }
    }

    reply.file = async (resolved, caption = '') => {
      const buffer = fs.readFileSync(resolved.path)
      const message = {}
      if (resolved.kind === 'image') message.image = buffer
      else if (resolved.kind === 'video') message.video = buffer
      else if (resolved.kind === 'audio') message.audio = buffer
      else {
        message.document = buffer
        message.fileName = resolved.name
        message.mimetype = resolved.mime
      }
      if (caption) message.caption = caption
      const sent = await sock.sendMessage(jid, message)
      this.remember(sent?.key?.id)
    }

    return reply
  }

  async extract(msg) {
    const m = msg.message
    const media = null

    if (m.conversation) return { text: m.conversation, media }
    if (m.extendedTextMessage?.text) return { text: m.extendedTextMessage.text, media }

    const parts = [
      ['imageMessage', 'gambar', '.jpg'],
      ['videoMessage', 'video', '.mp4'],
      ['documentMessage', 'dokumen', ''],
      ['audioMessage', 'audio', '.ogg'],
    ]

    for (const [field, label, fallbackExt] of parts) {
      const node = m[field]
      if (!node) continue

      let caption = node.caption || ''
      if (!this.mediaDir) return { text: caption, media: null }

      try {
        const { downloadMediaMessage } = this.B
        const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: makeSilentLogger() })
        const mime = node.mimetype || ''
        const ext = extFromMime(mime) || fallbackExt
        const name = node.fileName ? sanitizeName(node.fileName) : `${label}_${Date.now()}${ext}`
        fs.mkdirSync(this.mediaDir, { recursive: true })
        const file = path.join(this.mediaDir, name)
        fs.writeFileSync(file, buf)
        return { text: caption, media: { type: label, path: file } }
      } catch (err) {
        this.log(`WhatsApp: gagal unduh ${label}: ${err.message}`)
        return { text: caption, media: null }
      }
    }

    return { text: '', media }
  }

  stop() {
    this.stopped = true
    try {
      this.sock?.end(undefined)
    } catch {}
  }
}

function withoutDevice(jid) {
  return String(jid || '')
    .replace(/:.*@/, '@')
    .replace(/@.*/, '')
    .replace(/^\+/, '')
}

function isCommand(msg) {
  const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text || ''
  return /^[/!]/.test(text.trim())
}

function stripMentions(text, ownIds) {
  let out = String(text || '')
  for (const id of ownIds) out = out.replaceAll(`@${id}`, ' ')
  return out.replace(/@\d{5,}/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

function extFromMime(mime) {
  const map = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'audio/ogg': '.ogg',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'application/pdf': '.pdf',
  }
  return map[String(mime).split(';')[0].trim()] || ''
}

function sanitizeName(name) {
  return path.basename(String(name)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
}

function makeSilentLogger() {
  const noop = () => {}
  const child = () => makeSilentLogger()
  return { level: 'silent', trace: noop, debug: noop, info: noop, warn: noop, error: noop, fatal: noop, child }
}
