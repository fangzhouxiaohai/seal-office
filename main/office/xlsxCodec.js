const ExcelJS = require('exceljs')
const JSZip = require('jszip')
const SSF = require('ssf')
const path = require('path')
const { 规范Xlsx命名空间 } = require('./xlsxNamespaces')
const { 解码Xml实体 } = require('./xmlEntities')
const { 读取原始公式, 展开共享公式Xml } = require('./xlsxFormulas')
const { 读取工作簿元数据, 读取工作簿日期基准, 读取工作表打印方向, 写入动态元数据 } = require('./xlsxMetadata')
const { 规范公式函数名 } = require('./xlsxFunctionNames')
const { 读取公式兼容模式, 写入公式兼容模式 } = require('./xlsxCompatibility')
const { 解析颜色, 读取索引调色板 } = require('./xlsxColors')
const { 从Xml读取筛选, 规范筛选, 替换工作表筛选Xml, 含降级条件, 解析筛选范围, 行满足筛选 } = require('./xlsxFilter')
const { 筛选降级告警, 内部名称告警 } = require('./warningLevels')
const { 读取工作簿定义名, 写入打印定义名, 规范打印定义名 } = require('./xlsxDefinedNames')
const { 读取表格功能, 写入表格功能, 移除生成表格的筛选 } = require('./xlsxSheetFeatures')

const 单张图片字节上限 = 5 * 1024 * 1024
const 工作簿图片字节上限 = 20 * 1024 * 1024
const 图片尺寸上限 = 4096
const 图片行上限 = 500
const 图片列上限 = 50

function 校验超链接目标(目标) {
  if (typeof 目标 !== 'string') return null
  const 结果 = 目标.trim()
  if (结果.length === 0 || 结果.length > 32768 || /[\u0000-\u001f\u007f]/.test(结果)) return null
  const 协议 = 结果.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase()
  if (协议 && ['javascript', 'vbscript', 'data'].includes(协议)) return null
  return 结果
}

function 识别图片格式(数据) {
  if (!Buffer.isBuffer(数据)) return null
  if (数据.length >= 45 && 数据.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    let 偏移 = 8
    let 有图像内容 = false
    while (偏移 + 12 <= 数据.length) {
      const 长度 = 数据.readUInt32BE(偏移)
      if (长度 > 数据.length - 偏移 - 12) return null
      const 类型 = 数据.toString('ascii', 偏移 + 4, 偏移 + 8)
      if (偏移 === 8 && (类型 !== 'IHDR' || 长度 !== 13 || 数据.readUInt32BE(偏移 + 8) === 0 || 数据.readUInt32BE(偏移 + 12) === 0)) return null
      if (类型 === 'IDAT') 有图像内容 = true
      偏移 += 长度 + 12
      if (类型 === 'IEND') return 长度 === 0 && 偏移 === 数据.length && 有图像内容 ? 'png' : null
    }
    return null
  }
  if (数据.length >= 16 && 数据[0] === 0xff && 数据[1] === 0xd8 &&
    数据[数据.length - 2] === 0xff && 数据[数据.length - 1] === 0xd9) {
    let 偏移 = 2
    let 有图像尺寸 = false
    while (偏移 < 数据.length - 2) {
      if (数据[偏移] !== 0xff) return null
      while (数据[偏移] === 0xff) 偏移 += 1
      const 标记 = 数据[偏移]
      偏移 += 1
      if (标记 === 0xd9 || 标记 === 0x00 || 偏移 + 2 > 数据.length - 2) return null
      if (标记 === 0x01 || (标记 >= 0xd0 && 标记 <= 0xd7)) continue
      const 长度 = 数据.readUInt16BE(偏移)
      if (长度 < 2 || 偏移 + 长度 > 数据.length - 2) return null
      if ((标记 >= 0xc0 && 标记 <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(标记)) &&
        长度 >= 8 && 数据.readUInt16BE(偏移 + 3) > 0 && 数据.readUInt16BE(偏移 + 5) > 0) 有图像尺寸 = true
      if (标记 === 0xda) return 有图像尺寸 && 偏移 + 长度 < 数据.length - 2 ? 'jpeg' : null
      偏移 += 长度
    }
  }
  return null
}

function 解码图片(图片, 状态) {
  if (!图片 || !['png', 'jpeg'].includes(图片.格式) || typeof 图片.数据 !== 'string' ||
    图片.数据.length === 0 || 图片.数据.length % 4 !== 0) {
    throw new Error('图片格式或数据无效')
  }
  const 预计字节 = 图片.数据.length * 3 / 4 - (图片.数据.endsWith('==') ? 2 : 图片.数据.endsWith('=') ? 1 : 0)
  if (预计字节 > 单张图片字节上限) throw new Error('单张图片超过五兆字节')
  if (状态.总字节 + 预计字节 > 工作簿图片字节上限) throw new Error('工作簿图片超过二十兆字节')
  const 数据 = Buffer.from(图片.数据, 'base64')
  if (数据.length === 0 || 数据.length > 单张图片字节上限 || 数据.toString('base64') !== 图片.数据 || 识别图片格式(数据) !== 图片.格式) {
    throw new Error('图片格式或数据无效')
  }
  if (![图片.横偏移 ?? 0, 图片.纵偏移 ?? 0].every(v=>Number.isInteger(v) && v>=0 && v<=图片尺寸上限*9525) ||
    !Number.isInteger(图片.行) || 图片.行 < 0 || 图片.行 >= 图片行上限 ||
    !Number.isInteger(图片.列) || 图片.列 < 0 || 图片.列 >= 图片列上限 ||
    !Number.isInteger(图片.宽) || 图片.宽 < 1 || 图片.宽 > 图片尺寸上限 ||
    !Number.isInteger(图片.高) || 图片.高 < 1 || 图片.高 > 图片尺寸上限) {
    throw new Error('图片位置或尺寸无效')
  }
  状态.总字节 += 数据.length
  if (状态.总字节 > 工作簿图片字节上限) throw new Error('工作簿图片超过二十兆字节')
  return 数据
}

function 锚点距离(工作表, 起始, 结束, 方向) {
  const 起始索引 = 方向 === '列' ? 起始.nativeCol : 起始.nativeRow
  const 结束索引 = 方向 === '列' ? 结束.nativeCol : 结束.nativeRow
  const 起始偏移 = 方向 === '列' ? 起始.nativeColOff : 起始.nativeRowOff
  const 结束偏移 = 方向 === '列' ? 结束.nativeColOff : 结束.nativeRowOff
  const 索引上限 = 方向 === '列' ? 16384 : 1048576
  if (!Number.isInteger(起始索引) || !Number.isInteger(结束索引) || 起始索引 < 0 || 结束索引 >= 索引上限 ||
    结束索引 < 起始索引 || 结束索引 - 起始索引 > 图片尺寸上限) return null
  let 距离 = (结束偏移 - 起始偏移) / 9525
  for (let 索引 = 起始索引; 索引 < 结束索引; 索引 += 1) {
    const 尺寸 = 方向 === '列' ? 工作表.getColumn(索引 + 1).width : 工作表.getRow(索引 + 1).height
    距离 += 方向 === '列' ? (Number.isFinite(尺寸) ? 尺寸 * 7 : 64) : (Number.isFinite(尺寸) ? 尺寸 * 4 / 3 : 20)
    if (距离 > 图片尺寸上限 + 1) return null
  }
  return Math.round(距离)
}

