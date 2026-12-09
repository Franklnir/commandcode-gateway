import readline from 'node:readline/promises'
import { fstatSync } from 'node:fs'

const CODE_RE = /^[A-Za-z0-9]{4,12}$/
const CANCELLED = new Set(['batal', 'cancel'])

function clean(raw) {
  return String(raw || '').trim().replace(/\s+/g, '')
}

// Satu prompt yang berhenti kalau stdin tertutup.
function askOnce(rl, input, prompt) {
  return new Promise((resolve) => {
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }
    const onEnd = () => done(null)

    function cleanup() {
      input.removeListener('end', onEnd)
      input.removeListener('close', onEnd)
    }

    input.once('end', onEnd)
    input.once('close', onEnd)

    rl.question(prompt)
      .then((answer) => done(answer))
      .catch(() => done(null))
  })
}

// Minta kode pairing lewat input field di terminal.
// Kode salah → beri tahu, ulangi. Habis percobaan → gagal, minta pair ulang.
export async function askPairCode({
  pairing,
  log = () => {},
  input = process.stdin,
  output = process.stdout,
  maxAttempts = 3,
  prompt = 'Kode pairing: ',
}) {
  const rl = readline.createInterface({ input, output, terminal: !!output.isTTY })
  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const answer = await askOnce(rl, input, prompt)

      if (answer === null) {
        log('Input terminal tertutup.')
        return { ok: false, reason: 'input ditutup' }
      }

      const code = clean(answer)
      if (!code) {
        log('Tidak ada kode dimasukkan.')
        return { ok: false, reason: 'kosong' }
      }
      if (CANCELLED.has(code.toLowerCase())) {
        return { ok: false, reason: 'dibatalkan' }
      }
      if (!CODE_RE.test(code)) {
        log(`Format kode tidak valid: "${code}" (huruf/angka, 4-12 karakter).`)
        continue
      }

      const res = pairing.approveCode(null, code)
      if (res.ok) return res

      const left = maxAttempts - attempt
      if (left > 0) log(`Kode salah atau kedaluwarsa. Sisa percobaan: ${left}.`)
      else log('Kode salah. Pairing gagal — kirim /pair dari chat untuk kode baru.')
    }
    return { ok: false, reason: 'terlalu banyak percobaan' }
  } finally {
    rl.close()
  }
}

// REPL kecil: masukkan kode kapan saja tanpa restart gateway.
export function startPairRepl({ pairing, log = () => {}, input = process.stdin, output = process.stdout }) {
  const rl = readline.createInterface({ input, output, terminal: !!output.isTTY })
  const say = (m) => output.write(`${m}\n`)

  rl.on('line', (line) => {
    const raw = String(line || '').trim()
    if (!raw) return

    const [cmd, ...rest] = raw.split(/\s+/)
    const arg = rest.join(' ')

    if (cmd === 'quit' || cmd === 'exit' || cmd === 'q') {
      say('Berhenti menerima input. Gateway tetap berjalan.')
      rl.close()
      return
    }
    if (cmd === 'help' || cmd === '?') {
      say('Perintah: <kode>  pair <kode>  pending  users  revoke <id>  quit')
      return
    }
    if (cmd === 'pending') {
      const list = pairing.listPending()
      say(
        list.length === 0
          ? 'Tidak ada permintaan.'
          : list
              .map((p) => `${p.platform} ${p.userName || p.userId} (${p.userId}) sisa ${p.expiresInMin} menit`)
              .join('\n')
      )
      return
    }
    if (cmd === 'users') {
      const owner = pairing.getOwner()
      const lines = []
      if (owner) lines.push(`owner ${owner.platform} ${owner.userName || owner.userId} (${owner.userId})`)
      for (const u of pairing.listApproved()) {
        lines.push(`user  ${u.platform} ${u.userName || u.userId} (${u.userId})`)
      }
      say(lines.length ? lines.join('\n') : 'Belum ada user.')
      return
    }
    if (cmd === 'revoke') {
      const [platform, userId] = arg.split(':')
      if (!platform || !userId) {
        say('Format: revoke <platform:id>')
        return
      }
      say(pairing.revokeUser(platform, userId) ? `Dicabut: ${arg}` : `Tidak ditemukan: ${arg}`)
      return
    }

    const code = cmd === 'pair' ? arg : raw
    const res = pairing.approveCode(null, code)
    if (res.ok) {
      say(`Berhasil. ${res.userName || res.userId} (${res.platform}) ${res.owner ? 'jadi owner' : 'dapat akses'}.`)
    } else {
      say(`Gagal: ${res.reason}`)
    }
  })

  return rl
}

export function isInteractive() {
  return !!process.stdin.isTTY && !!process.stdout.isTTY
}

// Bisakah kita meminta input? TTY jelas bisa. Pipe/file juga bisa (stdin EOF
// saat habis). Device karakter seperti /dev/null (systemd) tidak bisa —
// meminta input di sana hanya menggantung.
export function canPromptInput() {
  if (process.stdin.isTTY) return true
  try {
    return !fstatSync(0).isCharacterDevice()
  } catch {
    return false
  }
}
