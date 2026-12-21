import DOMPurify from 'dompurify'
import { 查找命令, htmlToDocxModel, type CommandContext } from './editor/commands'
import { HistoryStack } from './editor/history'
import * as sheet from './sheet/model'
import { 解析地址, 生成地址, 展开区域 } from './sheet/address'
import { 从Html表格构建工作表 } from './sheet/sheetImport'
import { 导出为Xlsx } from './sheet/sheetExport'
import { 查找表格命令 } from './sheet/sheetCommands'
import * as deck from './ppt/deck'
import { 构建演示保存模型 } from './ppt/saveModel'
import { 查找演示命令 } from './ppt/pptCommands'
import { 生成图表Svg } from './editor/graphics'
import { 创建图形, 创建表格, 创建图表, 修改图表 } from './ppt/model/elements'
import { 修改对象, 删除对象 } from './ppt/model/objectOperations'
import { 对象允许编辑 } from './ppt/model/objectPermissions'
import type { 演示资源条目 } from './ipc/bridge'

// 仅接收已由主进程按命令表验证的结构化参数，不执行脚本或任意选择器。
type Job = { format: string; steps: Record<string, any>[]; source?: any; save: boolean }
const bridge = (window as unknown as { sealJob: { take(): Promise<Job>; finish(result: unknown): void } })
  .sealJob
function fail(message: string): never {
  throw new Error(message)
}
const unsupported = () => fail('该操作需要交互式编辑器')
function replace(text: string, find: string, value: string) {
  const parts = text.split(find)
  if (text.length + (parts.length - 1) * value.length > 2000000) fail('替换结果过大')
  return parts.join(value)
}
function word({ steps, source, save }: Job) {
  const root = document.createElement('div')
  root.contentEditable = 'true'
  root.innerHTML = DOMPurify.sanitize(source?.html ?? '', {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form', 'input'],
  })
  if (save && DOMPurify.removed.length) fail('导入内容需要清理，请先在界面核对')
  document.body.append(root)
  root.focus()
  const ctx = {
    root,
    history: new HistoryStack(),
    读取内容: () => root.innerHTML,
    refresh: () => {},
    执行格式化: (cmd: string, val?: string) => {
      if (!document.execCommand(cmd, false, val)) fail('无法执行排版命令 ' + cmd)
    },
    notify: fail,
  } as unknown as CommandContext
  for (const s of steps) {
    if (s.op === 'read') continue
    if (s.op === 'pageBreak') {
      const br = document.createElement('div')
      br.className = 'wps-page-break'
      root.append(br)
    } else if (s.op === 'image' || s.op === 'chart') {
      const p = document.createElement('p')
      const img = document.createElement('img')
      img.src = 'data:' + s.mime + ';base64,' + s.data
      img.width = s.width
      img.height = s.height
      p.append(img)
      root.append(p)
    } else if (s.op === 'paragraph' || s.op === 'heading') {
      const p = document.createElement(s.op === 'paragraph' ? 'p' : 'h' + (s.level ?? 1))
      p.textContent = s.text
      root.append(p)
    } else if (s.op === 'table') {
      const table = document.createElement('table')
      for (const values of s.rows) {
        const row = table.insertRow()
        for (const value of values) row.insertCell().textContent = String(value)
      }
      root.append(table)
    } else if (s.op === 'replace') {
      const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let matches = 0
      while (it.nextNode()) {
        const node = it.currentNode as Text
        if (node.data.includes(s.find)) {
          node.data = replace(node.data, s.find, s.text)
          matches++
          if ((root.textContent?.length ?? 0) > 2000000) fail('正文过长')
        }
      }
      if (!matches) fail('未找到同一文本片段中的目标文字')
    } else {
      const paragraphs = root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')
      const target = paragraphs[(s.index ?? paragraphs.length) - 1] ?? fail('段落不存在')
      if (s.op==='para.indentIncrease' || s.op==='para.indentDecrease') {
        const current=parseFloat(getComputedStyle(target).marginLeft)||0
        ;(target as HTMLElement).style.marginLeft=Math.max(0,current+(s.op==='para.indentIncrease'?40:-40))+'px'
        continue
      }
      if (s.op === 'layout') {
        Object.assign((target as HTMLElement).style, {
          textIndent: s.indent + 'pt',
          lineHeight: String(s.spacing),
          marginTop: s.before + 'pt',
          marginBottom: s.after + 'pt',
        })
        continue
      }
      const range = document.createRange()
      range.selectNodeContents(target)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
      ;(查找命令(s.op) ?? unsupported()).run(ctx, s.color)
    }
  }
  return {
    summary: { text: root.innerText.slice(0, 100000) },
    model: save ? htmlToDocxModel(root.innerHTML, source?.页面设置) : null,
  }
}

