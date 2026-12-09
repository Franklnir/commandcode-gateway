#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { loadConfig, writeConfig, configPath } from './config.js'
import { createSessionStore, sessionsFileFor } from './sessions.js'
import { Pairing } from './pairing.js'
import { Bot } from './bot.js'
import { TelegramAdapter } from './adapters/telegram.js'
import { WhatsAppAdapter } from './adapters/whatsapp.js'
import * as service from './service.js'
import { installShim, uninstallShim, shimStatus } from './bin/install-shim.js'
import { askPairCode, startPairRepl, canPromptInput } from './terminal.js'

const EXIT_CONFIG = 78
const PROJECT_DIR = path.dirname(import.meta.dirname)
const VERSION = readVersion()

function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_DIR, 'package.json'), 'utf8'))
    return pkg.version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}

const argv = process.argv.slice(2)

const timestamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19)
function log(msg) {
  process.stdout.write(`[${timestamp()}] ${msg}\n`)
}

function parseFlags(list) {
  const flags = {}
  const rest = []
  const takesValue = new Set(['config', 'c', 'workdir', 'w', 'only'])
  for (let i = 0; i < list.length; i++) {
    const a = list[i]
    if (!a.startsWith('-')) {
      rest.push(a)
      continue
    }
    const name = a.replace(/^--?/, '').split('=')[0]
    if (a.includes('=')) flags[name] = a.slice(a.indexOf('=') + 1)
    else if (takesValue.has(name)) flags[name] = list[++i]
    else flags[name] = true
  }
  if (flags.c && !flags.config) flags.config = flags.c
  if (flags.w && !flags.workdir) flags.workdir = flags.w
  return { flags, rest }
}

const HELP = `cmdgw — chat Command Code dari Telegram / WhatsApp
(alias: cgw)

  cmdgw                 mulai di foreground (scan QR di sini)
  cmdgw install         pasang sebagai service (autostart)
  cmdgw start           jalankan service
  cmdgw stop            hentikan service
  cmdgw restart         restart service
  cmdgw status          status gateway + service
  cmdgw logs -f         log service
  cmdgw uninstall       hapus service

  cmdgw install-shim    pasang perintah cmdgw / cgw
  cmdgw uninstall-shim  hapus perintah itu

  cmdgw approve <kode>  setujui user yang minta akses
  cmdgw pending         permintaan akses
  cmdgw users           user yang disetujui
  cmdgw revoke <id>     cabut akses
  cmdgw setup           simpan token Telegram

Opsi:
  --config <file>   pakai config lain
  --workdir <dir>   folder kerja agent
  --yolo            izinkan agent tulis file & jalankan shell
  --only <name>     telegram | whatsapp

Catatan: "cmd" dan "cmdc" tidak diubah. Keduanya tetap membuka sesi
Command Code seperti biasa.
`

