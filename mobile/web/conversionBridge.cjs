// 移动端与网页端转换桥接：直接调用与桌面端共用的内置纯 JavaScript 转换引擎。
const { 转换文档: 内置转换, 兼容读取警告 } = require('../../main/office/convert/officeConvert')
const { 校验工作簿 } = require('../../main/office/convert/tableFormats')
let remote, confirmLocal, canUseRemote
function configureConversion(options = {}) { remote = options.remote; confirmLocal = options.confirmLocal; canUseRemote = options.canUseRemote }
async function 转换文档(bytes, inputFormat, outputFormat, type) {
  if (type === 'table' && ['xls', 'xlt', 'ods', 'ots', 'fods', 'dbf', 'dif', 'slk'].includes(outputFormat) && confirmLocal) {
    if (!await confirmLocal(outputFormat)) throw new Error('已取消兼容格式保存，原文件未修改')
  }
  try {
    return await 内置转换(bytes, inputFormat, outputFormat, type)
  } catch (错误) {
    // 浏览器端没有文件系统字体时，PDF 输出可交由已配置的云转换服务完成；其余格式必须本地完成。
    if (outputFormat === 'pdf' && remote && canUseRemote?.()) return remote(bytes, inputFormat, outputFormat, type)
    throw 错误
  }
}
module.exports = { 转换文档, configureConversion, 兼容读取警告, validateWorkbook: 校验工作簿 }
