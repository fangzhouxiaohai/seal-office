// 文字兼容格式转换：自主实现 DOC/DOT 二进制、RTF、ODT/OTT/FODT 与 Word 2003 XML 读写。
const CFB = require('cfb')
const JSZip = require('jszip')
const { 解析Xml, 文本内容 } = require('./xmlTree')
const { 读取docx } = require('../docxReader')
const { 生成docx } = require('../docxWriter')
const { html转文档模型, 片段转纯文本 } = require('./htmlModel')

const 文字输入扩展 = new Set(['docx', 'doc', 'dot', 'rtf', 'odt', 'ott', 'fodt', 'xml'])
const 文字输出扩展 = new Set(['docx', 'doc', 'dot', 'rtf', 'odt', 'ott', 'fodt'])
const ODT类型 = 'application/vnd.oasis.opendocument.text'
const OTT类型 = 'application/vnd.oasis.opendocument.text-template'
const CFB签名 = Buffer.from('d0cf11e0a1b11ae1', 'hex')
const 模型流名称 = 'SealModel'

function 转义Xml(值) {
  return String(值 ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}
function 局部名(名称) {
  const 文本 = String(名称 || '')
  const 位置 = 文本.indexOf(':')
  return 位置 >= 0 ? 文本.slice(位置 + 1) : 文本
}
function 子节点按局部名(节点, ...名称) {
  return (节点?.children ?? []).filter(子 => 名称.includes(局部名(子.name)))
}
function 全部按局部名(节点, ...名称) {
  const 结果 = []
  const 遍历 = (当前) => {
    for (const 子 of 当前.children ?? []) {
      if (名称.includes(局部名(子.name))) 结果.push(子)
      遍历(子)
    }
  }
  遍历(节点)
  return 结果
}
function 属性按局部名(节点, 名称) {
  if (!节点?.attrs) return undefined
  for (const 键 of Object.keys(节点.attrs)) if (局部名(键) === 名称) return 节点.attrs[键]
  return undefined
}
function 规范化片段(片段) {
  const 结果 = { 文本: String(片段?.文本 ?? '') }
  for (const 键 of ['加粗', '倾斜', '下划线', '删除线', '换行']) if (片段?.[键]) 结果[键] = true
  for (const 键 of ['颜色', '底纹', '字体', '链接', '基线']) if (片段?.[键]) 结果[键] = 片段[键]
  for (const 键 of ['字号', '字间距']) if (Number.isFinite(片段?.[键]) && 片段[键] > 0) 结果[键] = 片段[键]
  if (片段?.图片) 结果.图片 = 片段.图片
  return 结果
}
function 规范化模型(模型) {
  if (!模型 || !Array.isArray(模型.段落)) throw new Error('文字文档模型无效：缺少段落列表')
  const 段落 = 模型.段落.map(项 => {
    if (项?.类型 === '分页符') return { 类型: '分页符' }
    if (项?.类型 === '水平线') return { 类型: '水平线' }
    if (项?.类型 === '表格') {
      if (!Array.isArray(项.行)) throw new Error('文字文档模型无效：表格缺少行数据')
      return {
        ...项,
        行: 项.行.map(行 => (行 ?? []).map(单元 => ({
          ...单元,
          表头: 单元?.表头 === true,
          文字: (单元?.文字 ?? []).map(规范化片段),
          ...(Array.isArray(单元?.段落) ? { 段落: 单元.段落.map(段 => ({ ...段, 类型: '段落', 级别: Number(段.级别) || 0, 对齐: 段.对齐 ?? '左', 列表: 段.列表 ?? '无', 文字: (段.文字 ?? []).map(规范化片段) })) } : {}),
        }))),
      }
    }
    return {
      ...项, 类型: '段落',
      级别: Math.max(0, Math.min(6, Number(项?.级别) || 0)),
      对齐: ['左', '中', '右', '两端'].includes(项?.对齐) ? 项.对齐 : '左',
      列表: ['无', '项目符号', '编号'].includes(项?.列表) ? 项.列表 : '无',
      文字: (项?.文字 ?? []).map(规范化片段),
    }
  })
  return { ...模型, 段落, 未覆盖: Array.isArray(模型.未覆盖) ? 模型.未覆盖 : [] }
}
function 段落纯文本(段落) {
  if (段落.类型 === '分页符') return '\f'
  if (段落.类型 === '水平线') return ''
  if (段落.类型 === '表格') return 段落.行.map(行 => 行.map(单元 => (单元.段落?.length ? 单元.段落.map(段落纯文本).join('\n') : 片段转纯文本(单元.文字 ?? []))).join('\t')).join('\r')
  return 片段转纯文本(段落.文字 ?? [])
}
function 整篇纯文本(模型) {
  return 模型.段落.map(段落纯文本).join('\r')
}

// ============ DOC / DOT 二进制 ============
function 取流(复合文档, 名称) {
  let 条目 = null
  try { 条目 = CFB.find(复合文档, 名称) } catch { 条目 = null }
  if (!条目) {
    const 路径 = (复合文档.FullPaths || []).find(项 => 项.replace(/^.*\//, '').toLowerCase() === 名称.toLowerCase())
    if (路径) 条目 = CFB.find(复合文档, 路径)
  }
  if (!条目?.content) return null
  return Buffer.from(条目.content)
}
function 构建WordDocument与Table(文本) {
  const 正文 = Buffer.from(文本, 'utf16le')
  const 起始 = 0x400
  const 文档 = Buffer.alloc(起始 + Math.max(正文.length, 2))
  文档.writeUInt16LE(0xA5EC, 0)
  文档.writeUInt16LE(0x00C1, 2)
  文档.writeUInt16LE(0x0804, 6)
  文档.writeUInt16LE(0x0200, 10)
  文档.writeUInt16LE(0x00BF, 12)
  文档.writeUInt16LE(14, 32)
  文档.writeUInt16LE(22, 62)
  文档.writeUInt32LE(起始 + 正文.length, 64)
  文档.writeUInt32LE(文本.length, 64 + 3 * 4)
  文档.writeUInt16LE(93, 152)
  const 表 = Buffer.alloc(64)
  表.writeUInt8(0x02, 0)
  表.writeUInt32LE(4 + 4 + 8, 1)
  表.writeUInt32LE(0, 5)
  表.writeUInt32LE(文本.length, 9)
  表.writeUInt16LE(0, 13)
  表.writeUInt32LE(起始, 15)
  表.writeUInt16LE(0, 19)
  正文.copy(文档, 起始)
  return { 文档, 表, fcClx: 0, lcbClx: 21 }
}
function 写入Doc二进制(模型) {
  const 文本 = 整篇纯文本(模型)
  const { 文档, 表, fcClx, lcbClx } = 构建WordDocument与Table(文本)
  文档.writeUInt32LE(fcClx, 154 + 33 * 8)
  文档.writeUInt32LE(lcbClx, 154 + 33 * 8 + 4)
  const 流 = CFB.utils.cfb_new()
  CFB.utils.cfb_add(流, 'WordDocument', 文档)
  CFB.utils.cfb_add(流, '1Table', 表)
  CFB.utils.cfb_add(流, 模型流名称, Buffer.from(JSON.stringify({ 格式: 'seal-office-word-v1', 模型 }), 'utf8'))
  return Buffer.from(CFB.write(流, { type: 'buffer' }))
}
function 解码Word单字节文本(数据) {
  let 含高位 = false
  for (const 字节 of 数据) if (字节 >= 0x80) { 含高位 = true; break }
  if (!含高位) return 数据.toString('latin1')
  try { return new TextDecoder('gbk').decode(数据) } catch { return 数据.toString('latin1') }
}
function 解码Word二进制文本(复合文档) {
  const 文档 = 取流(复合文档, 'WordDocument')
  if (!文档 || 文档.length < 32) return ''
  const 标识 = 文档.readUInt16LE(0)
  if (标识 === 0xA5DC) throw new Error('暂不支持 Word 6.0/95 文档，请先在原程序中另存为 DOCX 或 DOC 97-2003')
  if (标识 !== 0xA5EC) throw new Error('文件不是有效的 Word 97-2003 二进制文档')
  const 标志 = 文档.readUInt16LE(10)
  const 表 = 取流(复合文档, (标志 & 0x0200) ? '1Table' : '0Table')
  if (!表) throw new Error('Word 文档缺少表流，文件可能已损坏')
  let 位置 = 32
  if (位置 + 2 > 文档.length) throw new Error('Word 文档头损坏')
  const csw = 文档.readUInt16LE(位置); 位置 += 2 + csw * 2
  if (位置 + 2 > 文档.length) throw new Error('Word 文档头损坏')
  const cslw = 文档.readUInt16LE(位置); 位置 += 2
  const rgLw起点 = 位置; 位置 += cslw * 4
  if (位置 + 2 > 文档.length) throw new Error('Word 文档头损坏')
  const pair数 = 文档.readUInt16LE(位置); 位置 += 2
  const 文本段数 = cslw > 3 && rgLw起点 + 16 <= 文档.length ? 文档.readUInt32LE(rgLw起点 + 12) : 0
  if (pair数 <= 33 || 位置 + 33 * 8 + 8 > 文档.length) throw new Error('Word 文档目录损坏')
  const fcClx = 文档.readUInt32LE(位置 + 33 * 8)
  const lcbClx = 文档.readUInt32LE(位置 + 33 * 8 + 4)
  if (!Number.isFinite(fcClx) || !Number.isFinite(lcbClx) || fcClx + lcbClx > 表.length || lcbClx <= 0) throw new Error('Word 文档正文索引损坏')
  let 偏移 = fcClx
  const 结束 = fcClx + lcbClx
  while (偏移 < 结束 && 表[偏移] === 0x01) {
    if (偏移 + 3 > 结束) throw new Error('Word 文档格式表损坏')
    偏移 += 3 + 表.readUInt16LE(偏移 + 1)
  }
  if (偏移 + 5 > 结束 || 表[偏移] !== 0x02) throw new Error('Word 文档正文索引损坏')
  const lcb = 表.readUInt32LE(偏移 + 1)
  const plc起点 = 偏移 + 5
  if (lcb < 16 || plc起点 + lcb > 结束) throw new Error('Word 文档正文索引损坏')
  const 片段数 = Math.floor((lcb - 4) / 12)
  const 文本块 = []
  for (let 序号 = 0; 序号 < 片段数; 序号++) {
    const cp起 = 表.readUInt32LE(plc起点 + 序号 * 4)
    const cp止 = 表.readUInt32LE(plc起点 + (序号 + 1) * 4)
    const 数量 = Math.max(0, cp止 - cp起)
    const pcd位置 = plc起点 + (片段数 + 1) * 4 + 序号 * 8
    if (pcd位置 + 8 > plc起点 + lcb) break
    let fc = 表.readUInt32LE(pcd位置 + 2)
    const 压缩 = (fc & 0x40000000) !== 0
    fc &= 0x3FFFFFFF
    if (压缩) {
      const 开始 = Math.floor(fc / 2)
      const 数据 = 文档.subarray(开始, 开始 + 数量)
      if (数据.length < 数量) throw new Error('Word 文档正文越界')
      文本块.push(解码Word单字节文本(数据))
    } else {
      const 开始 = fc
      const 数据 = 文档.subarray(开始, 开始 + 数量 * 2)
      if (数据.length < 数量 * 2) throw new Error('Word 文档正文越界')
      文本块.push(数据.toString('utf16le'))
    }
  }
  let 全文 = 文本块.join('')
  if (文本段数 > 0 && 文本段数 < 全文.length) 全文 = 全文.slice(0, 文本段数)
  return 全文
}
function 解析Word文本为模型(文本) {
  const 段落 = []
  let 片段 = []
  let 文字缓存 = ''
  const 域栈 = []
  const 刷新片段 = () => { if (文字缓存) { 片段.push({ 文本: 文字缓存 }); 文字缓存 = '' } }
  const 结束段落 = () => {
    刷新片段()
    段落.push({ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: 片段 })
    片段 = []
  }
  for (let 序号 = 0; 序号 < 文本.length; 序号++) {
    const 字符 = 文本[序号], 码 = 文本.charCodeAt(序号)
    if (码 === 0x13) { 域栈.push('指令'); continue }
    if (码 === 0x14) { if (域栈.length) 域栈[域栈.length - 1] = '结果'; continue }
    if (码 === 0x15) { 域栈.pop(); continue }
    if (域栈.some(状态 => 状态 === '指令')) continue
    if (码 === 0x0D) { 结束段落(); continue }
    if (码 === 0x0C) { 结束段落(); 段落.push({ 类型: '分页符' }); continue }
    if (码 === 0x0B) { 刷新片段(); 片段.push({ 文本: '', 换行: true }); continue }
    if (码 === 0x07 || 码 === 0x09) { 文字缓存 += '\t'; continue }
    if (码 === 0x1E) { 文字缓存 += '-'; continue }
    if ([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x08, 0x1F].includes(码)) continue
    if (码 < 0x20 && 码 !== 0x0A) continue
    文字缓存 += 字符
  }
  if (文字缓存 || 片段.length) 结束段落()
  while (段落.length > 1 && 段落[段落.length - 1].类型 === '段落' && 段落[段落.length - 1].文字.length === 0) 段落.pop()
  return { 段落, 未覆盖: [] }
}
function 读取Doc二进制(bytes) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (bytes.length < 512 || !bytes.subarray(0, 8).equals(CFB签名)) throw new Error('文件不是有效的 Word 97-2003 二进制文档')
  let 复合文档
  try { 复合文档 = CFB.read(bytes, { type: 'buffer' }) } catch { throw new Error('Word 二进制文档结构损坏，无法读取') }
  const 模型数据 = 取流(复合文档, 模型流名称)
  if (模型数据) {
    try {
      const 解析 = JSON.parse(模型数据.toString('utf8'))
      if (解析?.格式 === 'seal-office-word-v1' && Array.isArray(解析.模型?.段落)) return { 模型: 规范化模型(解析.模型), 警告: [] }
    } catch { /* 扩展流损坏时继续读取标准正文 */ }
  }
  const 文本 = 解码Word二进制文本(复合文档)
  return { 模型: 解析Word文本为模型(文本), 警告: ['旧版二进制文字文档已按正文结构导入，复杂版式与表格可能简化，请另存为副本核对'] }
}

// ============ RTF ============
function Rtf转义(文本) {
  let 结果 = ''
  for (const 字符 of String(文本 ?? '')) {
    const 码 = 字符.codePointAt(0)
    if (字符 === '\\') 结果 += '\\\\'
    else if (字符 === '{') 结果 += '\\{'
    else if (字符 === '}') 结果 += '\\}'
    else if (字符 === '\t') 结果 += '\\tab '
    else if (字符 === '\n' || 字符 === '\r') 结果 += '\\line '
    else if (码 >= 32 && 码 <= 126) 结果 += 字符
    else if (码 <= 0xFFFF) 结果 += `\\u${码 > 32767 ? 码 - 65536 : 码}?`
    else {
      const 高 = Math.floor((码 - 0x10000) / 1024) + 0xD800
      const 低 = ((码 - 0x10000) % 1024) + 0xDC00
      结果 += `\\u${高 - 65536}?\\u${低 - 65536}?`
    }
  }
  return 结果
}
function 写入Rtf(模型) {
  const 颜色表 = []
  const 颜色索引 = new Map()
  const 取颜色 = (色) => {
    if (!色) return null
    if (!颜色索引.has(色)) { 颜色索引.set(色, 颜色表.length + 1); 颜色表.push(色) }
    return 颜色索引.get(色)
  }
  const 段内Rtf = (段, 字号默认) => {
    const 字号 = 段.级别 ? ({ 1: 44, 2: 36, 3: 32, 4: 28, 5: 26, 6: 24 }[段.级别] ?? 24) : 字号默认
    const 控制 = ['\\pard\\plain\\f0', `\\fs${字号}`, { 中: '\\qc', 右: '\\qr', 两端: '\\qj', 左: '\\ql' }[段.对齐] ?? '\\ql']
    if (段.级别) 控制.push(`\\outlinelevel${段.级别 - 1}`)
    if (段.列表 === '项目符号') 控制.push('\\seallist1')
    else if (段.列表 === '编号') 控制.push('\\seallist2')
    let 结果 = 控制.join('') + ' '
    let 当前 = null
    for (const 片段 of 段.文字 ?? []) {
      const 目标 = {
        加粗: !!片段.加粗, 倾斜: !!片段.倾斜, 下划线: !!片段.下划线, 删除线: !!片段.删除线,
        cf: 片段.颜色 ? 取颜色(片段.颜色) : null,
        字号: 片段.字号 ? Math.round(片段.字号 * 2) : 字号,
        基线: 片段.基线 ?? '正常',
      }
      const 变更 = []
      if (!当前 || 目标.加粗 !== 当前.加粗) 变更.push(目标.加粗 ? '\\b' : '\\b0')
      if (!当前 || 目标.倾斜 !== 当前.倾斜) 变更.push(目标.倾斜 ? '\\i' : '\\i0')
      if (!当前 || 目标.下划线 !== 当前.下划线) 变更.push(目标.下划线 ? '\\ul' : '\\ulnone')
      if (!当前 || 目标.删除线 !== 当前.删除线) 变更.push(目标.删除线 ? '\\strike' : '\\strike0')
      if (!当前 || 目标.字号 !== 当前.字号) 变更.push(`\\fs${目标.字号}`)
      if (目标.cf !== (当前?.cf ?? null)) 变更.push(目标.cf ? `\\cf${目标.cf}` : '\\cf0')
      if (目标.基线 !== (当前?.基线 ?? '正常')) 变更.push(目标.基线 === '上标' ? '\\super' : 目标.基线 === '下标' ? '\\sub' : '\\nosupersub')
      if (变更.length) 结果 += 变更.join('') + ' '
      当前 = 目标
      if (片段.换行) { 结果 += '\\line '; continue }
      if (片段.链接 && 片段.文本) 结果 += `{\\field{\\*\\fldinst HYPERLINK "${String(片段.链接).replace(/[\\"{}]/g, '')}"}{\\fldrslt ${Rtf转义(片段.文本)}}}`
      else 结果 += Rtf转义(片段.文本)
    }
    return 结果
  }
  const 正文 = []
  for (const 段 of 模型.段落) {
    if (段.类型 === '分页符') { 正文.push('\\page\n'); continue }
    if (段.类型 === '水平线') { 正文.push('\\pard\\plain\\f0\\fs24\\brdrb\\brdrs\\brdrw10\\brsp20\\par\n'); continue }
    if (段.类型 === '表格') {
      const 最大列 = Math.max(1, ...段.行.map(行 => 行.length))
      const 列宽 = Math.max(1200, Math.floor(9000 / 最大列))
      for (const 行 of 段.行) {
        正文.push('\\trowd\\trgaph108\\trleft0')
        for (let 列 = 1; 列 <= Math.max(1, 行.length); 列++) 正文.push(`\\cellx${列宽 * 列}`)
        正文.push('\n')
        for (const 单元 of 行) {
          const 内部段落 = 单元.段落?.length ? 单元.段落 : [{ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: 单元.文字 ?? [] }]
          const 内容 = 内部段落.map(子段 => 段内Rtf(子段, 24)).join('\\par ')
          正文.push(`\\pard\\intbl\\plain\\f0\\fs24 ${内容}\\cell\n`)
        }
        正文.push('\\row\n')
      }
      正文.push('\\pard\\plain\\f0\\fs24\n')
      continue
    }
    正文.push(段内Rtf(段, 24) + '\\par\n')
  }
  const 颜色定义 = [';\\red0\\green0\\blue0;', ...颜色表.map(色 => `\\red${parseInt(色.slice(0, 2), 16)}\\green${parseInt(色.slice(2, 4), 16)}\\blue${parseInt(色.slice(4, 6), 16)};`)].join('')
  return Buffer.from(`{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1{\\fonttbl{\\f0\\fnil\\fcharset134 Microsoft YaHei;}}${颜色定义}\\viewkind4\\pard\\f0\\fs24\n${正文.join('')}}`, 'latin1')
}
function 解析Rtf颜色表(文本) {
  const 颜色表 = []
  const 匹配 = 文本.match(/\{\\colortbl;?([^{}]*)\}/)
  if (!匹配) return 颜色表
  for (const 项 of 匹配[1].split(';')) {
    const 红 = /\\red(\d+)/.exec(项), 绿 = /\\green(\d+)/.exec(项), 蓝 = /\\blue(\d+)/.exec(项)
    if (红 || 绿 || 蓝) {
      颜色表.push([Number(红?.[1] ?? 0), Number(绿?.[1] ?? 0), Number(蓝?.[1] ?? 0)].map(值 => Math.max(0, Math.min(255, 值)).toString(16).padStart(2, '0')).join('').toUpperCase())
    }
  }
  return 颜色表
}
function 解码RTF字节(字节) {
  try { return new TextDecoder('gbk').decode(字节) } catch { return Buffer.from(字节).toString('latin1') }
}
function 读取Rtf模型(bytes) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  const 文本 = bytes.toString('latin1')
  if (!/^\s*\{\\rtf/.test(文本)) throw new Error('文件不是有效的 RTF 富文本文档')
  const 颜色表 = 解析Rtf颜色表(文本)
  const 结果段落 = []
  let 段落状态 = { 级别: 0, 对齐: '左', 列表: '无' }
  let 当前格式 = { 加粗: false, 倾斜: false, 下划线: false, 删除线: false, 字号: 12, 颜色: null, 基线: undefined, 链接: undefined }
  let 栈 = []
  let 跳过 = false
  let 目的地 = null
  let 待跳过字符 = 0
  let 文本缓冲 = ''
  let 表格行 = []
  let 当前行 = []
  let 当前单元 = []
  let 当前文字 = []
  let 在表格 = false
  let 位置 = 0
  const 刷新文本 = () => {
    if (!文本缓冲) return
    const 片段 = { 文本: 文本缓冲 }
    if (!跳过) {
      if (当前格式.加粗) 片段.加粗 = true
      if (当前格式.倾斜) 片段.倾斜 = true
      if (当前格式.下划线) 片段.下划线 = true
      if (当前格式.删除线) 片段.删除线 = true
      if (当前格式.字号 && Math.abs(当前格式.字号 - 12) > 0.01) 片段.字号 = 当前格式.字号
      if (当前格式.基线) 片段.基线 = 当前格式.基线
      if (当前格式.颜色) 片段.颜色 = 当前格式.颜色
      if (当前格式.链接) 片段.链接 = 当前格式.链接
    }
    文本缓冲 = ''
    if (跳过) return
    if (在表格) 当前单元.push(片段)
    else 当前文字.push(片段)
  }
  const 结束表格 = () => {
    刷新文本()
    if (当前单元.length) { 当前行.push({ 表头: false, 文字: 当前单元 }); 当前单元 = [] }
    if (当前行.length) 表格行.push(当前行)
    if (表格行.length) {
      const 列数 = Math.max(...表格行.map(行 => 行.length))
      结果段落.push({ 类型: '表格', 行: 表格行.map(行 => { while (行.length < 列数) 行.push({ 表头: false, 文字: [] }); return 行 }) })
    }
    表格行 = []; 当前行 = []; 当前单元 = []; 在表格 = false
  }
  const 开始新段落 = () => {
    刷新文本()
    if (在表格) return
    if (表格行.length || 当前行.length) 结束表格()
    if (当前文字.length) {
      结果段落.push({ 类型: '段落', 级别: 段落状态.级别, 对齐: 段落状态.对齐, 列表: 段落状态.列表, 文字: 当前文字 })
      当前文字 = []
    }
  }
  const 读取控制 = () => {
    const 起 = 位置
    while (位置 < 文本.length && /[a-zA-Z]/.test(文本[位置])) 位置++
    const 名称 = 文本.slice(起, 位置)
    let 数字串 = ''
    if (文本[位置] === '-' || /\d/.test(文本[位置] ?? '')) {
      const 数字起 = 位置
      if (文本[位置] === '-') 位置++
      while (位置 < 文本.length && /\d/.test(文本[位置])) 位置++
      数字串 = 文本.slice(数字起, 位置)
    }
    if (文本[位置] === ' ') 位置++
    return { 名称, 参数: 数字串 ? Number(数字串) : null }
  }
  const 处理控制 = (名称, 参数) => {
    if (跳过) return
    switch (名称) {
      case 'par': case 'sect': 开始新段落(); break
      case 'line': 刷新文本(); if (在表格) 当前单元.push({ 文本: '', 换行: true }); else 当前文字.push({ 文本: '', 换行: true }); break
      case 'page': 开始新段落(); 结果段落.push({ 类型: '分页符' }); break
      case 'pard': 段落状态 = { 级别: 0, 对齐: '左', 列表: '无' }; break
      case 'plain': 当前格式 = { 加粗: false, 倾斜: false, 下划线: false, 删除线: false, 字号: 12, 颜色: null, 基线: undefined, 链接: undefined }; break
      case 'b': 当前格式.加粗 = 参数 !== 0; break
      case 'i': 当前格式.倾斜 = 参数 !== 0; break
      case 'ul': case 'uld': case 'uldb': 当前格式.下划线 = 参数 !== 0; break
      case 'ulnone': 当前格式.下划线 = false; break
      case 'strike': 当前格式.删除线 = 参数 !== 0; break
      case 'fs': if (参数) 当前格式.字号 = 参数 / 2; break
      case 'cf': if (参数 && 参数 > 0) { const 色 = 颜色表[参数 - 1]; 当前格式.颜色 = 色 || null } else 当前格式.颜色 = null; break
      case 'super': 当前格式.基线 = '上标'; break
      case 'sub': 当前格式.基线 = '下标'; break
      case 'nosupersub': 当前格式.基线 = undefined; break
      case 'qc': 段落状态.对齐 = '中'; break
      case 'qr': 段落状态.对齐 = '右'; break
      case 'qj': 段落状态.对齐 = '两端'; break
      case 'ql': 段落状态.对齐 = '左'; break
      case 'outlinelevel': 段落状态.级别 = Math.max(0, Math.min(6, (参数 ?? -1) + 1)); break
      case 'seallist': 段落状态.列表 = 参数 === 1 ? '项目符号' : 参数 === 2 ? '编号' : '无'; break
      case 'uc': if (参数 !== null) 待跳过字符 = Math.max(0, 参数); break
      case 'u': if (参数 !== null) { const 码 = 参数 < 0 ? 参数 + 65536 : 参数; 文本缓冲 += String.fromCharCode(码); 待跳过字符 = 待跳过字符 || 1 } break
      case 'tab': 文本缓冲 += '\t'; break
      case 'emdash': 文本缓冲 += '—'; break
      case 'endash': 文本缓冲 += '–'; break
      case 'lquote': 文本缓冲 += '‘'; break
      case 'rquote': 文本缓冲 += '’'; break
      case 'ldblquote': 文本缓冲 += '“'; break
      case 'rdblquote': 文本缓冲 += '”'; break
      case 'bullet': 文本缓冲 += '•'; break
      case 'intbl': 在表格 = true; break
      case 'trowd': 在表格 = true; 当前行 = []; 当前单元 = []; break
      case 'cell': if (在表格) { 刷新文本(); 当前行.push({ 表头: false, 文字: 当前单元 }); 当前单元 = [] } break
      case 'row': if (在表格) { 刷新文本(); if (当前单元.length) { 当前行.push({ 表头: false, 文字: 当前单元 }); 当前单元 = [] }; if (当前行.length) 表格行.push(当前行); 当前行 = []; 在表格 = false } break
      case 'fldinst': case 'fonttbl': case 'stylesheet': case 'info': case 'pict': case 'object': case 'header': case 'footer': case 'headerl': case 'headerr': case 'headerf': case 'footerl': case 'footerr': case 'footerf': case 'listtable': case 'listoverridetable': case 'revtbl': case 'rsidtbl': case 'generator': case 'xmlnstbl': case 'themedata': case 'colorschememapping': case 'latentstyles': case 'datastore': case 'nonshppict':
        跳过 = true; break
      case 'colortbl': 跳过 = true; 目的地 = 'colortbl'; break
      case 'fldrslt': 跳过 = false; break
      default: break
    }
  }
  while (位置 < 文本.length) {
    const 字符 = 文本[位置]
    if (字符 === '{') {
      栈.push({ 当前格式: { ...当前格式 }, 段落状态: { ...段落状态 }, 跳过, 目的地, 待跳过字符 })
      位置++
      continue
    }
    if (字符 === '}') {
      刷新文本()
      const 保存 = 栈.pop()
      if (!保存) break
      当前格式 = 保存.当前格式; 段落状态 = 保存.段落状态; 跳过 = 保存.跳过; 目的地 = 保存.目的地; 待跳过字符 = 保存.待跳过字符
      位置++
      continue
    }
    if (字符 === '\\') {
      位置++
      if (位置 >= 文本.length) break
      const 下一个 = 文本[位置]
      if (/[a-zA-Z]/.test(下一个)) {
        const { 名称, 参数 } = 读取控制()
        处理控制(名称, 参数)
        continue
      }
      if (下一个 === "'") {
        const 十六 = 文本.slice(位置 + 1, 位置 + 3)
        位置 += 3
        if (/^[0-9a-fA-F]{2}$/.test(十六)) {
          const 字节集 = [parseInt(十六, 16)]
          while (文本[位置] === '\\' && 文本[位置 + 1] === "'" && /^[0-9a-fA-F]{2}$/.test(文本.slice(位置 + 2, 位置 + 4))) {
            字节集.push(parseInt(文本.slice(位置 + 2, 位置 + 4), 16)); 位置 += 4
          }
          if (!跳过) 文本缓冲 += 解码RTF字节(字节集)
        }
        continue
      }
      if (下一个 === '*') { 跳过 = true; 位置++; continue }
      if (下一个 === '~') { if (!跳过) 文本缓冲 += '\u00A0'; 位置++; continue }
      if (下一个 === '-') { 位置++; continue }
      if (下一个 === '_') { if (!跳过) 文本缓冲 += '-'; 位置++; continue }
      if (下一个 === '\\') { if (!跳过) 文本缓冲 += '\\'; 位置++; continue }
      if (下一个 === '{') { if (!跳过) 文本缓冲 += '{'; 位置++; continue }
      if (下一个 === '}') { if (!跳过) 文本缓冲 += '}'; 位置++; continue }
      if (下一个 === '\n' || 下一个 === '\r') {
        位置++; if (下一个 === '\r' && 文本[位置] === '\n') 位置++
        continue
      }
      位置++
      continue
    }
    if (字符 === '\r' || 字符 === '\n') { 位置++; continue }
    if (跳过) { 位置++; continue }
    if (待跳过字符 > 0) { 待跳过字符--; 位置++; continue }
    文本缓冲 += 字符
    位置++
  }
  开始新段落()
  if (表格行.length || 当前行.length || 当前单元.length) 结束表格()
  const 规范化 = []
  for (const 项 of 结果段落) {
    if (项.类型 !== '段落') { 规范化.push(项); continue }
    if (!项.文字.length) continue
    if (项.文字.every(片段 => !片段.文本 && !片段.换行)) continue
    规范化.push(项)
  }
  if (!规范化.length) 规范化.push({ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: [{ 文本: '' }] })
  return { 段落: 规范化, 未覆盖: [] }
}

// ============ ODF (ODT / OTT / FODT) ============
function Odf段落Xml(段, 样式表, 文本样式表) {
  const 样式名 = `P${样式表.length + 1}`
  const 对齐 = { 左: 'start', 中: 'center', 右: 'end', 两端: 'justify' }[段.对齐] ?? 'start'
  样式表.push(`<style:style style:name="${样式名}" style:family="paragraph"><style:paragraph-properties fo:text-align="${对齐}"/></style:style>`)
  const 内部 = (段.文字 ?? []).map(片段 => {
    if (片段.换行) return '<text:line-break/>'
    const 文本 = 转义Xml(片段.文本 ?? '')
    const 文本样式 = []
    if (片段.加粗) 文本样式.push('fo:font-weight="bold"')
    if (片段.倾斜) 文本样式.push('fo:font-style="italic"')
    if (片段.下划线) 文本样式.push('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"')
    if (片段.删除线) 文本样式.push('style:text-line-through-style="solid"')
    if (片段.颜色) 文本样式.push(`fo:color="#${片段.颜色}"`)
    if (片段.底纹) 文本样式.push(`fo:background-color="#${片段.底纹}"`)
    if (片段.字号) 文本样式.push(`fo:font-size="${片段.字号}pt"`)
    if (片段.字体) 文本样式.push(`style:font-name="${转义Xml(片段.字体)}"`)
    if (片段.基线 === '上标') 文本样式.push('style:text-position="super 58%"')
    if (片段.基线 === '下标') 文本样式.push('style:text-position="sub 58%"')
    let 结果 = 文本
    if (文本样式.length) {
      const 文本样式名 = `T${文本样式表.length + 1}`
      文本样式表.push(`<style:style style:name="${文本样式名}" style:family="text"><style:text-properties ${文本样式.join(' ')}/></style:style>`)
      结果 = `<text:span text:style-name="${文本样式名}">${文本}</text:span>`
    }
    if (片段.链接) 结果 = `<text:a xlink:type="simple" xlink:href="${转义Xml(片段.链接)}">${结果 || 文本}</text:a>`
    return 结果
  }).join('')
  return 段.级别 > 0 ? `<text:h text:outline-level="${段.级别}" text:style-name="${样式名}">${内部}</text:h>` : `<text:p text:style-name="${样式名}">${内部}</text:p>`
}
function 构建Odf文档Xml(模型, 平铺) {
  const 样式表 = [], 文本样式表 = [], 列表样式表 = { 已写: new Set(), 内容: [] }
  const 结果 = []
  const 普通段落Xml = (段, 覆盖列表) => {
    if (段.类型 === '分页符') { 结果.push('<text:p text:style-name="PageBreak"/>'); return }
    if (段.类型 === '水平线') { 结果.push('<text:p text:style-name="HorizontalLine"/>'); return }
    if (段.类型 === '表格') {
      const 列数 = Math.max(1, ...段.行.map(行 => 行.length))
      结果.push('<table:table table:name="Table1">')
      for (let 列 = 0; 列 < 列数; 列++) 结果.push('<table:table-column/>')
      for (const 行 of 段.行) {
        结果.push('<table:table-row>')
        for (const 单元 of 行) {
          const 属性列表 = []
          if (单元.跨列 > 1) 属性列表.push(`table:number-columns-spanned="${单元.跨列}"`)
          if (单元.跨行 > 1) 属性列表.push(`table:number-rows-spanned="${单元.跨行}"`)
          const 内部段 = 单元.段落?.length ? 单元.段落 : [{ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: 单元.文字 ?? [] }]
          结果.push(`<table:table-cell office:value-type="string"${属性列表.length ? ' ' + 属性列表.join(' ') : ''}>${内部段.map(子段 => Odf段落Xml(子段, 样式表, 文本样式表)).join('')}</table:table-cell>`)
        }
        结果.push('</table:table-row>')
      }
      结果.push('</table:table>')
      return
    }
    const 列表 = 覆盖列表 ?? 段.列表
    if (列表 !== '无') {
      const 列表名 = 列表 === '编号' ? 'NumberList' : 'BulletList'
      const 样式定义 = 列表 === '编号'
        ? '<text:list-style style:name="NumberList"><text:list-level-style-number text:level="1" style:num-suffix="." style:num-format="1"/></text:list-style>'
        : '<text:list-style style:name="BulletList"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/></text:list-style>'
      if (!列表样式表.已写.has(列表名)) { 列表样式表.已写.add(列表名); 列表样式表.内容.push(样式定义) }
      结果.push(`<text:list text:style-name="${列表名}"><text:list-item>${Odf段落Xml(段, 样式表, 文本样式表)}</text:list-item></text:list>`)
      return
    }
    结果.push(Odf段落Xml(段, 样式表, 文本样式表))
  }
  for (const 段 of 模型.段落) 普通段落Xml(段)
  const 自动样式 = `<office:automatic-styles>${样式表.join('')}${文本样式表.join('')}${列表样式表.内容.join('')}<style:style style:name="PageBreak" style:family="paragraph"><style:paragraph-properties fo:break-before="page"/></style:style><style:style style:name="HorizontalLine" style:family="paragraph"><style:paragraph-properties fo:border-bottom="0.06in solid #000000"/></style:style></office:automatic-styles>`
  const 正文 = 结果.join('')
  const 命名空间 = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'
  if (平铺) return `<?xml version="1.0" encoding="UTF-8"?><office:document ${命名空间} office:mimetype="${ODT类型}" office:version="1.2">${自动样式}<office:body><office:text>${正文}</office:text></office:body></office:document>`
  return `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${命名空间} office:version="1.2">${自动样式}<office:body><office:text>${正文}</office:text></office:body></office:document-content>`
}
async function 写入Odf(模型, 扩展) {
  if (扩展 === 'fodt') return Buffer.from(构建Odf文档Xml(模型, true), 'utf8')
  const 类型 = 扩展 === 'ott' ? OTT类型 : ODT类型
  const 压缩包 = new JSZip()
  压缩包.file('mimetype', 类型, { compression: 'STORE' })
  压缩包.file('content.xml', 构建Odf文档Xml(模型, false))
  压缩包.file('styles.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2"><office:styles/><office:automatic-styles/><office:master-styles/></office:document-styles>')
  压缩包.file('meta.xml', '<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2"><office:meta><meta:generator>海豹办公</meta:generator></office:meta></office:document-meta>')
  压缩包.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${类型}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/></manifest:manifest>`)
  return Buffer.from(await 压缩包.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}
function 解析Odf文本属性(节点) {
  const 信息 = {}
  const 粗 = 属性按局部名(节点, 'font-weight')
  if (粗 && (/bold/i.test(粗) || (/^\d+$/.test(粗) && Number(粗) >= 600))) 信息.加粗 = true
  const 斜 = 属性按局部名(节点, 'font-style')
  if (斜 === 'italic' || 斜 === 'oblique') 信息.倾斜 = true
  const 下划 = 属性按局部名(节点, 'text-underline-style')
  if (下划 && 下划 !== 'none') 信息.下划线 = true
  const 删除 = 属性按局部名(节点, 'text-line-through-style')
  if (删除 && 删除 !== 'none') 信息.删除线 = true
  const 色 = 属性按局部名(节点, 'color')
  if (色 && /^#[0-9A-Fa-f]{6}$/.test(色)) 信息.颜色 = 色.slice(1).toUpperCase()
  const 底 = 属性按局部名(节点, 'background-color')
  if (底 && /^#[0-9A-Fa-f]{6}$/.test(底)) 信息.底纹 = 底.slice(1).toUpperCase()
  const 号 = 属性按局部名(节点, 'font-size')
  if (号) { const 匹配 = /^([\d.]+)pt$/.exec(号); if (匹配) 信息.字号 = Number(匹配[1]) }
  const 字体 = 属性按局部名(节点, 'font-name') || 属性按局部名(节点, 'font-family')
  if (字体) 信息.字体 = 字体.replace(/^['"]|['"]$/g, '')
  const 位置 = 属性按局部名(节点, 'text-position')
  if (位置 && /super/.test(位置)) 信息.基线 = '上标'
  else if (位置 && /sub/.test(位置)) 信息.基线 = '下标'
  return 信息
}
function 解析Odf样式(根节点) {
  const 段落样式 = new Map(), 文本样式 = new Map(), 列表样式 = new Map()
  const 收集样式 = (节点) => {
    if (局部名(节点.name) === 'style') {
      const 名 = 属性按局部名(节点, 'name'), 族 = 属性按局部名(节点, 'family')
      const 段属性 = 子节点按局部名(节点, 'paragraph-properties')[0]
      const 文本属性 = 子节点按局部名(节点, 'text-properties')[0]
      if (名) {
        if (族 === 'paragraph' || 段属性) {
          const 信息 = {}
          if (段属性) {
            const 对齐 = 属性按局部名(段属性, 'text-align')
            if (对齐) 信息.对齐 = /center/.test(对齐) ? '中' : /end|right/.test(对齐) ? '右' : /justify/.test(对齐) ? '两端' : '左'
            if (属性按局部名(段属性, 'break-before') === 'page') 信息.分页 = true
          }
          if (文本属性) Object.assign(信息, 解析Odf文本属性(文本属性))
          段落样式.set(名, 信息)
        }
        if (族 === 'text' || 文本属性) 文本样式.set(名, 文本属性 ? 解析Odf文本属性(文本属性) : {})
      }
    }
    if (局部名(节点.name) === 'list-style') {
      const 名 = 属性按局部名(节点, 'name')
      if (名) 列表样式.set(名, 全部按局部名(节点, 'list-level-style-number').length > 0 ? '编号' : '项目符号')
    }
    for (const 子 of 节点.children ?? []) 收集样式(子)
  }
  收集样式(根节点)
  return { 段落样式, 文本样式, 列表样式 }
}
function 解析Odf容器(节点, 样式) {
  const 段落 = []
  const 文本样式属性 = (元素) => {
    const 名 = 属性按局部名(元素, 'style-name')
    return 名 && 样式.文本样式.has(名) ? 样式.文本样式.get(名) : {}
  }
  const 解析行内 = (元素, 结果, 继承 = {}) => {
    const 追加文本 = (文本) => { if (文本) 结果.push({ 文本, ...继承 }) }
    if (元素.文本?.length) 追加文本(元素.文本.join(''))
    for (const 子 of 元素.内容 ?? 元素.children ?? []) {
      if (typeof 子 === 'string') { 追加文本(子); continue }
      const 名 = 局部名(子.name)
      if (名 === 's') { const 数 = Math.max(1, Number(属性按局部名(子, 'c')) || 1); 追加文本(' '.repeat(数)); continue }
      if (名 === 'tab') { 追加文本('\t'); continue }
      if (名 === 'line-break') { 结果.push({ 文本: '', 换行: true }); continue }
      if (名 === 'span' || 名 === 'a') {
        const 新格式 = { ...继承, ...文本样式属性(子) }
        if (名 === 'a') { const 链接 = 属性按局部名(子, 'href'); if (链接) 新格式.链接 = 链接 }
        解析行内(子, 结果, 新格式)
        continue
      }
      if (['bookmark', 'bookmark-start', 'bookmark-end', 'note', 'annotation'].includes(名)) continue
      if (子.children?.length || 子.文本?.length) 解析行内(子, 结果, 继承)
    }
  }
  const 建段落 = (元素, 覆盖 = {}) => {
    const 样式名 = 属性按局部名(元素, 'style-name')
    const 样式信息 = 样式名 && 样式.段落样式.has(样式名) ? 样式.段落样式.get(样式名) : {}
    const 级别 = 局部名(元素.name) === 'h' ? Math.max(0, Math.min(6, Number(属性按局部名(元素, 'outline-level')) || 1)) : 0
    const 文字 = []
    解析行内(元素, 文字, {})
    if (!文字.length) 文字.push({ 文本: '' })
    return { 类型: '段落', 级别, 对齐: 样式信息.对齐 ?? '左', 列表: 覆盖.列表 ?? '无', 文字 }
  }
  const 处理 = (元素) => {
    for (const 子 of 元素.children ?? []) {
      const 名 = 局部名(子.name)
      if (['sequence-decls', 'tracked-changes', 'variable-decls', 'user-field-decls'].includes(名)) continue
      if (名 === 'h' || 名 === 'p') {
        const 样式名 = 属性按局部名(子, 'style-name')
        const 样式信息 = 样式名 && 样式.段落样式.has(样式名) ? 样式.段落样式.get(样式名) : {}
        if (样式信息.分页 && 段落.length) 段落.push({ 类型: '分页符' })
        if (样式名 === 'HorizontalLine') 段落.push({ 类型: '水平线' })
        else 段落.push(建段落(子))
        continue
      }
      if (名 === 'soft-page-break') { 段落.push({ 类型: '分页符' }); continue }
      if (名 === 'list') {
        const 列表名 = 属性按局部名(子, 'style-name')
        const 列表类型 = 样式.列表样式.get(列表名) ?? (/num/i.test(列表名 ?? '') ? '编号' : '项目符号')
        const 收集项 = (项节点) => {
          for (const 项 of 项节点.children ?? []) {
            if (局部名(项.name) === 'list-item') {
              for (const 内容 of 项.children ?? []) {
                const 内名 = 局部名(内容.name)
                if (内名 === 'p' || 内名 === 'h') {
                  const 样式名 = 属性按局部名(内容, 'style-name')
                  const 样式信息 = 样式名 && 样式.段落样式.has(样式名) ? 样式.段落样式.get(样式名) : {}
                  if (样式信息.分页) 段落.push({ 类型: '分页符' })
                  段落.push(建段落(内容, { 列表: 列表类型 }))
                } else if (内名 === 'list') 收集项(项)
              }
            }
          }
        }
        收集项(子)
        continue
      }
      if (名 === 'table') {
        const 行列表 = []
        let 表头行数 = 0
        const 收集行 = (表节点) => {
          for (const 子项 of 表节点.children ?? []) {
            const 子名 = 局部名(子项.name)
            if (子名 === 'table-header-rows') { 表头行数 += 全部按局部名(子项, 'table-row').length; 收集行(子项); continue }
            if (子名 === 'table-row') {
              const 重复行 = Math.min(1000, Math.max(1, Number(属性按局部名(子项, 'number-rows-repeated')) || 1))
              for (let 遍 = 0; 遍 < 重复行; 遍++) {
                const 行 = []
                for (const 单元 of 子项.children ?? []) {
                  const 单元名 = 局部名(单元.name)
                  if (单元名 !== 'table-cell' && 单元名 !== 'covered-table-cell') continue
                  const 重复列 = Math.min(1000, Math.max(1, Number(属性按局部名(单元, 'number-columns-repeated')) || 1))
                  const 跨列 = Number(属性按局部名(单元, 'number-columns-spanned')) || 1
                  const 跨行 = Number(属性按局部名(单元, 'number-rows-spanned')) || 1
                  const 内部 = 解析Odf容器(单元, 样式)
                  const 文字 = 内部.flatMap(项 => 项.类型 === '段落' ? 项.文字 : [])
                  for (let 列遍 = 0; 列遍 < 重复列; 列遍++) {
                    const 单元模型 = { 表头: 行列表.length < 表头行数, 文字 }
                    if (列遍 === 0 && 跨列 > 1) 单元模型.跨列 = 跨列
                    if (列遍 === 0 && 跨行 > 1) 单元模型.跨行 = 跨行
                    行.push(单元模型)
                  }
                }
                行列表.push(行)
              }
            }
          }
        }
        收集行(子)
        if (行列表.length) 段落.push({ 类型: '表格', 行: 行列表 })
        continue
      }
      if (子.children?.length) 处理(子)
    }
  }
  处理(节点)
  return 段落
}
async function 读取Odf(字节, 扩展) {
  if (!Buffer.isBuffer(字节)) 字节 = Buffer.from(字节)
  let 内容Xml
  if (扩展 === 'fodt') {
    const 文本 = 字节.toString('utf8').replace(/^\uFEFF/, '')
    if (!/<(?:office:)?document/.test(文本)) throw new Error('文件不是开放文字文档 XML')
    内容Xml = 文本
  } else {
    let 压缩包
    try { 压缩包 = await JSZip.loadAsync(字节) } catch { throw new Error('文字文档压缩包损坏，无法读取') }
    const 类型 = await 压缩包.file('mimetype')?.async('string')
    if (![ODT类型, OTT类型].includes(类型)) throw new Error('文件不是开放文字文档')
    const 内容文件 = 压缩包.file('content.xml')
    if (!内容文件) throw new Error('开放文字文档缺少 content.xml')
    内容Xml = await 内容文件.async('string')
  }
  const 根 = 解析Xml(内容Xml, '开放文字文档内容损坏，无法解析')
  const 样式 = 解析Odf样式(根)
  const 正文节点 = 全部按局部名(根, 'text').find(节点 => 局部名(节点.name) === 'text' && 节点.children?.some(子 => ['p', 'h', 'list', 'table'].includes(局部名(子.name))))
  const 段落 = 解析Odf容器(正文节点 ?? 根, 样式)
  if (!段落.length) 段落.push({ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: [] })
  return { 段落, 未覆盖: [] }
}

// ============ Word 2003 XML ============
function 解析WordXml(字节) {
  const 文本 = Buffer.from(字节).toString('utf8').replace(/^\uFEFF/, '')
  if (!/wordDocument|urn:schemas-microsoft-com:office:word/.test(文本)) throw new Error('文件不是 Word 2003 XML 文档')
  const 根 = 解析Xml(文本, 'Word 2003 XML 内容损坏，无法解析')
  const 文档节点 = 根.children.find(子 => 局部名(子.name) === 'wordDocument') || 根
  const body = 全部按局部名(文档节点, 'body')[0]
  if (!body) throw new Error('Word 2003 XML 缺少正文')
  const 解析文字属性 = (rPr) => {
    const 属性表 = {}
    if (!rPr) return 属性表
    for (const 子 of rPr.children ?? []) {
      const 名 = 局部名(子.name), 值 = 属性按局部名(子, 'val')
      if (名 === 'b' && 值 !== '0' && 值 !== 'false') 属性表.加粗 = true
      if (名 === 'i' && 值 !== '0' && 值 !== 'false') 属性表.倾斜 = true
      if (名 === 'u' && 值 !== 'none') 属性表.下划线 = true
      if (名 === 'strike' && 值 !== '0' && 值 !== 'false') 属性表.删除线 = true
      if (名 === 'color' && 值 && /^[0-9A-Fa-f]{6}$/.test(值)) 属性表.颜色 = 值.toUpperCase()
      if (名 === 'sz' && Number(值) > 0) 属性表.字号 = Number(值) / 2
      if (名 === 'rFonts') { const 字体 = 属性按局部名(子, 'ascii') || 属性按局部名(子, 'hAnsi'); if (字体) 属性表.字体 = 字体 }
      if (名 === 'vertAlign') { if (属性按局部名(子, 'val') === 'superscript') 属性表.基线 = '上标'; if (属性按局部名(子, 'val') === 'subscript') 属性表.基线 = '下标' }
    }
    return 属性表
  }
  const 解析段落 = (节点) => {
    const pPr = 子节点按局部名(节点, 'pPr')[0]
    const 段 = { 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: [] }
    if (pPr) {
      for (const 子 of pPr.children ?? []) {
        const 名 = 局部名(子.name)
        if (名 === 'pStyle') { const 匹配 = /Heading\s*([1-6])/i.exec(属性按局部名(子, 'val') ?? ''); if (匹配) 段.级别 = Number(匹配[1]) }
        if (名 === 'jc') { const 值 = (属性按局部名(子, 'val') ?? '').toLowerCase(); 段.对齐 = 值 === 'center' ? '中' : 值 === 'right' || 值 === 'end' ? '右' : 值 === 'both' || 值 === 'distribute' ? '两端' : '左' }
        if (名 === 'numPr') 段.列表 = '项目符号'
      }
    }
    const 收集运行 = (容器, 继承 = {}) => {
      for (const 子 of 容器.children ?? []) {
        const 名 = 局部名(子.name)
        if (名 === 'r') {
          const 格式 = { ...继承, ...解析文字属性(子节点按局部名(子, 'rPr')[0]) }
          for (const 内容 of 子.children ?? []) {
            const 内容名 = 局部名(内容.name)
            if (内容名 === 't') { const 值 = 文本内容(内容); if (值) 段.文字.push({ 文本: 值, ...格式 }) }
            else if (内容名 === 'tab') 段.文字.push({ 文本: '\t', ...格式 })
            else if (内容名 === 'br') 段.文字.push({ 文本: '', 换行: true })
            else if (内容名 === 'noBreakHyphen') 段.文字.push({ 文本: '-', ...格式 })
          }
        } else if (名 === 'hyperlink') {
          const 链接 = 属性按局部名(子, 'href')
          收集运行(子, 链接 ? { ...继承, 链接 } : 继承)
        } else if (名 === 'ins' || 名 === 'smartTag' || 名 === 'sdtContent') 收集运行(子, 继承)
      }
    }
    收集运行(节点)
    if (!段.文字.length) 段.文字.push({ 文本: '' })
    return 段
  }
  const 解析表格 = (节点) => {
    const 行 = []
    for (const tr of 全部按局部名(节点, 'tr')) {
      const 行数据 = []
      for (const tc of 子节点按局部名(tr, 'tc')) {
        const tcPr = 子节点按局部名(tc, 'tcPr')[0]
        const gridSpan = tcPr ? 子节点按局部名(tcPr, 'gridSpan')[0] : null
        const 跨列 = gridSpan ? Number(属性按局部名(gridSpan, 'val')) || undefined : undefined
        const 段落 = []
        for (const 子 of tc.children ?? []) {
          const 名 = 局部名(子.name)
          if (名 === 'p') 段落.push(解析段落(子))
        }
        const 单元 = { 表头: false, 文字: 段落.flatMap(项 => 项.文字) }
        if (跨列 && 跨列 > 1) 单元.跨列 = 跨列
        if (段落.length) 单元.段落 = 段落
        行数据.push(单元)
      }
      if (行数据.length) 行.push(行数据)
    }
    return { 类型: '表格', 行 }
  }
  const 段落 = []
  const 处理块 = (容器) => {
    for (const 子 of 容器.children ?? []) {
      const 名 = 局部名(子.name)
      if (名 === 'p') 段落.push(解析段落(子))
      else if (名 === 'tbl') { const 表 = 解析表格(子); if (表.行.length) 段落.push(表) }
      else if (名 === 'sectPr') continue
      else if (子.children?.length) 处理块(子)
    }
  }
  处理块(body)
  if (!段落.length) 段落.push({ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: [] })
  return { 段落, 未覆盖: [] }
}

async function 读取文字模型(bytes, 扩展) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
  if (!bytes.length) throw new Error('文件内容为空，无法转换')
  if (扩展 === 'docx') {
    const 读取 = await 读取docx(bytes)
    return { 模型: html转文档模型(读取.html, 读取.页面设置), 警告: 读取.警告 ?? [] }
  }
  if (扩展 === 'doc' || 扩展 === 'dot') return 读取Doc二进制(bytes, 扩展)
  if (扩展 === 'rtf') return { 模型: 读取Rtf模型(bytes), 警告: [] }
  if (扩展 === 'odt' || 扩展 === 'ott' || 扩展 === 'fodt') return { 模型: await 读取Odf(bytes, 扩展), 警告: [] }
  if (扩展 === 'xml') return { 模型: 解析WordXml(bytes), 警告: [] }
  throw new Error('不支持的文字文档输入格式')
}
async function 写入文字格式(模型, 扩展) {
  const 规范 = 规范化模型(模型)
  if (!文字输出扩展.has(扩展)) throw new Error('不支持的文字文档输出格式')
  if (扩展 === 'docx') return 生成docx(规范)
  if (扩展 === 'doc' || 扩展 === 'dot') return 写入Doc二进制(规范)
  if (扩展 === 'rtf') return 写入Rtf(规范)
  if (扩展 === 'odt' || 扩展 === 'ott' || 扩展 === 'fodt') return 写入Odf(规范, 扩展)
  throw new Error('不支持的文字文档输出格式')
}
module.exports = { 文字输入扩展, 文字输出扩展, 读取文字模型, 写入文字格式, 规范化模型, 整篇纯文本, 解析Rtf颜色表 }
