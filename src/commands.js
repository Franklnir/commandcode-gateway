const EFFORTS = ['low', 'medium', 'high', 'max']

function badge(value, fallback) {
  return value || fallback || null
}

export function helpText({ isOwner, selfChat, t }) {
  const lines = [
    'Command Code in chat',
    '',
    'Plain message  → run the agent (context continues per chat)',
    '!<command>     → run a shell command in the workdir',
    '',
    'SESSION',
    '/new              start a fresh conversation',
    '/status           session info + active model',
    '/context          chats with saved sessions',
    '/stop             cancel this chat queue',
    '',
    'MODEL & MODE',
    '/model            show active model',
    '/model <id>       switch model for this chat',
    '/model reset      back to config default',
    '/models           list models from cmd',
    '/effort <lvl>     low | medium | high | max',
    '/plan             plan mode (read-only) for the next message',
    '/plan <task>      plan this task now',
    '/plan off         disable plan mode',
    '/yolo on|off      allow file writes & shell',
    '/trust on|off     trust this project (--trust)',
    '',
    'CMD',
    '/cmd <args>       run any cmd CLI (example: /cmd status)',
    '/config           show cmd config',
    '/config k=v       per-chat setting (repeatable)',
    '/config reset     clear per-chat settings',
    '/mcp              MCP servers',
    '/skills           skills',
    '/mods             mods',
    '/taste            taste info',
    '/whoami           account',
    '/usage            version & system info',
    '',
    'FILES',
    '/send <path> [caption]   send a file from the workdir',
  ]

  if (!selfChat) {
    lines.push('', 'ACCESS')
    lines.push('/access           request access from the owner')
    if (isOwner) {
      lines.push('/approve <code>   approve a user')
      lines.push('/pending          pending requests')
      lines.push('/revoke <id>      revoke access')
      lines.push('/users            approved users')
    }
  }
  return lines.join('\n')
}