async function main() {
  const { flags, rest } = parseFlags(argv)
  const cmd = rest[0] || 'run'
  const arg = rest[1]

  if (cmd === 'help' || flags.help || flags.h) {
    process.stdout.write(HELP)
    return
  }

  if (cmd === 'version' || flags.version || flags.V) {
    process.stdout.write(`${VERSION}\n`)
    return
  }

  const config = loadConfig(flags.config)
  if (flags.yolo) config.yolo = true
  if (flags.workdir) config.workdir = path.resolve(flags.workdir)

  switch (cmd) {
    case 'install': {
      service.install({
        configFile: flags.config ? config.configFile : null,
        projectDir: PROJECT_DIR,
        workdir: config.workdir,
        yolo: config.yolo,
        log,
      })
      return
    }
    case 'uninstall':
      service.uninstall({ log, projectDir: PROJECT_DIR })
      return
    case 'start':
    case 'start-service':
      service.startService({ log, projectDir: PROJECT_DIR })
      return
    case 'stop':
    case 'stop-service':
      service.stopService({ log, projectDir: PROJECT_DIR })
      return
    case 'restart':
      service.restartService({ log, projectDir: PROJECT_DIR })
      return
    case 'logs':
      service.showLogs({ log, follow: !!flags.f, projectDir: PROJECT_DIR })
      return
    case 'status':
      showStatus(config)
      return
    case 'install-shim':
      installShim({ log })
      return
    case 'uninstall-shim':
      uninstallShim({ log })
      return
    case 'setup': {
      const token = process.env.TELEGRAM_BOT_TOKEN || config.telegram.token
      if (!token) {
        log('Buat bot lewat @BotFather lalu jalankan:')
        log('  TELEGRAM_BOT_TOKEN="123:ABC..." node src/index.js run')
        return
      }
      config.telegram.token = token
      config.telegram.enabled = true
      const file = writeConfig(config, flags.config)
      log(`token Telegram disimpan di ${file}`)
      return
    }
    case 'approve':
    case 'pending':
    case 'users':
    case 'revoke':
      adminCommand(cmd, arg, config)
      return
    case 'run':
      await runGateway(config, flags)
      return
    default:
      process.stderr.write(`perintah tidak dikenal: ${cmd}\n\n`)
      process.stdout.write(HELP)
      process.exitCode = 1
  }
}

function showStatus(config) {
  const svc = service.status({ projectDir: PROJECT_DIR })
  log(`version   : ${VERSION}`)
  log(`config    : ${config.configFile}`)
  log(`workdir   : ${config.workdir}`)
  log(`cmd       : ${config.cmdBin || (process.platform === 'win32' ? 'cmdc' : 'cmd')}`)
  log(`telegram  : ${config.telegram.enabled ? (config.telegram.token ? 'aktif' : 'aktif (token kosong!)') : 'nonaktif'}`)
  log(`whatsapp  : ${config.whatsapp.enabled ? `aktif (${config.whatsapp.mode})` : 'nonaktif'}`)
  log(`yolo      : ${config.yolo ? 'AKTIF — agent bisa tulis file & shell' : 'nonaktif (read-only)'}`)
  log(`language  : ${config.language}`)
  log(`groups    : ${config.whatsapp.groups ? 'aktif' : 'nonaktif'}`)
  log(`service   : ${svc.installed ? (svc.running ? 'jalan' : 'terpasang, berhenti') : 'belum dipasang'} (${svc.detail})`)
  const pairing = new Pairing({ dir: config.dataDir })
  const owner = pairing.getOwner()
  log(`owner     : ${owner ? `${owner.platform}:${owner.userId}` : 'belum ada'}`)
  log(`users     : ${pairing.listApproved().length}`)
  const shim = shimStatus()
  const installed = shim.entries.filter((e) => e.installed).map((e) => e.name)
  log(`shim      : ${installed.length ? installed.join(', ') + ' (cmd gateway)' : 'belum dipasang'}`)
}

function adminCommand(cmd, arg, config) {
  const pairing = new Pairing({ dir: config.dataDir, log })
  if (cmd === 'approve') {
    if (!arg) throw new Error('pakai: approve <kode>')
    const res = pairing.approveCode(null, arg)
    if (res.ok) log(`disetujui: ${res.userName || res.userId} (${res.platform})`)
    else {
      log(`gagal: ${res.reason}`)
      process.exitCode = 1
    }
    return
  }
  if (cmd === 'pending') {
    const list = pairing.listPending()
    if (list.length === 0) log('tidak ada permintaan pending')
    for (const p of list) log(`${p.platform}  ${p.userName || p.userId} (${p.userId})  sisa ${p.expiresInMin} menit`)
    return
  }
  if (cmd === 'users') {
    const owner = pairing.getOwner()
    if (owner) log(`owner  ${owner.platform}  ${owner.userName || owner.userId} (${owner.userId})`)
    const list = pairing.listApproved()
    if (list.length === 0 && !owner) log('belum ada user')
    for (const u of list) log(`user   ${u.platform}  ${u.userName || u.userId} (${u.userId})`)
    return
  }
  if (cmd === 'revoke') {
    const [platform, userId] = arg ? arg.split(':') : []
    if (!platform || !userId) throw new Error('pakai: revoke <platform:userId>')
    log(pairing.revokeUser(platform, userId) ? `dicabut: ${arg}` : `tidak ditemukan: ${arg}`)
  }
}

