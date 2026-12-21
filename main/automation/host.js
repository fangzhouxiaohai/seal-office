const { BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { pathToFileURL } = require('url')
const { validate, catalog, runPDF, check, limit, verifyRoundTrip } = require('./protocol')

// Windows GUI 子进程没有可靠的标准输入，使用随机命名的单连接管道。
function receive(key, dir) {
  const name = require('crypto').createHash('sha256').update(key).digest('hex')
  const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\seal-' + name : path.join(dir, 'task.sock')
  if (process.platform !== 'win32') {
    const stat = require('fs').lstatSync(dir)
    check(stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 0o077), '任务目录权限错误')
  }
  return new Promise((resolve, reject) => {
    const server = require('net').createServer((socket) => {
      server.close()
      const chunks = []
      let size = 0
      socket.on('error', () => reject(new Error('管道断开')))
      socket.on('data', (chunk) => {
        size += chunk.length
        if (size > 14 * 1024 * 1024) return socket.destroy(new Error('任务过大'))
        chunks.push(chunk)
        if (chunk.at(-1) === 10) {
          socket.pause()
          resolve({ socket, raw: Buffer.concat(chunks) })
        }
      })
    })
    server.once('error', reject)
    server.listen(pipe)
  })
}

async function edit(job) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'seal-job',
      webSecurity: true,
      devTools: false,
    },
  })
  const wc = win.webContents
  const url = pathToFileURL(path.join(__dirname, '../../dist/automation.html')).href
  const assets = new URL('assets/', url).href
  wc.session.setPermissionRequestHandler((_wc, _p, done) => done(false))
  wc.session.setPermissionCheckHandler(() => false)
  wc.session.on('will-download', (e) => e.preventDefault())
  wc.session.webRequest.onBeforeRequest((r, done) =>
    done({
      cancel: !(
        (r.url === url && r.resourceType === 'mainFrame') ||
        (r.url.startsWith(assets) && ['script', 'stylesheet'].includes(r.resourceType))
      ),
    }),
  )
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  return new Promise((resolve, reject) => {
    const trusted = (e) => e.sender === wc && e.senderFrame === wc.mainFrame && e.senderFrame.url === url
    ipcMain.handleOnce('seal:take', (e) => {
      check(trusted(e))
      return job
    })
    ipcMain.once('seal:finish', (e, result) => {
      if (!trusted(e) || result?.error) reject(new Error(result?.error || '调用来源错误'))
      else resolve(result)
    })
    wc.on('render-process-gone', () => reject(new Error('编辑器异常退出')))
    win.loadURL(url).catch(reject)
  })
}

async function execute(req) {
  if (req.format === 'capabilities') return { catalog }
  const save = req.steps.some((s) => !['read', 'values', 'sheet', 'slide', 'box'].includes(s.op))
  if (req.format === 'pdf') {
    const { bytes, summary } = await runPDF(req)
    return { summary, data: save ? bytes.toString('base64') : undefined }
  }
  const [read, write] = {
    docx: [require('../office/docxReader').读取docx, require('../office/docxWriter').生成docx],
    pptx: [require('../office/pptxCodec').读取pptx, require('../office/pptxCodec').写入pptx],
    xlsx: [require('../office/xlsxCodec').读取xlsx, require('../office/xlsxCodec').写入xlsx],
  }[req.format]
  let source
  if (req.data) {
    const bytes = Buffer.from(req.data, 'base64')
    const zip = await require('jszip').loadAsync(bytes)
    let total = 0
    const entries = Object.values(zip.files)
    check(entries.length <= 4000, '文件条目过多')
    for (const entry of entries) {
      if (entry.dir) continue
      total += entry._data?.uncompressedSize ?? 0
      check(
        total <= 64 * 1024 * 1024 && !/vbaProject|_xmlsignatures|activeX|embeddings/i.test(entry.name),
        '文件过大或包含受限对象',
      )
    }
    source = await read(bytes)
    if (save) check(!source.警告?.length, '导入存在兼容风险，已停止写入。' + (source.警告 || []).join('、'))
  }
  for (const step of req.steps)
    if (step.op === 'image') {
      step.mime = 'image/' + require('../office/imageData').解码图片数据(step.data).格式
      step.id = require('crypto').createHash('sha256').update(Buffer.from(step.data, 'base64')).digest('hex')
    }
  const { model, summary } = await edit({ format: req.format, steps: req.steps, source, save })
  const result = { summary, warnings: source?.警告 || [] }
  if (save) {
    check(model && !model.未覆盖?.length, '包含不支持保存的内容')
    const bytes = Buffer.from(await write(model))
    check(bytes.length <= limit, '结果超过 8 MiB')
    const reopened = await read(bytes)
    verifyRoundTrip(req.format, model, reopened)
    check(!reopened.警告?.length, '回读存在兼容风险。' + (reopened.警告 || []).join('、'))
    result.data = bytes.toString('base64')
  }
  return result
}

exports.start = async (app) => {
  const key = process.env.SEAL_AUTOMATION_NONCE
  delete process.env.SEAL_AUTOMATION_NONCE
  if (
    !['win32', 'linux', 'darwin'].includes(process.platform) ||
    !/^[a-f0-9]{64}$/.test(key || '') ||
    !app.commandLine.hasSwitch('user-data-dir')
  )
    return app.exit(2)
  setTimeout(() => app.exit(3), 45000).unref()
  const connection = await receive(key, app.commandLine.getSwitchValue('user-data-dir')).catch(() => null)
  if (!connection) return app.exit(2)
  const { socket, raw } = connection
  let authenticated = false
  function send(value) {
    socket.end(JSON.stringify({ nonce: authenticated ? key : undefined, ...value }) + '\n', () =>
      app.exit(value.ok ? 0 : 1),
    )
  }
  try {
    const body = JSON.parse(raw.toString('utf8'))
    authenticated = body?.nonce === key
    const req = validate(body, key)
    await app.whenReady()
    send({ ok: true, ...(await execute(req)) })
  } catch (err) {
    send({ ok: false, error: String(err.message).slice(0, 500) })
  }
}
