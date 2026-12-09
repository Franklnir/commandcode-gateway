import fs from 'node:fs'
import path from 'node:path'

const API = 'https://api.telegram.org/bot'

const MEDIA_METHOD = {
  image: 'sendPhoto',
  video: 'sendVideo',
  audio: 'sendAudio',
  document: 'sendDocument',
}

export class TelegramAdapter {
  constructor({ config, bot, log }) {
    this.config = config
    this.bot = bot
    this.log = log
    this.token = config.telegram.token
    this.offset = 0
    this.stopped = false
  }

  async call(method, payload) {
    const res = await fetch(`${API}${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
    })
    const data = await res.json().catch(() => ({}))
    if (!data.ok) throw new Error(`telegram ${method}: ${data.description || res.status}`)
    return data.result
  }

  async upload(method, fields, filePath, fileField) {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, String(value))
    const buffer = fs.readFileSync(filePath)
    form.append(fileField, new Blob([buffer]), path.basename(filePath))
    const res = await fetch(`${API}${this.token}/${method}`, { method: 'POST', body: form })
    const data = await res.json().catch(() => ({}))
    if (!data.ok) throw new Error(`telegram ${method}: ${data.description || res.status}`)
    return data.result
  }

  async start() {
    if (!this.token) throw new Error('telegram.token belum diisi di config.json')
    const me = await this.call('getMe')
    this.log(`Telegram: @${me.username}`)
    this.poll()
  }

  async poll() {
    while (!this.stopped) {
      try {
        const updates = await this.call('getUpdates', {
          offset: this.offset,
          timeout: 30,
          allowed_updates: ['message'],
        })
        for (const u of updates) {
          this.offset = u.update_id + 1
          this.onUpdate(u).catch((err) => this.log(`telegram handle error: ${err.message}`))
        }
      } catch (err) {
        if (this.stopped) break
        this.log(`telegram poll error: ${err.message}`)
        await sleep(3000)
      }
    }
  }

  async onUpdate(u) {
    const msg = u.message
    if (!msg || !msg.text || msg.from?.is_bot) return
    const chatId = String(msg.chat.id)
    const userId = msg.from.id
    const userName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ')

    const reply = async (content) => {
      const parts = Array.isArray(content) ? content : [content]
      for (const part of parts) {
        await this.call('sendMessage', {
          chat_id: chatId,
          text: part,
          disable_web_page_preview: true,
        })
      }
    }

    reply.typing = () => {
      let stopped = false
      const send = () => {
        if (stopped) return
        this.call('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {})
      }
      send()
      const t = setInterval(send, 4500)
      t.unref?.()
      return () => {
        stopped = true
        clearInterval(t)
      }
    }

    reply.progress = (initial) => {
      let messageId = null
      let last = initial || ''
      let closed = false

      const flush = async (text) => {
        if (closed) return
        last = text
        try {
          if (!messageId) {
            const sent = await this.call('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true })
            messageId = sent?.message_id
          } else {
            await this.call('editMessageText', { chat_id: chatId, message_id: messageId, text })
          }
        } catch (err) {
          this.log(`telegram progress gagal: ${err.message}`)
          closed = true
        }
      }

      return {
        update: (text) => {
          if (closed || text === last) return
          flush(text).catch(() => {})
        },
        finish: (text) => flush(text).catch(() => {}),
      }
    }

    reply.file = async (resolved, caption = '') => {
      const method = MEDIA_METHOD[resolved.kind] || 'sendDocument'
      const field = resolved.kind === 'image' ? 'photo' : resolved.kind === 'video' ? 'video' : resolved.kind === 'audio' ? 'audio' : 'document'
      const fields = { chat_id: chatId }
      if (caption) fields.caption = caption
      await this.upload(method, fields, resolved.path, field)
    }

    await this.bot.handle({ provider: 'telegram', chatKey: `tg:${chatId}`, userId, userName, text: msg.text, reply })
  }

  stop() {
    this.stopped = true
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