function 读取工作表图片(工作表, 工作簿, 状态) {
  const 图片列表 = []
  for (const 图片 of 工作表.getImages()) {
    const 媒体 = 工作簿.getImage(图片.imageId)
    const 格式 = 媒体?.extension?.toLowerCase() === 'jpg' ? 'jpeg' : 媒体?.extension?.toLowerCase()
    const 数据 = 媒体?.buffer
    const 起点 = 图片.range?.tl
    const 宽 = 图片.range?.ext?.width ?? (图片.range?.br && 起点 ? 锚点距离(工作表, 起点, 图片.range.br, '列') : null)
    const 高 = 图片.range?.ext?.height ?? (图片.range?.br && 起点 ? 锚点距离(工作表, 起点, 图片.range.br, '行') : null)
    const 行 = 起点?.nativeRow
    const 列 = 起点?.nativeCol
    const 尺寸宽 = Math.round(宽)
    const 尺寸高 = Math.round(高)
    if (!['png', 'jpeg'].includes(格式) || !Buffer.isBuffer(数据) || 数据.length === 0 ||
      数据.length > 单张图片字节上限 || 识别图片格式(数据) !== 格式 ||
      !Number.isInteger(行) || 行 < 0 || 行 >= 图片行上限 || !Number.isInteger(列) || 列 < 0 || 列 >= 图片列上限 ||
      !Number.isInteger(尺寸宽) || 尺寸宽 < 1 || 尺寸宽 > 图片尺寸上限 ||
      !Number.isInteger(尺寸高) || 尺寸高 < 1 || 尺寸高 > 图片尺寸上限 ||
      状态.总字节 + 数据.length > 工作簿图片字节上限) {
      状态.警告.add('图片或媒体未导入')
      状态.警告.add('绘图对象未导入')
      continue
    }
    状态.总字节 += 数据.length
    状态.已导入图片数 += 1
    if (typeof 媒体.name === 'string' && 媒体.name) 状态.已导入媒体.add(`${媒体.name}.${媒体.extension}`.toLowerCase())
    else 状态.无名媒体.push(数据)
    const 超链接 = 图片.range.hyperlinks
    const 有超链接 = 超链接 && typeof 超链接 === 'object' &&
      (typeof 超链接.hyperlink === 'string' && 超链接.hyperlink.length > 0 ||
        typeof 超链接.rId === 'string' && 超链接.rId.length > 0 ||
        typeof 超链接.tooltip === 'string' && 超链接.tooltip.length > 0)
    const 锚点规则不同 = 图片.range.editAs !== undefined && 图片.range.editAs !== 'oneCell'
    const 偏移 = {}
    if (!图片.range.br && [起点.nativeColOff,起点.nativeRowOff].every(v=>Number.isInteger(v) && v>=0 && v<=图片尺寸上限*9525)) {
      if (起点.nativeColOff) 偏移.横偏移 = 起点.nativeColOff
      if (起点.nativeRowOff) 偏移.纵偏移 = 起点.nativeRowOff
    }
    if ((起点.nativeColOff && !偏移.横偏移) || (起点.nativeRowOff && !偏移.纵偏移) || 图片.range.br?.nativeColOff || 图片.range.br?.nativeRowOff ||
      锚点规则不同 || 有超链接) 状态.警告.add('绘图对象未导入')
    图片列表.push({ 格式, 数据: 数据.toString('base64'), 行, 列, 宽: 尺寸宽, 高: 尺寸高, ...偏移 })
  }
  return 图片列表
}

function 读取批注文本(批注) {
  if (typeof 批注 === 'string') return 批注
  if (批注 && Array.isArray(批注.texts)) {
    return 批注.texts.map((片段) => typeof 片段.text === 'string' ? 片段.text : '').join('')
  }
  return null
}

const 页边距方案 = {
  常规: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
  窄: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
  适中: { left: 0.75, right: 0.75, top: 1, bottom: 1, header: 0.3, footer: 0.3 },
  宽: { left: 1, right: 1, top: 1, bottom: 1, header: 0.3, footer: 0.3 },
}
const 纸张编号 = { Letter: 1, A4: 9, A5: 11, B5: 13 }
const 基础数字格式 = { 常规: 'General', 货币: '"¥"#,##0.00', 百分比: '0.00%', 千位分隔: '#,##0' }

function 转写颜色(颜色) {
  if (typeof 颜色 !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(颜色)) throw new Error('单元格颜色格式无效')
  return { argb: `FF${颜色.slice(1).toUpperCase()}` }
}

async function 读取主题颜色(压缩包) {
  const 文件 = 压缩包.file('xl/theme/theme1.xml')
  if (!文件) return []
  const xml = await 文件.async('string')
  const 命名空间 = '(?:[\\w.-]+:)?'
  const 方案 = xml.match(new RegExp(`<${命名空间}clrScheme\\b[^>]*>([\\s\\S]*?)<\\/${命名空间}clrScheme>`))?.[1]
  if (!方案) return []
  // 主题索引的顺序与颜色方案 XML 中的深浅色排列不同。
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((名称) => {
    const 内容 = 方案.match(new RegExp(`<${命名空间}${名称}\\b[^>]*>([\\s\\S]*?)<\\/${命名空间}${名称}>`))?.[1]
    if (!内容) return undefined
    const rgb = 内容.match(new RegExp(`<${命名空间}srgbClr\\b[^>]*>`))?.[0]
    const 系统色 = 内容.match(new RegExp(`<${命名空间}sysClr\\b[^>]*>`))?.[0]
    const 色值 = rgb ? 读取Xml属性(rgb, 'val') : 系统色 ? 读取Xml属性(系统色, 'lastClr') : undefined
    return typeof 色值 === 'string' && /^[0-9a-f]{6}$/i.test(色值) ? 色值.toUpperCase() : undefined
  })
}

/**
 * 颜色上下文：{ 主题颜色, 索引调色板 }。支持直接 ARGB（忽略透明通道）、索引色、主题色及色调；
 * 用途为“边框”时无法解析也不提示，其余无法解析时提示“部分颜色按近似值导入”（保真风险）。
 */
function 读取颜色(颜色, 警告, 颜色上下文, 用途 = '字体') {
  return 解析颜色(颜色, 警告, { ...颜色上下文, 用途 })
}

function 写入基础格式(单元格, 格式) {
  if (!格式 || Object.keys(格式).length === 0) return
  const 字体 = { ...格式.字体元数据 }
  if (格式.字体 !== undefined) 字体.name = 格式.字体
  if (格式.字号 !== undefined) 字体.size = 格式.字号
  if (格式.加粗 !== undefined) 字体.bold = 格式.加粗
  if (格式.斜体 !== undefined) 字体.italic = 格式.斜体
  if (格式.下划线 !== undefined) 字体.underline = 格式.下划线
  if (格式.字体颜色) 字体.color = 转写颜色(格式.字体颜色)
  if (Object.keys(字体).length > 0) 单元格.font = 字体
  if (格式.填充颜色) 单元格.fill = { type: 'pattern', pattern: 'solid', fgColor: 转写颜色(格式.填充颜色) }
  const 对齐 = { ...格式.对齐元数据 }
  if (格式.水平对齐) 对齐.horizontal = 格式.水平对齐
  if (格式.垂直对齐) 对齐.vertical = 格式.垂直对齐
  if (格式.自动换行 !== undefined) 对齐.wrapText = 格式.自动换行
  if (格式.缩小字体填充 !== undefined) 对齐.shrinkToFit = 格式.缩小字体填充
  if (Object.keys(对齐).length > 0) 单元格.alignment = 对齐
  if (格式.数字格式代码 !== undefined) {
    if (typeof 格式.数字格式代码 !== 'string' || !格式.数字格式代码 || 格式.数字格式代码.length > 4096) throw new Error('数字格式代码无效')
    单元格.numFmt = 格式.数字格式代码
  } else if (格式.数字格式) {
    if (格式.数字格式 === '数值' || 格式.数字格式 === '百分比') {
      const 位数 = 格式.小数位 ?? 2
      if (!Number.isInteger(位数) || 位数 < 0 || 位数 > 10) throw new Error('数字格式小数位无效')
      单元格.numFmt = `0${位数 ? `.${'0'.repeat(位数)}` : ''}${格式.数字格式 === '百分比' ? '%' : ''}`
    }
    else 单元格.numFmt = 基础数字格式[格式.数字格式]
  }
  if (格式.边框) {
    const 边框 = {}
    for (const [中文, 英文] of [['上', 'top'], ['下', 'bottom'], ['左', 'left'], ['右', 'right']]) {
      if (格式.边框[中文]) 边框[英文] = { style: 'thin', ...(格式.边框颜色?.[中文] ? { color: 转写颜色(格式.边框颜色[中文]) } : {}) }
    }
    单元格.border = 边框
  }
}

