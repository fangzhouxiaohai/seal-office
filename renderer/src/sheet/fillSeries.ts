import { 展开区域, 生成地址 } from './address'
import { 查询合并, 读取单元格, 批量写入单元格, type Sheet } from './model'

function 解析种子(文本: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(文本)) {
    const 时间 = Date.parse(文本 + 'T00:00:00Z')
    if (!Number.isFinite(时间) || new Date(时间).toISOString().slice(0, 10) !== 文本) throw new Error('请检查起始日期是否有效')
    return { 类型: '日期', 值: 时间 / 86400000, 格式化: (值: number) => new Date(值 * 86400000).toISOString().slice(0, 10) }
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(文本)) {
    return { 类型: '数字', 值: Number(文本), 格式化: (值: number) => String(Number(值.toPrecision(15))) }
  }
  const 编号 = /^([^=\d]*)(\d+)$/.exec(文本)
  if (!编号) throw new Error('请先输入数字、日期或末尾带数字的编号')
  return { 类型: '编号' + 编号[1], 值: Number(编号[2]), 格式化: (值: number) => {
    if (值 < 0) throw new Error('编号不能小于零，请调整起始值')
    return 编号[1] + String(值).padStart(编号[2].length, '0')
  } }
}

export function 填充序列(表: Sheet, 区域: string) {
  const 格 = 展开区域(区域)
  if (格.length < 2 || (格[0].行 !== 格[格.length - 1].行 && 格[0].列 !== 格[格.length - 1].列)) throw new Error('请选择一行或一列中的多个单元格')
  if (格.some(位置 => 查询合并(表, 位置))) throw new Error('请先取消选区中的合并单元格')
  const 地址 = 格.map(位置 => 生成地址(位置.行, 位置.列))
  const 首项 = 解析种子(读取单元格(表, 地址[0]).原始值)
  const 第二格 = 读取单元格(表, 地址[1]).原始值
  const 次项 = 第二格 && 格.length > 2 ? 解析种子(第二格) : null
  if (次项 && 次项.类型 !== 首项.类型) throw new Error('前两个单元格的格式不一致，请检查序列')
  const 步长 = 次项 ? 次项.值 - 首项.值 : 1
  const 更新: Record<string, string> = {}
  for (let i = 次项 ? 2 : 1; i < 地址.length; i++) {
    const 值 = 首项.值 + 步长 * i
    if (!Number.isFinite(值) || Math.abs(值) >= 1e15 || (首项.类型 === '日期' && (值 < -719528 || 值 > 2932896))) throw new Error('填充结果超出可用范围，请缩小选区')
    更新[地址[i]] = 首项.格式化(值)
  }
  return 批量写入单元格(表, 更新)
}
