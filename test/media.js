import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { classify, mimeFor, resolveWithin } from '../src/media.js'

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

check('classify gambar', classify('a.PNG') === 'image')
check('classify video', classify('clip.mp4') === 'video')
check('classify audio', classify('voice.ogg') === 'audio')
check('classify dokumen', classify('laporan.pdf') === 'document')
check('classify ekstensi asing → dokumen', classify('file.bin') === 'document')
check('mime png', mimeFor('x.png') === 'image/png')
check('mime asing', mimeFor('x.zzz') === 'application/octet-stream')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cmdgw-media-'))
fs.writeFileSync(path.join(root, 'hasil.png'), 'gambar')
fs.mkdirSync(path.join(root, 'sub'))
fs.writeFileSync(path.join(root, 'sub', 'catatan.md'), '# catatan')

{
  const res = resolveWithin(root, 'hasil.png')
  check('resolve file di root', res.path === path.join(root, 'hasil.png'))
  check('resolve mengembalikan jenis', res.kind === 'image')
  check('resolve mengembalikan nama', res.name === 'hasil.png')
}

{
  const res = resolveWithin(root, 'sub/catatan.md')
  check('resolve file di subfolder', res.kind === 'document' && res.name === 'catatan.md')
}

for (const bad of ['../etc/passwd', '../../secret.txt', 'sub/../../luar.txt']) {
  let code = null
  try {
    resolveWithin(root, bad)
  } catch (err) {
    code = err.code
  }
  check(`tolak path keluar: ${bad}`, code === 'OUTSIDE_WORKDIR', String(code))
}

{
  let code = null
  try {
    resolveWithin(root, path.join(os.tmpdir(), 'luar.txt'))
  } catch (err) {
    code = err.code
  }
  check('tolak path absolut di luar root', code === 'OUTSIDE_WORKDIR', String(code))
}

{
  let code = null
  try {
    resolveWithin(root, 'tidak-ada.png')
  } catch (err) {
    code = err.code
  }
  check('tolak file tidak ada', code === 'MISSING_FILE', String(code))
}

{
  let code = null
  try {
    resolveWithin(root, 'sub')
  } catch (err) {
    code = err.code
  }
  check('tolak direktori', code === 'MISSING_FILE', String(code))
}

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
