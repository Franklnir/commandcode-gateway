#!/usr/bin/env node
// Memasang perintah `cmdgw` / `cgw` untuk gateway.
//
// KEPUTUSAN DESAIN: `cmd` dan `cmdc` TIDAK pernah ditimpa.
// Keduanya sudah jadi refleks untuk masuk sesi Command Code, jadi
// memasang shim di sana berisiko salah masuk TUI. Gateway memakai
// nama sendiri yang pendek dan bebas konflik.
//
// Linux/macOS : ~/.local/bin/cmdgw  + ~/.local/bin/cgw
// Windows     : %USERPROFILE%\.cmd-gateway\bin\cmdgw.cmd + cgw.cmd

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const isWindows = process.platform === 'win32'
const srcDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.dirname(path.dirname(srcDir))
const shimJs = path.join(srcDir, 'shim.js')

const MARKER = 'Auto-generated oleh'
const SHIM_NAMES = ['cmdgw', 'cgw']
const LEGACY_NAMES = ['cmd', 'cmdc']

export function binDir() {
  if (isWindows) return path.join(os.homedir(), '.cmd-gateway', 'bin')
  return process.env.XDG_BIN_HOME || path.join(os.homedir(), '.local', 'bin')
}

export function shimNames() {
  return [...SHIM_NAMES]
}

function fileFor(name) {
  return isWindows ? path.join(binDir(), `${name}.cmd`) : path.join(binDir(), name)
}

function posixShim() {
  // Tanpa top-level await: file tanpa ekstensi diperlakukan CJS oleh Node <20.19,
  // dan `await` di CJS adalah syntax error.
  return `#!/usr/bin/env node
// ${MARKER} "cmdgw install". Jangan diedit manual.
process.env.CMD_GATEWAY_DIR = ${JSON.stringify(projectDir)};
import(${JSON.stringify('file://' + shimJs)}).catch((err) => {
  process.stderr.write("cmdgw: gagal memuat gateway: " + (err && err.stack || err) + "\\n");
  process.exit(1);
});
`
}

function windowsShim() {
  return `@echo off
rem ${MARKER} "cmdgw install".
set "CMD_GATEWAY_DIR=${projectDir}"
node "${shimJs}" %*
`
}

function isOurShim(file) {
  try {
    return fs.readFileSync(file, 'utf8').slice(0, 400).includes(MARKER)
  } catch {
    return false
  }
}

export function installShim({ log = () => {} } = {}) {
  if (!fs.existsSync(shimJs)) throw new Error(`shim.js tidak ditemukan: ${shimJs}`)
  const dir = binDir()
  fs.mkdirSync(dir, { recursive: true })

  const written = []
  for (const name of SHIM_NAMES) {
    const file = fileFor(name)
    if (fs.existsSync(file) && !isOurShim(file)) {
      throw new Error(`${file} sudah ada dan bukan buatan kita — dibatalkan. Pindahkan manual jika yakin.`)
    }
    fs.writeFileSync(file, isWindows ? windowsShim() : posixShim())
    if (!isWindows) fs.chmodSync(file, 0o755)
    written.push(file)
  }

  // Bersihkan shim lama yang dulu menimpa `cmd` / `cmdc`.
  const removedLegacy = []
  for (const name of LEGACY_NAMES) {
    const file = fileFor(name)
    if (fs.existsSync(file) && isOurShim(file)) {
      fs.rmSync(file)
      removedLegacy.push(file)
    }
  }

  log(`perintah gateway dipasang: ${written.map((f) => path.basename(f)).join(', ')}`)
  if (removedLegacy.length) {
    log(`shim lama dihapus, cmd/cmdc kembali normal: ${removedLegacy.map((f) => path.basename(f)).join(', ')}`)
  }
  log('pakai: cmdgw   (atau cgw)')
  log('       cmd / cmdc tidak diubah — tetap untuk sesi Command Code')

  const onPath = (process.env.PATH || '')
    .split(path.delimiter)
    .some((p) => path.resolve(p || '.') === dir)
  if (!onPath) {
    if (isWindows) {
      log('Tambahkan ke PATH (PowerShell, sekali):')
      log(`  [Environment]::SetEnvironmentVariable("Path", "${dir};" + [Environment]::GetEnvironmentVariable("Path","User"), "User")`)
    } else {
      log(`${dir} belum ada di PATH — tambahkan lalu buka terminal baru.`)
    }
  }
  return written
}

export function uninstallShim({ log = () => {} } = {}) {
  const removed = []
  for (const name of [...SHIM_NAMES, ...LEGACY_NAMES]) {
    const file = fileFor(name)
    if (!fs.existsSync(file) || !isOurShim(file)) continue
    fs.rmSync(file)
    removed.push(file)
  }
  log(removed.length ? `shim dihapus: ${removed.map((f) => path.basename(f)).join(', ')}` : 'tidak ada shim kita terpasang')
  return removed
}

export function shimStatus() {
  return {
    dir: binDir(),
    entries: SHIM_NAMES.map((name) => {
      const file = fileFor(name)
      return { name, file, installed: fs.existsSync(file) && isOurShim(file) }
    }),
  }
}
