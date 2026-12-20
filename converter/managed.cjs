// Managed worker: conversion tokens never grant access to management routes.
const http = require('node:http')
const crypto = require('node:crypto')
const { policy } = require('./scheduler.cjs')
const net = require('node:net')
const zlib = require('node:zlib')
const { createConverterServer, maximumBytes } = require('./index.cjs')
const { convertDocument } = require('./engine.cjs')
const { validatePdf } = require('./pdf.cjs')

function textFromDocx(bytes) {
  for (let offset = 0; offset + 46 <= bytes.length; offset++) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) continue
    const length = bytes.readUInt16LE(offset + 28), name = bytes.subarray(offset + 46, offset + 46 + length).toString()
    if (name !== 'word/document.xml') continue
    const local = bytes.readUInt32LE(offset + 42), size = bytes.readUInt32LE(offset + 20)
    if (local + 30 > bytes.length || size > maximumBytes) break
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28)
    const data = bytes.subarray(start, start + size), method = bytes.readUInt16LE(offset + 10)
    const xml = method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: maximumBytes }) : data
    return xml.toString('utf8').replace(/<[^>]+>/g, '')
  }
  throw new Error('转换测试未生成可读取的 DOCX')
}

async function testRoundTrips(convert) {
  const { 写入xlsx, 读取xlsx } = require('../main/office/xlsxCodec')
  const { 写入pptx, 读取pptx } = require('../main/office/pptxCodec')
  const text = '中文测试 0012'
  const book = await 写入xlsx({ 工作表: [{ 名称: '验收', 数据: [[text, 123]] }] })
  const slides = await 写入pptx({ 页面尺寸: { 宽: 960, 高: 540 }, 幻灯片: [
    { id: 'p1', 文本框: [{ id: 't1', x: 40, y: 50, width: 700, height: 90, text, 字号: 24 }] },
  ] })
  for (const [bytes, standard, legacy, type, read] of [
    [book, 'xlsx', 'xls', 'table', 读取xlsx], [slides, 'pptx', 'ppt', 'ppt', 读取pptx],
  ]) {
    const binary = await convert(bytes, standard, legacy, type)
    const back = await convert(binary, legacy, standard, type)
    if (!JSON.stringify(await read(back)).includes(text)) throw new Error(legacy + ' 中文往返失败')
    await validatePdf(await convert(back, standard, 'pdf', type))
  }
}