async function runGateway(config, flags) {
  const only = flags.only
  // Sesi per folder kerja supaya konteks chat tidak bocor antar proyek.
  const { file: sessionsFile, legacy } = sessionsFileFor(config.dataDir, config.workdir)
  const sessions = createSessionStore(sessionsFile, { legacy })
  const pairing = new Pairing({ dir: config.dataDir, log })
  const bot = new Bot({ config, sessions, pairing, log })

  const adapters = []
  const wantTg = (!only || only === 'telegram') && config.telegram.enabled
  const wantWa = (!only || only === 'whatsapp') && config.whatsapp.enabled

  if (wantTg) {
    if (!config.telegram.token) log('telegram butuh token: TELEGRAM_BOT_TOKEN atau node src/index.js setup')
    else adapters.push(new TelegramAdapter({ config, bot, log }))
  }
  if (wantWa) adapters.push(new WhatsAppAdapter({ config, bot, log }))

  if (adapters.length === 0) {
    log('tidak ada platform aktif.')
    log('Telegram : node src/index.js setup  (atau set TELEGRAM_BOT_TOKEN)')
    log('WhatsApp : aktif secara default; cek config.whatsapp.enabled')
    process.exit(EXIT_CONFIG)
  }

  const started = []
  for (const a of adapters) {
    try {
      await a.start()
      started.push(a)
    } catch (err) {
      log(`gagal start ${a.constructor.name}: ${err.message}`)
    }
  }

  if (started.length === 0) {
    log('semua platform gagal start')
    process.exit(EXIT_CONFIG)
  }

  // Mode self-chat: scan QR = autentikasi. Tidak perlu kode pairing.
  const selfChat = config.whatsapp.enabled && config.whatsapp.mode !== 'bot'
  const owner = pairing.getOwner()

  if (selfChat) {
    log('')
    log('  Siap dipakai — tidak perlu kode pairing.')
    log('  Buka WhatsApp → chat "Pesan ke diri sendiri" → kirim pesan apa saja.')
    log('')
    if (canPromptInput() && process.stdin.isTTY) startPairRepl({ pairing, log })
  } else if (owner) {
    log(`owner: ${owner.platform}:${owner.userId}`)
    if (canPromptInput() && process.stdin.isTTY) startPairRepl({ pairing, log })
  } else if (canPromptInput()) {
    log('')
    log('  Belum ada owner — ayo pairing.')
    log('  1. Kirim pesan apa saja ke bot — bot membalas kode 6 karakter')
    log('  2. Ketik kode itu di prompt di bawah')
    log('')
    const res = await askPairCode({ pairing, log })
    if (res.ok) {
      log(`Pairing berhasil. ${res.owner ? 'Owner' : 'Akses'}: ${res.userName || res.userId} (${res.platform})`)
    } else {
      log(`Pairing belum selesai (${res.reason}). Gateway tetap jalan.`)
    }
    if (process.stdin.isTTY) startPairRepl({ pairing, log })
  } else {
    log('Tidak ada input terminal — masukkan kode lewat: cmdgw approve <kode>')
  }

  const shutdown = (sig) => {
    log(`menerima ${sig}, menutup...`)
    sessions.flush()
    for (const a of started) a.stop?.()
    setTimeout(() => process.exit(0), 400)
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch((err) => {
  log(`fatal: ${err.message}`)
  process.exit(EXIT_CONFIG)
})
