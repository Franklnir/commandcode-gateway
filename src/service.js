import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const isWindows = process.platform === 'win32'
export const SERVICE_NAME = 'cmd-gateway'
const PROJECT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

export function unitPath() {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(base, 'systemd', 'user', `${SERVICE_NAME}.service`)
}

// Lokasi file pendukung Windows (log, env, run.cmd).
export function windowsPaths(projectDir) {
  const runDir = path.join(projectDir, 'data')
  return {
    runPath: path.join(runDir, 'run.cmd'),
    logPath: path.join(runDir, 'gateway.log'),
    envPath: path.join(runDir, 'env.cmd'),
  }
}

// Murni: membangun semua yang dibutuhkan schtasks. Tidak menyentuh sistem,
// jadi bisa diuji di Linux maupun Windows.
export function windowsPlan({ projectDir, configFile, nodePath = process.execPath }) {
  const { runPath, logPath, envPath } = windowsPaths(projectDir)
  const entry = path.join(projectDir, 'src', 'index.js')
  const configArg = configFile ? ` --config "${configFile}"` : ''
  const runCmd = [
    '@echo off',
    'setlocal',
    `cd /d "${projectDir}"`,
    `if exist "${envPath}" call "${envPath}"`,
    `"${nodePath}" "${entry}" run${configArg} >> "${logPath}" 2>&1`,
    '',
  ].join('\r\n')
  return {
    taskName: SERVICE_NAME,
    runPath,
    logPath,
    envPath,
    runCmd,
    createArgs: ['/Create', '/F', '/SC', 'ONLOGON', '/TN', SERVICE_NAME, '/TR', `"${runPath}"`],
    runArgs: ['/Run', '/TN', SERVICE_NAME],
    endArgs: ['/End', '/TN', SERVICE_NAME],
    deleteArgs: ['/Delete', '/F', '/TN', SERVICE_NAME],
    queryArgs: ['/Query', '/TN', SERVICE_NAME],
    psQuery: `(Get-ScheduledTask -TaskName '${SERVICE_NAME}' -ErrorAction SilentlyContinue).State`,
  }
}

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' })
  return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') }
}

function taskExists(plan) {
  return sh('schtasks', plan.queryArgs).ok
}

export function isInstalled() {
  if (isWindows) {
    return taskExists(windowsPlan({ projectDir: PROJECT_DIR }))
  }
  return fs.existsSync(unitPath())
}

export function status({ projectDir } = {}) {
  if (isWindows) {
    if (!projectDir) return { installed: false, running: false, detail: 'Windows: jalankan lewat cmdgw status' }
    const plan = windowsPlan({ projectDir })
    if (!taskExists(plan)) return { installed: false, running: false, detail: 'task belum dibuat' }
    const ps = sh('powershell', ['-NoProfile', '-Command', plan.psQuery])
    const value = (ps.out || '').trim().split(/\r?\n/).pop()
    const running = /Running/i.test(value || '')
    return { installed: true, running, detail: value || 'scheduled' }
  }
  if (!fs.existsSync(unitPath())) return { installed: false, running: false, detail: 'service belum dipasang' }
  const r = sh('systemctl', ['--user', 'is-active', SERVICE_NAME])
  const active = r.out.trim()
  return { installed: true, running: active === 'active', detail: active }
}

function writeWindowsEnv(projectDir) {
  const { envPath } = windowsPaths(projectDir)
  const lines = []
  if (process.env.COMMAND_CODE_API_KEY) lines.push(`set "COMMAND_CODE_API_KEY=${process.env.COMMAND_CODE_API_KEY}"`)
  if (process.env.TELEGRAM_BOT_TOKEN) lines.push(`set "TELEGRAM_BOT_TOKEN=${process.env.TELEGRAM_BOT_TOKEN}"`)
  if (lines.length === 0) return
  fs.mkdirSync(path.dirname(envPath), { recursive: true })
  fs.writeFileSync(envPath, lines.join('\r\n') + '\r\n', { mode: 0o600 })
}

export function install({ configFile, projectDir, workdir, yolo = false, log }) {
  if (isWindows) {
    const plan = windowsPlan({ projectDir, configFile })
    fs.mkdirSync(path.dirname(plan.runPath), { recursive: true })
    fs.writeFileSync(plan.runPath, plan.runCmd)
    writeWindowsEnv(projectDir)
    const r = sh('schtasks', plan.createArgs)
    if (!r.ok) {
      log(`gagal membuat task: ${r.out.trim()}`)
      log('Jalankan dari terminal biasa (tanpa admin) — schtasks ONLOGON tidak perlu admin.')
      return { ok: false, manual: false, plan }
    }
    log(`task terpasang: ${plan.taskName}`)
    log(`log          : ${plan.logPath}`)
    log(`jalankan     : cmdgw start`)
    log(`pantau       : cmdgw logs -f`)
    return { ok: true, manual: false, plan }
  }

  const file = unitPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })

  const envLines = []
  const envFile = path.join(projectDir, 'data', 'env')
  const envValues = []
  if (process.env.COMMAND_CODE_API_KEY) envValues.push(`COMMAND_CODE_API_KEY=${process.env.COMMAND_CODE_API_KEY}`)
  if (process.env.TELEGRAM_BOT_TOKEN) envValues.push(`TELEGRAM_BOT_TOKEN=${process.env.TELEGRAM_BOT_TOKEN}`)
  if (envValues.length) {
    fs.mkdirSync(path.dirname(envFile), { recursive: true })
    // Secret disimpan di file 0600, bukan di unit file yang world-readable.
    fs.writeFileSync(envFile, envValues.join('\n') + '\n', { mode: 0o600 })
    envLines.push(`EnvironmentFile=${envFile}`)
  }

  const entry = path.join(projectDir, 'src', 'index.js')
  const unit = `[Unit]
Description=cmd-gateway - Command Code chat gateway
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=300
StartLimitBurst=5

[Service]
Type=simple
WorkingDirectory=${projectDir}
ExecStart=${process.execPath} ${entry} run${configFile ? ` --config ${configFile}` : ''}${yolo ? ' --yolo' : ''}
Restart=always
RestartSec=5
RestartPreventExitStatus=78
${envLines.join('\n')}

[Install]
WantedBy=default.target
`

  fs.writeFileSync(file, unit)
  sh('systemctl', ['--user', 'daemon-reload'])
  const r = sh('systemctl', ['--user', 'enable', SERVICE_NAME])
  if (!r.ok) {
    log(`gagal enable: ${r.out.trim()}`)
    return { ok: false }
  }
  log(`service terpasang: ${file}`)
  log(`jalankan: node src/index.js start-service    (atau systemctl --user start ${SERVICE_NAME})`)
  log(`log     : node src/index.js logs`)
  return { ok: true }
}

