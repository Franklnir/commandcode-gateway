import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 6
const CODE_TTL_MS = 60 * 60 * 1000
const RATE_LIMIT_MS = 10 * 60 * 1000
const MAX_PENDING_PER_PLATFORM = 5
const MAX_FAILED_APPROVALS = 5
const LOCKOUT_MS = 60 * 60 * 1000

function randomCode() {
  let out = ''
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += ALPHABET[crypto.randomInt(ALPHABET.length)]
  }
  return out
}

function hash(code, salt) {
  return crypto.createHash('sha256').update(salt + code).digest('hex')
}

export class Pairing {
  constructor({ dir, log = () => {} }) {
    this.file = path.join(dir, 'pairing.json')
    this.log = log
    this.state = this.#load()
  }

  #load() {
    const empty = {
      owner: null,
      bootstrap: null,
      approved: {},
      pending: {},
      rateLimit: {},
      failed: {},
    }
    if (!fs.existsSync(this.file)) return empty
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return { ...empty, ...raw }
    } catch {
      return empty
    }
  }

  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2) + '\n', { mode: 0o600 })
    fs.renameSync(tmp, this.file)
    // Windows tidak punya mode POSIX; chmod hanya berlaku di Linux/macOS.
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(this.file, 0o600)
      } catch {}
    }
  }

  #key(platform, userId) {
    return `${platform}:${userId}`
  }

  getOwner() {
    return this.state.owner
  }

  isOwner(platform, userId) {
    const o = this.state.owner
    return !!o && o.platform === platform && String(o.userId) === String(userId)
  }

  hasOwner() {
    return !!this.state.owner
  }

  // Scan QR pada nomor sendiri = pemilik perangkat. Tidak perlu kode.
  claimOwnerByTrust(platform, userId, userName) {
    if (this.state.owner) return this.state.owner
    this.state.owner = {
      platform,
      userId: String(userId),
      userName,
      at: new Date().toISOString(),
      via: 'self-chat',
    }
    this.state.bootstrap = null
    this.#save()
    return this.state.owner
  }

  // Kode owner lama: dicetak di terminal. Dipertahankan untuk kompatibilitas,
  // tapi alur utama sekarang lewat terminal approveCode (kode dikirim ke chat).
  bootstrapCode() {
    if (this.state.owner) return null
    if (!this.state.bootstrap) {
      const salt = crypto.randomBytes(8).toString('hex')
      const code = randomCode()
      this.state.bootstrap = { salt, hash: hash(code, salt) }
      this.#save()
      return code
    }
    return null
  }

  claimOwner(platform, userId, userName, code) {
    if (this.state.owner) return { ok: false, reason: 'Owner sudah ada.' }
    const b = this.state.bootstrap
    if (!b) return { ok: false, reason: 'Kode bootstrap belum dibuat.' }

    if (this.state.failed.__bootstrap?.lockedUntil > Date.now()) {
      return { ok: false, reason: 'Terkunci sementara karena percobaan gagal.' }
    }

    const input = String(code || '').toUpperCase().trim()
    if (!crypto.timingSafeEqual(Buffer.from(hash(input, b.salt), 'hex'), Buffer.from(b.hash, 'hex'))) {
      const f = (this.state.failed.__bootstrap ||= { count: 0, lockedUntil: 0 })
      f.count += 1
      if (f.count >= MAX_FAILED_APPROVALS) {
        f.lockedUntil = Date.now() + LOCKOUT_MS
        f.count = 0
      }
      this.#save()
      return { ok: false, reason: 'Kode salah.' }
    }

    this.state.owner = { platform, userId: String(userId), userName, at: new Date().toISOString() }
    this.state.bootstrap = null
    delete this.state.failed.__bootstrap
    this.#save()
    return { ok: true }
  }

  isApproved(platform, userId) {
    if (this.isOwner(platform, userId)) return true
    const rec = this.state.approved[this.#key(platform, userId)]
    if (!rec) return false
    if (rec.revoked) return false
    return true
  }

  approveUser(platform, userId, userName = '') {
    this.state.approved[this.#key(platform, userId)] = {
      platform,
      userId: String(userId),
      userName,
      at: new Date().toISOString(),
    }
    this.#save()
  }

  revokeUser(platform, userId) {
    const k = this.#key(platform, userId)
    if (!this.state.approved[k]) return false
    this.state.approved[k].revoked = true
    this.#save()
    return true
  }

  listApproved() {
    return Object.values(this.state.approved).filter((r) => !r.revoked)
  }

  // User minta akses → kode sekali pakai yang dikirim ke chat.
  // bootstrap: kode pertama sebelum ada owner (tanpa rate limit / batas pending).
  requestCode(platform, userId, userName, { bootstrap = false } = {}) {
    const k = this.#key(platform, userId)
    const now = Date.now()

    if (!bootstrap) {
      const last = this.state.rateLimit[k] || 0
      if (now - last < RATE_LIMIT_MS) {
        const wait = Math.ceil((RATE_LIMIT_MS - (now - last)) / 60000)
        return { ok: false, reason: `Tunggu ${wait} menit sebelum minta kode lagi.` }
      }

      const pendingForPlatform = Object.values(this.state.pending).filter(
        (p) => p.platform === platform && p.expiresAt > now
      )
      if (pendingForPlatform.length >= MAX_PENDING_PER_PLATFORM) {
        return { ok: false, reason: 'Terlalu banyak permintaan pending. Hubungi owner.' }
      }
    }

    for (const [key, rec] of Object.entries(this.state.pending)) {
      if (rec.expiresAt <= now) {
        delete this.state.pending[key]
        continue
      }
      // Bootstrap: terbitkan ulang kode untuk chat yang sama (kode lama hangus).
      if (bootstrap && rec.bootstrap && rec.platform === platform && String(rec.userId) === String(userId)) {
        delete this.state.pending[key]
        continue
      }
      if (rec.platform === platform && String(rec.userId) === String(userId)) {
        return { ok: false, reason: 'Kode kamu masih aktif. Masukkan di terminal sekarang.' }
      }
    }

    const code = randomCode()
    const salt = crypto.randomBytes(8).toString('hex')
    this.state.pending[k] = {
      platform,
      userId: String(userId),
      userName,
      salt,
      hash: hash(code, salt),
      bootstrap,
      expiresAt: now + CODE_TTL_MS,
      requestedAt: now,
    }
    if (!bootstrap) this.state.rateLimit[k] = now
    this.#save()
    return { ok: true, code }
  }

  listPending(platform) {
    const now = Date.now()
    return Object.entries(this.state.pending)
      .filter(([, rec]) => rec.expiresAt > now && (!platform || rec.platform === platform))
      .map(([key, rec]) => ({
        key,
        platform: rec.platform,
        userId: rec.userId,
        userName: rec.userName,
        expiresInMin: Math.ceil((rec.expiresAt - now) / 60000),
      }))
  }

  approveCode(platform, code) {
    const now = Date.now()
    if (this.state.failed[`__${platform}`]?.lockedUntil > now) {
      return { ok: false, reason: 'Terkunci sementara karena terlalu banyak percobaan.' }
    }

    const input = String(code || '').toUpperCase().trim()
    let matchedKey = null
    let matched = null

    for (const [key, rec] of Object.entries(this.state.pending)) {
      if (rec.expiresAt <= now) {
        delete this.state.pending[key]
        continue
      }
      if (platform && rec.platform !== platform) continue
      if (!rec.salt || !rec.hash) continue
      const candidate = hash(input, rec.salt)
      if (crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(rec.hash, 'hex'))) {
        matchedKey = key
        matched = rec
        break
      }
    }

    if (!matched) {
      const f = (this.state.failed[`__${platform}`] ||= { count: 0, lockedUntil: 0 })
      f.count += 1
      if (f.count >= MAX_FAILED_APPROVALS) {
        f.lockedUntil = now + LOCKOUT_MS
        f.count = 0
      }
      this.#save()
      return { ok: false, reason: 'Kode tidak valid atau kedaluwarsa.' }
    }

    delete this.state.pending[matchedKey]
    delete this.state.failed[`__${platform}`]

    // Kode bootstrap = pengguna pertama yang mengklaim owner.
    if (matched.bootstrap && !this.state.owner) {
      this.state.owner = {
        platform: matched.platform,
        userId: String(matched.userId),
        userName: matched.userName,
        at: new Date().toISOString(),
      }
      this.state.bootstrap = null
      this.#save()
      return { ok: true, owner: true, userId: matched.userId, userName: matched.userName, platform: matched.platform }
    }

    this.approveUser(matched.platform, matched.userId, matched.userName)
    return { ok: true, owner: false, userId: matched.userId, userName: matched.userName, platform: matched.platform }
  }
}
