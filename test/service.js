import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as service from '../src/service.js'

let pass = 0
let fail = 0
function check(name, cond, extra = '') {
  if (cond) {
    pass++
    console.log(`ok   ${name}`)
  } else {
    fail++
    console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`)
  }
}

const projectDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const logs = []
const log = (m) => logs.push(m)

if (process.platform === 'win32') {
  console.log('lewati test service di Windows')
  process.exit(0)
}

const unitPath = service.unitPath()
const backup = fs.existsSync(unitPath) ? fs.readFileSync(unitPath, 'utf8') : null
const wasInstalled = service.isInstalled()

try {
  // ---------- instalasi ----------
  const res = service.install({ projectDir, workdir: os.tmpdir(), yolo: false, log })
  check('install berhasil', res.ok === true)
  check('unit file dibuat', fs.existsSync(unitPath))

  const unit = fs.readFileSync(unitPath, 'utf8')
  check('WorkingDirectory = folder proyek', unit.includes(`WorkingDirectory=${projectDir}`), projectDir)
  check('ExecStart ke src/index.js proyek', unit.includes(`ExecStart=${process.execPath} ${path.join(projectDir, 'src', 'index.js')}`))
  check('ExecStart pakai subcommand run', unit.includes('src/index.js run'))
  check('tidak ada path ganda src/src', !unit.includes('/src/src/'))
  check('Restart=always', unit.includes('Restart=always'))
  check('RestartPreventExitStatus=78', unit.includes('RestartPreventExitStatus=78'))
  check('StartLimit di section [Unit]', /\[Unit\][\s\S]*StartLimitBurst[\s\S]*\[Service\]/.test(unit))
  check('anggota StartLimitBurst', unit.includes('StartLimitBurst=5'))

  // ---------- status ----------
  const st = service.status()
  check('status mendeteksi terpasang', st.installed === true)
  check('status punya detail', typeof st.detail === 'string' && st.detail.length > 0)

  // ---------- uninstall ----------
  service.uninstall({ log })
  check('uninstall menghapus unit', !fs.existsSync(unitPath))
  check('status setelah uninstall', service.isInstalled() === false)

  // ---------- uninstall saat belum terpasang ----------
  let again
  try {
    again = service.uninstall({ log })
  } catch (e) {
    again = { ok: false, err: e.message }
  }
  check('uninstall kedua tidak crash', again && again.ok === false)
} finally {
  // pulihkan kondisi semula
  if (backup) {
    fs.mkdirSync(path.dirname(unitPath), { recursive: true })
    fs.writeFileSync(unitPath, backup)
  } else if (fs.existsSync(unitPath)) {
    fs.rmSync(unitPath)
  }
}

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