function 读取基础格式(单元格, 警告, 主题颜色) {
  const 原格式 = 单元格.style ?? {}
  const 格式 = {}
  const 字体 = 原格式.font
  if (字体) {
    const 元数据 = Object.fromEntries(['charset', 'family', 'scheme'].filter(键 => 字体[键] !== undefined).map(键 => [键, 字体[键]]))
    if (Object.keys(元数据).length) 格式.字体元数据 = 元数据
    if (字体.name) 格式.字体 = 字体.name
    if (typeof 字体.size === 'number') 格式.字号 = 字体.size
    if (字体.bold !== undefined) 格式.加粗 = !!字体.bold
    if (字体.italic !== undefined) 格式.斜体 = !!字体.italic
    if (字体.underline !== undefined) {
      格式.下划线 = !!字体.underline
      if (字体.underline !== true && 字体.underline !== false && 字体.underline !== 'single') 警告.add('部分下划线样式未导入')
    }
    if (字体.color) { const 颜色 = 读取颜色(字体.color, 警告, 主题颜色, '字体'); if (颜色) 格式.字体颜色 = 颜色 }
    if (Object.keys(字体).some((字段) => !['name', 'size', 'bold', 'italic', 'underline', 'color', 'family', 'scheme', 'charset'].includes(字段))) 警告.add('部分字体样式未导入')
  }
  if (原格式.fill) {
    if (原格式.fill.type === 'pattern' && 原格式.fill.pattern === 'solid') { const 颜色 = 读取颜色(原格式.fill.fgColor, 警告, 主题颜色, '填充'); if (颜色) 格式.填充颜色 = 颜色 }
    else if (原格式.fill.type !== 'pattern' || 原格式.fill.pattern !== 'none') 警告.add('部分单元格填充样式未导入')
  }
  const 对齐 = 原格式.alignment
  if (对齐) {
    if (对齐.horizontal) {
      if (['left', 'center', 'right'].includes(对齐.horizontal)) 格式.水平对齐 = 对齐.horizontal
      else if (对齐.horizontal === 'general') 格式.对齐元数据 = { horizontal: 'general' }
      else 警告.add('部分水平对齐样式未导入')
    }
    if (对齐.vertical) {
      if (['top', 'middle', 'bottom'].includes(对齐.vertical)) 格式.垂直对齐 = 对齐.vertical
      else 警告.add('部分垂直对齐样式未导入')
    }
    if (对齐.wrapText !== undefined) 格式.自动换行 = !!对齐.wrapText
    for (const [字段, 值] of Object.entries(对齐)) {
      if (['horizontal', 'vertical', 'wrapText'].includes(字段)) continue
      if (字段 === 'shrinkToFit' && typeof 值 === 'boolean') {
        格式.缩小字体填充 = 值
        continue
      }
      if ((字段 === 'shrinkToFit' && 值 === false) || (['indent', 'textRotation', 'readingOrder'].includes(字段) && 值 === 0)) {
        格式.对齐元数据 = { ...格式.对齐元数据, [字段]: 值 }
      } else 警告.add('部分对齐样式未导入')
    }
  }
  if (原格式.numFmt && 原格式.numFmt !== 'General') {
    if (原格式.numFmt === 基础数字格式.货币) 格式.数字格式 = '货币'
    else if (/^0(?:\.[0]{1,10})?%$/.test(原格式.numFmt)) {
      格式.数字格式 = '百分比'
      格式.小数位 = 原格式.numFmt.includes('.') ? 原格式.numFmt.length - 3 : 0
    }
    else if (原格式.numFmt === 基础数字格式.千位分隔) 格式.数字格式 = '千位分隔'
    else if (/^0(?:\.[0]{1,10})?$/.test(原格式.numFmt)) {
      格式.数字格式 = '数值'
      格式.小数位 = 原格式.numFmt.includes('.') ? 原格式.numFmt.length - 2 : 0
    } else {
      格式.数字格式代码 = 原格式.numFmt
      try {
        if (原格式.numFmt.length > 4096) throw new Error('格式过长')
        for (const 值 of [1234.5, -1234.5, 0, '文本']) SSF.format(原格式.numFmt, 值)
      } catch { 警告.add('部分数字格式不能准确预览，保存时保留原始格式代码') }
      if (/\[(?:black|blue|cyan|green|magenta|red|white|yellow|color\d+)\]|\[\$[^\]]*-[\da-f]+\]/i.test(原格式.numFmt)) 警告.add('数字格式中的颜色或区域语言仅保留代码，预览可能不同')
    }
  }
  if (原格式.border) {
    const 边框 = {}
    const 边框颜色 = {}
    for (const [中文, 英文] of [['上', 'top'], ['下', 'bottom'], ['左', 'left'], ['右', 'right']]) {
      if (原格式.border[英文]) {
        边框[中文] = true
        if (原格式.border[英文].style !== 'thin') 警告.add('部分边框样式未导入')
        if (原格式.border[英文].color) {
          const 颜色 = 读取颜色(原格式.border[英文].color, 警告, 主题颜色, '边框')
          if (颜色) 边框颜色[中文] = 颜色
        }
      }
    }
    if (Object.keys(边框).length > 0) 格式.边框 = 边框
    if (Object.keys(边框颜色).length > 0) 格式.边框颜色 = 边框颜色
    if (Object.keys(原格式.border).some((字段) => !['top', 'bottom', 'left', 'right'].includes(字段))) 警告.add('部分边框样式未导入')
  }
  if (Object.keys(原格式).some((字段) => !['font', 'fill', 'alignment', 'numFmt', 'border', 'protection'].includes(字段))) 警告.add('部分单元格样式未导入')
  if (原格式.protection) 警告.add('单元格保护属性未导入')
  return 格式
}

function 写入数据验证(单元格, 规则) {
  if (!规则) return
  if (规则.类型 === '列表') {
    if (!Array.isArray(规则.选项) || 规则.选项.length === 0 || 规则.选项.some((值) => typeof 值 !== 'string' || !值.trim() || 值.includes(',')) || `"${规则.选项.join(',')}"`.length > 255) throw new Error('数据验证列表选项无效')
    单元格.dataValidation = { type: 'list', allowBlank: 规则.允许空白 === true, showErrorMessage: true, errorStyle: 'error', errorTitle: '输入不符合规则', error: '请从下拉列表选择有效项目', formulae: [`"${规则.选项.join(',')}"`] }
    return
  }
  if (!['整数', '小数'].includes(规则.类型) || !Number.isFinite(规则.最小值) || !Number.isFinite(规则.最大值) || 规则.最小值 > 规则.最大值 || (规则.类型 === '整数' && (!Number.isInteger(规则.最小值) || !Number.isInteger(规则.最大值)))) throw new Error('数据验证数值范围无效')
  单元格.dataValidation = { type: 规则.类型 === '整数' ? 'whole' : 'decimal', operator: 'between', allowBlank: 规则.允许空白 === true, showErrorMessage: true, errorStyle: 'error', errorTitle: '输入不符合规则', error: '请输入限定范围内的数值', formulae: [规则.最小值, 规则.最大值] }
}

function 读取数据验证规则(原规则, 警告) {
  if (!原规则 || typeof 原规则 !== 'object') return null
  const 允许空白 = 原规则.allowBlank === true
  if (原规则.showErrorMessage === false || (原规则.errorStyle && 原规则.errorStyle !== 'error')) {
    警告.add('数据验证规则未导入')
    return null
  }
  if (原规则.type === 'list' && Array.isArray(原规则.formulae) && 原规则.formulae.length === 1) {
    const 来源 = 原规则.formulae[0]
    if (typeof 来源 === 'string' && /^"[^"]+"$/.test(来源)) {
      const 选项 = 来源.slice(1, -1).split(',')
      if (选项.every((值) => 值.trim() !== '')) return { 类型: '列表', 选项, 允许空白 }
    }
  }
  if ((原规则.type === 'whole' || 原规则.type === 'decimal') && 原规则.operator === 'between' && Array.isArray(原规则.formulae) && 原规则.formulae.length === 2) {
    const 最小值 = Number(原规则.formulae[0])
    const 最大值 = Number(原规则.formulae[1])
    if (Number.isFinite(最小值) && Number.isFinite(最大值) && 最小值 <= 最大值 && (原规则.type !== 'whole' || (Number.isInteger(最小值) && Number.isInteger(最大值)))) {
      return { 类型: 原规则.type === 'whole' ? '整数' : '小数', 最小值, 最大值, 允许空白 }
    }
  }
  警告.add('数据验证规则未导入')
  return null
}

function 展开验证区域(区域) {
  const 匹配 = 区域.match(/^([A-Z]+)([1-9]\d*)(?::([A-Z]+)([1-9]\d*))?$/)
  if (!匹配) return null
  const 列号 = (字母) => [...字母].reduce((值, 字符) => 值 * 26 + 字符.charCodeAt(0) - 64, 0)
  const 转列名 = (序号) => {
    let 结果 = ''
    for (let 当前 = 序号; 当前 > 0; 当前 = Math.floor((当前 - 1) / 26)) 结果 = String.fromCharCode(65 + (当前 - 1) % 26) + 结果
    return 结果
  }
  const 起始列 = 列号(匹配[1])
  const 结束列 = 匹配[3] ? 列号(匹配[3]) : 起始列
  const 起始行 = Number(匹配[2])
  const 结束行 = 匹配[4] ? Number(匹配[4]) : 起始行
  if (结束列 < 起始列 || 结束行 < 起始行 || (结束列 - 起始列 + 1) * (结束行 - 起始行 + 1) > 10000) return null
  const 地址 = []
  for (let 行 = 起始行; 行 <= 结束行; 行 += 1) for (let 列 = 起始列; 列 <= 结束列; 列 += 1) 地址.push(`${转列名(列)}${行}`)
  return 地址
}