export function uninstall({ log, projectDir }) {
  if (isWindows) {
    const plan = windowsPlan({ projectDir })
    sh('schtasks', plan.endArgs)
    const r = sh('schtasks', plan.deleteArgs)
    if (fs.existsSync(plan.runPath)) fs.rmSync(plan.runPath)
    log(r.ok ? 'task dihapus' : `gagal menghapus task: ${r.out.trim()}`)
    return { ok: r.ok }
  }
  const file = unitPath()
  if (!fs.existsSync(file)) {
    log('service belum terpasang')
    return { ok: false }
  }
  sh('systemctl', ['--user', 'stop', SERVICE_NAME])
  sh('systemctl', ['--user', 'disable', SERVICE_NAME])
  fs.rmSync(file)
  sh('systemctl', ['--user', 'daemon-reload'])
  log('service dihapus')
  return { ok: true }
}

export function startService({ log, projectDir }) {
  if (isWindows) {
    const plan = windowsPlan({ projectDir })
    const r = sh('schtasks', plan.runArgs)
    log(r.ok ? 'task dijalankan' : `gagal: ${r.out.trim()}`)
    return { ok: r.ok }
  }
  if (!fs.existsSync(unitPath())) {
    log('service belum dipasang. Jalankan: node src/index.js install')
    return { ok: false }
  }
  const r = sh('systemctl', ['--user', 'start', SERVICE_NAME])
  log(r.ok ? 'service dijalankan' : `gagal: ${r.out.trim()}`)
  return { ok: r.ok }
}

export function stopService({ log, selfPid, projectDir }) {
  if (isWindows) {
    const plan = windowsPlan({ projectDir })
    const r = sh('schtasks', plan.endArgs)
    log(r.ok ? 'task dihentikan' : `gagal: ${r.out.trim()}`)
    return { ok: r.ok }
  }
  if (!fs.existsSync(unitPath())) {
    log('service belum dipasang')
    return { ok: false }
  }
  const r = sh('systemctl', ['--user', 'stop', SERVICE_NAME])
  log(r.ok ? 'service dihentikan' : `gagal: ${r.out.trim()}`)
  return { ok: r.ok }
}

export function restartService({ log, projectDir }) {
  if (isWindows) {
    const plan = windowsPlan({ projectDir })
    sh('schtasks', plan.endArgs)
    const r = sh('schtasks', plan.runArgs)
    log(r.ok ? 'task di-restart' : `gagal: ${r.out.trim()}`)
    return { ok: r.ok }
  }
  if (!fs.existsSync(unitPath())) {
    log('service belum dipasang')
    return { ok: false }
  }
  const r = sh('systemctl', ['--user', 'restart', SERVICE_NAME])
  log(r.ok ? 'service di-restart' : `gagal: ${r.out.trim()}`)
  return { ok: r.ok }
}

function tailFile(file, lines = 100) {
  if (!fs.existsSync(file)) return null
  const content = fs.readFileSync(file, 'utf8')
  return content.split(/\r?\n/).slice(-lines).join('\n')
}

export function showLogs({ log, follow = false, projectDir }) {
  if (isWindows) {
    const plan = windowsPlan({ projectDir })
    const text = tailFile(plan.logPath)
    if (text == null) {
      log(`log belum ada: ${plan.logPath}`)
      return { ok: false }
    }
    log(text)
    if (!follow) return { ok: true }

    // Follow tanpa tail.exe: polling offset file.
    let offset = fs.statSync(plan.logPath).size
    const timer = setInterval(() => {
      try {
        const size = fs.statSync(plan.logPath).size
        if (size <= offset) return
        const fd = fs.openSync(plan.logPath, 'r')
        const length = size - offset
        const buffer = Buffer.alloc(length)
        fs.readSync(fd, buffer, 0, length, offset)
        fs.closeSync(fd)
        offset = size
        process.stdout.write(buffer.toString('utf8'))
      } catch {}
    }, 1000)
    timer.unref?.()
    return { ok: true, stop: () => clearInterval(timer) }
  }

  if (!fs.existsSync(unitPath())) {
    log('service belum dipasang — log tidak tersedia')
    return { ok: false }
  }
  const args = ['--user', '-u', SERVICE_NAME, '-n', '100', '--no-pager']
  if (follow) args.splice(args.length - 1, 0, '-f')
  const r = spawnSync('journalctl', args, { stdio: 'inherit' })
  return { ok: r.status === 0 }
}
