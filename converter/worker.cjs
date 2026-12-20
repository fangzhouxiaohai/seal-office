const { fork } = require('node:child_process')
const { failure } = require('./scheduler.cjs')

// 每份文档使用独立进程。只传校验后的格式和二进制，管理凭据不会传给子进程。
function isolatedConvert(input, signal, onStart) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = fork(__filename, [], {
      execArgv: ['--max-old-space-size=384', '--max-semi-space-size=8'],
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, SEAL_PDF_FONT_PATH: process.env.SEAL_PDF_FONT_PATH },
      serialization: 'advanced', windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    const stop = () => child.kill('SIGKILL')
    let result, failed = false
    signal.addEventListener('abort', stop, { once: true })
    child.once('message', message => { result = message })
    child.on('error', () => { failed = true; if (child.pid && !child.killed) stop() })
    child.once('close', code => {
      signal.removeEventListener('abort', stop)
      if (signal.aborted) return reject(signal.reason)
      if (code !== 0 || failed || !result) {
        return reject(Object.assign(failure(503, '转换进程异常退出，已释放资源，请重试或拆分文件'), { crashed: true }))
      }
      if (result.error) return reject(failure(400, result.error))
      resolve(result.output)
    })
    child.send(input, error => { if (error && !child.killed) stop() })
    onStart?.(child)
  })
}

if (require.main === module) {
  process.once('message', async ({bytes, inputFormat, outputFormat, type}) => {
    const { convertDocument } = require('./engine.cjs')
    const { validatePdf } = require('./pdf.cjs')
    try {
      const output = await convertDocument(bytes, inputFormat, outputFormat, type)
      if (!output?.length || output.length > 20 * 1024 * 1024) throw new Error('转换结果为空或超过 20 MiB')
      if (outputFormat === 'pdf') await validatePdf(output)
      process.send({output}, () => process.disconnect())
    } catch (error) {
      const message = /[\u4e00-\u9fff]/.test(error.message) ? error.message.slice(0,150) : '文档内容无效，请检查文件格式后重试'
      process.send({error: message}, () => process.disconnect())
    }
  })
}

module.exports = { isolatedConvert }
