// 内置文档排版：不依赖外部办公程序，使用 pdf-lib 与内置中文字体生成 PDF。
const fs = require('fs')
const path = require('path')
const { PDFDocument, rgb } = require('pdf-lib')
const fontkit = require('@pdf-lib/fontkit')

const A4 = { 宽: 595.28, 高: 841.89 }
const 默认页边距 = 56.69

function 颜色(十六进制, 默认 = [0, 0, 0]) {
  if (typeof 十六进制 !== 'string') return rgb(默认[0], 默认[1], 默认[2])
  const 文本 = 十六进制.replace(/^#/, '')
  if (!/^[0-9A-Fa-f]{6}$/.test(文本)) return rgb(默认[0], 默认[1], 默认[2])
  return rgb(parseInt(文本.slice(0, 2), 16) / 255, parseInt(文本.slice(2, 4), 16) / 255, parseInt(文本.slice(4, 6), 16) / 255)
}
function 定位字体(选项 = {}) {
  if (选项.fontBytes) return Buffer.from(选项.fontBytes)
  const 模块目录 = typeof __dirname === 'string' ? __dirname : ''
  const 当前目录 = typeof process !== 'undefined' && typeof process.cwd === 'function' ? process.cwd() : ''
  const 资源目录 = typeof process !== 'undefined' && process.resourcesPath ? process.resourcesPath : ''
  const 环境字体 = typeof process !== 'undefined' && process.env ? process.env.SEAL_PDF_FONT_PATH : null
  const 候选 = [
    选项.fontPath,
    环境字体,
    模块目录 ? path.resolve(模块目录, '../../../mobile/web/public/fonts/NotoSansSC.ttf') : null,
    当前目录 ? path.resolve(当前目录, 'mobile/web/public/fonts/NotoSansSC.ttf') : null,
    模块目录 ? path.resolve(模块目录, '../../../converter/assets/fonts/NotoSansSC.ttf') : null,
    资源目录 ? path.join(资源目录, 'fonts', 'NotoSansSC.ttf') : null,
  ].filter(Boolean)
  for (const 路径 of 候选) {
    try { if (fs.existsSync(路径)) return fs.readFileSync(路径) } catch { /* 继续查找下一候选位置 */ }
  }
  throw new Error('缺少内置中文字体，无法生成 PDF')
}
async function 创建字体(文档, 选项) {
  const 字体数据 = 定位字体(选项)
  文档.registerFontkit(fontkit)
  try {
    return await 文档.embedFont(字体数据, { subset: true })
  } catch {
    return await 文档.embedFont(字体数据)
  }
}
function 按宽度换行(文字, 字体, 字号, 最大宽) {
  if (!文字) return ['']
  const 行 = []
  for (const 原始行 of String(文字).split('\n')) {
    if (!原始行) { 行.push(''); continue }
    let 当前 = '', 当前宽 = 0
    for (const 字 of 原始行) {
      const 宽 = 字体.widthOfTextAtSize(字, 字号)
      if (当前 && 当前宽 + 宽 > 最大宽) { 行.push(当前); 当前 = 字; 当前宽 = 宽 }
      else { 当前 += 字; 当前宽 += 宽 }
    }
    行.push(当前)
  }
  return 行
}
function 标题字号(级别) {
  return { 1: 22, 2: 18, 3: 16, 4: 14, 5: 13, 6: 12 }[级别] ?? 11
}
function 段落运行(段) {
  const 默认号 = 标题字号(段.级别)
  const 运行 = []
  for (const 片段 of 段.文字 ?? []) {
    if (片段.换行) { 运行.push({ 文本: '\n', 字号: 片段.字号 ?? 默认号, 颜色: 片段.颜色, 加粗: 片段.加粗 }); continue }
    if (!片段.文本) continue
    运行.push({ 文本: 片段.文本, 字号: 片段.字号 ?? 默认号, 颜色: 片段.颜色 ?? (段.级别 ? '1F3864' : undefined), 加粗: !!片段.加粗 || (段.级别 > 0 && !片段.加粗) })
  }
  return 运行
}
function 拆分段落行(运行, 字体, 最大宽) {
  // 逐个运行按字符宽度折行，同一逻辑行保留多个带格式运行。
  const 行列表 = []
  let 当前 = []
  let 当前宽 = 0
  const 换行 = () => { 行列表.push(当前); 当前 = []; 当前宽 = 0 }
  for (const 段运行 of 运行) {
    for (const 段文本 of String(段运行.文本).split('\n')) {
      if (段文本 === '' && String(段运行.文本).includes('\n')) { 换行(); continue }
      let 片 = ''
      for (const 字 of 段文本) {
        const 宽 = 字体.widthOfTextAtSize(字, 段运行.字号)
        if (当前宽 + 宽 > 最大宽 && (当前.length || 片)) {
          if (片) 当前.push({ ...段运行, 文本: 片 })
          换行(); 片 = ''
        }
        片 += 字; 当前宽 += 宽
      }
      if (片) 当前.push({ ...段运行, 文本: 片 })
    }
  }
  if (当前.length || !行列表.length) 行列表.push(当前)
  return 行列表
}
async function 文字模型转Pdf(模型, 选项 = {}) {
  const 文档 = await PDFDocument.create()
  const 字体 = await 创建字体(文档, 选项)
  const 设置 = 模型.页面设置 ?? {}
  const 横向 = 设置.纸张方向 === '横向'
  const 页面宽 = 横向 ? A4.高 : A4.宽
  const 页面高 = 横向 ? A4.宽 : A4.高
  const 边距 = 默认页边距
  const 可用宽 = 页面宽 - 边距 * 2
  let 页 = 文档.addPage([页面宽, 页面高])
  let y = 页面高 - 边距
  const 新页 = () => { 页 = 文档.addPage([页面宽, 页面高]); y = 页面高 - 边距 }
  const 确保空间 = (高) => { if (y - 高 < 边距 && y < 页面高 - 边距) 新页() }

  const 绘制行 = (行, 对齐 = '左', 最大宽 = 可用宽, 起始X = 边距) => {
    const 行高 = Math.max(...行.map(运行 => 运行.字号 * 1.5), 11 * 1.5)
    确保空间(行高)
    const 总宽 = 行.reduce((和, 运行) => 和 + 字体.widthOfTextAtSize(运行.文本, 运行.字号), 0)
    let x = 起始X
    if (对齐 === '中') x += (最大宽 - 总宽) / 2
    else if (对齐 === '右') x += 最大宽 - 总宽
    const 基线 = y - 行高 * 0.78
    for (const 运行 of 行) {
      const 当前色 = 颜色(运行.颜色)
      页.drawText(运行.文本, { x, y: 基线, size: 运行.字号, font: 字体, color: 当前色 })
      if (运行.加粗) 页.drawText(运行.文本, { x: x + 0.25, y: 基线, size: 运行.字号, font: 字体, color: 当前色 })
      x += 字体.widthOfTextAtSize(运行.文本, 运行.字号)
    }
    y -= 行高
  }
  const 绘制表格 = (段) => {
    const 列数 = Math.max(1, ...段.行.map(行 => 行.length))
    const 列宽 = 可用宽 / 列数
    const 单元字号 = 10.5
    for (const 行 of 段.行) {
      const 单元行列表 = 行.map(单元 => {
        const 文字 = (单元.段落?.length ? 单元.段落.map(子段 => (子段.文字 ?? []).map(片段 => 片段.文本 ?? '').join('')).join('\n') : (单元.文字 ?? []).map(片段 => 片段.换行 ? '\n' : (片段.文本 ?? '')).join(''))
        return 按宽度换行(文字, 字体, 单元字号, Math.max(10, 列宽 - 8)).map(文本 => ({ 文本, 字号: 单元字号, 加粗: !!单元.表头 }))
      })
      const 行行数 = Math.max(1, ...单元行列表.map(项 => 项.length))
      const 行高 = 行行数 * 单元字号 * 1.45 + 8
      确保空间(行高)
      for (let 列 = 0; 列 < 列数; 列++) {
        const x = 边距 + 列 * 列宽
        页.drawRectangle({ x, y: y - 行高, width: 列宽, height: 行高, borderWidth: 0.6, borderColor: rgb(0.25, 0.25, 0.25) })
        const 文本行 = 单元行列表[列] ?? []
        let 文本Y = y - 单元字号 * 1.15 - 2
        for (const 项 of 文本行) {
          if (项.文本) {
            页.drawText(项.文本, { x: x + 4, y: 文本Y, size: 单元字号, font: 字体, color: rgb(0.1, 0.1, 0.1) })
            if (项.加粗) 页.drawText(项.文本, { x: x + 4.25, y: 文本Y, size: 单元字号, font: 字体, color: rgb(0.1, 0.1, 0.1) })
          }
          文本Y -= 单元字号 * 1.45
        }
      }
      y -= 行高
    }
    y -= 6
  }
  for (const 段 of 模型.段落 ?? []) {
    if (段.类型 === '分页符') { 新页(); continue }
    if (段.类型 === '水平线') { 确保空间(12); 页.drawLine({ start: { x: 边距, y }, end: { x: 页面宽 - 边距, y }, thickness: 0.8, color: rgb(0.3, 0.3, 0.3) }); y -= 12; continue }
    if (段.类型 === '表格') { 绘制表格(段); continue }
    const 行列表 = 拆分段落行(段落运行(段), 字体, 可用宽)
    for (const 行 of 行列表) {
      if (!行.length) { 确保空间(11 * 1.5); y -= 11 * 1.5; continue }
      绘制行(行, 段.对齐, 可用宽)
    }
    y -= 段.级别 ? 6 : 2
  }
  if (文档.getPageCount() === 0) 文档.addPage([页面宽, 页面高])
  return Buffer.from(await 文档.save())
}
async function 表格数据转Pdf(工作表列表, 选项 = {}) {
  const 文档 = await PDFDocument.create()
  const 字体 = await 创建字体(文档, 选项)
  const 页面宽 = 选项.横向 ? A4.高 : A4.宽, 页面高 = 选项.横向 ? A4.宽 : A4.高
  const 边距 = 默认页边距, 可用宽 = 页面宽 - 边距 * 2
  for (const 表 of 工作表列表) {
    const 页 = 文档.addPage([页面宽, 页面高])
    let y = 页面高 - 边距
    const 标题字号 = 14, 正文字号 = 9.5
    页.drawText(表.名称 || '工作表', { x: 边距, y: y - 标题字号, size: 标题字号, font: 字体, color: rgb(0.1, 0.1, 0.1) })
    y -= 标题字号 * 1.8
    const 列数 = Math.max(1, ...表.数据.map(行 => 行.length))
    const 列宽 = 可用宽 / 列数
    for (const 行 of 表.数据) {
      const 单元行列表 = []
      for (let 列 = 0; 列 < 列数; 列++) 单元行列表.push(按宽度换行(String(行[列] ?? ''), 字体, 正文字号, Math.max(8, 列宽 - 6)))
      const 行行数 = Math.max(1, ...单元行列表.map(项 => 项.length))
      const 行高 = 行行数 * 正文字号 * 1.4 + 5
      if (y - 行高 < 边距) break
      for (let 列 = 0; 列 < 列数; 列++) {
        const x = 边距 + 列 * 列宽
        页.drawRectangle({ x, y: y - 行高, width: 列宽, height: 行高, borderWidth: 0.5, borderColor: rgb(0.35, 0.35, 0.35) })
        let 文本Y = y - 正文字号 * 1.1 - 1
        for (const 文本 of 单元行列表[列]) {
          if (文本) 页.drawText(文本, { x: x + 3, y: 文本Y, size: 正文字号, font: 字体, color: rgb(0.1, 0.1, 0.1) })
          文本Y -= 正文字号 * 1.4
        }
      }
      y -= 行高
    }
  }
  if (文档.getPageCount() === 0) 文档.addPage([A4.宽, A4.高])
  return Buffer.from(await 文档.save())
}
async function 演示模型转Pdf(模型, 选项 = {}) {
  const 文档 = await PDFDocument.create()
  const 字体 = await 创建字体(文档, 选项)
  const 尺寸 = 模型.页面尺寸 ?? { 宽: 960, 高: 540 }
  const 页面宽 = 尺寸.宽, 页面高 = 尺寸.高
  for (const 页数据 of 模型.幻灯片 ?? []) {
    const 页 = 文档.addPage([页面宽, 页面高])
    const 背景 = 颜色(页数据.背景色, [1, 1, 1])
    页.drawRectangle({ x: 0, y: 0, width: 页面宽, height: 页面高, color: 背景 })
    for (const 框 of 页数据.文本框 ?? []) {
      const 字号 = 框.字号 ?? 24
      const 行列表 = 按宽度换行(框.text ?? '', 字体, 字号, Math.max(10, 框.width - 4))
      let 文本Y = 页面高 - 框.y - 字号 * 1.2
      const 色 = 颜色(框.颜色, [0.1, 0.1, 0.1])
      for (const 行 of 行列表) {
        const 宽 = 字体.widthOfTextAtSize(行, 字号)
        let x = 框.x + 2
        if (框.对齐 === 'center') x = 框.x + (框.width - 宽) / 2
        else if (框.对齐 === 'right') x = 框.x + 框.width - 宽 - 2
        if (行) {
          页.drawText(行, { x, y: 文本Y, size: 字号, font: 字体, color: 色 })
          if (框.加粗) 页.drawText(行, { x: x + 0.3, y: 文本Y, size: 字号, font: 字体, color: 色 })
        }
        文本Y -= 字号 * 1.4
        if (文本Y < 页面高 - 框.y - 框.height) break
      }
    }
  }
  if (文档.getPageCount() === 0) 文档.addPage([页面宽, 页面高])
  return Buffer.from(await 文档.save())
}
module.exports = { 文字模型转Pdf, 表格数据转Pdf, 演示模型转Pdf }
