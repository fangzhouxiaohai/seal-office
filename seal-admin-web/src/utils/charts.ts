// 图表统一配置：数据色收敛为品牌紫与中性灰，状态色只表达成功/失败。
import { dark } from './appearance'
import { use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'

use([CanvasRenderer, BarChart, LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent])

// 分类色固定顺序：品牌紫、深灰、中灰、浅灰；同一条数据不随排名换色。
export const SERIES = ['#6a5cf5', '#f59e0b', '#10b981', '#0ea5e9', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6']
// 状态色只表达成功/失败，配合文字标签使用
export const STATUS = { good: '#247b50', critical: '#b4232b' }

const INK = {
  get primary() { return dark.value ? '#f1f2f6' : '#17191c' },
  get secondary() { return dark.value ? '#c6cbd6' : '#4f5862' },
  get muted() { return dark.value ? '#a5adbc' : '#646d78' },
  get grid() { return dark.value ? '#303641' : '#eceef0' },
  get axis() { return dark.value ? '#373d48' : '#e3e6e9' },
  get surface() { return dark.value ? '#1e222d' : '#ffffff' }
}

const tooltip = () => ({
  backgroundColor: INK.surface,
  borderColor: INK.axis,
  borderWidth: 1,
  padding: [8, 12],
  textStyle: { color: INK.primary, fontSize: 12 },
  extraCssText: 'box-shadow:0 1px 2px rgba(23,25,28,.06);border-radius:6px;',
  triggerOn: 'click' as const
})

const categoryAxis = (data: string[], extra: Record<string, unknown> = {}) => ({
  type: 'category',
  data,
  axisLine: { show: false },
  axisTick: { show: false },
  axisLabel: { color: INK.muted, fontSize: 12 },
  ...extra
})

const valueAxis = (formatter?: (value: number) => string) => ({
  type: 'value',
  minInterval: 1,
  axisLine: { show: false },
  axisTick: { show: false },
  splitLine: { lineStyle: { color: INK.grid } },
  axisLabel: { color: INK.muted, fontSize: 12, formatter }
})

const legend = () => ({
  top: 0,
  right: 0,
  icon: 'roundRect',
  itemWidth: 10,
  itemHeight: 4,
  textStyle: { color: INK.secondary, fontSize: 12 }
})

export interface LineSeries {
  name: string
  data: number[]
  color: string
  area?: boolean
}

/** 折线图：多条同量纲序列共用一根纵轴，线尾直接标注序列名 */
export function lineOption(days: string[], series: LineSeries[], formatter?: (value: number) => string) {
  return {
    animation: false,
    color: series.map((item) => item.color),
    tooltip: { ...tooltip(), trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: INK.axis } }, valueFormatter: formatter },
    legend: series.length > 1 ? legend() : undefined,
    grid: { left: 8, right: 24, top: series.length > 1 ? 32 : 18, bottom: 4, containLabel: true },
    xAxis: categoryAxis(days, { boundaryGap: false }),
    yAxis: valueAxis(formatter),
    series: series.map((item) => ({
      name: item.name,
      type: 'line',
      data: item.data,
      smooth: 0.25,
      showSymbol: false,
      symbolSize: 8,
      lineStyle: { width: 2 },
      areaStyle: item.area
        ? {
            color: {
              type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [{ offset: 0, color: item.color + '55' }, { offset: 1, color: item.color + '00' }]
            }
          }
        : undefined
    }))
  }
}

export interface BarSeries {
  name: string
  data: number[]
  color: string
}

/** 柱状图：直角柱形，横向排行把数值放条形末端 */
export function barOption(
  labels: string[],
  series: BarSeries[],
  {
    horizontal = false,
    stack = false,
    formatter,
    labelWidth = 96
  }: { horizontal?: boolean; stack?: boolean; formatter?: (v: number) => string; labelWidth?: number } = {}
) {
  const category = categoryAxis(labels, horizontal ? { inverse: true, axisLabel: { color: INK.secondary, fontSize: 12, width: labelWidth, overflow: 'truncate' } } : {})
  const value = valueAxis(formatter)
  return {
    animation: false,
    color: series.map((item) => item.color),
    tooltip: { ...tooltip(), trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(23,25,28,.04)' } }, valueFormatter: formatter },
    legend: series.length > 1 ? legend() : undefined,
    grid: { left: 8, right: horizontal ? 60 : 54, top: series.length > 1 ? 32 : 18, bottom: 4, containLabel: true },
    xAxis: horizontal ? { ...value, axisLabel: { show: false }, splitLine: { show: false } } : category,
    yAxis: horizontal ? category : value,
    series: series.map((item) => ({
      name: item.name,
      type: 'bar',
      data: item.data,
      stack: stack ? 'total' : undefined,
      barMaxWidth: horizontal ? 14 : 18,
      barGap: '20%',
      itemStyle: {
        borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0],
        borderColor: INK.surface,
        borderWidth: stack ? 1 : 0
      },
      label: horizontal
        ? { show: true, position: 'right', color: INK.secondary, fontSize: 11, formatter: (p: any) => (formatter ? formatter(p.value) : p.value) }
        : undefined
    }))
  }
}

export interface PieItem {
  name: string
  value: number
}

/** 环形图：直接标注名称与占比，不再叠加图例 */
export function pieOption(items: PieItem[], colors: string[] = SERIES, formatter?: (v: number) => string) {
  const total = items.reduce((sum, item) => sum + item.value, 0)
  return {
    animation: false,
    color: colors,
    tooltip: {
      ...tooltip(),
      trigger: 'item',
      formatter: (p: any) => `${p.marker}${p.name}<br/><b>${formatter ? formatter(p.value) : p.value}</b> ${p.percent}%`
    },
    series: [
      {
        type: 'pie',
        radius: ['38%', '58%'],
        center: ['50%', '45%'],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: INK.surface, borderWidth: 2, borderRadius: 4 },
        label: { color: INK.secondary, fontSize: 11, lineHeight: 16, formatter: '{b}\n{d}%' },
        labelLine: { length: 6, length2: 6, lineStyle: { color: INK.axis } },
        data: total === 0 ? [] : items.filter((item) => item.value > 0)
      }
    ]
  }
}

/** 字节数按 1024 进位换算成可读容量 */
export function bytes(value: number): string {
  if (!value) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)))
  const amount = value / Math.pow(1024, index)
  return `${amount >= 100 || index === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index]}`
}

export function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days) return `${days} 天 ${hours} 小时`
  if (hours) return `${hours} 小时 ${minutes} 分`
  return `${minutes} 分钟`
}