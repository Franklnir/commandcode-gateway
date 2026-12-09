import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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

const isWindows = process.platform === 'win32'
const srcDir = path.dirname(fileURLToPath(import.meta.url))
const projectDir = path.dirname(srcDir)
const shimJs = path.join(projectDir, 'src', 'bin', 'shim.js')

check('shim.js ada', fs.existsSync(shimJs))

const shimSrc = fs.readFileSync(shimJs, 'utf8')
const installSrc = fs.readFileSync(path.join(projectDir, 'src', 'bin', 'install-shim.js'), 'utf8')

// ---------- spawn lintas platform ----------
// `cmdc` dipasang npm sebagai cmdc.cmd di Windows; spawn native (shell:false)
// hanya mencari .exe/.com, jadi cross-spawn wajib dipakai.
const runnerSrc = fs.readFileSync(path.join(projectDir, 'src', 'runner.js'), 'utf8')
const cliSrc = fs.readFileSync(path.join(projectDir, 'src', 'cli.js'), 'utf8')
check('runner memakai cross-spawn', /from 'cross-spawn'/.test(runnerSrc))
check('cli memakai cross-spawn', /from 'cross-spawn'/.test(cliSrc))
check('runner tidak spawn cmd lewat node:child_process', !/import \{ spawn \} from 'node:child_process'/.test(runnerSrc))
check('cli tidak spawn cmd lewat node:child_process', !/import \{ spawn \} from 'node:child_process'/.test(cliSrc))

// ---------- desain: cmd / cmdc tidak pernah ditimpa ----------
check('nama shim cmdgw & cgw', installSrc.includes("const SHIM_NAMES = ['cmdgw', 'cgw']"))
check('SHIM_NAMES tidak memuat cmd', !/SHIM_NAMES\s*=\s*\[[^\]]*'cmd'/.test(installSrc))
check('ada pembersihan shim lama', installSrc.includes('LEGACY_NAMES'))
check('shim tanpa passthrough', !shimSrc.includes('findRealCmd'))
check('shim tidak membaca PATH', !shimSrc.includes('process.env.PATH'))
check('shim menunjuk entry gateway', shimSrc.includes("'src', 'index.js'"))
check('shim POSIX tanpa top-level await', !/^await /m.test(installSrc.match(/function posixShim\(\)[\s\S]*?\n\}/)?.[0] || ''))

// ---------- paket npm: bin launcher ----------
const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'))
const launcher = path.join(projectDir, 'bin', 'cmdgw.js')
check('bin/cmdgw.js ada', fs.existsSync(launcher))
check('package.json bin cmdgw', pkg.bin?.cmdgw === 'bin/cmdgw.js')
check('package.json bin cgw', pkg.bin?.cgw === 'bin/cmdgw.js')
check('package.json tidak private', pkg.private !== true)
check('files memuat bin', Array.isArray(pkg.files) && pkg.files.includes('bin'))
check('files memuat src', Array.isArray(pkg.files) && pkg.files.includes('src'))
check('lisensi MIT', pkg.license === 'MIT')
check('repo menunjuk GitHub', /commandcode-gateway/.test(pkg.repository?.url || ''))
check('engines >= 20.11', /20\.11/.test(pkg.engines?.node || ''))
check('launcher mengimpor src/index.js', /src['"],\s*['"]index\.js/.test(fs.readFileSync(launcher, 'utf8')))
check('launcher tanpa top-level await', !/^await /m.test(fs.readFileSync(launcher, 'utf8')))

// ---------- shim menjalankan gateway ----------
if (!isWindows) {
  const out = spawnSync(process.execPath, [shimJs, '--help'], {
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, CMD_GATEWAY_DIR: projectDir },
  })
  check('cmdgw --help berjalan', out.status === 0, `exit ${out.status} ${out.stderr || ''}`)
  check('bantuan menyebut cmdgw', /cmdgw/.test(out.stdout || ''))
  check('bantuan menyebut cgw', /cgw/.test(out.stdout || ''))

  const st = spawnSync(process.execPath, [shimJs, 'status'], {
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, CMD_GATEWAY_DIR: projectDir },
  })
  check('cmdgw status berjalan', st.status === 0, `exit ${st.status}`)
  check('status menampilkan shim', /shim\s*:/.test(st.stdout || ''))

  // tanpa env → tebak dari lokasi file
  const guess = spawnSync(process.execPath, [shimJs, '--help'], {
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, CMD_GATEWAY_DIR: '' },
  })
  check('tanpa CMD_GATEWAY_DIR tetap jalan', guess.status === 0, `exit ${guess.status}`)

  // entry hilang → pesan jelas
  const gone = spawnSync(process.execPath, [shimJs, '--help'], {
    encoding: 'utf8',
    timeout: 30000,
    env: { ...process.env, CMD_GATEWAY_DIR: '/nonexistent/cmd-gateway' },
  })
  check('entry hilang exit 1', gone.status === 1, `exit ${gone.status}`)
  check('entry hilang menjelaskan', /tidak menemukan/.test(gone.stderr || ''))
  check('entry hilang menyebut CMD_GATEWAY_DIR', /CMD_GATEWAY_DIR/.test(gone.stderr || ''))
}

// ---------- install/uninstall ----------
{
  const mod = await import('../src/bin/install-shim.js')
  const dir = mod.binDir()
  check('binDir masuk akal', typeof dir === 'string' && dir.length > 0, dir)
  check('shimNames hanya cmdgw & cgw', JSON.stringify(mod.shimNames()) === JSON.stringify(['cmdgw', 'cgw']))
  const st = mod.shimStatus()
  check('status 2 entri', st.entries.length === 2)
  check('status menyebut cmdgw', st.entries.some((e) => e.name === 'cmdgw'))
  check('status tidak menyebut cmd', !st.entries.some((e) => e.name === 'cmd'))
  check('ada penjagaan file asing', installSrc.includes('bukan buatan kita'))
}

// ---------- cmd asli tetap utuh ----------
if (!isWindows) {
  const which = spawnSync('sh', ['-c', 'command -v cmd'], { encoding: 'utf8' })
  const resolved = (which.stdout || '').trim()
  check('cmd bukan milik kita', !/\.local\/bin\/cmd$/.test(resolved), resolved)
  if (resolved) {
    const help = spawnSync(resolved, ['--help'], { encoding: 'utf8', timeout: 60000 })
    check('cmd asli tetap Command Code', /Command Code/i.test(help.stdout || ''))
  }
}

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
