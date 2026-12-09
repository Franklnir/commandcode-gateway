import { spawn } from 'cross-spawn'
import { spawn as nodeSpawn } from 'node:child_process'

const isWindows = process.platform === 'win32'

export class CmdRunner {
  constructor(config, log = () => {}) {
    this.config = config
    this.log = log
    this.bin = config.cmdBin || (isWindows ? 'cmdc' : 'cmd')
  }

  buildArgs(sessionId, extraArgs = [], override = {}) {
    const c = this.config
    const model = override.model ?? c.model
    const effort = override.effort ?? c.effort
    const plan = override.plan ?? false
    const yolo = override.yolo ?? c.yolo
    const trust = override.trust ?? false
    const extraConfig = override.config || {}

    const args = ['-p', '--output-format', 'json', '--max-turns', String(c.maxTurns), '--skip-onboarding']
    if (sessionId) args.push('--resume', sessionId)
    if (model) args.push('--model', model)
    if (effort) args.push('--effort', effort)
    if (plan) args.push('--plan')
    if (yolo) args.push('--yolo')
    if (trust) args.push('--trust')
    for (const [key, value] of Object.entries(extraConfig)) {
      args.push('--config', `${key}=${value}`)
    }
    args.push(...extraArgs)
    return args
  }

  run({ prompt, sessionId, extraArgs = [], onEvent = () => {}, onStart = () => {}, model, effort, plan, yolo, trust, config }) {
    const args = this.buildArgs(sessionId, extraArgs, { model, effort, plan, yolo, trust, config })
    const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }

    this.log(`spawn ${this.bin} ${args.join(' ')} (cwd=${this.config.workdir})`)

    return new Promise((resolve) => {
      const child = spawn(this.bin, args, {
        cwd: this.config.workdir,
        env,
        shell: false,
        windowsHide: true,
        detached: !isWindows,
      })

      try {
        onStart(child)
      } catch {}

      let stdout = ''
      let stderr = ''
      let result = null
      let settled = false

      const timer = setTimeout(() => {
        if (settled) return
        killTree(child, isWindows)
        finish({ ok: false, error: `timeout setelah ${this.config.timeoutMs}ms`, result })
      }, this.config.timeoutMs)

      function finish(payload) {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(payload)
      }

      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')

      child.stdout.on('data', (chunk) => {
        stdout += chunk
        let idx
        while ((idx = stdout.indexOf('\n')) >= 0) {
          const line = stdout.slice(0, idx).trim()
          stdout = stdout.slice(idx + 1)
          if (!line) continue
          const parsed = safeJson(line)
          if (!parsed) continue
          if (parsed.type === 'event') {
            try {
              onEvent(parsed.event || {})
            } catch {}
          } else if (parsed.type === 'result') {
            result = parsed
          }
        }
      })

      child.stderr.on('data', (chunk) => {
        stderr += chunk
        if (stderr.length > 64_000) stderr = stderr.slice(-32_000)
      })

      child.on('error', (err) => {
        finish({ ok: false, error: `gagal menjalankan ${this.bin}: ${err.message}` })
      })

      child.on('close', (code) => {
        if (stdout.trim()) {
          const parsed = safeJson(stdout.trim())
          if (parsed?.type === 'result') result = parsed
        }
        if (code === 0 && result) {
          finish({
            ok: true,
            text: result.finalText ?? '',
            sessionId: result.sessionId || sessionId || null,
            usage: result.usage,
            durationMs: result.durationMs,
          })
          return
        }
        const detail = result?.subtype === 'error'
          ? result.error || result.finalText || 'unknown error'
          : stderr.trim().split('\n').slice(-6).join('\n') || `exit code ${code}`
        finish({
          ok: false,
          error: `cmd gagal (exit ${code}): ${detail}`,
          sessionId: result?.sessionId || sessionId || null,
          text: result?.finalText || '',
        })
      })

      child.stdin.on('error', () => {})
      child.stdin.end(prompt, 'utf8')
    })
  }
}

function safeJson(line) {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

function killTree(child, win) {
  try {
    if (win) {
      nodeSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
    } else {
      process.kill(-child.pid, 'SIGTERM')
      setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {}
      }, 3000).unref?.()
    }
  } catch {}
}

export { isWindows }
