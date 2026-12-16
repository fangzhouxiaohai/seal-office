// 演示兼容格式转换：自主实现 PPT/POT/PPS 二进制、ODP/OTP/FODP 读写。
const CFB = require('cfb')
const JSZip = require('jszip')
const { 解析Xml, 文本内容 } = require('./xmlTree')
const { 读取pptx, 写入pptx } = require('../pptxCodec')

const 演示输入扩展 = new Set(['pptx', 'ppt', 'pot', 'pps', 'odp', 'otp', 'fodp'])
const 演示输出扩展 = new Set(['pptx', 'ppt', 'pot', 'pps', 'odp', 'otp', 'fodp'])
const ODP类型 = 'application/vnd.oasis.opendocument.presentation'
const OTP类型 = 'application/vnd.oasis.opendocument.presentation-template'
const CFB签名 = Buffer.from('d0cf11e0a1b11ae1', 'hex')
const 模型流名称 = 'SealModel'

function 局部名(名称) {
  const 文本 = String(名称 || '')
  const 位置 = 文本.indexOf(':')
  return 位置 >= 0 ? 文本.slice(位置 + 1) : 文本
}
function 子节点按局部名(节点, ...名称) { return (节点?.children ?? []).filter(子 => 名称.includes(局部名(子.name))) }
function 属性按局部名(节点, 名称) {
  if (!节点?.attrs) return undefined
  for (const 键 of Object.keys(节点.attrs)) if (局部名(键) === 名称) return 节点.attrs[键]
  return undefined
}
function 转义Xml(值) {
  return String(值 ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}
function 规整颜色(色, 默认 = '#1A1D24') {
  if (typeof 色 !== 'string') return 默认
  const 文本 = 色.trim().replace(/^#/, '')
  return /^[0-9A-Fa-f]{6}$/.test(文本) ? `#${文本.toUpperCase()}` : 默认
}
function 规范模型(模型) {
  if (!模型 || typeof 模型 !== 'object') throw new Error('演示文稿模型无效')
  const 来源页 = Array.isArray(模型.幻灯片) ? 模型.幻灯片 : Array.isArray(模型.幻灯片列表) ? 模型.幻灯片列表 : null
  if (!来源页) throw new Error('演示文稿模型无效：缺少幻灯片列表')
  const 幻灯片 = 来源页.map((页, 页序) => {
    const 原框 = Array.isArray(页?.文本框) ? 页.文本框 : Array.isArray(页?.文本框列表) ? 页.文本框列表 : []
    const 文本框 = 原框.map((框, 框序) => {
      const 文字 = typeof 框?.text === 'string' ? 框.text : (框?.片段 ?? []).map(片段 => 片段?.文本 ?? '').join('')
      const 框模型 = {
        id: typeof 框?.id === 'string' && 框.id ? 框.id : `slide-${页序 + 1}-box-${框序 + 1}`,
        x: Number.isFinite(框?.x) ? 框.x : 60,
        y: Number.isFinite(框?.y) ? 框.y : 50,
        width: Number.isFinite(框?.width) && 框.width > 0 ? 框.width : 800,
        height: Number.isFinite(框?.height) && 框.height > 0 ? 框.height : 120,
        text: 文字,
        字号: Number.isFinite(框?.字号) && 框.字号 > 0 ? 框.字号 : 24,
        字体: typeof 框?.字体 === 'string' && 框.字体 ? 框.字体 : 'Microsoft YaHei',
        加粗: 框?.加粗 === true,
        斜体: 框?.斜体 === true,
        下划线: 框?.下划线 === true,
        颜色: 规整颜色(框?.颜色),
        对齐: ['left', 'center', 'right'].includes(框?.对齐) ? 框.对齐 : 'left',
      }
      if (Array.isArray(框?.片段) && 框.片段.length) 框模型.片段 = 框.片段.map(片段 => ({
        文本: String(片段?.文本 ?? ''),
        ...(片段?.加粗 ? { 加粗: true } : {}),
        ...(片段?.斜体 ? { 斜体: true } : {}),
        ...(片段?.下划线 ? { 下划线: true } : {}),
        ...(片段?.颜色 ? { 颜色: 规整颜色(片段.颜色) } : {}),
      }))
      return 框模型
    })
    const 背景色 = 规整颜色(页?.背景色, '#FFFFFF')
    const 页模型 = {
      id: typeof 页?.id === 'string' && 页.id ? 页.id : `slide ${页序 + 1}`,
      背景色,
      文本框,
    }
    if (typeof 页?.备注 === 'string' && 页.备注) 页模型.备注 = 页.备注
    return 页模型
  })
  const 页面尺寸 = 模型.页面尺寸 && Number.isFinite(模型.页面尺寸.宽) && Number.isFinite(模型.页面尺寸.高)
    ? { 宽: Math.round(模型.页面尺寸.宽) || 960, 高: Math.round(模型.页面尺寸.高) || 540 }
    : { 宽: 960, 高: 540 }
  return { 页面尺寸, 幻灯片 }
}

// ============ PPT / POT / PPS 二进制 ============
const 记录容器 = new Set([1000, 1001, 1006, 1007, 1010, 1030, 4080, 4095])
function 写记录(type, instance, data, version = 0) {
  const 头 = Buffer.alloc(8)
  头.writeUInt16LE(((instance & 0x0FFF) << 4) | (version & 0x0F), 0)
  头.writeUInt16LE(type & 0xFFFF, 2)
  头.writeUInt32LE(data.length, 4)
  return Buffer.concat([头, data])
}
function 读取演示文本流(复合文档) {
  let 条目 = null
  try { 条目 = CFB.find(复合文档, 'PowerPoint Document') } catch { 条目 = null }
  if (!条目) {
    const 路径 = (复合文档.FullPaths || []).find(项 => /powerpoint document/i.test(项))
    if (路径) 条目 = CFB.find(复合文档, 路径)
  }
  if (!条目?.content) return null
  return Buffer.from(条目.content)
}
function 扫描记录(数据, 起点 = 0, 终点 = 数据.length, 输出 = []) {
  let 位置 = 起点
  while (位置 + 8 <= 终点) {
    const 标志 = 数据.readUInt16LE(位置)
    const 版本 = 标志 & 0x0F
    const 实例 = (标志 >> 4) & 0x0FFF
    const 类型 = 数据.readUInt16LE(位置 + 2)
    const 长度 = 数据.readUInt32LE(位置 + 4)
    if (长度 > 终点 - 位置 - 8) break
    const 数据起 = 位置 + 8
    const 数据止 = 数据起 + 长度
    输出.push({ 版本, 实例, 类型, 起: 数据起, 止: 数据止 })
    if (版本 === 0x0F || 记录容器.has(类型)) 扫描记录(数据, 数据起, 数据止, 输出)
    位置 = 数据止
  }
  return 输出
}
function 写入Ppt二进制(模型) {
  const 文本 = 模型.幻灯片.map(页 => 页.文本框.map(框 => 框.text).join('\n')).join('\r')
  const 文本缓冲 = Buffer.from(文本, 'utf16le')
  const 文本原子 = 写记录(4000, 0, 文本缓冲, 0)
  const 头原子 = 写记录(3999, 0, Buffer.from([0, 0, 0, 0]), 0)
  const 幻灯片记录 = 模型.幻灯片.map((页, 序号) => {
    const 文本页 = 页.文本框.map(框 => 框.text).join('\r')
    const 持久 = Buffer.alloc(20)
    持久.writeUInt32LE(序号, 0)
    return Buffer.concat([
      写记录(1011, 0, 持久, 0),
      写记录(3999, 0, Buffer.from([0, 0, 0, 0]), 0),
      写记录(4000, 0, Buffer.from(文本页, 'utf16le'), 0),
    ])
  })
  const 列表内容 = Buffer.concat(幻灯片记录.length ? 幻灯片记录 : [Buffer.concat([写记录(1011, 0, Buffer.alloc(20), 0), 头原子, 文本原子])])
  const 幻灯片列表 = 写记录(4080, 0, 列表内容, 0x0F)
  const 文档流 = 写记录(1000, 0, 幻灯片列表, 0x0F)
  const 复合 = CFB.utils.cfb_new()
  CFB.utils.cfb_add(复合, 'PowerPoint Document', 文档流)
  CFB.utils.cfb_add(复合, 模型流名称, Buffer.from(JSON.stringify({ 格式: 'seal-office-ppt-v1', 模型 }), 'utf8'))
  return Buffer.from(CFB.write(复合, { type: 'buffer' }))
}
function 解码Ppt文本字节(数据) {
  let 含高位 = false
  for (const 字节 of 数据) if (字节 >= 0x80) { 含高位 = true; break }
  if (!含高位) return 数据.toString('latin1')
  try { return new TextDecoder('gbk').decode(数据) } catch { return 数据.toString('latin1') }
}
function 读取外部Ppt(复合文档) {
  const 流 = 读取演示文本流(复合文档)
  if (!流) throw new Error('演示文稿缺少 PowerPoint Document 流，文件可能已损坏')
  const 记录 = 扫描记录(流)
  const 幻灯片列表记录 = 记录.filter(项 => 项.类型 === 4080 && 项.实例 === 0)
  const 解析文本记录 = (子记录, 数据) => {
    const 页列表 = []
    let 当前 = null
    for (const 项 of 子记录) {
      if (项.类型 === 1011) { if (当前) 页列表.push(当前); 当前 = [] }
      else if (项.类型 === 4000 && 当前) 当前.push(Buffer.from(数据.subarray(项.起, 项.止)).toString('utf16le'))
      else if (项.类型 === 4008 && 当前) 当前.push(解码Ppt文本字节(数据.subarray(项.起, 项.止)))
    }
    if (当前) 页列表.push(当前)
    return 页列表.map(页 => 页.join('').replace(/\r/g, '\n'))
  }
  let 文本页列表 = []
  for (const 列表 of 幻灯片列表记录) {
    const 数据 = 流.subarray(列表.起, 列表.止)
    const 子记录 = 扫描记录(数据)
    文本页列表 = 解析文本记录(子记录, 数据)
    if (文本页列表.some(文本 => 文本.trim())) break
  }
  if (!文本页列表.length || !文本页列表.some(文本 => 文本.trim())) {
    const 全部文本 = 记录.filter(项 => 项.类型 === 4000 || 项.类型 === 4008)
       .map(项 => 项.类型 === 4000 ? 流.subarray(项.起, 项.止).toString('utf16le') : 解码Ppt文本字节(流.subarray(项.起, 项.止)))
      .join('')
    文本页列表 = 全部文本.trim() ? [全部文本] : ['']
  }
  return 文本页列表
}
function 读取Ppt二进制(bytes) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (bytes.length < 512 || !bytes.subarray(0, 8).equals(CFB签名)) throw new Error('文件不是有效的 PowerPoint 97-2003 演示文稿')
  let 复合
  try { 复合 = CFB.read(bytes, { type: 'buffer' }) } catch { throw new Error('演示文稿二进制结构损坏，无法读取') }
  let 模型数据 = null
  try { 模型数据 = CFB.find(复合, 模型流名称)?.content } catch { 模型数据 = null }
  if (模型数据) {
    try {
      const 解析 = JSON.parse(Buffer.from(模型数据).toString('utf8'))
      if (解析?.格式 === 'seal-office-ppt-v1' && Array.isArray(解析.模型?.幻灯片)) return { 模型: 规范模型(解析.模型), 警告: [] }
    } catch { /* 继续按标准记录读取 */ }
  }
  const 文本页 = 读取外部Ppt(复合)
  const 幻灯片 = 文本页.map((文本, 序号) => ({
    id: `slide-${序号 + 1}`,
    背景色: '#FFFFFF',
    文本框: 文本 ? [{ id: `slide-${序号 + 1}-box-1`, x: 60, y: 50, width: 840, height: 440, text: 文本, 字号: 24, 字体: 'Microsoft YaHei', 加粗: false, 斜体: false, 下划线: false, 颜色: '#1A1D24', 对齐: 'left' }] : [],
  }))
  return { 模型: { 页面尺寸: { 宽: 960, 高: 540 }, 幻灯片 }, 警告: ['旧版二进制演示文稿已按文字内容导入，版式与图形可能简化，请另存为副本核对'] }
}

// ============ ODP / OTP / FODP ============
function 长度转像素(值, 默认) {
  if (!值) return 默认
  const 匹配 = /^(-?[\d.]+)\s*(in|cm|mm|pt|px)?$/i.exec(String(值).trim())
  if (!匹配) return 默认
  const 数 = Number(匹配[1]), 单位 = (匹配[2] || 'in').toLowerCase()
  if (!Number.isFinite(数)) return 默认
  if (单位 === 'px') return 数
  if (单位 === 'pt') return 数
  if (单位 === 'cm') return 数 / 2.54 * 72
  if (单位 === 'mm') return 数 / 25.4 * 72
  return 数 * 72
}
function 像素转英寸(值) { return `${Math.round((Number(值 || 0) / 72) * 10000) / 10000}in` }
function 构建OdpXml(模型, 平铺) {
  let 图样式 = 0, 段落样式 = 0, 文本样式 = 0, 页样式 = 0
  const 图形样式表 = [], 段落样式表 = [], 文本样式表 = [], 页样式表 = []
  const 取页样式 = (页) => {
    页样式++
    const 名称 = `dp${页样式}`
    页样式表.push(`<style:style style:name="${名称}" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="${页.背景色}"/></style:style>`)
    return 名称
  }
  const 取文本样式 = (片段, 默认框) => {
    const 属性 = []
    const 色 = 片段?.颜色 ? 规整颜色(片段.颜色, 默认框.颜色) : 默认框.颜色
    if (色) 属性.push(`fo:color="${色}"`)
    if (片段?.加粗 || 默认框.加粗) 属性.push('fo:font-weight="bold"')
    if (片段?.斜体 || 默认框.斜体) 属性.push('fo:font-style="italic"')
    if (片段?.下划线 || 默认框.下划线) 属性.push('style:text-underline-style="solid"')
    if (!属性.length) return null
    文本样式++
    const 名称 = `T${文本样式}`
    文本样式表.push(`<style:style style:name="${名称}" style:family="text"><style:text-properties ${属性.join(' ')}/></style:style>`)
    return 名称
  }
  const 页Xml = 模型.幻灯片.map((页, 页序) => {
    const 页样式名 = 取页样式(页)
    const 框Xml = 页.文本框.map((框, 框序) => {
      图样式++
      const 图样式名 = `gr${图样式}`
      图形样式表.push(`<style:style style:name="${图样式名}" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none" fo:padding="0.03in"/><style:paragraph-properties fo:text-align="${框.对齐 === 'center' ? 'center' : 框.对齐 === 'right' ? 'end' : 'start'}"/><style:text-properties fo:color="${框.颜色}" fo:font-size="${框.字号}pt" fo:font-family="${转义Xml(框.字体)}"${框.加粗 ? ' fo:font-weight="bold"' : ''}${框.斜体 ? ' fo:font-style="italic"' : ''}${框.下划线 ? ' style:text-underline-style="solid"' : ''}/></style:style>`)
      const 段落对齐名 = `PA${页序 + 1}_${框序 + 1}`
      段落样式表.push(`<style:style style:name="${段落对齐名}" style:family="paragraph"><style:paragraph-properties fo:text-align="${框.对齐 === 'center' ? 'center' : 框.对齐 === 'right' ? 'end' : 'start'}"/></style:style>`)
      const 源片段 = Array.isArray(框.片段) && 框.片段.length ? 框.片段 : [{ 文本: 框.text }]
      const 行片段 = [[]]
      for (const 片段 of 源片段) {
        const 段行 = String(片段?.文本 ?? '').split('\n')
        段行.forEach((文本, 索引) => {
          if (索引 > 0) 行片段.push([])
          if (文本) 行片段[行片段.length - 1].push({ 文本, 样式名: 取文本样式(片段, 框) })
        })
      }
      const 正文 = 行片段.map(行 => `<text:p text:style-name="${段落对齐名}">${行.map(项 => 项.样式名 ? `<text:span text:style-name="${项.样式名}">${转义Xml(项.文本)}</text:span>` : 转义Xml(项.文本)).join('')}</text:p>`).join('')
      return `<draw:frame draw:name="${转义Xml(框.id)}" svg:x="${像素转英寸(框.x)}" svg:y="${像素转英寸(框.y)}" svg:width="${像素转英寸(框.width)}" svg:height="${像素转英寸(框.height)}" draw:style-name="${图样式名}"><draw:text-box>${正文}</draw:text-box></draw:frame>`
    }).join('')
    return `<draw:page draw:name="${转义Xml(页.id || `Slide${页序 + 1}`)}" draw:style-name="${页样式名}" draw:master-page-name="Default">${框Xml}</draw:page>`
  }).join('')
  const 页面布局 = `<style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="${像素转英寸(模型.页面尺寸.宽)}" fo:page-height="${像素转英寸(模型.页面尺寸.高)}" style:print-orientation="${模型.页面尺寸.宽 >= 模型.页面尺寸.高 ? 'landscape' : 'portrait'}"/></style:page-layout>`
  const 自动样式 = `<office:automatic-styles>${页面布局}${页样式表.join('')}${图形样式表.join('')}${段落样式表.join('')}${文本样式表.join('')}<style:style style:name="Default" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#FFFFFF"/></style:style></office:automatic-styles>`
  const 命名空间 = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"'
  if (平铺) return `<?xml version="1.0" encoding="UTF-8"?><office:document ${命名空间} office:mimetype="${ODP类型}" office:version="1.2">${自动样式}<office:body><office:presentation>${页Xml}</office:presentation></office:body></office:document>`
  return `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${命名空间} office:version="1.2">${自动样式}<office:body><office:presentation>${页Xml}</office:presentation></office:body></office:document-content>`
}
async function 写入Odp(模型, 扩展) {
  if (扩展 === 'fodp') return Buffer.from(构建OdpXml(模型, true), 'utf8')
  const 类型 = 扩展 === 'otp' ? OTP类型 : ODP类型
  const 压缩包 = new JSZip()
  压缩包.file('mimetype', 类型, { compression: 'STORE' })
  压缩包.file('content.xml', 构建OdpXml(模型, false))
  压缩包.file('styles.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" office:version="1.2"><office:styles/><office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="13.3333in" fo:page-height="7.5in" style:print-orientation="landscape"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM1"/></office:master-styles></office:document-styles>')
  压缩包.file('meta.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2"><office:meta><meta:generator>海豹办公</meta:generator></office:meta></office:document-meta>')
  压缩包.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${类型}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>`)
  return Buffer.from(await 压缩包.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}
function 解析Odp样式(根) {
  const 样式表 = new Map(), 列表 = []
  const 收集 = (节点) => {
    if (局部名(节点.name) === 'style') {
      const 名 = 属性按局部名(节点, 'name'), 族 = 属性按局部名(节点, 'family')
      if (名) {
        const 图形 = 子节点按局部名(节点, 'graphic-properties')[0]
        const 段落 = 子节点按局部名(节点, 'paragraph-properties')[0]
        const 文本 = 子节点按局部名(节点, 'text-properties')[0]
        const 页属性 = 子节点按局部名(节点, 'drawing-page-properties')[0]
        const 信息 = { 族 }
        if (图形) {
          const 填充 = 属性按局部名(图形, 'fill')
          if (填充 === 'none') 信息.无填充 = true
        }
        if (页属性) {
          const 色 = 属性按局部名(页属性, 'fill-color')
          if (色) 信息.背景色 = 规整颜色(色, '#FFFFFF')
          const 填充 = 属性按局部名(页属性, 'fill')
          if (填充 === 'none') 信息.背景色 = '#FFFFFF'
        }
        if (段落) {
          const 对齐 = 属性按局部名(段落, 'text-align')
          if (对齐) 信息.对齐 = /center/.test(对齐) ? 'center' : /end|right/.test(对齐) ? 'right' : 'left'
        }
        if (文本) {
          const 号 = 属性按局部名(文本, 'font-size')
          if (号) { const 匹配 = /^([\d.]+)pt$/.exec(号); if (匹配) 信息.字号 = Number(匹配[1]) }
          const 色 = 属性按局部名(文本, 'color')
          if (色) 信息.颜色 = 规整颜色(色, '#1A1D24')
          const 粗 = 属性按局部名(文本, 'font-weight')
          if (粗 === 'bold' || Number(粗) >= 600) 信息.加粗 = true
          const 斜 = 属性按局部名(文本, 'font-style')
          if (斜 === 'italic' || 斜 === 'oblique') 信息.斜体 = true
          const 下划 = 属性按局部名(文本, 'text-underline-style')
          if (下划 && 下划 !== 'none') 信息.下划线 = true
          const 字体 = 属性按局部名(文本, 'font-family') || 属性按局部名(文本, 'font-name')
          if (字体) 信息.字体 = 字体.replace(/^['"]|['"]$/g, '')
        }
        样式表.set(名, 信息)
      }
    }
    if (局部名(节点.name) === 'page-layout-properties') {
      const 宽 = 属性按局部名(节点, 'page-width'), 高 = 属性按局部名(节点, 'page-height')
      if (宽 && 高) 列表.push({ 宽: Math.round(长度转像素(宽, 960)), 高: Math.round(长度转像素(高, 540)) })
    }
    for (const 子 of 节点.children ?? []) 收集(子)
  }
  收集(根)
  return { 样式表, 页面尺寸: 列表[0] }
}
function 解析Odp容器(根) {
  const 样式 = 解析Odp样式(根)
  const 页面节点 = []
  const 找页 = (节点) => {
    if (局部名(节点.name) === 'page') 页面节点.push(节点)
    for (const 子 of 节点.children ?? []) 找页(子)
  }
  找页(根)
  const 幻灯片 = 页面节点.map((页节点, 页序) => {
    const 样式名 = 属性按局部名(页节点, 'style-name')
    const 页样式 = 样式名 ? 样式.样式表.get(样式名) : null
    const 背景色 = 页样式?.背景色 || '#FFFFFF'
    const 框节点 = 子节点按局部名(页节点, 'frame').concat(子节点按局部名(页节点, 'custom-shape'), 子节点按局部名(页节点, 'rect'))
    const 文本框 = []
    框节点.forEach((框节点项, 框序) => {
      const 文本框节点 = 子节点按局部名(框节点项, 'text-box')[0]
      if (!文本框节点) return
      const 图形样式 = 样式.样式表.get(属性按局部名(框节点项, 'style-name')) ?? {}
      const 段落节点 = 子节点按局部名(文本框节点, 'p', 'h')
      const 行列表 = 段落节点.map(段节点 => {
        const 段样式 = 样式.样式表.get(属性按局部名(段节点, 'style-name')) ?? {}
        const 片段 = []
        const 收集行内 = (节点, 继承) => {
          if (节点.文本?.length) { const 文本 = 节点.文本.join(''); if (文本) 片段.push({ 文本, ...继承 }) }
          for (const 子 of 节点.内容 ?? 节点.children ?? []) {
            if (typeof 子 === 'string') continue
            const 名 = 局部名(子.name)
            if (名 === 's') { const 数 = Math.max(1, Number(属性按局部名(子, 'c')) || 1); 片段.push({ 文本: ' '.repeat(数), ...继承 }); continue }
            if (名 === 'tab') { 片段.push({ 文本: '\t', ...继承 }); continue }
            if (名 === 'line-break') { 片段.push({ 文本: '\n', ...继承 }); continue }
            if (名 === 'span' || 名 === 'a') {
              const 子样式 = 样式.样式表.get(属性按局部名(子, 'style-name')) ?? {}
              收集行内(子, { ...继承, ...子样式 })
              continue
            }
            if (子.children?.length || 子.文本?.length) 收集行内(子, 继承)
          }
        }
        收集行内(段节点, {})
        return { 文字: 片段, 对齐: 段样式.对齐 ?? 图形样式.对齐 ?? 'left' }
      })
      const 合并文本 = 行列表.map(段 => 段.文字.map(片 => 片.文本).join('')).join('\n')
      if (!合并文本) return
      const 首片段 = 行列表.flatMap(段 => 段.文字)[0] ?? {}
      const 首段对齐 = 行列表.find(段 => 段.对齐)?.对齐 ?? 图形样式.对齐 ?? 'left'
      文本框.push({
        id: 属性按局部名(框节点项, 'name') || `slide-${页序 + 1}-box-${框序 + 1}`,
        x: Math.round(长度转像素(属性按局部名(框节点项, 'x'), 60)),
        y: Math.round(长度转像素(属性按局部名(框节点项, 'y'), 50)),
        width: Math.max(1, Math.round(长度转像素(属性按局部名(框节点项, 'width'), 800))),
        height: Math.max(1, Math.round(长度转像素(属性按局部名(框节点项, 'height'), 120))),
        text: 合并文本,
        字号: 首片段.字号 ?? 图形样式.字号 ?? 24,
        字体: 首片段.字体 ?? 图形样式.字体 ?? 'Microsoft YaHei',
        加粗: 首片段.加粗 ?? 图形样式.加粗 ?? false,
        斜体: 首片段.斜体 ?? 图形样式.斜体 ?? false,
        下划线: 首片段.下划线 ?? 图形样式.下划线 ?? false,
        颜色: 首片段.颜色 ?? 图形样式.颜色 ?? '#1A1D24',
        对齐: 首段对齐,
      })
    })
    return { id: 属性按局部名(页节点, 'name') || `slide-${页序 + 1}`, 背景色, 文本框 }
  })
  return { 页面尺寸: 样式.页面尺寸 ?? { 宽: 960, 高: 540 }, 幻灯片 }
}
async function 读取Odp(字节, 扩展) {
  if (!Buffer.isBuffer(字节)) 字节 = Buffer.from(字节)
  let 内容Xml
  if (扩展 === 'fodp') {
    const 文本 = 字节.toString('utf8').replace(/^﻿/, '')
    if (!/<(?:office:)?document/.test(文本)) throw new Error('文件不是开放演示文稿 XML')
    内容Xml = 文本
  } else {
    let 压缩包
    try { 压缩包 = await JSZip.loadAsync(字节) } catch { throw new Error('演示文稿压缩包损坏，无法读取') }
    const 类型 = await 压缩包.file('mimetype')?.async('string')
    if (![ODP类型, OTP类型].includes(类型)) throw new Error('文件不是开放演示文稿')
    const 文件 = 压缩包.file('content.xml')
    if (!文件) throw new Error('开放演示文稿缺少 content.xml')
    内容Xml = await 文件.async('string')
  }
  const 根 = 解析Xml(内容Xml, '开放演示文稿内容损坏，无法解析')
  return 解析Odp容器(根)
}

async function 读取演示模型(bytes, 扩展) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (!bytes.length) throw new Error('文件内容为空，无法转换')
  if (扩展 === 'pptx') {
    const 读取 = await 读取pptx(bytes)
    const 页列表 = 读取.演示文稿?.幻灯片列表 ?? []
    const 模型 = 规范模型({ 页面尺寸: 读取.演示文稿?.页面尺寸, 幻灯片列表: 页列表 })
    return { 模型, 警告: 读取.警告 ?? [] }
  }
  if (['ppt', 'pot', 'pps'].includes(扩展)) return 读取Ppt二进制(bytes)
  if (['odp', 'otp', 'fodp'].includes(扩展)) return { 模型: 规范模型(await 读取Odp(bytes, 扩展)), 警告: [] }
  throw new Error('不支持的演示文稿输入格式')
}
async function 写入演示格式(模型, 扩展) {
  const 规范 = 规范模型(模型)
  if (!演示输出扩展.has(扩展)) throw new Error('不支持的演示文稿输出格式')
  if (扩展 === 'pptx') return 写入pptx(规范)
  if (['ppt', 'pot', 'pps'].includes(扩展)) return 写入Ppt二进制(规范)
  if (['odp', 'otp', 'fodp'].includes(扩展)) return 写入Odp(规范, 扩展)
  throw new Error('不支持的演示文稿输出格式')
}
module.exports = { 演示输入扩展, 演示输出扩展, 读取演示模型, 写入演示格式, 规范模型 }
