#!/usr/bin/env node
// `cmdgw` / `cgw` — CLI gateway Command Code.
//
// Nama ini khusus untuk gateway, jadi tidak ada passthrough dan tidak ada
// pencarian binary lain. `cmd` / `cmdc` tetap milik Command Code sendiri dan
// tidak pernah disentuh shim ini.
//
// Cara pakai:
//   cmdgw              mulai (scan QR)
//   cmdgw install      pasang autostart
//   cmdgw start|stop|status|logs|restart|uninstall
//   cmdgw approve <kode> | pending | users | revoke <id>

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const selfDir = path.dirname(fs.realpathSync(fileURLToPath(import.meta.url)))

// Repo gateway: CMD_GATEWAY_DIR (diset installer) atau induk dari src/bin
const projectDir = process.env.CMD_GATEWAY_DIR || path.dirname(path.dirname(selfDir))
const entry = path.join(projectDir, 'src', 'index.js')

if (!fs.existsSync(entry)) {
  process.stderr.write(
    `cmdgw: tidak menemukan ${entry}\n` +
      `Set CMD_GATEWAY_DIR ke folder cmd-gateway, lalu coba lagi.\n`
  )
  process.exit(1)
}

const argv = process.argv.slice(2)

// `cmdgw` tanpa argumen = mulai gateway di foreground.
const child = spawn(process.execPath, [entry, ...argv], {
  stdio: 'inherit',
  env: { ...process.env, NO_COLOR: process.env.NO_COLOR ?? '' },
})

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 0)
})

child.on('error', (err) => {
  process.stderr.write(`cmdgw: gagal menjalankan gateway: ${err.message}\n`)
  process.exit(1)
})