function workbook({ steps, source, save }: Job) {
  let book: sheet.Sheet[] = source
    ? source.工作表列表.map(
        (w: any) => 从Html表格构建工作表(w.html, w.名称, w.页面设置, w.元数据) ?? fail('读取工作表失败'),
      )
    : [sheet.创建工作表('Sheet1', 1000, 100)]
  let i = 0
  const results: unknown[] = []
  const original = book
  for (const s of steps) {
    const ws = book[i] ?? fail('工作表不存在')
    if (s.op === 'sheet') {
      i = s.index - 1
      if (!book[i]) fail('工作表不存在')
      continue
    }
    if (s.op === 'addSheet') {
      if (book.some((w) => w.name.toLowerCase() === s.name.toLowerCase()) || book.length >= 40)
        fail('工作表重名或数量超限')
      i = book.length
      book = [...book, sheet.创建工作表(s.name, 1000, 100)]
      continue
    }
    if (s.op === 'read' && !s.cell) continue
    const [a, b = a] = (s.range ?? s.cell).split(':')
    const start = 解析地址(a) ?? fail('无效单元格')
    const end = 解析地址(b) ?? fail('无效单元格')
    if (
      Math.max(start.行, end.行) >= ws.行数 ||
      Math.max(start.列, end.列) >= ws.列数 ||
      (Math.abs(end.行 - start.行) + 1) * (Math.abs(end.列 - start.列) + 1) > 10000
    )
      fail('工作表区域越界或过大')
    if (s.op === 'read' || s.op === 'values') {
      for (const p of 展开区域(s.range ?? a)) {
        if (results.length >= 10000) fail('最多读取一万个单元格')
        const cell = 生成地址(p.行, p.列)
        const c = sheet.读取单元格(ws, cell)
        results.push({ sheet: ws.name, cell, value: c.原始值, display: c.显示值 })
      }
      continue
    }
    let next: sheet.Sheet | undefined
    if (s.op === 'pivot') {
      if (
        book.length >= 40 ||
        book.some((w) => w.name.toLowerCase() === s.name.toLowerCase()) ||
        start.行 >= end.行 ||
        start.列 + Math.max(s.group, s.measure) - 1 > end.列
      )
        fail('请检查透视区域、列序号和工作表名')
      const value = (row: number, col: number) =>
        sheet.读取单元格(ws, 生成地址(row, start.列 + col - 1)).显示值
      const groups = new Map<string, number[]>()
      for (let row = start.行 + 1; row <= end.行; row++) {
        const key = String(value(row, s.group))
        const v = String(value(row, s.measure))
        if (!key.trim() || !v.trim()) continue
        if (/^\s*=/.test(key) || !Number.isFinite(Number(v))) fail('分组或数值列格式不受支持')
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(Number(v))
      }
      if (!groups.size || groups.size > 999) fail('透视汇总需要 1 至 999 个分组')
      const cells: Record<string, string> = { A1: '分组', B1: s.aggregate }
      let row = 2
      for (const [key, nums] of groups) {
        const sum = nums.reduce((a, b) => a + b, 0)
        const values: Record<string, number> = {
          sum,
          count: nums.length,
          min: Math.min(...nums),
          max: Math.max(...nums),
          average: sum / nums.length,
        }
        if (!Number.isFinite(values[s.aggregate])) fail('汇总超出范围')
        cells['A' + row] = key
        cells['B' + row++] = String(values[s.aggregate])
      }
      i = book.length
      book = [...book, sheet.批量写入单元格(sheet.创建工作表(s.name, 1000, 26), cells)]
      continue
    }
    if (s.op === 'image' || s.op === 'chart') {
      next = sheet.添加图片(ws, {
        id: crypto.randomUUID(),
        格式: s.mime === 'image/png' ? 'png' : 'jpeg',
        数据: s.data,
        行: start.行,
        列: start.列,
        宽: s.width,
        高: s.height,
      })
    } else if (['write', 'set', 'formula'].includes(s.op)) {
      const values: Record<string, string> = {}
      const rows = s.rows ?? [[s.value]]
      rows.forEach((row: unknown[], r: number) =>
        row.forEach((v, c) => {
          if (start.行 + r >= ws.行数 || start.列 + c >= ws.列数) fail('写入越界')
          values[生成地址(start.行 + r, start.列 + c)] = String(v)
        }),
      )
      next = sheet.批量写入单元格(ws, values)
    } else if (s.op === 'comment') next = sheet.设置批注(ws, a, s.text)
    else if (s.op === 'width') next = sheet.设置列宽(ws, start.列, s.size)
    else if (s.op === 'height') next = sheet.设置行高(ws, start.行, s.size)
    else if (s.op === 'fill') next = sheet.设置格式(ws, s.range, { 填充颜色: s.color })
    else if (s.op === 'color') next = sheet.设置格式(ws, s.range, { 字体颜色: s.color })
    else if (s.op === 'fontSize') next = sheet.设置格式(ws, s.range, { 字号: s.size })
    else {
      let message = ''
      ;(查找表格命令(s.op) ?? unsupported()).run({
        工作表: ws,
        选区: { 起点: start, 终点: end },
        更新工作表: (w) => {
          next = w
        },
        notify: (m) => {
          message = m
        },
        撤销: unsupported,
        重做: unsupported,
      })
      if (!next) fail(message || '命令未更新工作表')
    }
    const changed = book.slice()
    changed[i] = next
    const error = sheet.检查工作簿更新(book, changed)
    if (error) fail(error)
    book = sheet.重算工作簿(changed)
  }
  const error = save && sheet.检查工作簿更新(original, book)
  if (error) fail(error)
  return { summary: { sheets: book.map((w) => w.name), results }, model: save ? 导出为Xlsx(book) : null }
}

