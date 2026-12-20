// 使用和后端部署相同的依赖与引擎构建，压测服务只监听临时回环端口。
const { stageConverter } = require('./deploy-backend.cjs')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seal-stress-'))
const app = path.join(dir, 'app')
try {
  stageConverter(app)
  for (const flags of [[], ['--dual']]) {
    execFileSync(process.execPath, ['converter/stress.cjs', ...flags], {
      cwd: app, stdio: 'inherit', windowsHide: true, timeout: 480000,
    })
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
