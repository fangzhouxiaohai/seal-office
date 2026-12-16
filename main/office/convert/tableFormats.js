// 表格兼容格式转换：使用内置 SheetJS 引擎读写 XLS、ODS、DBF、DIF、SYLK 与旧版 XML 表格。
const XLSX = require('xlsx')
const JSZip = require('jszip')
const { 解码文本 } = require('../../textCodec')

const 表格输入扩展 = new Set(['xlsx', 'xls', 'xlt', 'xlsb', 'xla', 'ods', 'ots', 'fods', 'dbf', 'dif', 'slk', 'xml'])
const 表格输出扩展 = new Set(['xls', 'xlt', 'ods', 'ots', 'fods', 'dbf', 'dif', 'slk'])
const ODS类型 = 'application/vnd.oasis.opendocument.spreadsheet'
const OTS类型 = 'application/vnd.oasis.opendocument.spreadsheet-template'

function 校验工作簿(workbook, 输出格式) {
  if (!workbook.SheetNames?.length || workbook.SheetNames.length > 100) throw new Error('工作簿为空或工作表数量过多')
  if (['dbf', 'dif', 'slk'].includes(输出格式) && workbook.SheetNames.length !== 1) throw new Error('这种数据格式只能保存一张工作表，请使用 XLSX')
  let 单元格数 = 0
  for (const 名称 of workbook.SheetNames) {
    const 表 = workbook.Sheets[名称]
    if (表?.['!ref']) {
      const 范围 = XLSX.utils.decode_range(表['!ref'])
      if (范围.e.r >= 1000000 || 范围.e.c >= 16384) throw new Error('工作表范围超出处理上限')
      if (['xls', 'xlt', 'slk'].includes(输出格式) && (范围.e.r >= 65536 || 范围.e.c >= 256)) throw new Error('旧格式最多支持 65536 行、256 列，请使用 XLSX 避免截断')
    }
    单元格数 += Object.keys(表 ?? {}).filter(键 => !键.startsWith('!')).length
    if (单元格数 > 1000000) throw new Error('工作簿单元格过多，请拆分后转换')
  }
}
async function 校验输入(bytes, 扩展) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (!bytes.length) throw new Error('文件内容为空，无法转换')
  const CFB签名 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  if (['xls', 'xlt', 'xla'].includes(扩展)) {
    if (bytes.length < 8 || !bytes.subarray(0, 8).equals(CFB签名)) throw new Error('文件不是有效的 Excel 97-2003 二进制表格')
  }
  if (['xlsb', 'ods', 'ots'].includes(扩展)) {
    let 压缩包
    try { 压缩包 = await JSZip.loadAsync(bytes) } catch { throw new Error('表格文件压缩包损坏，无法读取') }
    let 大小 = 0
    for (const 文件 of Object.values(压缩包.files)) { 大小 += 文件._data?.uncompressedSize || 0; if (大小 > 100 * 1024 * 1024) throw new Error('表格解压内容超出处理上限') }
    const 部件 = 扩展 === 'xlsb' ? 'xl/workbook.bin' : 'content.xml'
    if (!压缩包.file(部件)) throw new Error('表格正文与文件扩展名不一致')
    if (['ods', 'ots'].includes(扩展)) {
      const 类型 = await 压缩包.file('mimetype')?.async('string')
      if (![ODS类型, OTS类型].includes(类型)) throw new Error('文件不是开放电子表格')
    }
  }
  if (['dif', 'slk', 'fods', 'xml'].includes(扩展)) {
    const 文本 = 解码文本(bytes).内容.replace(/^﻿/, '').trimStart()
    if (扩展 === 'dif' && (!/^TABLE\b/.test(文本) || !/\bDATA\b/.test(文本))) throw new Error('文件不是有效的 DIF 数据交换格式')
    if (扩展 === 'slk' && !/^ID;/.test(文本)) throw new Error('文件不是有效的 SYLK 表格')
    if (扩展 === 'fods' && !/<(?:office:)?spreadsheet\b/.test(文本)) throw new Error('文件不是开放电子表格 XML')
    if (扩展 === 'xml' && !文本.includes('urn:schemas-microsoft-com:office:spreadsheet')) throw new Error('表格正文与文件扩展名不一致')
  }
}
function 读取工作簿(bytes, 扩展) {
  const 文本输入 = ['dif', 'slk'].includes(扩展)
  return XLSX.read(文本输入 ? 解码文本(bytes).内容.replace(/^﻿/, '') : Buffer.from(bytes), {
    type: 文本输入 ? 'binary' : 'buffer', cellDates: false, cellStyles: true, cellFormula: true, bookVBA: false, WTF: true,
  })
}
async function 读取表格为标准xlsx(bytes, 扩展) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (!表格输入扩展.has(扩展)) throw new Error('不支持的表格输入格式')
  await 校验输入(bytes, 扩展)
  let workbook
  try { workbook = 读取工作簿(bytes, 扩展) } catch (错误) { throw new Error(`表格文件损坏或格式不受支持：${错误.message}`) }
  if (!workbook.SheetNames?.length) throw new Error('表格文件中没有工作表')
  校验工作簿(workbook, 'xlsx')
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true, cellStyles: true }))
}
async function 写入表格格式(xlsx字节, 目标扩展, workbookOrNull) {
  if (!表格输出扩展.has(目标扩展)) throw new Error('不支持的表格输出格式')
  if (!Buffer.isBuffer(xlsx字节) && !workbookOrNull) throw new Error('表格源数据无效')
  let workbook = workbookOrNull
  if (!workbook) {
    try { workbook = XLSX.read(Buffer.from(xlsxBytesToBuffer(xlsx字节)), { type: 'buffer', cellStyles: true, cellFormula: true, cellDates: false }) } catch { throw new Error('工作表数据损坏，无法转换') }
  }
  校验工作簿(workbook, 目标扩展)
  if (目标扩展 === 'xls' || 目标扩展 === 'xlt') {
    return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'biff8', compression: true, cellStyles: true }))
  }
  if (目标扩展 === 'ots') {
    const ods = Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'ods', compression: true, cellStyles: true }))
    const 压缩包 = await JSZip.loadAsync(ods)
    if (压缩包.file('mimetype')) 压缩包.file('mimetype', OTS类型)
    return Buffer.from(await 压缩包.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  }
  const 书类型 = { ods: 'ods', fods: 'fods', dbf: 'dbf', dif: 'dif', slk: 'sylk' }[目标扩展]
  let 输出
  try {
    输出 = Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 书类型, compression: true, cellStyles: true, codepage: 目标扩展 === 'dbf' ? 936 : undefined }))
  } catch (错误) { throw new Error(`工作表无法保存为 ${目标扩展.toUpperCase()}：${错误.message}`) }
  return ['dif', 'slk'].includes(目标扩展) ? Buffer.concat([Buffer.from([239, 187, 191]), 输出]) : 输出
}
function xlsxBytesToBuffer(值) {
  if (Buffer.isBuffer(值)) return 值
  if (值 instanceof Uint8Array) return Buffer.from(值)
  throw new Error('表格源数据无效')
}
function 表格转数据(workbook) {
  const 工作表列表 = workbook.SheetNames.map(名称 => {
    const 表 = workbook.Sheets[名称]
    const 范围 = 表?.['!ref'] ? XLSX.utils.decode_range(表['!ref']) : null
    const 数据 = []
    if (范围) {
      for (let 行 = 范围.s.r; 行 <= 范围.e.r && 行 < 范围.s.r + 5000; 行++) {
        const 行数据 = []
        for (let 列 = 范围.s.c; 列 <= 范围.e.c && 列 < 范围.s.c + 200; 列++) {
          const 单元 = 表[XLSX.utils.encode_cell({ r: 行, c: 列 })]
          行数据.push(单元 ? (单元.w ?? String(单元.v ?? '')) : '')
        }
        数据.push(行数据)
      }
    }
    return { 名称, 数据 }
  })
  return 工作表列表
}
async function 读取表格页面方向(xlsx字节) {
  try {
    const 压缩包 = await JSZip.loadAsync(xlsx字节)
    for (const 名称 of Object.keys(压缩包.files).filter(项 => /^xl\/worksheets\/sheet\d+\.xml$/.test(项)).sort()) {
      const xml = await 压缩包.file(名称)?.async('string')
      const 匹配 = xml?.match(/<pageSetup\b[^>]*orientation="(landscape|portrait)"/i)
      if (匹配) return 匹配[1].toLowerCase() === 'landscape'
    }
  } catch { /* 页面方向解析失败时使用默认纵向 */ }
  return false
}
module.exports = { 表格输入扩展, 表格输出扩展, 读取表格为标准xlsx, 写入表格格式, 表格转数据, 读取工作簿, 校验工作簿, 读取表格页面方向 }