function 读取工作表验证(工作表, 警告) {
  const 单元格验证 = {}
  for (const [区域, 原规则] of Object.entries(工作表.dataValidations?.model ?? {})) {
    const 地址列表 = 展开验证区域(区域)
    const 规则 = 读取数据验证规则(原规则, 警告)
    if (!地址列表 || !规则) {
      警告.add('数据验证规则未导入')
      continue
    }
    地址列表.forEach((地址) => { 单元格验证[地址] = 规则 })
    if (原规则.showInputMessage || (原规则.errorTitle && 原规则.errorTitle !== '输入不符合规则') || (原规则.error && !['请从下拉列表选择有效项目', '请输入限定范围内的数值'].includes(原规则.error))) 警告.add('数据验证提示文字未导入')
  }
  return 单元格验证
}

function 读取工作表元数据(工作表, 警告, 筛选, 保护, 主题颜色) {
  const 单元格格式 = {}
  const 单元格富文本 = {}
  const 超链接 = {}
  工作表.eachRow({ includeEmpty: true }, (行) => {
    行.eachCell({ includeEmpty: true }, (单元格) => {
      const 格式 = 读取基础格式(单元格, 警告, 主题颜色)
      if (Array.isArray(单元格.value?.richText)) 单元格富文本[单元格.address] = 单元格.value.richText.map(片段 => ({ 文本: 片段.text, 格式: 读取基础格式({ style: { font: 片段.font } }, 警告, 主题颜色) }))
      if (Object.keys(格式).length > 0) 单元格格式[单元格.address] = 格式
      if (单元格.hyperlink) {
        const 目标 = 校验超链接目标(单元格.hyperlink)
        if (目标) 超链接[单元格.address] = 目标
        else 警告.add('超链接未导入')
      }
    })
  })
  const 列宽 = {}
  const 实际列数 = 工作表.columnCount
  ;(工作表.columns ?? []).slice(0, 实际列数).forEach((列, 索引) => {
    if (typeof 列.width === 'number') 列宽[索引] = 列.width * 7
  })
  const 列布局 = (工作表.model.cols ?? []).map(列 => ({
    起列: 列.min - 1, 止列: 列.max - 1,
    ...(typeof 列.width === 'number' ? { 宽度: 列.width * 7 } : {}),
    格式: 读取基础格式({ style: 列.style }, 警告, 主题颜色),
  }))
  const 行高 = {}
  工作表.eachRow({ includeEmpty: true }, (行) => {
    if (typeof 行.height === 'number') 行高[行.number - 1] = 行.height * 4 / 3
  })
  const 视图 = 工作表.views?.[0]
  let 冻结
  if (视图?.state === 'frozen' && Number.isInteger(视图.xSplit) && Number.isInteger(视图.ySplit)) {
    冻结 = { 行: 视图.ySplit, 列: 视图.xSplit }
  }
  const 默认显示 = (视图) =>
    (!视图.state || 视图.state === 'normal' || 视图.state === 'frozen') &&
    !视图.rightToLeft && 视图.showRowColHeaders !== false &&
    (视图.zoomScale === undefined || Number.isFinite(视图.zoomScale) && 视图.zoomScale >= 10 && 视图.zoomScale <= 400) &&
    (视图.zoomScaleNormal === undefined || Number.isFinite(视图.zoomScaleNormal) && 视图.zoomScaleNormal >= 10 && 视图.zoomScaleNormal <= 400) &&
    (!视图.style || 视图.style === 'normal')
  if ((工作表.views?.length ?? 0) > 1 || (视图 && (!默认显示(视图) || (视图.state === 'frozen' && !冻结)))) {
    警告.add('部分工作表视图设置未导入')
  }
  return {
    单元格格式,
    单元格富文本,
    超链接,
    单元格验证: 读取工作表验证(工作表, 警告),
    合并区域: [...(工作表.model.merges ?? [])],
    列宽, 行高,
    ...(列布局.length ? { 列布局 } : {}),
    ...(Number.isFinite(工作表.properties.defaultColWidth) ? { 默认列宽: 工作表.properties.defaultColWidth * 7 } : {}),
    ...(Number.isFinite(工作表.properties.defaultRowHeight) ? { 默认行高: 工作表.properties.defaultRowHeight * 4 / 3 } : {}),
    ...(视图 ? { 视图: {
      ...(Number.isFinite(视图.zoomScale) ? { 缩放: 视图.zoomScale } : {}),
      ...(Number.isFinite(视图.zoomScaleNormal) ? { 普通缩放: 视图.zoomScaleNormal } : {}),
      显示网格线: 视图.showGridLines !== false,
    } } : {}),
    ...(冻结 ? { 冻结 } : {}),
    ...(筛选 ? { 筛选 } : {}),
    ...(保护 ? { 保护 } : {}),
  }
}

function 读取Xml属性(标记, 名称) {
  const 安全名称 = 名称.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return 标记.match(new RegExp(`(?:^|\\s)${安全名称}="([^"]*)"`, 'i'))?.[1]
}

function 反转义Xml(文本) {
  return 解码Xml实体(文本, '电子表格')
}

async function 工作表Xml路径列表(压缩包) {
  const 工作簿部件 = 压缩包.file('xl/workbook.xml')
  const 关系部件 = 压缩包.file('xl/_rels/workbook.xml.rels')
  if (!工作簿部件 || !关系部件) return []
  const 工作簿Xml = await 工作簿部件.async('string')
  const 关系Xml = await 关系部件.async('string')
  const 关系 = new Map()
  for (const 匹配 of 关系Xml.matchAll(/<Relationship\b[^>]*\/?\s*>/g)) {
    const 标识 = 读取Xml属性(匹配[0], 'Id')
    const 目标 = 读取Xml属性(匹配[0], 'Target')
    if (标识 && 目标) 关系.set(标识, 目标)
  }
  return [...工作簿Xml.matchAll(/<sheet\b[^>]*\/?\s*>/g)].map((匹配) => {
    const 目标 = 关系.get(读取Xml属性(匹配[0], 'r:id'))
    if (!目标) return null
    return 目标.startsWith('/') ? 目标.slice(1) : path.posix.normalize(`xl/${目标}`)
  })
}

async function 读取筛选列表(压缩包, 工作表数) {
  const 路径列表 = await 工作表Xml路径列表(压缩包)
  const 结果 = []
  for (let 索引 = 0; 索引 < 工作表数; 索引 += 1) {
    const 部件 = 压缩包.file(路径列表[索引] ?? '')
    结果.push(部件 ? 从Xml读取筛选(await 部件.async('string')) : undefined)
  }
  return 结果
}

async function 读取保护列表(压缩包, 工作表数) {
  const 路径列表 = await 工作表Xml路径列表(压缩包)
  const 结果 = []
  for (let 索引 = 0; 索引 < 工作表数; 索引 += 1) {
    const 部件 = 压缩包.file(路径列表[索引] ?? '')
    const Xml = 部件 ? await 部件.async('string') : ''
    let 保护
    const parser = require('sax').parser(true, { xmlns: true })
    let 深度 = 0
    parser.onopentag = node => {
      深度++
      if (深度 !== 2 || node.local !== 'sheetProtection' || node.uri !== 'http://schemas.openxmlformats.org/spreadsheetml/2006/main') return
      const 属性 = Object.values(node.attributes).filter(attr => attr.uri !== 'http://www.w3.org/2000/xmlns/')
      const 有效 = attr => ['1', 'true'].includes(attr.value.trim())
      const 权限 = new Set(['sheet','objects','scenarios','formatCells','formatColumns','formatRows','insertColumns','insertRows','insertHyperlinks','deleteColumns','deleteRows','selectLockedCells','sort','autoFilter','pivotTables','selectUnlockedCells'])
      // 属性缺省时 sheet、objects、scenarios 均为 false。未知扩展和密码信息继续保留保真提示。
      if (属性.every(attr => 权限.has(attr.name) && /^(?:0|1|true|false)$/.test(attr.value.trim())) &&
          !属性.some(attr => ['sheet','objects','scenarios'].includes(attr.name) && 有效(attr))) return
      保护 = 属性.length === 1 && 属性[0].name === 'sheet' && 有效(属性[0]) ? '本机' : '外部'
    }
    parser.onclosetag = () => { 深度-- }
    if (Xml) parser.write(Xml).close()
    结果.push(保护)
  }
  return 结果
}

