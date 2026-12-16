// 轻量 XML 树解析：只负责把格式完好的 XML 文本转为对象树，供 ODF、Office 2003 XML 等旧格式共用。
const sax = require('sax')

function 解析Xml(文本, 错误提示 = '文档内容损坏，无法解析 XML') {
  const 根 = { name: '#root', attrs: {}, children: [], 文本: [], 内容: [] }
  const 栈 = [根]
  const 解析器 = sax.parser(true, { trim: false, normalize: false, lowercase: false, xmlns: false })
  let 失败 = null
  解析器.onerror = (错误) => { 失败 = 错误 }
  解析器.onopentag = (节点) => {
    const 新节点 = { name: 节点.name, attrs: { ...节点.attributes }, children: [], 文本: [], 内容: [] }
    const 父 = 栈[栈.length - 1]
    父.children.push(新节点)
    父.内容.push(新节点)
    栈.push(新节点)
  }
  解析器.onclosetag = () => { if (栈.length > 1) 栈.pop() }
  解析器.ontext = (文本) => { const 当前 = 栈[栈.length - 1]; 当前.文本.push(文本); 当前.内容.push(文本) }
  解析器.oncdata = (文本) => { const 当前 = 栈[栈.length - 1]; 当前.文本.push(文本); 当前.内容.push(文本) }
  try { 解析器.write(文本).close() } catch (错误) { 失败 = 失败 || 错误 }
  if (失败) throw new Error(错误提示)
  return 根
}
function 文本内容(节点) {
  if (!节点) return ''
  let 文本 = (节点.文本 ?? []).join('')
  for (const 子 of 节点.children ?? []) 文本 += 文本内容(子)
  return 文本
}
function 属性(节点, ...名称) {
  if (!节点) return undefined
  for (const 名 of 名称) {
    if (节点.attrs && Object.prototype.hasOwnProperty.call(节点.attrs, 名)) return 节点.attrs[名]
  }
  return undefined
}
function 子节点(节点, 名称) {
  return (节点?.children ?? []).filter(子 => !名称 || 子.name === 名称 || (名称.endsWith(':*') && 子.name.startsWith(名称.slice(0, -1))))
}
function 全部节点(节点, 名称) {
  const 结果 = []
  const 遍历 = (当前) => {
    for (const 子 of 当前.children ?? []) {
      if (!名称 || 子.name === 名称 || (名称.endsWith(':*') && 子.name.startsWith(名称.slice(0, -1)))) 结果.push(子)
      if (名称?.endsWith(':*')) 遍历(子)
      遍历(子)
    }
  }
  遍历(节点)
  return 结果
}
function 查找节点(节点, 名称) {
  return 全部节点(节点, 名称)[0]
}
module.exports = { 解析Xml, 文本内容, 属性, 子节点, 全部节点, 查找节点 }
