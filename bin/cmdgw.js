#!/usr/bin/env node
// Launcher untuk pemasangan npm global: `npm i -g cmd-gateway`.
// npm membuat cmdgw.cmd di Windows secara otomatis dari entry "bin" ini.
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const entry = path.join(path.dirname(here), 'src', 'index.js')

import(pathToFileURL(entry).href).catch((err) => {
  process.stderr.write(`cmdgw: gagal memuat gateway: ${(err && err.stack) || err}\n`)
  process.exit(1)
})
