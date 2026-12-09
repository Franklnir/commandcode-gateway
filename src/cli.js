import { spawn } from 'cross-spawn'

const isWindows = process.platform === 'win32'

// Jalankan CLI `cmd` non-interaktif dan ambil stdout sebagai teks.
export function runCmdCli(bin, args, { cwd, timeoutMs = 30000, env } = {}) {
  return new Promise((resolve) => {
    let out = ''
    let err = ''
    let settled = false

    const child = spawn(bin, args, {
      cwd: cwd || process.cwd(),
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...env },
      shell: false,
      windowsHide: true,
    })

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try {
        child.kill('SIGKILL')
      } catch {}
      resolve({ ok: false, text: '', error: `timeout ${timeoutMs}ms` })
    }, timeoutMs)

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))

    child.on('error', (e) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ok: false, text: '', error: e.message })
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const text = stripAnsi(out).trim()
      resolve({
        ok: code === 0,
        text,
        error: code === 0 ? null : stripAnsi(err || out).trim().split('\n').slice(-4).join('\n'),
      })
    })
  })
}

export function stripAnsi(s) {
  return String(s || '').replace(/\u001b\[[0-9;]*m/g, '')
}

export { isWindows }
