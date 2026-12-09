import path from 'node:path'
import os from 'node:os'
import { windowsPlan, windowsPaths } from '../src/service.js'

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

const projectDir = path.join(os.tmpdir(), 'cmdgw-win', 'commandcode-gateway')
const plan = windowsPlan({ projectDir, configFile: 'C:\\Users\\me\\.cmd-gateway\\config.json' })
const paths = windowsPaths(projectDir)

check('task name', plan.taskName === 'cmd-gateway')
check('run.cmd di data', plan.runPath === paths.runPath && plan.runPath.endsWith('run.cmd'))
check('log di data', plan.logPath === paths.logPath && plan.logPath.endsWith('gateway.log'))
check('env.cmd di data', plan.envPath === paths.envPath && plan.envPath.endsWith('env.cmd'))

check('run.cmd diawali @echo off', plan.runCmd.startsWith('@echo off\r\n'))
check('run.cmd pindah ke projectDir', plan.runCmd.includes(`cd /d "${projectDir}"`))
check('run.cmd memuat env bila ada', plan.runCmd.includes(`if exist "${plan.envPath}" call "${plan.envPath}"`))
check('run.cmd menjalankan entry gateway', plan.runCmd.includes(`"${path.join(projectDir, 'src', 'index.js')}" run`))
check('run.cmd meneruskan --config', plan.runCmd.includes('--config "C:\\Users\\me\\.cmd-gateway\\config.json"'))
check('run.cmd mengalihkan log', plan.runCmd.includes(`>> "${plan.logPath}" 2>&1`))
check('run.cmd berakhir newline', plan.runCmd.endsWith('\r\n'))

check('schtasks create ONLOGON', plan.createArgs.includes('/SC') && plan.createArgs.includes('ONLOGON'))
check('schtasks create /F', plan.createArgs.includes('/F'))
check('schtasks create /TN benar', plan.createArgs[plan.createArgs.indexOf('/TN') + 1] === 'cmd-gateway')
check('schtasks create /TR mengarah ke run.cmd', plan.createArgs[plan.createArgs.indexOf('/TR') + 1] === `"${plan.runPath}"`)
check('schtasks run', plan.runArgs.includes('/Run') && plan.runArgs.includes('cmd-gateway'))
check('schtasks end', plan.endArgs.includes('/End'))
check('schtasks delete /F', plan.deleteArgs.includes('/Delete') && plan.deleteArgs.includes('/F'))
check('query memakai /TN', plan.queryArgs.includes('/TN'))
check('powershell query State', plan.psQuery.includes('Get-ScheduledTask') && plan.psQuery.includes('cmd-gateway'))

console.log(`\n${pass} ok, ${fail} fail`)
process.exit(fail ? 1 : 0)
