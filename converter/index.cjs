// Independent, authenticated document conversion service. Never accepts file paths or URLs.
const http = require('node:http')
const crypto = require('node:crypto')
const formats = require('./formats.cjs')
const { isolatedConvert } = require('./worker.cjs')
const { Scheduler, policy, failure } = require('./scheduler.cjs')
const { validatePdf } = require('./pdf.cjs')
const maximumBytes = 20 * 1024 * 1024
const bodyLimit = Math.ceil(maximumBytes / 3) * 4 + 4096
const standard = { word: 'docx', table: 'xlsx', ppt: 'pptx' }
const templates = new Set(['dotx', 'xltx', 'potx', 'ppsx'])

function validateConversion(input) {
  if (!input || typeof input !== 'object') throw new Error('转换请求无效')
  const source = formats.find(f => f.extension === input.inputFormat)
  const target = formats.find(f => f.extension === input.outputFormat)
  if (!source || !target || !standard[input.type] || (source.type !== input.type && source.extension !== 'xml') || (target.type !== input.type && target.extension !== 'pdf') || target.readOnlySource) throw new Error('转换格式不受支持')
  if (!target.outputFilter && target.extension !== standard[input.type] && target.extension !== 'pdf' && !templates.has(target.extension)) throw new Error('此格式由应用本地保存')
  if (['xml', 'mhtml', 'prn'].includes(target.outputFilter)) throw new Error('此格式由应用本地保存')
  if (typeof input.data !== 'string' || input.data.length > bodyLimit || input.data.length % 4 !== 0) throw new Error('文件数据无效或超过 20 MiB')
  const bytes = Buffer.from(input.data, 'base64')
  if (!bytes.length || bytes.length > maximumBytes || bytes.toString('base64') !== input.data) throw new Error('文件数据无效或超过 20 MiB')
  return { ...input, bytes }
}
function readInput(req, signal) {
  return new Promise((resolve,reject) => {
    const chunks = []
    let size = 0
    const cleanup = () => {
      req.off('data', data)
      req.off('end', end)
      req.off('error', fail)
      signal.removeEventListener('abort', abort)
    }
    const fail = error => { cleanup(); reject(error) }
    const abort = () => fail(signal.reason)
    const data = chunk => {
      size += chunk.length
      if (size > bodyLimit) return fail(failure(413, '文件超过 20 MiB'))
      chunks.push(chunk)
    }
    const end = () => {
      cleanup()
      try {
        const {bytes, inputFormat, outputFormat, type} = validateConversion(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        resolve({bytes, inputFormat, outputFormat, type})
      } catch (error) { reject(error) }
    }
    signal.addEventListener('abort', abort, {once:true})
    req.on('data', data).once('end', end).once('error', fail)
  })
}

function createConverterServer({ token, origins = ['*'], convert, concurrency = 2, scheduling, sample, authorize, configuration = () => ({ enabled: true }), clientIp = req => req.socket.remoteAddress, onJob = () => {} } = {}) {
  if (!authorize && (typeof token !== 'string' || token.length < 32 || !/^[A-Za-z0-9_-]+$/.test(token))) throw new Error('转换服务访问令牌需至少 32 位随机字母或数字')
  const queue = new Scheduler(() => {
    const limit = typeof concurrency === 'function' ? concurrency() : concurrency
    return {concurrency: limit, policy: scheduling ? scheduling() : policy({capacity: convert ? limit : 20})}
  }, sample)
  let totalMs = 0, longestMs = 0
  const snapshot = { startedAt: Date.now(), succeeded: 0, failed: 0, rejected: 0, inputBytes: 0, outputBytes: 0, recent: [] }
  const record = job => { snapshot.recent.unshift(job); snapshot.recent.length = Math.min(snapshot.recent.length, 100); try { onJob({ ...job }) } catch { console.error('Converter metadata recording failed') } }
  const clients = new Map()
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin
    const allowedOrigin = !origin || origins.includes('*') || origins.includes(origin)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (origin && allowedOrigin) { res.setHeader('Access-Control-Allow-Origin', origins.includes('*') ? '*' : origin); res.setHeader('Vary', 'Origin') }
    const reply = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)) }
    if (!allowedOrigin) { reply(403, { error: '不允许的客户端来源' }); return }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.writeHead(204); res.end(); return
    }
    const supplied = Buffer.from(req.headers.authorization || ''), expected = Buffer.from('Bearer ' + token)
    if (authorize ? !authorize(req.headers.authorization || '') : supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) { reply(401, { error: '转换服务令牌无效' }); return }
    if (!configuration().enabled) { reply(503, { error: '文档转换服务尚未启用，请联系管理员' }); return }
    if (req.url === '/v1/capabilities' && req.method === 'GET') {
      reply(200, { protocol: 'seal-office-converter/1', maximumBytes, inputs: formats.filter(f => standard[f.type]).map(f => f.extension), outputs: [...formats.filter(f => standard[f.type] && !f.readOnlySource && (f.outputFilter || f.extension === standard[f.type] || templates.has(f.extension)) && !['xml','mhtml','prn'].includes(f.outputFilter)).map(f => f.extension), 'pdf'] }); return
    }
    if (req.url !== '/v1/convert' || req.method !== 'POST') { reply(404, { error: '接口不存在' }); return }
    const client = clientIp(req), now = Date.now()
    for (const [key, record] of clients) if (now - record.start >= 60000) clients.delete(key)
    const rate = clients.get(client) || { start: now, count: 0 }; clients.set(client, rate)
    const accepting = configuration().accepting !== false
    if (!accepting || (client !== null && ++rate.count > 20) || queue.pending >= queue.settings().policy.capacity) { snapshot.rejected++; reply(429, { error: '转换服务繁忙，请稍后重试' }); return }
    if (Number(req.headers['content-length']) > bodyLimit) { reply(413, { error: '文件超过 20 MiB' }); req.resume(); return }
    const job = { id: crypto.randomUUID() }
    const cancel = () => queue.cancel(job.id)
    const closed = () => { if (!res.writableEnded) cancel() }
    req.once('aborted', cancel)
    res.once('close', closed)
    // 等到获取执行槽后才消费正文，让背压留在 HTTP 连接，不在内存中展开 20 份 JSON。
    try {
      const output = await queue.submit(job, async signal => {
        const input = await readInput(req, signal)
        Object.assign(job, { inputFormat: input.inputFormat, outputFormat: input.outputFormat, type: input.type, inputBytes: input.bytes.length })
        if (!convert) return isolatedConvert(input, signal)
        const bytes = await convert(input.bytes, input.inputFormat, input.outputFormat, input.type, {signal})
        if (!bytes?.length || bytes.length > maximumBytes) throw new Error('转换结果为空或超过 20 MiB')
        if (input.outputFormat === 'pdf') await validatePdf(bytes)
        return bytes
      })
      const milliseconds = Date.now() - job.queuedAt
      totalMs += milliseconds
      longestMs = Math.max(longestMs, milliseconds)
      snapshot.succeeded++
      snapshot.inputBytes += job.inputBytes
      snapshot.outputBytes += output.length
      record({ ...job, status: 'succeeded', outputBytes: output.length, finishedAt: Date.now(), milliseconds })
      if (!res.destroyed) reply(200, { data: output.toString('base64'), outputFormat: job.outputFormat })
    } catch (error) {
      snapshot.failed++
      const message = error instanceof SyntaxError ? '请求数据无效' : error.message || '文档转换失败'
      if (job.inputFormat) record({ ...job, status: 'failed', finishedAt: Date.now(), milliseconds: Date.now() - job.queuedAt, error: message.slice(0, 200) })
      if (!res.headersSent && !res.destroyed) reply(error.status || 400, { error: message })
      if (!req.complete) req.resume()
    } finally {
      req.off('aborted', cancel)
      res.off('close', closed)
    }
  })
  server.queue = queue
  server.once('close', () => queue.close())
  server.requestTimeout = 120000; server.headersTimeout = 15000; server.keepAliveTimeout = 5000
  server.snapshot = () => ({ ...snapshot, recent: snapshot.recent.map(job => ({ ...job })), ...queue.view(), longestMs, averageMs: snapshot.succeeded ? Math.round(totalMs / snapshot.succeeded) : 0 })
  return server
}
if (require.main === module) {
  const server = createConverterServer({ token: process.env.SEAL_CONVERTER_TOKEN, origins: (process.env.SEAL_CONVERTER_ORIGINS || '*').split(',') })
  const port = Number(process.env.PORT || 8298), host = process.env.HOST || '127.0.0.1'
  server.listen(port, host, () => process.stdout.write(`海豹办公文档转换服务：${host}:${port}\n`))
}
module.exports = { createConverterServer, validateConversion, maximumBytes,bodyLimit }