async function 写入筛选Xml(原数据, 筛选列表) {
  if (!筛选列表.some(Boolean)) return 原数据
  const 压缩包 = await JSZip.loadAsync(原数据)
  const 路径列表 = await 工作表Xml路径列表(压缩包)
  for (let 索引 = 0; 索引 < 筛选列表.length; 索引 += 1) {
    const 筛选 = 筛选列表[索引]
    if (!筛选) continue
    const 路径 = 路径列表[索引]
    const 部件 = 路径 && 压缩包.file(路径)
    if (!部件) throw new Error('无法定位工作表筛选数据')
    // 同时兼容自闭合与非自闭合 autoFilter，写后重新解析自校验。
    压缩包.file(路径, 替换工作表筛选Xml(await 部件.async('string'), 筛选))
  }
  return 压缩包.generateAsync({ type: 'nodebuffer' })
}

function 读取页面设置(工作表, 警告, 打印方向, 打印设置) {
  const 原设置 = 工作表.pageSetup ?? {}
  const 页边距 = Object.entries(页边距方案).find(([, 预设]) =>
    Object.entries(预设).every(([字段, 值]) => Math.abs((原设置.margins?.[字段] ?? 值) - 值) < 0.001)
  )?.[0]
  const 纸张大小 = 原设置.paperSize === undefined
    ? '跟随打印机'
    : Object.entries(纸张编号).find(([, 编号]) => 编号 === 原设置.paperSize)?.[0]
  if (!纸张大小) 警告.add('当前纸张规格未导入')
  // ST_Orientation has three valid values. Website exporters commonly write
  // "default" (use the printer's orientation), which is not malformed content.
  // Preserve that choice in the edit model so saving does not force portrait.
  const 方向 = new Map([['portrait', '纵向'], ['landscape', '横向'], ['default', '跟随打印机']]).get(打印方向 ?? 原设置.orientation ?? 'default')
  if (!方向) 警告.add('纸张方向未导入')
  if (原设置.fitToPage || (typeof 原设置.scale === 'number' && 原设置.scale !== 100)) {
    警告.add('打印缩放和分页设置未导入')
  }
  return {
    页边距: 页边距 ?? '常规',
    ...(!页边距 ? { 自定义页边距: { ...原设置.margins } } : {}),
    方向: 方向 ?? '纵向',
    纸张大小: 纸张大小 ?? '跟随打印机',
    ...(打印设置?.打印区域 ? { 打印区域: 打印设置.打印区域 } : {}),
    ...(打印设置?.打印标题行 ? { 打印标题行: 打印设置.打印标题行 } : {}),
    ...(打印设置?.打印标题列 ? { 打印标题列: 打印设置.打印标题列 } : {}),
  }
}

function 写入页面设置(工作表, 页面) {
  if (!页面) return
  const 页边距 = 页面.自定义页边距 ?? 页边距方案[页面.页边距]
  if (页面.自定义页边距 && !['left', 'right', 'top', 'bottom', 'header', 'footer'].every(键 => Number.isFinite(页边距[键]) && 页边距[键] >= 0 && 页边距[键] <= 100)) throw new Error('自定义页边距无效')
  const 纸张 = 纸张编号[页面.纸张大小]
  if (!页边距 || (页面.纸张大小 !== '跟随打印机' && !纸张) || !['纵向', '横向', '跟随打印机'].includes(页面.方向)) {
    throw new Error('页面设置选项无效')
  }
  工作表.pageSetup.orientation = { 横向: 'landscape', 纵向: 'portrait', 跟随打印机: 'default' }[页面.方向]
  工作表.pageSetup.margins = { ...页边距 }
  if (纸张) 工作表.pageSetup.paperSize = 纸张
  写入打印定义名(工作表, 页面)
}

