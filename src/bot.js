import { spawn } from 'node:child_process'
import { CmdRunner } from './runner.js'
import { handleCommand } from './commands.js'
import { runCmdCli } from './cli.js'
import { resolveWithin } from './media.js'
import { createCatalog } from './i18n.js'

export class Bot {
  constructor({ config, sessions, pairing, log }) {
    this.config = config
    this.sessions = sessions
    this.pairing = pairing
    this.log = log
    this.runner = new CmdRunner(config, log)
    this.queues = new Map()
    this.epochs = new Map()
    this.running = new Map()
    this.t = createCatalog(config.language)
  }

  state(chatKey) {
    return this.sessions.state(chatKey)
  }

  effectiveYolo(chatKey) {
    const value = this.state(chatKey).yolo
    return value == null ? this.config.yolo : value
  }

  runCli(args) {
    return runCmdCli(this.runner.bin, args, { cwd: this.config.workdir })
  }

  clearSession(chatKey) {
    this.epochs.set(chatKey, (this.epochs.get(chatKey) || 0) + 1)
    this.sessions.clear(chatKey)
  }

  // Batalkan proses cmd yang berjalan di chat ini. Konteks sesi tetap ada;
  // hanya /new yang menghapusnya.
  cancel(chatKey) {
    const child = this.running.get(chatKey)
    if (!child) return false
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
      } else {
        process.kill(-child.pid, 'SIGTERM')
      }
    } catch {}
    this.epochs.set(chatKey, (this.epochs.get(chatKey) || 0) + 1)
    return true
  }

  // Terbitkan kode owner: tampil di chat, dimasukkan di terminal.
  issueOwnerCode(provider, userId, userName) {
    const res = this.pairing.requestCode(provider, userId, userName, { bootstrap: true })
    if (!res.ok) return res
    this.log(`kode owner dikirim ke ${provider}:${userId} (${userName})`)
    return res
  }

  async handle({ provider, chatKey, userId, userName, text, reply, context = {} }) {
    const t = this.t
    const trimmed = (text || '').trim()
    if (!trimmed) return

    // Mode self-chat: yang bisa mengirim hanya nomor yang barusan scan QR.
    // Scan QR = autentikasi, jadi pemilik chat langsung jadi owner tanpa kode.
    if (context.self && !this.pairing.hasOwner()) {
      this.pairing.claimOwnerByTrust(provider, userId, userName)
      this.log(`owner otomatis: ${provider}:${userId} (${userName}) — hasil scan QR`)
    }

    const lower = trimmed.toLowerCase()
    const arg = trimmed.split(/\s+/).slice(1).join(' ').trim()
    const selfChat = !!context.self
    const isOwner = selfChat || this.pairing.isOwner(provider, userId)
    const authorized = selfChat || this.pairing.isApproved(provider, userId)

    // Pairing & izin hanya relevan untuk mode bot (nomor terpisah).
    if (!selfChat) {
      if (lower.startsWith('/pair')) return this.handlePair({ provider, userId, userName, arg, reply })
      if (lower === '/access' || lower === '/request') {
        return this.handleAccess({ provider, userId, userName, reply })
      }
      if (!authorized) {
        const hint = this.pairing.hasOwner() ? t('access.hint') : `${t('access.hint')}\n${t('access.pairHint')}`
        await reply(`${t('access.denied')}\n\n${hint}`)
        return
      }
      if (isOwner && lower.startsWith('/approve')) return this.handleApprove({ provider, arg, reply })
      if (isOwner && lower === '/pending') return this.handlePending({ provider, reply })
      if (isOwner && lower.startsWith('/revoke')) return this.handleRevoke({ provider, arg, reply })
      if (isOwner && lower === '/users') return this.handleUsers({ provider, reply })
    }

    const handled = await handleCommand({
      text: trimmed,
      bot: this,
      pairing: this.pairing,
      config: this.config,
      sessions: this.sessions,
      chatKey,
      reply,
      isOwner,
      selfChat,
    })
    if (handled) return

    // `!perintah` → jalankan shell di folder kerja.
    if (trimmed.startsWith('!')) {
      if (!this.effectiveYolo(chatKey) && !isOwner) {
        await reply(t('shell.ownerOnly'))
        return
      }
      return this.runShell({ chatKey, command: trimmed.slice(1).trim(), reply })
    }

    return this.runPrompt({ chatKey, text: trimmed, reply })
  }

  async handlePair({ provider, userId, userName, arg, reply }) {
    const t = this.t
    if (this.pairing.hasOwner()) {
      if (this.pairing.isOwner(provider, userId)) await reply(t('pair.alreadyOwner'))
      else await reply(t('pair.ownerExists'))
      return
    }
    if (arg) {
      await reply(t('pair.sendToTerminal'))
      return
    }
    const issued = this.issueOwnerCode(provider, userId, userName)
    if (!issued.ok) {
      await reply(issued.reason)
      return
    }
    await reply(t('pair.code', { code: issued.code }))
  }

  async handleAccess({ provider, userId, userName, reply }) {
    const t = this.t
    const res = this.pairing.requestCode(provider, userId, userName)
    if (!res.ok) {
      await reply(res.reason)
      return
    }
    this.log(`permintaan akses: ${provider}:${userId} (${userName})`)
    await reply(t('access.code', { code: res.code }))
  }

  async handleApprove({ provider, arg, reply }) {
    const t = this.t
    if (!arg) {
      await reply(t('approve.format'))
      return
    }
    const res = this.pairing.approveCode(provider, arg)
    if (res.ok) {
      this.log(`disetujui: ${res.platform}:${res.userId}`)
      await reply(t('approve.ok', { name: res.userName || res.userId, platform: res.platform }))
    } else {
      await reply(t('failed', { reason: res.reason }))
    }
  }

  async handlePending({ provider, reply }) {
    const t = this.t
    const list = this.pairing.listPending(provider)
    if (list.length === 0) {
      await reply(t('pending.empty'))
      return
    }
    const items = list.map((p) => `• ${p.userName || p.userId} (${p.userId}) — ${p.expiresInMin} min`).join('\n')
    await reply(t('pending.list', { items }))
  }

  async handleRevoke({ provider, arg, reply }) {
    const t = this.t
    if (!arg) {
      await reply(t('revoke.format'))
      return
    }
    const ok = this.pairing.revokeUser(provider, arg)
    await reply(ok ? t('revoke.ok', { id: arg }) : t('revoke.notFound', { id: arg }))
  }

  async handleUsers({ provider, reply }) {
    const t = this.t
    const list = this.pairing.listApproved().filter((u) => u.platform === provider)
    if (list.length === 0) {
      await reply(t('users.empty'))
      return
    }
    await reply(t('users.list', { items: list.map((u) => `• ${u.userName || u.userId} (${u.userId})`).join('\n') }))
  }

  runPrompt({ chatKey, text, reply, forcePlan = false }) {
    const t = this.t
    return this.enqueue(chatKey, async () => {
      const epoch = this.epochs.get(chatKey) || 0
      const session = this.sessions.get(chatKey)
      const st = this.state(chatKey)
      const startedAt = Date.now()

      const stopTyping = await reply.typing?.()
      const progress = reply.progress?.(t('progress.working', { prompt: text.slice(0, 120) }))

      const res = await this.runner.run({
        prompt: text,
        sessionId: session?.sessionId,
        model: st.model || undefined,
        effort: st.effort || undefined,
        plan: forcePlan || st.plan,
        yolo: this.effectiveYolo(chatKey),
        trust: st.trust,
        config: st.config,
        onStart: (child) => this.running.set(chatKey, child),
        onEvent: (ev) => {
          if (ev.type === 'tool_running') {
            const description = ev.description ? `: ${ev.description}` : ''
            progress?.update?.(t('progress.tool', { tool: ev.toolName, description }))
            this.log(`[${chatKey}] tool: ${ev.toolName} ${ev.description || ''}`)
          }
        },
      })
      this.running.delete(chatKey)

      try {
        stopTyping?.()
      } catch {}

      if (res.sessionId && (this.epochs.get(chatKey) || 0) === epoch) {
        this.sessions.set(chatKey, res.sessionId)
      }

      const secs = ((Date.now() - startedAt) / 1000).toFixed(1)

      if (!res.ok) {
        progress?.finish?.(t('progress.failed'))
        this.log(`[${chatKey}] ERROR ${res.error}`)
        await reply(t('error', { error: res.error }))
        return
      }

      progress?.finish?.(t('progress.done', { secs }))
      const body = (res.text || '').trim() || t('answer.empty')
      await reply(chunkify(body, this.config.replyChunkSize, `\n\n— ${secs}s`))
    })
  }

  // `!perintah` → shell di folder kerja, output dipotong.
  runShell({ chatKey, command, reply }) {
    const t = this.t
    return this.enqueue(chatKey, async () => {
      const startedAt = Date.now()
      const stopTyping = await reply.typing?.()

      const result = await new Promise((resolve) => {
        let out = ''
        let err = ''
        const child = spawn(command, {
          cwd: this.config.workdir,
          shell: true,
          env: { ...process.env, NO_COLOR: '1' },
          windowsHide: true,
        })
        this.running.set(chatKey, child)

        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL')
          } catch {}
        }, this.config.timeoutMs)

        child.stdout.on('data', (d) => {
          out += d
          if (out.length > 100000) out = out.slice(-50000)
        })
        child.stderr.on('data', (d) => {
          err += d
          if (err.length > 50000) err = err.slice(-25000)
        })
        child.on('error', (e) => resolve({ code: -1, out, err: e.message }))
        child.on('close', (code) => {
          clearTimeout(timer)
          resolve({ code, out, err })
        })
      })

      this.running.delete(chatKey)
      try {
        stopTyping?.()
      } catch {}

      const secs = ((Date.now() - startedAt) / 1000).toFixed(1)
      const body = [result.out.trim(), result.err.trim()].filter(Boolean).join('\n') || t('shell.noOutput')
      const head = result.code === 0 ? '' : t('shell.exit', { code: result.code })
      await reply(chunkify(`${head}${body}`, this.config.replyChunkSize, `\n\n— ${secs}s`))
    })
  }

  // Kirim file dari folder kerja ke chat.
  async sendFile({ chatKey, reply, input, caption = '', isOwner }) {
    const t = this.t
    if (!isOwner) return reply(t('send.ownerOnly'))
    if (!reply.file) return reply(t('send.unsupported', { path: input }))
    let resolved
    try {
      resolved = resolveWithin(this.config.workdir, input)
    } catch (err) {
      return reply(err.code === 'OUTSIDE_WORKDIR' ? t('send.outside', { path: input }) : t('send.missing', { path: input }))
    }
    try {
      await reply.file(resolved, caption)
      this.log(`[${chatKey}] kirim file: ${resolved.path}`)
    } catch (err) {
      this.log(`[${chatKey}] gagal kirim file: ${err.message}`)
      return reply(t('error', { error: err.message }))
    }
  }

  enqueue(chatKey, job) {
    const prev = this.queues.get(chatKey) || Promise.resolve()
    const next = prev.then(job).catch((err) => {
      this.log(`[${chatKey}] job error: ${err.stack || err.message}`)
    })
    this.queues.set(chatKey, next)
    next.finally(() => {
      if (this.queues.get(chatKey) === next) this.queues.delete(chatKey)
    })
    return next
  }
}

function chunkify(text, size, footer = '') {
  const limit = Math.max(500, size || 3500)
  if (text.length <= limit) return text + footer
  const parts = []
  let rest = text
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit)
    if (cut < limit * 0.5) cut = rest.lastIndexOf(' ', limit)
    if (cut < limit * 0.5) cut = limit
    parts.push(rest.slice(0, cut))
    rest = rest.slice(cut).replace(/^\n/, '')
  }
  parts.push(rest)
  if (footer) parts[parts.length - 1] += footer
  return parts
}