async function createManagedConverter({ controlToken, origins = ['*'] } = {}) {
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(controlToken || '')) throw new Error('管理通道未配置')
  const settings = { enabled: false, concurrency: 1, policy: policy(), tokenHash: '', revision: '' }
  // 仅用于已通过 /internal/ 控制通道鉴权的请求；不落盘，也不向外返回。
  const gatewayToken=crypto.randomBytes(32).toString('base64url')
  let testing = false, lastTest = null
  const convert = convertDocument
  const engine = { id: 'seal-builtin', name: '海豹办公内置文档转换引擎',
    version: require('../package.json').version, ready: true, checkedAt: Date.now() }
  const viaGateway = Symbol('viaGateway')
  const converter = createConverterServer({ origins,
    authorize: authorization => {
      const token = /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(authorization)?.[1]
      if(token&&token.length===gatewayToken.length&&crypto.timingSafeEqual(Buffer.from(token),Buffer.from(gatewayToken)))return true
      if (!token || settings.tokenHash.length !== 64) return false
      return crypto.timingSafeEqual(crypto.createHash('sha256').update(token).digest(), Buffer.from(settings.tokenHash, 'hex'))
    }, configuration: () => ({ enabled: settings.enabled && engine.ready, accepting: !testing }),
    concurrency: () => settings.concurrency, scheduling: () => settings.policy,
    clientIp: req => req[viaGateway] ? null : ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && net.isIP(req.headers['x-real-ip'] || '') ? req.headers['x-real-ip'] : req.socket.remoteAddress,
  })
  const reply = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)) }
  const server = http.createServer(async (req, res) => {
    if (!req.url.startsWith('/internal/')) { converter.emit('request', req, res); return }
    const header = Buffer.from(req.headers.authorization || ''), expected = Buffer.from('Bearer ' + controlToken)
    if (header.length !== expected.length || !crypto.timingSafeEqual(header, expected)) { reply(res, 401, { error: '管理通道鉴权失败' }); return }
    try {
      if((req.url==='/internal/convert'&&req.method==='POST')||(req.url==='/internal/capabilities'&&req.method==='GET')){
        req[viaGateway] = true
        req.url=req.url==='/internal/convert'?'/v1/convert':'/v1/capabilities';req.headers.authorization='Bearer '+gatewayToken
        converter.emit('request',req,res);return
      }
      if (req.url === '/internal/status' && req.method === 'GET') { reply(res, 200, { engine, settings: { enabled: settings.enabled, concurrency: settings.concurrency, policy: settings.policy, revision: settings.revision }, statistics: converter.snapshot(), testing, lastTest, maximumBytes, timeoutSeconds: 90 }); return }
      if (req.url === '/internal/cancel' && req.method === 'POST') {
        let raw = ''
        for await (const chunk of req) { raw += chunk; if (raw.length > 256) throw new Error() }
        if (!converter.queue.cancel(JSON.parse(raw).id)) return reply(res, 409, {error:'任务已经结束，请刷新列表'})
        return reply(res, 200, { cancelled: true })
      }
      if (req.url === '/internal/config' && req.method === 'POST') {
        let raw = ''
        for await (const chunk of req) { raw += chunk; if (raw.length > 4096) throw new Error('配置过大') }
        const input = JSON.parse(raw)
        if (typeof input.enabled !== 'boolean' || ![1, 2].includes(input.concurrency) || !/^(?:[a-f0-9]{64})?$/.test(input.tokenHash || '') || typeof input.revision !== 'string' || input.revision.length > 80) throw new Error('配置无效')
        if (input.enabled && (!engine.ready || !input.tokenHash)) throw new Error('请先准备转换引擎和访问令牌')
        Object.assign(settings, { enabled: input.enabled, concurrency: input.concurrency, policy: policy(input.policy), tokenHash: input.tokenHash, revision: input.revision })
        converter.queue.tick()
        reply(res, 200, { applied: true }); return
      }
      if (req.url === '/internal/test' && req.method === 'POST') {
        if (!engine.ready) { reply(res, 503, { error: '转换引擎不可用' }); return }
        if (testing || converter.snapshot().pending) { reply(res, 409, { error: '已有转换任务运行，请完成后再测试' }); return }
        testing = true
        const startedAt = Date.now()
        try {
          const source = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><w:wordDocument xmlns:w="http://schemas.microsoft.com/office/word/2003/wordml"><w:body><w:p><w:r><w:t>海豹办公转换测试 0012</w:t></w:r></w:p></w:body></w:wordDocument>')
          const doc = await convert(source, 'xml', 'doc', 'word', {})
          if (!Buffer.from(doc).subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) throw new Error('DOC 二进制测试失败')
          const docx = await convert(doc, 'doc', 'docx', 'word', {})
          if (!textFromDocx(Buffer.from(docx)).includes('海豹办公转换测试 0012')) throw new Error('中文和前导零测试失败')
          await validatePdf(await convert(docx, 'docx', 'pdf', 'word', {}))
          await testRoundTrips(convert)
          lastTest = { passed: true, finishedAt: Date.now(), milliseconds: Date.now() - startedAt,
            checks: ['DOC 转 DOCX', 'XLS 转 XLSX', 'PPT 转 PPTX', '中文和前导零保留', '三类文档导出 PDF 并验证页树'] }
          reply(res, 200, lastTest)
        } catch (error) { lastTest = { passed: false, finishedAt: Date.now(), error: String(error.message).slice(0, 200) }; reply(res, 400, lastTest) }
        finally { testing = false }
        return
      }
      reply(res, 404, { error: '管理接口不存在' })
    } catch { reply(res, 400, { error: '转换配置无效' }) }
  })
  server.requestTimeout = 120000; server.headersTimeout = 15000
  server.once('close', () => converter.queue.close())
  return { server, converter }
}
if (require.main === module) createManagedConverter({ controlToken: process.env.SEAL_CONVERTER_CONTROL_TOKEN })
  .then(({ server }) => {
    process.on('SIGTERM', () => { server.close(() => process.exit(0)); server.closeIdleConnections() })
    server.listen(Number(process.env.PORT || 8298), '127.0.0.1', () => console.log('Managed document converter ready'))
  })
  .catch(() => { console.error('Managed converter startup failed'); process.exitCode = 1 })
module.exports = { createManagedConverter, textFromDocx }
