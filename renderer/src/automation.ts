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
    if (s.op === 'paragraph' || s.op === 'heading') {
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
    if (['write', 'set', 'formula'].includes(s.op)) {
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
  let doc: deck.演示文稿 = source
    ? source.演示文稿
    : { ...deck.创建演示文稿(), 幻灯片列表: [deck.创建幻灯片('空白')] }
  let selected: string | null = null
  for (const s of steps) {
    const page = deck.读取当前幻灯片(doc) ?? fail('幻灯片不存在')
    if (s.op === 'read') continue
    if (s.op === 'slide' || s.op === 'addSlide') {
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
    model: save ? 构建演示保存模型(doc, source?.资源条目 ?? []) : null,
  }
}

bridge
  .take()
  .then((job) =>
    bridge.finish(job.format === 'docx' ? word(job) : job.format === 'xlsx' ? workbook(job) : slides(job)),
  )
  .catch((error) => bridge.finish({ error: String(error) }))
