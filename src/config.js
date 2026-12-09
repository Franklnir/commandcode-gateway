import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { normalizeLanguage } from './i18n.js'

const DEFAULTS = {
  cmdBin: null,
  workdir: null,
  model: null,
  effort: null,
  yolo: false,
  language: 'en',
  timeoutMs: 900000,
  maxTurns: 60,
  dataDir: 'data',
  replyChunkSize: 3500,
  telegram: { enabled: null, token: '' },
  whatsapp: {
    enabled: null,
    authDir: 'data/wa-auth',
    mode: 'self-chat',
    mediaDir: null,
    groups: false,
    mentionOnly: true,
  },
}

function isObj(v) {
  return v && typeof v === 'object' && !Array.isArray(v)
}

function merge(base, extra) {
  const out = { ...base }
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v
  }
  return out
}

export function homeDir() {
  return process.env.CMD_GATEWAY_HOME || path.join(os.homedir(), '.cmd-gateway')
}

export function configPath(explicit) {
  if (explicit) return path.resolve(explicit)
  if (process.env.CMD_GATEWAY_CONFIG) return path.resolve(process.env.CMD_GATEWAY_CONFIG)
  const local = path.resolve('config.json')
  if (fs.existsSync(local)) return local
  return path.join(homeDir(), 'config.json')
}

export function loadConfig(explicit) {
  const file = configPath(explicit)
  let raw = {}
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (err) {
      throw new Error(`config tidak valid (${file}): ${err.message}`)
    }
  }

  const config = merge(DEFAULTS, raw)
  config.language = normalizeLanguage(config.language)

  // Nol konfigurasi: token dari env menyalakan Telegram.
  if (process.env.TELEGRAM_BOT_TOKEN) {
    config.telegram.token = process.env.TELEGRAM_BOT_TOKEN
    if (config.telegram.enabled == null) config.telegram.enabled = true
  }

  // WhatsApp tanpa token, cukup QR. Nyalakan default kecuali dimatikan eksplisit.
  if (config.whatsapp.enabled == null) {
    config.whatsapp.enabled = !config.telegram.enabled
  }

  const root = path.dirname(file)
  fs.mkdirSync(root, { recursive: true })
  config.configFile = file
  config.workdir = path.resolve(root, config.workdir || process.cwd())
  if (!fs.existsSync(config.workdir)) {
    throw new Error(`workdir tidak ada: ${config.workdir}`)
  }
  config.dataDir = path.resolve(root, config.dataDir)
  config.whatsapp.authDir = path.resolve(root, config.whatsapp.authDir)
  // Default: media masuk disimpan di folder kerja agent supaya bisa dibaca cmd.
  config.whatsapp.mediaDir = config.whatsapp.mediaDir
    ? path.resolve(root, config.whatsapp.mediaDir)
    : path.join(config.workdir, 'wa-media')
  fs.mkdirSync(config.dataDir, { recursive: true })

  return config
}

export function writeConfig(config, explicit) {
  const file = configPath(explicit)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const out = {
    cmdBin: config.cmdBin,
    workdir: config.workdir,
    model: config.model,
    effort: config.effort,
    yolo: config.yolo,
    language: config.language,
    timeoutMs: config.timeoutMs,
    maxTurns: config.maxTurns,
    dataDir: config.dataDir,
    replyChunkSize: config.replyChunkSize,
    telegram: config.telegram,
    whatsapp: config.whatsapp,
  }
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n', { mode: 0o600 })
  return file
}

export { DEFAULTS }
