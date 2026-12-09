import fs from 'node:fs'
import path from 'node:path'

const KINDS = {
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif'],
  video: ['.mp4', '.mov', '.mkv', '.webm', '.3gp'],
  audio: ['.ogg', '.mp3', '.m4a', '.wav', '.opus', '.aac'],
  document: ['.pdf', '.txt', '.md', '.json', '.csv', '.zip', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx'],
}

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.3gp': 'video/3gpp',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
}

export function classify(file) {
  const ext = path.extname(String(file || '')).toLowerCase()
  for (const [kind, exts] of Object.entries(KINDS)) {
    if (exts.includes(ext)) return kind
  }
  return 'document'
}

export function mimeFor(file) {
  return MIME[path.extname(String(file || '')).toLowerCase()] || 'application/octet-stream'
}

// Selesaikan path di dalam workdir. Melempar error bila keluar folder kerja,
// sehingga agent tidak bisa menyuruh bot mengirim file sembarang.
export function resolveWithin(root, input) {
  const base = path.resolve(root)
  const target = path.resolve(base, String(input || ''))
  const rel = path.relative(base, target)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    const err = new Error('outside')
    err.code = 'OUTSIDE_WORKDIR'
    throw err
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    const err = new Error('missing')
    err.code = 'MISSING_FILE'
    throw err
  }
  return { path: target, kind: classify(target), mime: mimeFor(target), name: path.basename(target) }
}