function slides({ steps, source, save }: Job) {
  const resources: 演示资源条目[] = [...(source?.资源条目 ?? [])]
  let doc: deck.演示文稿 = source
    ? source.演示文稿
    : { ...deck.创建演示文稿(), 幻灯片列表: [deck.创建幻灯片('空白')] }
  let selected: string | null = null
  for (const s of steps) {
    const page = deck.读取当前幻灯片(doc) ?? fail('幻灯片不存在')
    if (s.op === 'read') continue
    if (['shape', 'image', 'table', 'chart'].includes(s.op)) {
      let object: deck.演示对象
      if (s.op === 'shape') object = 创建图形(s.kind, s.text)
      else if (s.op === 'image') {
        if (!resources.some((r) => r.标识 === s.id))
          resources.push({ 标识: s.id, 数据: s.data, 类型: s.mime })
        object = {
          id: crypto.randomUUID(),
          类型: '图片',
          资源标识: s.id,
          x: s.x,
          y: s.y,
          width: s.width,
          height: s.height,
        }
      } else if (s.op === 'table') {
        const cols = s.rows[0].length
        object = 创建表格(s.rows.length, cols)
        object.表格!.单元格.forEach((row, r) => {
          if (s.rows[r].length !== cols) fail('表格各行列数必须一致')
          row.forEach((cell, c) => {
            cell.文本 = String(s.rows[r][c])
          })
        })
        object.表格!.列宽.fill(s.width / cols)
        object.表格!.行高.fill(s.height / s.rows.length)
      } else {
        const base = 创建图表(s.kind === 'pie' ? '饼图' : s.kind === 'bar' ? '柱状图' : '折线图')
        const chart = base.图表!
        object = 修改图表(base, {
          ...chart,
          标题: s.rows[0][1],
          分类: s.rows.slice(1).map((r: string[]) => r[0]),
          系列: [{ ...chart.系列[0], 名称: s.rows[0][1], 数值: s.rows.slice(1).map((r: number[]) => r[1]) }],
        })
      }
      Object.assign(object, { x: s.x, y: s.y, width: s.width, height: s.height })
      doc = deck.更新幻灯片(doc, page.id, {
        对象列表: [...(page.对象列表 ?? []), object],
        图层顺序: page.图层顺序 ? [...page.图层顺序, object.id] : undefined,
      })
      selected = null
    } else if (s.op.endsWith('Object')) {
      const obj = page.对象列表?.[s.index - 1] ?? fail('对象不存在')
      if (!对象允许编辑(page,obj.id)) fail('对象或所属组合已锁定')
      const changed =
        s.op === 'deleteObject'
          ? 删除对象(page, [obj.id])
          : 修改对象(
              page,
              [obj.id],
              s.op === 'moveObject'
                ? { x: s.x, y: s.y }
                : s.op === 'resizeObject'
                  ? { width: s.width, height: s.height }
                  : { 旋转: s.angle },
            )
      doc = deck.更新幻灯片(doc, page.id, changed)
    } else if (s.op === 'slide' || s.op === 'addSlide') {
      if (s.op === 'slide' && !doc.幻灯片列表[s.index - 1]) fail('页码越界')
      doc =
        s.op === 'slide' ? deck.切换幻灯片(doc, s.index - 1) : deck.添加幻灯片(doc, deck.创建幻灯片('空白'))
      selected = null
    } else if (s.op === 'box') selected = page.文本框列表[s.index - 1]?.id ?? fail('文本框不存在')
    else if (s.op === 'text') {
      const box = deck.创建文本框(s.x ?? 60, s.y ?? 60, s.width ?? 760, s.height ?? 100, s.text, s.size ?? 24)
      doc = deck.更新幻灯片(doc, page.id, deck.添加文本框(page, box))
      selected = box.id
    } else if (['moveBox', 'resizeBox', 'deleteBox'].includes(s.op)) {
      const id = selected ?? fail('请先选择文本框')
      const changed =
        s.op === 'deleteBox'
          ? deck.删除文本框(page, id)
          : deck.更新文本框(
              page,
              id,
              s.op === 'moveBox' ? { x: s.x, y: s.y } : { width: s.width, height: s.height },
            )
      doc = deck.更新幻灯片(doc, page.id, changed)
      if (s.op === 'deleteBox') selected = null
    } else if (s.op === 'notes') doc = deck.更新幻灯片(doc, page.id, { 备注: s.text })
    else if (s.op === 'background') doc = deck.更新幻灯片(doc, page.id, { 背景色: s.color })
    else if (s.op === 'replace') {
      let found = false
      const boxes = page.文本框列表.map((box) => {
        if (!box.text.includes(s.find)) return box
        found = true
        const text = replace(box.text, s.find, s.text)
        const parts = box.片段列表?.map((part) => ({ ...part, 文本: replace(part.文本, s.find, s.text) }))
        if (parts?.length && deck.片段转文本(parts) !== text) fail('替换跨越格式边界，请在界面中核对')
        return { ...box, text, 片段列表: parts }
      })
      if (!found) fail('当前页未找到文字')
      doc = deck.更新幻灯片(doc, page.id, { 文本框列表: boxes })
    } else {
      let message = ''
      let updated = false
      ;(查找演示命令(s.op) ?? unsupported()).run(
        {
          文稿: doc,
          选中框标识: selected,
          更新文稿: (d) => {
            doc = d
            updated = true
          },
          notify: (m) => {
            message = m
          },
          撤销: unsupported,
          重做: unsupported,
        },
        s.color,
      )
      if (!updated) fail(message || '请检查幻灯片和文本框选择')
      if (s.op.startsWith('slide.')) selected = null
    }
    if (doc.幻灯片列表.length > 200) fail('页数超限')
  }
  return {
    summary: { slides: doc.幻灯片列表.map((p) => p.文本框列表.map((b) => b.text)) },
    model: save ? 构建演示保存模型(doc, resources) : null,
  }
}

bridge
  .take()
  .then(async (job) => {
    if (job.format !== 'pptx')
      for (const s of job.steps) {
        if (s.op !== 'chart') continue
        const rows = s.rows.slice(1)
        const svg = 生成图表Svg(s.kind === 'pie' ? '饼图' : s.kind === 'bar' ? '柱形图' : '折线图', {
          类别: rows.map((r: string[]) => r[0]),
          数值: rows.map((r: number[]) => r[1]),
        })
        const image = new Image()
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 960
        canvas.height = 520
        canvas.getContext('2d')!.drawImage(image, 0, 0, 960, 520)
        s.mime = 'image/png'
        s.data = canvas.toDataURL().split(',')[1]
      }
    bridge.finish(job.format === 'docx' ? word(job) : job.format === 'xlsx' ? workbook(job) : slides(job))
  })
  .catch((error) => bridge.finish({ error: String(error) }))
