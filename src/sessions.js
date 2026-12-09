import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

function emptyState() {
  return { model: null, effort: null, plan: false, yolo: null, trust: false, config: {} }
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

// Satu store per folder kerja: konteks chat tidak bocor antar proyek.
export function sessionsFileFor(dataDir, workdir) {
  const hash = crypto.createHash('sha1').update(path.resolve(workdir)).digest('hex').slice(0, 12)
  return { file: path.join(dataDir, 'sessions', `${hash}.json`), legacy: path.join(dataDir, 'sessions.json') }
}

export function createSessionStore(file, { legacy = null } = {}) {
  let data = readJson(file, null)
  if (!data) {
    const old = legacy ? readJson(legacy, null) : null
    data = old && old.chats ? old : { chats: {} }
  }
  if (!data.chats) data.chats = {}

  let timer = null
  function flush() {
    timer = null
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
  }
  function schedule() {
    if (timer) return
    timer = setTimeout(flush, 300)
    timer.unref?.()
  }

  function ensure(key) {
    const rec = data.chats[key]
    if (!rec) return null
    if (!rec.state) rec.state = emptyState()
    rec.state.config = rec.state.config || {}
    return rec
  }

  return {
    get(key) {
      return ensure(key)
    },
    set(key, sessionId) {
      const rec = ensure(key) || { state: emptyState() }
      rec.sessionId = sessionId
      rec.updatedAt = new Date().toISOString()
      data.chats[key] = rec
      schedule()
    },
    clear(key) {
      delete data.chats[key]
      schedule()
    },
    state(key) {
      const rec = ensure(key)
      if (rec) return rec.state
      const fresh = emptyState()
      data.chats[key] = { state: fresh }
      schedule()
      return fresh
    },
    touch(key) {
      const rec = ensure(key)
      if (rec) rec.updatedAt = new Date().toISOString()
      schedule()
    },
    all() {
      return data.chats
    },
    flush,
  }
}
