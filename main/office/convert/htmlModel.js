// 将编辑器读取的 HTML 转换为标准文档模型，供旧版文字格式写出与 PDF 排版使用。
const parse5 = require('parse5')

const 命名颜色 = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080' }

function 规整颜色(值) {
  if (!值) return undefined
  const 文本 = String(值).trim().toLowerCase()
  if (!文本 || 文本 === 'transparent' || 文本 === 'inherit' || 文本 === 'initial') return undefined
  if (命名颜色[文本]) return 命名颜色[文本]
  let 匹配 = 文本.match(/^#([0-9a-f]{3})$/)
  if (匹配) return 匹配[1].split('').map(字 => 字 + 字).join('').toUpperCase()
  匹配 = 文本.match(/^#([0-9a-f]{6})$/)
  if (匹配) return 匹配[1].toUpperCase()
  匹配 = 文本.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/)
  if (匹配) {
    if (匹配[4] !== undefined && Number(匹配[4]) === 0) return undefined
    return [匹配[1], 匹配[2], 匹配[3]].map(数 => Math.max(0, Math.min(255, Number(数))).toString(16).padStart(2, '0')).join('').toUpperCase()
  }
  return undefined
}
function 解析样式(样式文本) {
  const 映射 = {}
  for (const 项 of String(样式文本 || '').split(';')) {
    const 位置 = 项.indexOf(':')
    if (位置 < 0) continue
    const 键 = 项.slice(0, 位置).trim().toLowerCase()
    const 值 = 项.slice(位置 + 1).trim()
    if (键) 映射[键] = 值
  }
  return 映射
}
function 字号磅(值) {
  if (!值) return undefined
  const 匹配 = String(值).trim().match(/^([\d.]+)\s*(pt|px|mm|cm|in)?$/i)
  if (!匹配) return undefined
  const 数 = Number(匹配[1]), 单位 = (匹配[2] || 'px').toLowerCase()
  const 磅 = 单位 === 'pt' ? 数 : 单位 === 'px' ? 数 * 0.75 : 单位 === 'in' ? 数 * 72 : 单位 === 'cm' ? 数 * 28.3465 : 单位 === 'mm' ? 数 * 2.83465 : 数
  return 磅 > 0 && 磅 <= 500 ? Math.round(磅 * 100) / 100 : undefined
}
function 合并格式(父, 元素) {
  const 格式 = { ...父 }
  const 标签 = (元素.tagName || '').toLowerCase()
  if (['b', 'strong'].includes(标签)) 格式.加粗 = true
  if (['i', 'em', 'cite', 'var'].includes(标签)) 格式.倾斜 = true
  if (['u', 'ins'].includes(标签)) 格式.下划线 = true
  if (['s', 'strike', 'del'].includes(标签)) 格式.删除线 = true
  if (标签 === 'sub') 格式.基线 = '下标'
  if (标签 === 'sup') 格式.基线 = '上标'
  if (标签 === 'a') {
    const 链接 = (元素.attrs || []).find(项 => 项.name === 'href')?.value
    if (链接 && !/^(?:javascript|vbscript|data):/i.test(链接.trim())) 格式.链接 = 链接.trim()
  }
  const 样式 = 解析样式((元素.attrs || []).find(项 => 项.name === 'style')?.value)
  if (样式['font-weight']) {
    const 值 = 样式['font-weight'].toLowerCase()
    格式.加粗 = 值 === 'bold' || 值 === 'bolder' || (Number(值) >= 600)
  }
  if (样式['font-style']) 格式.倾斜 = /italic|oblique/i.test(样式['font-style'])
  if (样式['text-decoration'] || 样式['text-decoration-line']) {
    const 值 = (样式['text-decoration-line'] || 样式['text-decoration'] || '').toLowerCase()
    if (/underline/.test(值)) 格式.下划线 = true
    if (/line-through/.test(值)) 格式.删除线 = true
    if (/\bnone\b/.test(值) && !/underline|line-through/.test(值)) { 格式.下划线 = false; 格式.删除线 = false }
  }
  if (样式['text-decoration'] === 'none') { 格式.下划线 = false; 格式.删除线 = false }
  if (样式.color) { const 色 = 规整颜色(样式.color); if (色) 格式.颜色 = 色; else if (/^(?:transparent|inherit)$/i.test(样式.color)) delete 格式.颜色 }
  if (样式['background-color']) { const 色 = 规整颜色(样式['background-color']); if (色) 格式.底纹 = 色 }
  if (样式['font-size']) { const 号 = 字号磅(样式['font-size']); if (号) 格式.字号 = 号 }
  if (样式['font-family']) 格式.字体 = 样式['font-family'].split(',')[0].trim().replace(/^['"]|['"]$/g, '')
  if (样式['letter-spacing']) { const 号 = 字号磅(样式['letter-spacing']); if (号 !== undefined) 格式.字间距 = 号 }
  if (样式['vertical-align']) {
    if (/super/i.test(样式['vertical-align'])) 格式.基线 = '上标'
    else if (/sub/i.test(样式['vertical-align'])) 格式.基线 = '下标'
  }
  return 格式
}
function 片段对象(文本, 格式, 覆盖 = {}) {
  const 片段 = { 文本 }
  if (格式.加粗) 片段.加粗 = true
  if (格式.倾斜) 片段.倾斜 = true
  if (格式.下划线) 片段.下划线 = true
  if (格式.删除线) 片段.删除线 = true
  if (格式.颜色) 片段.颜色 = 格式.颜色
  if (格式.底纹) 片段.底纹 = 格式.底纹
  if (格式.字号) 片段.字号 = 格式.字号
  if (格式.字体) 片段.字体 = 格式.字体
  if (格式.字间距) 片段.字间距 = 格式.字间距
  if (格式.基线 === '上标' || 格式.基线 === '下标') 片段.基线 = 格式.基线
  if (格式.链接) 片段.链接 = 格式.链接
  return Object.assign(片段, 覆盖)
}
function 收集行内(节点, 格式, 结果, 未覆盖) {
  if (!节点) return
  if (节点.nodeName === '#text') { if (节点.value) 结果.push(片段对象(节点.value, 格式)); return }
  if (节点.nodeName !== '#document-fragment' && !节点.tagName) return
  const 标签 = (节点.tagName || '').toLowerCase()
  if (标签 === 'br') { 结果.push({ 文本: '', 换行: true }); return }
  if (标签 === 'img') { 未覆盖.add('图片'); return }
  if (['script', 'style', 'noscript'].includes(标签)) return
  const 子格式 = 节点.tagName ? 合并格式(格式, 节点) : 格式
  for (const 子 of 节点.childNodes ?? []) 收集行内(子, 子格式, 结果, 未覆盖)
}
function 取行内(节点, 初始 = {}, 未覆盖) {
  const 结果 = []
  for (const 子 of 节点.childNodes ?? []) 收集行内(子, 初始, 结果, 未覆盖)
  // 合并相邻且格式完全一致的片段，避免转换后产生大量碎片。
  const 合并 = []
  for (const 片段 of 结果) {
    const 上一个 = 合并[合并.length - 1]
    if (上一个 && !片段.换行 && !上一个.换行 && JSON.stringify({ ...上一个, 文本: '' }) === JSON.stringify({ ...片段, 文本: '' })) 上一个.文本 += 片段.文本
    else 合并.push({ ...片段 })
  }
  return 合并
}
function 段落属性(元素) {
  const 标签 = (元素.tagName || '').toLowerCase()
  const 级别 = /^h([1-6])$/.exec(标签) ? Number(标签[1]) : 0
  const 样式 = 解析样式((元素.attrs || []).find(项 => 项.name === 'style')?.value)
  const 对齐值 = (样式['text-align'] || '').toLowerCase()
  const 对齐 = /center/.test(对齐值) ? '中' : /right|end/.test(对齐值) ? '右' : /justify/.test(对齐值) ? '两端' : '左'
  return { 类型: '段落', 级别, 对齐, 列表: '无', 文字: [] }
}
function 片段转纯文本(片段列表) {
  return 片段列表.map(片段 => 片段.换行 ? '\n' : (片段.文本 ?? '')).join('')
}
function 解析表格(表元素, 未覆盖) {
  const 行列表 = []
  const 取行 = (节点) => {
    for (const 子 of 节点.childNodes ?? []) {
      if (!子.tagName) continue
      const 标签 = 子.tagName.toLowerCase()
      if (标签 === 'thead' || 标签 === 'tbody' || 标签 === 'tfoot') 取行(子)
      else if (标签 === 'tr') 行列表.push(子)
    }
  }
  取行(表元素)
  const 行 = 行列表.map(行元素 => {
    const 单元列表 = []
    for (const 子 of 行元素.childNodes ?? []) {
      if (!子.tagName) continue
      const 标签 = 子.tagName.toLowerCase()
      if (标签 !== 'td' && 标签 !== 'th') continue
      const 属性映射 = Object.fromEntries((子.attrs || []).map(项 => [项.name, 项.value]))
      const 跨列 = Math.max(1, Math.min(1000, Number(属性映射.colspan) || 1))
      const 跨行 = Math.max(1, Math.min(1000, Number(属性映射.rowspan) || 1))
      const 段落 = 解析块级(子, 未覆盖, { 列表: '无' })
      const 文字 = 段落.flatMap(段 => 段.类型 === '段落' ? 段.文字 : [])
      const 单元 = { 表头: 标签 === 'th', 文字 }
      if (跨列 > 1) 单元.跨列 = 跨列
      if (跨行 > 1) 单元.跨行 = 跨行
      if (段落.filter(段 => 段.类型 === '段落').length > 1) 单元.段落 = 段落.filter(段 => 段.类型 === '段落')
      单元列表.push(单元)
    }
    return 单元列表
  }).filter(行 => 行.length > 0)
  return { 类型: '表格', 行 }
}
function 解析块级(容器, 未覆盖, 上下文 = { 列表: '无' }) {
  const 结果 = []
  for (const 节点 of 容器.childNodes ?? []) {
    if (节点.nodeName === '#text') {
      if (节点.value && 节点.value.trim()) {
        const 段 = { 类型: '段落', 级别: 0, 对齐: '左', 列表: 上下文.列表 ?? '无', 文字: [片段对象(节点.value.trim(), {})] }
        结果.push(段)
      }
      continue
    }
    if (!节点.tagName) continue
    const 标签 = 节点.tagName.toLowerCase()
    const 类名 = (节点.attrs || []).find(项 => 项.name === 'class')?.value || ''
    if (标签 === 'script' || 标签 === 'style' || 标签 === 'noscript') continue
    if (类名.split(/\s+/).includes('wps-page-break')) { 结果.push({ 类型: '分页符' }); continue }
    if (标签 === 'hr') { 结果.push({ 类型: '水平线' }); continue }
    if (标签 === 'table') { const 表 = 解析表格(节点, 未覆盖); if (表.行.length) 结果.push(表); continue }
    if (标签 === 'ul' || 标签 === 'ol') {
      const 列表类型 = 标签 === 'ol' ? '编号' : '项目符号'
      for (const 子 of 节点.childNodes ?? []) {
        if (!子.tagName) continue
        if (子.tagName.toLowerCase() === 'li') {
          const 项 = 解析块级(子, 未覆盖, { 列表: 列表类型 })
          for (const 段 of 项) {
            if (段.类型 === '段落') { if (!项.some(其他 => 其他 !== 段 && 其他.类型 === '段落')) 段.列表 = 列表类型; else if (段.列表 === '无') 段.列表 = 列表类型 }
            结果.push(段)
          }
        } else 结果.push(...解析块级(子, 未覆盖, 上下文))
      }
      continue
    }
    if (标签 === 'li') {
      const 项 = 解析块级(节点, 未覆盖, { 列表: 上下文.列表 || '项目符号' })
      for (const 段 of 项) { if (段.类型 === '段落' && 段.列表 === '无') 段.列表 = 上下文.列表 || '项目符号'; 结果.push(段) }
      continue
    }
    if (['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'].includes(标签)) {
      const 段 = 段落属性(节点)
      段.列表 = 上下文.列表 ?? '无'
      段.文字 = 取行内(节点, {}, 未覆盖)
      结果.push(段)
      continue
    }
    if (['div', 'section', 'article', 'main', 'body', 'header', 'footer', 'td', 'th', 'center'].includes(标签)) {
      const 有块 = (节点.childNodes ?? []).some(子 => 子.tagName && ['p', 'div', 'table', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'li'].includes(子.tagName.toLowerCase()))
      if (有块) {
        const 内部 = 解析块级(节点, 未覆盖, 上下文)
        if (节点.tagName.toLowerCase() === 'center') 内部.forEach(段 => { if (段.类型 === '段落') 段.对齐 = '中' })
        结果.push(...内部)
      } else {
        const 文字 = 取行内(节点, {}, 未覆盖)
        if (文字.length) {
          const 样式 = 解析样式((节点.attrs || []).find(项 => 项.name === 'style')?.value)
          const 对齐值 = (样式['text-align'] || '').toLowerCase()
          const 对齐 = /center/.test(对齐值) ? '中' : /right|end/.test(对齐值) ? '右' : /justify/.test(对齐值) ? '两端' : '左'
          结果.push({ 类型: '段落', 级别: 0, 对齐, 列表: 上下文.列表 ?? '无', 文字 })
        }
      }
      continue
    }
    // 行内元素直接出现在块容器中时，按段落收集，不丢弃可见文字。
    if (['span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'a', 'sub', 'sup', 'font', 'br', 'small', 'big', 'label', 'code'].includes(标签)) {
      const 文字 = 取行内(节点, {}, 未覆盖)
      if (文字.length) 结果.push({ 类型: '段落', 级别: 0, 对齐: '左', 列表: 上下文.列表 ?? '无', 文字 })
      continue
    }
    // 其它未知容器按子节点继续解析，尽量保留可见正文。
    const 内部 = 解析块级(节点, 未覆盖, 上下文)
    结果.push(...内部)
  }
  return 结果
}
function html转文档模型(html, 页面设置) {
  const 片段根 = parse5.parseFragment(String(html ?? ''))
  const 未覆盖 = new Set()
  const 段落 = 解析块级(片段根, 未覆盖, { 列表: '无' })
  if (!段落.length) 段落.push({ 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: [] })
  const 模型 = { 段落, 未覆盖: [...未覆盖] }
  if (页面设置) 模型.页面设置 = JSON.parse(JSON.stringify(页面设置))
  return 模型
}
module.exports = { html转文档模型, 解析样式, 规整颜色, 字号磅, 片段转纯文本 }
