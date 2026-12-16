// 服务端转换适配器：与桌面端、移动端共用同一套内置纯 JavaScript 转换实现。
const { 转换文档 } = require('../main/office/convert/officeConvert')

async function convertDocument(bytes, inputExtension, outputExtension, type, options = {}) {
  return 转换文档(bytes, inputExtension, outputExtension, type, { signal: options?.signal })
}

module.exports = { convertDocument }