// Tangani perintah chat. Mengembalikan true kalau sudah ditangani.
export async function handleCommand({
  text,
  bot,
  pairing,
  config,
  sessions,
  chatKey,
  reply,
  isOwner,
  selfChat,
}) {
  const t = bot.t
  const raw = text.trim()
  const [name, ...rest] = raw.split(/\s+/)
  const cmd = name.toLowerCase()
  const arg = rest.join(' ').trim()
  const st = bot.state(chatKey)
  const runCli = (args) => bot.runCli(args)

  switch (cmd) {
    case '/help':
    case '/start':
      await reply(helpText({ isOwner, selfChat, t }))
      return true

    case '/new':
    case '/reset':
      bot.clearSession(chatKey)
      await reply(t('new.done'))
      return true

    case '/status': {
      const s = sessions.get(chatKey)
      const yolo = bot.effectiveYolo(chatKey)
      const access = selfChat ? t('status.access.ownerSelf') : isOwner ? t('status.access.owner') : t('status.access.user')
      const lines = [
        `${t('status.access')}: ${access}`,
        t('status.model', { value: badge(st.model, config.model) || t('status.badge') }),
        t('status.effort', { value: badge(st.effort, config.effort) || t('status.badge') }),
        t('status.plan', { value: st.plan ? t('status.on') : t('status.off') }),
        t('status.yolo', { value: yolo ? t('status.yoloOn') : t('status.yoloOff') }),
        t('status.work', { value: config.workdir }),
        t('status.session', { value: s?.sessionId || t('status.none') }),
      ]
      if (st.trust) lines.push('Trust   : active')
      if (s?.updatedAt) lines.push(t('status.update', { value: s.updatedAt }))
      await reply(lines.join('\n'))
      return true
    }

    case '/context': {
      const all = sessions.all()
      const entries = Object.entries(all).filter(([, v]) => v.sessionId)
      if (entries.length === 0) {
        await reply(t('context.empty'))
        return true
      }
      const items = entries.map(([key, v]) => `• ${key}\n  ${v.sessionId}`).join('\n')
      await reply(t('context.list', { count: entries.length, items }))
      return true
    }

    case '/stop': {
      const n = bot.cancel(chatKey)
      await reply(n ? t('stop.cancelled') : t('stop.none'))
      return true
    }

    case '/model': {
      if (!arg) {
        await reply(t('model.hint', { current: t('model.current', { model: badge(st.model, config.model) || t('status.badge') }) }))
        return true
      }
      if (arg.toLowerCase() === 'reset') {
        st.model = null
        sessions.touch(chatKey)
        await reply(t('model.reset', { model: badge(config.model) || t('status.badge') }))
        return true
      }
      st.model = arg
      sessions.touch(chatKey)
      await reply(t('model.set', { model: arg }))
      return true
    }

    case '/models': {
      const res = await runCli(['--list-models'])
      if (!res.ok) {
        await reply(t('model.listFailed', { error: res.error }))
        return true
      }
      await reply(t('model.list', { list: res.text || t('status.none') }))
      return true
    }

    case '/effort': {
      if (!arg) {
        await reply(t('effort.current', { effort: badge(st.effort, config.effort) || t('status.badge'), levels: EFFORTS.join(', ') }))
        return true
      }
      const level = arg.toLowerCase()
      if (!EFFORTS.includes(level)) {
        await reply(t('effort.unknown', { arg, levels: EFFORTS.join(', ') }))
        return true
      }
      st.effort = level
      sessions.touch(chatKey)
      await reply(t('effort.set', { level }))
      return true
    }

    case '/plan': {
      const v = arg.toLowerCase()
      if (v === 'off' || v === '0') {
        st.plan = false
        sessions.touch(chatKey)
        await reply(t('plan.off'))
        return true
      }
      if (arg) {
        await reply(t('plan.on'))
        return bot.runPrompt({ chatKey, text: arg, reply, forcePlan: true })
      }
      st.plan = true
      sessions.touch(chatKey)
      await reply(t('plan.on'))
      return true
    }

    case '/yolo': {
      const v = arg.toLowerCase()
      if (v !== 'on' && v !== 'off') {
        await reply(t('yolo.state', { state: bot.effectiveYolo(chatKey) ? t('status.yoloOn') : t('status.yoloOff') }))
        return true
      }
      if (v === 'on' && !isOwner) {
        await reply(t('yolo.ownerOnly'))
        return true
      }
      st.yolo = v === 'on'
      sessions.touch(chatKey)
      await reply(st.yolo ? t('yolo.enabled') : t('yolo.disabled'))
      return true
    }

    case '/trust': {
      const v = arg.toLowerCase()
      if (v !== 'on' && v !== 'off') {
        await reply(t('trust.state', { state: st.trust ? t('status.on') : t('status.off') }))
        return true
      }
      st.trust = v === 'on'
      sessions.touch(chatKey)
      await reply(st.trust ? t('trust.on') : t('trust.off'))
      return true
    }

    case '/send': {
      const [input, ...caption] = arg.split(/\s+/)
      if (!input) {
        await reply(t('send.usage'))
        return true
      }
      await bot.sendFile({ chatKey, reply, input, caption: caption.join(' '), isOwner })
      return true
    }

    case '/cmd': {
      if (!arg) {
        await reply(t('cmd.usage'))
        return true
      }
      if (!isOwner) {
        await reply(t('cmd.ownerOnly'))
        return true
      }
      const res = await runCli(arg.split(/\s+/))
      const body = res.text || res.error || t('answer.empty')
      await reply(res.ok ? body : t('cmd.failed', { body }))
      return true
    }

    case '/config': {
      if (!arg) {
        const res = await runCli(['config', 'list'])
        await reply(res.ok ? res.text || t('answer.empty') : t('cmd.failed', { body: res.error }))
        return true
      }
      if (arg.toLowerCase() === 'reset') {
        st.config = {}
        sessions.touch(chatKey)
        await reply(t('config.reset'))
        return true
      }
      const entries = arg.split(/\s+/).filter((part) => part.includes('='))
      if (entries.length === 0) {
        const keys = Object.keys(st.config || {})
        await reply(
          keys.length
            ? t('config.list', { items: keys.map((k) => `• ${k}=${st.config[k]}`).join('\n') })
            : t('config.empty')
        )
        return true
      }
      for (const entry of entries) {
        const idx = entry.indexOf('=')
        st.config[entry.slice(0, idx)] = entry.slice(idx + 1)
      }
      sessions.touch(chatKey)
      await reply(entries.map((entry) => t('config.set', { key: entry.slice(0, entry.indexOf('=')), value: entry.slice(entry.indexOf('=') + 1) })).join('\n'))
      return true
    }

    case '/mcp':
    case '/skills':
    case '/mods':
    case '/taste':
    case '/whoami':
    case '/usage': {
      const map = {
        '/mcp': ['mcp', 'list'],
        '/skills': ['skills', 'list'],
        '/mods': ['mods', 'list'],
        '/taste': ['taste', 'list'],
        '/whoami': ['whoami'],
        '/usage': ['info'],
      }
      const res = await runCli(map[cmd])
      await reply(res.ok ? res.text || t('answer.empty') : t('cmd.failed', { body: res.error }))
      return true
    }

    default:
      return false
  }
}

export { EFFORTS }
