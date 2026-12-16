// 文档格式自主转换入口：全部在本地以纯 JavaScript 完成，不调用外部办公程序。
const JSZip = require('jszip')
const 格式列表 = require('../../documentFormats.json')
const { 读取文字模型, 写入文字格式, 文字输入扩展, 文字输出扩展 } = require('./wordFormats')
const { 表格输入扩展, 表格输出扩展, 读取表格为标准xlsx, 写入表格格式, 读取工作簿, 表格转数据, 读取表格页面方向 } = require('./tableFormats')
const { 读取演示模型, 写入演示格式, 演示输入扩展, 演示输出扩展 } = require('./presentationFormats')
const { 文字模型转Pdf, 表格数据转Pdf, 演示模型转Pdf } = require('./pdfRender')

const 标准扩展 = { word: 'docx', table: 'xlsx', ppt: 'pptx' }
const 模板内容类型 = {
  dotx: ['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml'],
  xltx: ['/xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml'],
  potx: ['/ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml'],
  ppsx: ['/ppt/presentation.xml', 'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml'],
}
const 最大字节 = 100 * 1024 * 1024

function 兼容读取警告() { return [] }
async function 转换模板OOXML(字节, 输出扩展) {
  const 声明 = 模板内容类型[输出扩展]
  const 压缩包 = await JSZip.loadAsync(字节)
  const 文件 = 压缩包.file('[Content_Types].xml')
  if (!文件) throw new Error('文档缺少格式声明')
  const [部件, 类型] = 声明
  const 内容 = await 文件.async('string')
  if (!内容.includes(部件)) throw new Error('文档正文类型与扩展名不一致')
  压缩包.file('[Content_Types].xml', 内容.replace(/<Override\b[^>]*>/g, 块 => 块.includes(`PartName="${部件}"`) ? 块.replace(/ContentType="[^"]+"/, `ContentType="${类型}"`) : 块))
  return Buffer.from(await 压缩包.generateAsync({ type: 'nodebuffer' }))
}
function 校验格式(输入扩展, 输出扩展, 类型) {
  if (!['word', 'table', 'ppt'].includes(类型)) throw new Error('文档转换格式无效')
  const 来源 = 格式列表.find(项 => 项.extension === 输入扩展)
  const 目标 = 格式列表.find(项 => 项.extension === 输出扩展)
  if (!来源 || !目标) throw new Error('文档转换格式无效')
  const 来源有效 = 来源.type === 类型 || (输入扩展 === 'xml' && ['word', 'table'].includes(类型))
  const 目标有效 = 目标.type === 类型 || 输出扩展 === 'pdf'
  if (!来源有效 || !目标有效) throw new Error('文档转换格式无效')
  if (目标.readOnlySource) throw new Error('该格式含宏、加载项或二进制内容，不能直接回写，请另存为普通文档格式')
  if (['xml', 'mht', 'mhtml', 'prn'].includes(输出扩展)) throw new Error('这种格式需要专用写入处理，请使用对应的保存入口')
  if (输出扩展 === 'pdf') {
    const 来源集合 = 类型 === 'word' ? 文字输入扩展 : 类型 === 'table' ? 表格输入扩展 : 演示输入扩展
    if (输入扩展 !== 标准扩展[类型] && !来源集合.has(输入扩展)) throw new Error('文档转换格式无效')
    return
  }
  const 输入集合 = 类型 === 'word' ? 文字输入扩展 : 类型 === 'table' ? 表格输入扩展 : 演示输入扩展
  const 输出集合 = 类型 === 'word' ? 文字输出扩展 : 类型 === 'table' ? 表格输出扩展 : 演示输出扩展
  if (!输入集合.has(输入扩展) || !(输出扩展 === 标准扩展[类型] || 输出集合.has(输出扩展) || 模板内容类型[输出扩展])) throw new Error('文档转换格式无效')
}
async function 转换文档(bytes, 输入扩展, 输出扩展, 类型, 选项 = {}) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes ?? [])
  if (!bytes.length) throw new Error('文件内容为空，无法转换')
  if (bytes.length > 最大字节) throw new Error('单个文件不能超过 100 MiB')
  if (选项?.signal?.aborted) throw new Error('文档转换已取消')
  校验格式(输入扩展, 输出扩展, 类型)
  if (模板内容类型[输出扩展]) {
    const 标准 = 标准扩展[类型]
    const 标准字节 = 输入扩展 === 标准 ? bytes : await 转换文档(bytes, 输入扩展, 标准, 类型, 选项)
    return 转换模板OOXML(标准字节, 输出扩展)
  }
  if (类型 === 'word') {
    const { 模型 } = await 读取文字模型(bytes, 输入扩展)
    if (选项?.signal?.aborted) throw new Error('文档转换已取消')
    if (输出扩展 === 'pdf') return 文字模型转Pdf(模型, 选项)
    return 写入文字格式(模型, 输出扩展)
  }
  if (类型 === 'table') {
    if (输出扩展 === 'pdf') {
      const 标准字节 = 输入扩展 === 'xlsx' ? bytes : await 读取表格为标准xlsx(bytes, 输入扩展)
      const 工作簿 = 读取工作簿(标准字节, 'xlsx')
      const 横向 = await 读取表格页面方向(标准字节)
      return 表格数据转Pdf(表格转数据(工作簿), { ...选项, 横向 })
    }
    if (输出扩展 === 'xlsx') {
      if (输入扩展 === 'xlsx') return bytes
      return 读取表格为标准xlsx(bytes, 输入扩展)
    }
    if (输入扩展 === 'xlsx') return 写入表格格式(bytes, 输出扩展)
    const 标准字节 = await 读取表格为标准xlsx(bytes, 输入扩展)
    return 写入表格格式(标准字节, 输出扩展)
  }
  if (类型 === 'ppt') {
    const { 模型 } = await 读取演示模型(bytes, 输入扩展)
    if (选项?.signal?.aborted) throw new Error('文档转换已取消')
    if (输出扩展 === 'pdf') return 演示模型转Pdf(模型, 选项)
    return 写入演示格式(模型, 输出扩展)
  }
  throw new Error('文档转换格式无效')
}
module.exports = { 转换文档, 兼容读取警告 }
