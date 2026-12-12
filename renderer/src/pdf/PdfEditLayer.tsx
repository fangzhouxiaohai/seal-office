import { useRef, useState, type MouseEvent, type RefObject } from 'react'
import { 换算PDF坐标 } from './pdfEditCoords'

export interface 文字样式 { 文字: string; 字号: number; 字体?: string; 颜色?: string }
export interface 页面文字项 {
  文本: string; x: number; y: number; 宽: number; 高: number
  字体?: string; 字号: number
}
export interface 编辑位置 {
  页码: number; x: number; y: number; 页宽: number; 页高: number
  宽?: number; 高?: number; 样式?: 文字样式
}

// 文字层没有颜色字段。只采读取样点附近的文字像素，在常见的单色背景上取对比度最高的前景色。
function 取前景色(画布: HTMLCanvasElement, 项: 页面文字项, 点击X: number) {
  const 画笔 = 画布.getContext('2d')
  if (!画笔) return
  const 比例 = 画布.width / parseFloat(画布.style.width)
  const 左 = Math.max(0, Math.floor(Math.max(项.x, 点击X - 项.高) * 比例))
  const 上 = Math.max(0, Math.floor(项.y * 比例))
  const 宽 = Math.min(画布.width - 左, Math.ceil(Math.min(项.x + 项.宽, 点击X + 项.高) * 比例) - 左, 256)
  const 高 = Math.min(画布.height - 上, Math.ceil(项.高 * 比例), 256)
  if (!(宽 > 0 && 高 > 0)) return
  const { data } = 画笔.getImageData(左, 上, 宽, 高)
  const 计数 = new Map<number, number>()
  let 背景 = 0, 最多 = 0
  for (let i = 0; i < data.length; i += 4) {
    const 色 = data[i] * 65536 + data[i + 1] * 256 + data[i + 2]
    const 次数 = (计数.get(色) ?? 0) + 1
    计数.set(色, 次数)
    if (次数 > 最多) { 背景 = 色; 最多 = 次数 }
  }
  let 距离 = 0, 前景: number | undefined
  for (const 色 of 计数.keys()) {
    const 差 = [0, 8, 16].reduce((和, 位) => 和 + (((色 >> 位) & 255) - ((背景 >> 位) & 255)) ** 2, 0)
    if (差 > 距离) { 前景 = 色; 距离 = 差 }
  }
  return 前景 === undefined ? undefined : '#' + 前景.toString(16).padStart(6, '0')
}

export default function PdfEditLayer({ 页码, 尺寸, 文字项, 画布, 标记, 点选 }: {
  页码: number; 尺寸: RefObject<{ 宽: number; 高: number }>; 文字项: 页面文字项[]
  画布: RefObject<HTMLCanvasElement>; 标记?: 编辑位置; 点选: (位置: 编辑位置) => void
}) {
  const 起点 = useRef<编辑位置>()
  const [临时框, set临时框] = useState<编辑位置>()
  const 忽略点击 = useRef(false)
  const 位置 = 临时框 ?? 标记

  function 坐标(事件: MouseEvent<HTMLButtonElement>) {
    const 页 = 尺寸.current
    const 框 = 事件.currentTarget.getBoundingClientRect()
    if (!页 || !框.width || !框.height) return
    const 纸张 = { 页宽: 页.宽, 页高: 页.高 }
    const 点 = 换算PDF坐标({ ...纸张, 偏移X: 事件.clientX - 框.left, 偏移Y: 事件.clientY - 框.top, 显示宽: 框.width, 显示高: 框.height })
    return { ...点, ...纸张, 页码 }
  }
  function 框选(事件: MouseEvent<HTMLButtonElement>) {
    const 起 = 起点.current, 终 = 坐标(事件)
    if (!起 || !终) return
    const 宽 = Math.round(Math.abs(终.x - 起.x) * 10) / 10
    const 高 = Math.round(Math.abs(终.y - 起.y) * 10) / 10
    if (宽 < 2 || 高 < 2) return
    return { ...起, x: Math.min(起.x, 终.x), y: Math.min(起.y, 终.y), 宽, 高 }
  }
  function 取样(点: 编辑位置) {
    const 节点 = 画布.current
    if (!节点) return
    const x = 点.x * parseFloat(节点.style.width) / 点.页宽
    const y = 点.y * parseFloat(节点.style.height) / 点.页高
    // 后加的替换文字优先于被覆盖的旧文字。
    for (let i = 文字项.length - 1; i >= 0; i--) {
      const 项 = 文字项[i]
      if (x < 项.x || x > 项.x + 项.宽 || y < 项.y || y > 项.y + 项.高) continue
      return { 文字: 项.文本, 字体: 项.字体, 字号: 项.字号, 颜色: 取前景色(节点, 项, x) }
    }
  }
  function 结束() { 起点.current = undefined; set临时框(undefined) }
  return <button type="button" className="pdf-viewer__edit-layer"
    aria-label={`在第 ${页码} 页点选编辑位置`} title="单击定位并读取文字样式，拖动框选替换区域"
    onPointerDown={事件 => {
      if (事件.button !== 0 || 事件.pointerType === 'touch' || 事件.isPrimary === false) return
      忽略点击.current = false
      起点.current = 坐标(事件)
      事件.currentTarget.setPointerCapture?.(事件.pointerId)
    }}
    onPointerMove={事件 => { if (起点.current) set临时框(框选(事件)) }}
    onPointerCancel={结束} onLostPointerCapture={结束}
    onPointerUp={事件 => {
      const 框 = 框选(事件)
      结束()
      if (框) { 忽略点击.current = true; 点选(框) }
    }}
    onClick={事件 => {
      if (忽略点击.current) { 忽略点击.current = false; return }
      const 点 = 坐标(事件)
      if (点) 点选({ ...点, 样式: 取样(点) })
    }}
  >
    {位置 && <span aria-hidden="true" className={位置.宽 ? 'pdf-edit-box' : 'pdf-edit-point'} style={{
      left: 位置.x / 位置.页宽 * 100 + '%', top: 位置.y / 位置.页高 * 100 + '%',
      width: 位置.宽 && 位置.宽 / 位置.页宽 * 100 + '%', height: 位置.高 && 位置.高 / 位置.页高 * 100 + '%',
    }} />}
  </button>
}