/** 仅对实际存在、但当前表格模型不会写回的内容发出保真提示。 */
async function 收集保真警告(工作簿, 压缩包, 筛选列表, 保护列表, 图片状态, 原始数字列表, 公式来源列表, 定义名) {
  const 警告 = new Set()
  const 文件名 = Object.keys(压缩包.files).filter((名称) => !压缩包.files[名称].dir)
  const 存在部件 = (表达式) => 文件名.some((名称) => 表达式.test(名称))
  if (存在部件(/^xl\/charts\/[^/]+\.xml$/i)) 警告.add('图表未导入')
  const 未匹配媒体 = 文件名.filter((名称) => /^xl\/media\//i.test(名称) && !图片状态.已导入媒体.has(path.posix.basename(名称).toLowerCase()))
  for (const 名称 of 未匹配媒体) {
    const 部件 = 压缩包.file(名称)
    if (!图片状态.无名媒体.length || !部件 || 部件._data?.uncompressedSize > 单张图片字节上限) {
      警告.add('图片或媒体未导入')
      break
    }
    const 原始数据 = await 部件.async('nodebuffer')
    if (!图片状态.无名媒体.some((数据) => 数据.equals(原始数据))) {
      警告.add('图片或媒体未导入')
      break
    }
  }
  const 绘图路径 = 文件名.filter((名称) => /^xl\/drawings\/drawing[^/]*\.xml$/i.test(名称))
  const 绘图内容 = await Promise.all(绘图路径.map((名称) => 压缩包.file(名称).async('string')))
  const 图片节点数 = 绘图内容.reduce((数量, 内容) => 数量 + [...内容.matchAll(/<xdr:pic(?=[\s/>])/g)].length, 0)
  if (绘图内容.some((内容) => /<xdr:(?:sp|graphicFrame|grpSp|cxnSp|contentPart|absoluteAnchor)(?=[\s/>])/i.test(内容) ||
    /<a:xfrm\b[^>]*\b(?:rot|flipH|flipV)\s*=/i.test(内容) ||
    /<a:(?:srcRect|tile|effectLst|effectDag|alphaModFix|alphaRepl|grayscl|duotone|blur|lum|tint|biLevel|clrChange|clrRepl|softEdge|outerShdw|innerShdw|glow|reflection|hlinkClick)(?=[\s/>])/i.test(内容) ||
    /<xdr:cNvPr\b[^>]*\bdescr\s*=/i.test(内容)) ||
    图片节点数 !== 图片状态.已导入图片数 || (绘图路径.length > 0 && 图片节点数 === 0)) 警告.add('绘图对象未导入')
  for (const 提示 of 图片状态.警告) 警告.add(提示)
  if (存在部件(/^xl\/(?:pivotTables|pivotCache)\//i)) 警告.add('数据透视表未导入')
  if (存在部件(/^xl\/threadedComments\//i)) 警告.add('线程批注未导入')
  if (存在部件(/^xl\/(?:externalLinks|connections|queryTables)\//i)) 警告.add('外部数据连接未导入')
  // 以原始 workbook.xml 为准：ExcelJS 会把打印区域等内部名转移到页面设置，不能只看 definedNames。
  if (定义名?.用户名称.length) 警告.add('命名区域未导入')
  if (定义名?.未保留内部名.length) 警告.add(内部名称告警)

  for (const [索引, 工作表] of 工作簿.worksheets.entries()) {
    const 已保留布尔格 = new Set(Object.values(公式来源列表?.[索引] ?? {}).flatMap(来源 => Object.entries(来源.数组缓存 ?? {}).filter(([,值]) => typeof 值 === 'boolean').map(([地址]) => 地址)))
    const 模型 = 工作表.model
    const 筛选 = 筛选列表[索引]
    const 范围 = 筛选 ? 解析筛选范围(筛选.范围) : null
    // 被筛选隐藏的行可由筛选条件重新计算；条件仍显示的行却被隐藏，说明另有手工隐藏。
    const 筛选可解释 = (行号) => !!范围 && 行号 - 1 > 范围.起行 && 行号 - 1 <= 范围.止行 &&
      (含降级条件(筛选) || !行满足筛选(筛选, 行号 - 1, (行, 列) => 工作表.getCell(行 + 1, 列 + 1).text))
    const 隐藏行异常 = 模型.rows?.some((行) => 行 && (行.outlineLevel || 行.collapsed || (行.hidden && !筛选可解释(行.number))))
    if (模型.cols?.some((列) => 列 && (列.hidden || 列.outlineLevel || 列.collapsed)) || 隐藏行异常) {
      警告.add('隐藏行列或分组状态未导入')
    }
    if (工作表.autoFilter && !筛选) 警告.add('筛选条件未导入')
    if (含降级条件(筛选)) 警告.add(筛选降级告警)
    if (保护列表[索引] === '外部') 警告.add('工作表保护设置未导入')
    工作表.eachRow({ includeEmpty: true }, (行) => {
      行.eachCell({ includeEmpty: true }, (单元格) => {
        if (单元格.hyperlink && !校验超链接目标(单元格.hyperlink)) 警告.add('超链接未导入')
        if (单元格.note && 读取批注文本(单元格.note) === null) 警告.add('批注未导入')
        else if (单元格.note && typeof 单元格.note !== 'string') 警告.add('批注格式未导入')
        const 值 = 单元格.value
        if ((值 instanceof Date && 原始数字列表?.[索引]?.[单元格.address] === undefined) || typeof 值 === 'boolean' && !已保留布尔格.has(单元格.address)) {
          警告.add('日期、布尔值或富文本单元格类型未保留')
        }
      })
    })
  }
  return Array.from(警告)
}

/** 把一张工作表渲染为 HTML 表格标记（供文字模块展示与表格模块导入解析） */
function 工作表转Html(工作表, 公式来源, 原始数字) {
  const 行 = []
  工作表.eachRow({ includeEmpty: true }, (行数据) => {
    const 单元格 = []
    行数据.eachCell({ includeEmpty: true }, (单元) => {
      const 从属合并格 = 单元.isMerged && 单元.master?.address !== 单元.address
      const 公式原文 = 公式来源?.[单元.address]?.原始值 ?? (typeof 单元.formula === 'string' && 单元.formula ? `=${单元.formula}` : '')
      const 公式 = !从属合并格 && 公式原文
        ? ` data-formula="${转义(公式原文)}"`
        : ''
      const 值类型 = !从属合并格 && (typeof 单元.value === 'string' || Array.isArray(单元.value?.richText)) ? ' data-value-type="text"' : ''
      const 批注文本 = 从属合并格 ? null : 读取批注文本(单元.note)
      const 批注 = 批注文本 !== null && 批注文本 !== '' ? ` data-comment="${转义(批注文本)}"` : ''
      // ExcelJS 会把带日期格式的数字（含虚构的 serial 60）变为 Date，原始 XML 数字才是计算/保存依据。
      const 日期序列 = 单元.value instanceof Date ? 原始数字?.[单元.address] : undefined
      单元格.push(`<td${公式}${值类型}${批注}>${转义(从属合并格 ? '' : 日期序列 !== undefined ? String(日期序列) : String(单元.text || ''))}</td>`)
    })
    行.push(`<tr>${单元格.join('')}</tr>`)
  })
  return `<table><tbody>${行.join('')}</tbody></table>`
}

function 读取公式来源(工作表, 日期基准1904) {
  const 公式来源 = {}
  工作表.eachRow(行 => 行.eachCell(单元 => {
    if (单元.isMerged && 单元.master?.address !== 单元.address || typeof 单元.formula !== 'string' || !单元.formula) return
    // ExcelJS 的 value getter 会遗漏 0/false/空字符串，必须从 result getter 读取。
    let 结果 = 单元.result
    if (结果 instanceof Date) 结果 = 25569 + 结果.getTime() / 86400000 - (日期基准1904 ? 1462 : 0)
    const 可保存结果 = typeof 结果 === 'string' || typeof 结果 === 'boolean' || typeof 结果 === 'number' && Number.isFinite(结果) ||
      结果 && typeof 结果 === 'object' && typeof 结果.error === 'string'
    const 数组范围 = 单元.model.shareType === 'array' && typeof 单元.model.ref === 'string' ? 单元.model.ref : undefined
    公式来源[单元.address] = { 原始值: `=${单元.formula}`, ...(可保存结果 ? { 结果 } : {}), ...(数组范围 ? { 数组范围 } : {}) }
  }))
  return 公式来源
}

/** Typed dynamic child caches cannot be recovered from HTML text alone. */
function 补充动态类型缓存(工作表, 来源, 原始数字, 警告, 预算) {
  for (const [锚点, 公式] of Object.entries(来源)) {
    if (!公式.动态数组 || typeof 公式.数组范围 !== 'string') continue
    const 范围 = /^([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?$/.exec(公式.数组范围)
    if (!范围) continue
    const 列号 = 字母 => [...字母].reduce((数, 字符) => 数 * 26 + 字符.charCodeAt(0) - 64, 0)
    const 首行 = Number(范围[2]), 尾行 = Number(范围[4] ?? 范围[2]), 首列 = 列号(范围[1]), 尾列 = 列号(范围[3] ?? 范围[1])
    const 数量 = (尾行 - 首行 + 1) * (尾列 - 首列 + 1)
    if (尾行 < 首行 || 尾列 < 首列 || 尾行 > 1048576 || 尾列 > 16384 || 数量 > 100000 || 数量 > 预算.剩余) { 警告.add('部分动态数组区域超过安全上限，未完整导入其缓存'); continue }
    预算.剩余 -= 数量
    const 类型缓存 = {}
    for (let 行 = 首行; 行 <= 尾行; 行++) for (let 列 = 首列; 列 <= 尾列; 列++) {
      // Reading a missing cache must not materialize empty cells/rows. getCell
      // would expand HTML/grid dimensions merely by inspecting an array ref.
      const 单元 = 工作表.findRow(行)?.findCell(列)
      if (!单元) continue
      const 值 = 单元.value instanceof Date ? 原始数字?.[单元.address] : 单元.value
      if (单元.address !== 锚点 && (typeof 值 === 'number' && Number.isFinite(值) || typeof 值 === 'string' || typeof 值 === 'boolean' || 值 && typeof 值 === 'object' && typeof 值.error === 'string')) 类型缓存[单元.address] = 值
    }
    if (Object.keys(类型缓存).length) 公式.数组缓存 = 类型缓存
  }
  return 来源
}

async function 读取xlsx(数据) {
  const 原始数据 = Buffer.from(数据)
  const 压缩包 = await JSZip.loadAsync(原始数据)
  let 兼容数据 = await 规范Xlsx命名空间(压缩包, 原始数据)
  const 公式来源列表 = []
  const 原始数字列表 = []
  const 打印方向列表 = []
  const 公式警告 = new Set()
  const 单元元数据 = await 读取工作簿元数据(压缩包, 公式警告)
  let 已展开共享公式 = false
  const 工作表路径 = await 工作表Xml路径列表(压缩包)
  for (const 路径 of 工作表路径) {
    const 部件 = 路径 ? 压缩包.file(路径) : null
    if (!部件) { 公式来源列表.push({}); 原始数字列表.push({}); 打印方向列表.push(undefined); continue }
    const xml = await 部件.async('string')
    打印方向列表.push(读取工作表打印方向(xml))
    const 原始数字 = {}
    const 来源 = 读取原始公式(xml, 公式警告, 单元元数据, 原始数字)
    原始数字列表.push(原始数字)
    公式来源列表.push(来源)
    const 新Xml = 展开共享公式Xml(xml, 来源)
    if (新Xml !== xml) { 压缩包.file(路径, 新Xml); 已展开共享公式 = true }
  }
  if (已展开共享公式) 兼容数据 = await 压缩包.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  const 工作簿 = new ExcelJS.Workbook()
  await 工作簿.xlsx.load(兼容数据)
  工作簿.properties.date1904 = await 读取工作簿日期基准(压缩包)
  const 公式兼容模式 = await 读取公式兼容模式(压缩包)
  const 颜色上下文 = { 主题颜色: await 读取主题颜色(压缩包), 索引调色板: await 读取索引调色板(压缩包) }
  const 定义名 = await 读取工作簿定义名(压缩包)
  const 筛选列表 = await 读取筛选列表(压缩包, 工作簿.worksheets.length)
  const 保护列表 = await 读取保护列表(压缩包, 工作簿.worksheets.length)
  const 图片状态 = { 总字节: 0, 已导入图片数: 0, 已导入媒体: new Set(), 无名媒体: [], 警告: new Set() }
  const 图片列表 = 工作簿.worksheets.map((工作表) => 读取工作表图片(工作表, 工作簿, 图片状态))
  const 数组预算 = { 剩余: 1000000 }
  const 完整公式来源 = 工作簿.worksheets.map((工作表, 索引) => 补充动态类型缓存(工作表, { ...读取公式来源(工作表, 工作簿.properties.date1904), ...公式来源列表[索引] }, 原始数字列表[索引], 公式警告, 数组预算))
  const 警告 = await 收集保真警告(工作簿, 压缩包, 筛选列表, 保护列表, 图片状态, 原始数字列表, 完整公式来源, 定义名)
  const 表格功能 = await 读取表格功能(工作簿, 压缩包, 工作表路径)
  警告.push(...公式警告, ...表格功能.警告)
  const 页面警告 = new Set(警告)
  if (!工作簿.worksheets || 工作簿.worksheets.length === 0) {
    return { html: '<p><br></p>', 警告 }
  }
  // 返回全部工作表：html 为首个工作表（兼容旧消费方），工作表列表供表格模块逐表导入
  const 工作表列表 = 工作簿.worksheets.map((工作表, 索引) => ({
    名称: 工作表.name || 'Sheet1',
    html: 工作表转Html(工作表, 公式来源列表[索引], 原始数字列表[索引]),
    页面设置: 读取页面设置(工作表, 页面警告, 打印方向列表[索引], 定义名.打印设置[索引]),
    元数据: { ...读取工作表元数据(工作表, 页面警告, 筛选列表[索引] ?? undefined, 保护列表[索引], 颜色上下文), ...表格功能.数据[索引], ...(工作簿.properties.date1904 ? { 日期系统1904: true } : {}), ...(公式兼容模式 ? { 公式兼容模式 } : {}), 图片: 图片列表[索引], 公式来源: 完整公式来源[索引] },
  }))
  return { html: 工作表列表[0].html, 工作表列表, 警告: Array.from(页面警告) }
}

/** 纯数字文本写为数值单元格，保证在常见表格软件中可直接求和排序；其余按文本写入 */
function 转单元格值(值) {
  if (值 == null) return ''
  const 文本 = String(值)
  if (文本.trim() !== '' && /^-?\d+(\.\d+)?$/.test(文本.trim())) {
    const 数值 = Number(文本.trim())
    if (Number.isFinite(数值)) return 数值
  }
  return 文本
}

async function 写入xlsx(模型) {
  const 工作簿 = new ExcelJS.Workbook()
  工作簿.creator = '海豹办公'
  工作簿.lastModifiedBy = '海豹办公'
  工作簿.created = 工作簿.modified = new Date()
  // 让 Excel/WPS 对未由本机计算的函数及数组公式重新计算，缓存仅作为打开时的预览。
  工作簿.calcProperties.fullCalcOnLoad = true
  const 图片状态 = { 总字节: 0 }
  const 动态数组地址列表 = []
  const 无筛选表格 = new Set()
  // 归一化输入为 [{ 名称, 数据: 二维数组 }]：
  // 渲染层契约为 { 工作表: [{ 名称, 数据 }] }，旧契约为 { 行: 二维数组 }（单表）。
  let 表定义列表 = []
  if (模型 && Array.isArray(模型.工作表)) {
    表定义列表 = 模型.工作表
      .map((表, 序号) => {
        if (!表 || !Array.isArray(表.数据)) return null
        const 名称 = typeof 表.名称 === 'string' && 表.名称.trim() !== '' ? 表.名称 : `工作表${序号 + 1}`
        return { 名称, 数据: 表.数据, 页面设置: 表.页面设置, 日期系统1904: 表.日期系统1904 ?? 表.元数据?.日期系统1904, 公式兼容模式: 表.公式兼容模式 ?? 表.元数据?.公式兼容模式,
          图片: 表.图片 !== undefined ? 表.图片 : 表.元数据?.图片,
          结构化表格: 表.结构化表格, 条件格式: 表.条件格式,
          列布局: 表.列布局, 默认列宽: 表.默认列宽, 默认行高: 表.默认行高, 视图: 表.视图,
          合并区域: 表.合并区域, 列宽: 表.列宽, 行高: 表.行高, 冻结: 表.冻结, 筛选: 表.筛选, 保护: 表.保护 }
      })
      .filter((表) => 表 !== null)
  } else if (模型 && Array.isArray(模型.行)) {
    表定义列表 = [{ 名称: '工作表', 数据: 模型.行 }]
  }
  if (表定义列表.length === 0) {
    表定义列表 = [{ 名称: '工作表', 数据: [] }]
  }
  if (模型?.日期系统1904 !== undefined && typeof 模型.日期系统1904 !== 'boolean') throw new Error('工作簿日期基准无效')
  if (表定义列表.some(表 => 表.日期系统1904 !== undefined && typeof 表.日期系统1904 !== 'boolean')) throw new Error('工作表日期基准无效')
  const 日期系统1904 = 模型?.日期系统1904 ?? (表定义列表[0].日期系统1904 === true)
  if (表定义列表.some(表 => 表.日期系统1904 !== undefined ? 表.日期系统1904 !== 日期系统1904 : 模型?.日期系统1904 === undefined && 日期系统1904)) throw new Error('工作表日期基准不一致，已阻止混合保存')
  工作簿.properties.date1904 = 日期系统1904
  const 公式兼容模式 = 模型?.公式兼容模式 ?? 表定义列表[0].公式兼容模式
  if (公式兼容模式 !== undefined && !['Excel','WPS'].includes(公式兼容模式)) throw new Error('公式兼容模式无效')
  if (表定义列表.some(表 => 表.公式兼容模式 !== undefined && 表.公式兼容模式 !== 公式兼容模式)) throw new Error('工作表公式兼容模式不一致')
  表定义列表.forEach((表定义) => {
    // 工作表名禁止 : \ / ? * [ ]，先清洗再截断到 Excel 的 31 字符上限
    const 安全名称 = 表定义.名称.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || '工作表'
    const 工作表 = 工作簿.addWorksheet(安全名称)
    const 动态数组地址 = new Set()
    动态数组地址列表.push(动态数组地址)
    if (表定义.保护 === true) 工作表.sheetProtection = { sheet: true }
    写入页面设置(工作表, 表定义.页面设置)
    if (表定义.默认列宽 !== undefined) {
      if (!Number.isFinite(表定义.默认列宽) || 表定义.默认列宽 <= 0) throw new Error('默认列宽无效')
      工作表.properties.defaultColWidth = 表定义.默认列宽 / 7
    }
    if (表定义.默认行高 !== undefined) {
      if (!Number.isFinite(表定义.默认行高) || 表定义.默认行高 <= 0) throw new Error('默认行高无效')
      工作表.properties.defaultRowHeight = 表定义.默认行高 * 3 / 4
    }
    if (表定义.列布局 !== undefined) {
      if (!Array.isArray(表定义.列布局) || 表定义.列布局.length > 16384) throw new Error('整列默认布局无效')
      let 上次止列 = -1
      for (const 布局 of 表定义.列布局) {
        if (!布局 || !Number.isInteger(布局.起列) || !Number.isInteger(布局.止列) || 布局.起列 <= 上次止列 || 布局.止列 < 布局.起列 || 布局.止列 >= 16384 ||
          布局.宽度 !== undefined && (!Number.isFinite(布局.宽度) || 布局.宽度 <= 0)) throw new Error('整列默认布局范围无效')
        上次止列 = 布局.止列
        const 样式 = {}
        写入基础格式(样式, 布局.格式)
        for (let 列 = 布局.起列; 列 <= 布局.止列; 列++) {
          const 目标列 = 工作表.getColumn(列 + 1)
          目标列.style = 样式
          if (布局.宽度 !== undefined) 目标列.width = 布局.宽度 / 7
        }
      }
    }
    if (Array.isArray(表定义.列宽)) 表定义.列宽.forEach((宽, 索引) => {
      if (Number.isFinite(宽) && 宽 > 0) 工作表.getColumn(索引 + 1).width = 宽 / 7
    })
    if (Array.isArray(表定义.行高)) 表定义.行高.forEach((高, 索引) => {
      if (Number.isFinite(高) && 高 > 0) 工作表.getRow(索引 + 1).height = 高 * 3 / 4
    })
    if (表定义.冻结 && (表定义.冻结.行 > 0 || 表定义.冻结.列 > 0)) {
      工作表.views = [{ state: 'frozen', xSplit: 表定义.冻结.列, ySplit: 表定义.冻结.行 }]
    }
    if (表定义.视图 !== undefined) {
      const 视图 = 表定义.视图
      if (!视图 || typeof 视图 !== 'object' || Array.isArray(视图) ||
        ['缩放', '普通缩放'].some(键 => 视图[键] !== undefined && (!Number.isFinite(视图[键]) || 视图[键] < 10 || 视图[键] > 400)) ||
        视图.显示网格线 !== undefined && typeof 视图.显示网格线 !== 'boolean') throw new Error('工作表视图设置无效')
      工作表.views = [{ state: 'normal', ...工作表.views?.[0],
        ...(视图.缩放 !== undefined ? { zoomScale: 视图.缩放 } : {}),
        ...(视图.普通缩放 !== undefined ? { zoomScaleNormal: 视图.普通缩放 } : {}),
        ...(视图.显示网格线 !== undefined ? { showGridLines: 视图.显示网格线 } : {}),
      }]
    }
    表定义.数据.forEach((行数据, 行号) => {
      const 单元格列表 = Array.isArray(行数据) ? 行数据 : [行数据]
      单元格列表.forEach((单元, 列号) => {
        // 空白占位不创建单元格；旧版本大范围表可能带来百万级空串，直接写入会生成无意义空单元。
        if (单元 === '' || 单元 === null || 单元 === undefined) return
        const 目标单元 = 工作表.getCell(行号 + 1, 列号 + 1)
        // 显式单元格格式是完整快照，包括空格式，不能重新混入列默认填充或数字格式。
        if (单元 && typeof 单元 === 'object' && 单元.格式 !== undefined) {
          if (!单元.格式 || typeof 单元.格式 !== 'object' || Array.isArray(单元.格式)) throw new Error('单元格格式无效')
          目标单元.style = {}
        }
        if (单元 && typeof 单元 === 'object' && typeof 单元.公式 === 'string') {
          if (单元.公式.trim() === '') throw new Error('单元格公式不能为空')
          if (单元.超链接 !== undefined) throw new Error('公式单元格暂不能同时保存超链接')
          if (单元.数组范围 !== undefined && (typeof 单元.数组范围 !== 'string' || !/^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/.test(单元.数组范围))) throw new Error('数组公式范围无效')
          if (单元.动态数组 !== undefined && typeof 单元.动态数组 !== 'boolean') throw new Error('动态数组标记无效')
          if (单元.保留公式拼写 !== undefined && typeof 单元.保留公式拼写 !== 'boolean') throw new Error('公式拼写保留标记无效')
          if (单元.动态数组 === true) 动态数组地址.add(目标单元.address)
          目标单元.value = { formula: 单元.保留公式拼写 ? 单元.公式 : 规范公式函数名(单元.公式), result: 单元.结果,
            ...(单元.数组范围 ? { shareType: 'array', ref: 单元.数组范围 } : {}) }
          if (单元.数组缓存 !== undefined) {
            if (!单元.动态数组 || !单元.数组范围 || !单元.数组缓存 || typeof 单元.数组缓存 !== 'object' || Array.isArray(单元.数组缓存) || Object.keys(单元.数组缓存).length > 100000) throw new Error('动态数组缓存无效')
            const [首, 尾 = 首] = 单元.数组范围.split(':').map(地址 => 工作表.getCell(地址))
            for (const [地址, 值] of Object.entries(单元.数组缓存)) {
              if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(地址)) throw new Error('动态数组缓存地址无效')
              const 缓存单元 = 工作表.getCell(地址)
              if (缓存单元.row < 首.row || 缓存单元.row > 尾.row || 缓存单元.col < 首.col || 缓存单元.col > 尾.col || 地址 === 目标单元.address) throw new Error('动态数组缓存超出数组区域')
              if (!(typeof 值 === 'string' || typeof 值 === 'boolean' || typeof 值 === 'number' && Number.isFinite(值) || 值 && typeof 值 === 'object' && /^#(?:N\/A|SPILL!|CALC!|REF!|VALUE!|DIV\/0!|NUM!|NAME\?|NULL!)$/.test(值.error))) throw new Error('动态数组缓存类型无效')
              缓存单元.value = 值
            }
          }
          if (typeof 单元.批注 === 'string' && 单元.批注.trim()) 目标单元.note = 单元.批注
          写入基础格式(目标单元, 单元.格式)
          写入数据验证(目标单元, 单元.数据验证)
          return
        }
        if (单元 && typeof 单元 === 'object' && Object.prototype.hasOwnProperty.call(单元, '值')) {
          const 值 = 单元.值
          if (!(typeof 值 === 'string' || typeof 值 === 'boolean' || typeof 值 === 'number' && Number.isFinite(值) || 值 && typeof 值 === 'object' && /^#(?:N\/A|SPILL!|CALC!|REF!|VALUE!|DIV\/0!|NUM!|NAME\?|NULL!)$/.test(值.error))) throw new Error('类型化单元格值无效')
          目标单元.value = 值
          if (typeof 单元.批注 === 'string' && 单元.批注.trim()) 目标单元.note = 单元.批注
          写入基础格式(目标单元, 单元.格式)
          写入数据验证(目标单元, 单元.数据验证)
          return
        }
        let 文本
        if (单元 == null) 文本 = ''
        else if (typeof 单元 === 'object' && 单元.文字 && Array.isArray(单元.文字)) {
          文本 = 单元.文字.map((片段) => (片段 && 片段.文本) || '').join('')
        } else {
          文本 = String(单元)
        }
        if (单元 && typeof 单元 === 'object' && 单元.超链接 !== undefined) {
          const 超链接 = 校验超链接目标(单元.超链接)
          if (!超链接) throw new Error('单元格超链接目标无效，无法保存')
          目标单元.value = { text: 文本, hyperlink: 超链接 }
        } else if (单元 && typeof 单元 === 'object' && 单元.富文本) {
          if (!Array.isArray(单元.富文本) || 单元.富文本.some(段 => typeof 段?.文本 !== 'string') || 单元.富文本.map(段 => 段.文本).join('') !== 文本) throw new Error('富文本内容不一致，无法保存')
          目标单元.value = { richText: 单元.富文本.map(段 => { const 格 = {}; 写入基础格式(格, 段.格式); return { text: 段.文本, ...(格.font ? { font: 格.font } : {}) } }) }
        } else {
          目标单元.value = 单元 && typeof 单元 === 'object' && 单元.类型 === '文本' ? 文本 : 转单元格值(文本)
        }
        if (单元 && typeof 单元 === 'object' && typeof 单元.批注 === 'string' && 单元.批注.trim()) {
          目标单元.note = 单元.批注
        }
        if (单元 && typeof 单元 === 'object') 写入基础格式(目标单元, 单元.格式)
        if (单元 && typeof 单元 === 'object') 写入数据验证(目标单元, 单元.数据验证)
      })
    })
    写入表格功能(工作表, 表定义, 无筛选表格)
    // 合并子格可以分别保存外缘边框，不能用主格样式覆盖这些真实格式。
    if (Array.isArray(表定义.合并区域)) 表定义.合并区域.forEach((区域) => 工作表.mergeCellsWithoutStyle(区域))
    if (表定义.筛选) {
      // 兼容旧版 { 列, 值 }；新模型支持多列、多值、自定义条件与原样保留的条件。
      const 筛选 = 规范筛选(表定义.筛选, 表定义.数据)
      表定义.筛选 = 筛选
      const 范围 = 解析筛选范围(筛选.范围)
      工作表.autoFilter = 范围.文本
      // 按 AND 组合各列条件写回隐藏行，Excel 打开时与筛选状态一致。
      // 范围可能覆盖到百万行，只处理实际写入的数据行，避免生成大量空行。
      for (let 行 = 范围.起行 + 1; 行 <= Math.min(范围.止行, 表定义.数据.length - 1); 行 += 1) {
        工作表.getRow(行 + 1).hidden = !行满足筛选(筛选, 行, (行号, 列号) => 工作表.getCell(行号 + 1, 列号 + 1).text)
      }
    }
    if (表定义.图片 !== undefined && !Array.isArray(表定义.图片)) throw new Error('工作表图片列表无效')
    for (const 图片 of 表定义.图片 ?? []) {
      const 数据 = 解码图片(图片, 图片状态)
      const 图片编号 = 工作簿.addImage({ buffer: 数据, extension: 图片.格式 })
      工作表.addImage(图片编号, { tl: { nativeCol: 图片.列, nativeRow: 图片.行, nativeColOff: 图片.横偏移 ?? 0, nativeRowOff: 图片.纵偏移 ?? 0 }, ext: { width: 图片.宽, height: 图片.高 } })
    }
  })
  let 原数据 = await 移除生成表格的筛选(await 工作簿.xlsx.writeBuffer(), JSZip, 无筛选表格)
  // ExcelJS 4 把双锚点专用的 editAs 写进单锚点。严格读取器会因此丢弃整张工作表的绘图。
  if (表定义列表.some(表 => 表.图片?.length)) {
    const 包 = await JSZip.loadAsync(原数据)
    for (const part of 包.file(/^xl\/drawings\/drawing\d+\.xml$/)) {
      const xml = await part.async('string')
      const 标准 = xml.replace(/<xdr:oneCellAnchor\s+editAs="oneCell">/g, '<xdr:oneCellAnchor>')
      if (标准 !== xml) 包.file(part.name, 标准)
    }
    原数据 = await 包.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  }
  if (表定义列表.some(表 => 表.页面设置?.打印区域)) 原数据 = await 规范打印定义名(原数据)
  return 写入公式兼容模式(await 写入动态元数据(await 写入筛选Xml(原数据, 表定义列表.map((表) => 表.筛选)), 动态数组地址列表), 公式兼容模式)
}

function 转义(文本) {
  return 文本.replace(/[&<>"']/g, (字符) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[字符]))
}

module.exports = { 读取xlsx, 写入xlsx, 工作表Xml路径列表, 转单元格值 }
