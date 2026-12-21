const limit = 8 * 1024 * 1024
const group = (names, args = '') => Object.fromEntries(names.split(' ').map((name) => [name, args]))
const catalog = {
  docx: {
    read: '',
    paragraph: 'text',
    heading: 'text level?',
    table: 'rows',
    replace: 'find text',
    'font.color': 'color index?',
    'font.highlight': 'color index?',
    ...group(
      'font.bold font.italic font.underline font.strike font.subscript font.superscript font.clear para.bullet para.number para.indentDecrease para.indentIncrease para.alignLeft para.alignCenter para.alignRight para.alignJustify',
      'index?',
    ),
  },
  xlsx: {
    read: 'cell?',
    sheet: 'index',
    addSheet: 'name',
    set: 'cell value',
    formula: 'cell value',
    comment: 'cell text',
    width: 'cell size',
    height: 'cell size',
    write: 'cell rows',
    values: 'range',
    fill: 'range color',
    color: 'range color',
    fontSize: 'range size',
    ...group(
      'cell.bold cell.italic cell.underline cell.alignLeft cell.alignCenter cell.alignRight cell.wrap cell.border cell.mergeCenter number.currency number.percent number.thousand number.plain row.insert row.delete col.insert col.delete edit.clear edit.series edit.sum data.sortAsc data.sortDesc data.removeDuplicates sheet.autoFitColumns',
      'range',
    ),
  },
  pptx: {
    read: '',
    slide: 'index',
    addSlide: '',
    box: 'index',
    text: 'text x? y? width? height? size?',
    replace: 'find text',
    notes: 'text',
    background: 'color',
    moveBox: 'x y',
    resizeBox: 'width height',
    deleteBox: '',
    'text.color': 'color',
    ...group(
      'text.bold text.italic text.underline text.sizeUp text.sizeDown para.alignCenter para.alignLeft para.alignRight slide.duplicate slide.delete slide.moveUp slide.moveDown transition.fade transition.push animation.appear animation.fade',
    ),
  },
  pdf: {
    read: '',
    blank: 'index?',
    rotate: 'pages angle',
    extract: 'pages',
    delete: 'pages',
    merge: '',
    text: 'index x y text size? color?',
    note: 'index x y text size? color?',
    cover: 'index x y width height color?',
  },
}
function check(ok, message = '自动化参数不合法') {
  if (!ok) throw new Error(message)
}
const integer = (v, max) => Number.isInteger(v) && v > 0 && v <= max
const scalar = (v) => Number.isFinite(v) || (typeof v === 'string' && v.length <= 32767 && !/^\s*=/.test(v))
const cell = (v) => typeof v === 'string' && /^[A-Z]{1,2}[1-9]\d{0,3}$/.test(v)
function validate(req, key) {
  check(
    typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) && req?.nonce === key && req.version === 1,
    '会话或版本不匹配',
  )
  check(Object.keys(req).every((k) => ['nonce', 'version', 'format', 'steps', 'data', 'append'].includes(k)))
  if ('append' in req) check(req.format === 'pdf' && !!req.data)
  if (req.format === 'capabilities') {
    check(!('data' in req || 'steps' in req))
    return req
  }
  check(typeof req.format === 'string' && Object.hasOwn(catalog, req.format))
  let total = 0
  for (const field of ['data', 'append']) {
    if (!(field in req)) continue
    const value = req[field]
    check(typeof value === 'string' && value.length && value.length <= Math.ceil(limit / 3) * 4)
    const bytes = Buffer.from(value, 'base64')
    total += bytes.length
    check(total <= limit && bytes.toString('base64') === value)
  }
  check(
    Array.isArray(req.steps) && integer(req.steps.length, 200) && JSON.stringify(req.steps).length <= 512000,
  )
  const ops = catalog[req.format]
  check(
    req.steps.filter((s) => s?.op === 'merge').length === ('append' in req ? 1 : 0),
    '合并需要两份 PDF 和一个 merge 操作',
  )
  for (const s of req.steps) {
    check(typeof s?.op === 'string' && Object.hasOwn(ops, s.op), '未授权的编辑操作')
    const fields = ops[s.op].split(' ').filter(Boolean)
    check(fields.every((k) => k.endsWith('?') || Object.hasOwn(s, k)))
    for (const [k, v] of Object.entries(s)) {
      if (k === 'op') continue
      check(fields.includes(k) || fields.includes(k + '?'))
      switch (k) {
        case 'text':
        case 'find':
        case 'name':
          check(typeof v === 'string' && v.length <= 32767 && (k === 'text' || v.trim().length))
          if (k === 'name') check(v.length <= 31 && !/[\\/:?*\[\]]/.test(v))
          break
        case 'rows':
          check(
            Array.isArray(v) &&
              integer(v.length, 1000) &&
              v.every((row) => Array.isArray(row) && integer(row.length, 100) && row.every(scalar)),
          )
          break
        case 'value':
          if (s.op === 'formula') {
            check(typeof v === 'string' && v.length <= 512 && /^=[A-Z0-9()+*/:., $^-]+$/i.test(v))
            for (const [, name] of v.matchAll(/([A-Z][A-Z0-9.]*)\s*\(/gi))
              check(/^(SUM|AVERAGE|MIN|MAX|ROUND|COUNT|ABS|PRODUCT)$/i.test(name), '公式函数不在允许范围内')
          } else check(scalar(v))
          break
        case 'cell':
          check(cell(v))
          break
        case 'range':
          check(typeof v === 'string' && v.split(':').length <= 2 && v.split(':').every(cell))
          break
        case 'pages':
          check(
            Array.isArray(v) &&
              integer(v.length, 500) &&
              v.every((p) => integer(p, 5000)) &&
              new Set(v).size === v.length,
          )
          break
        case 'angle':
          check([90, 180, 270].includes(v))
          break
        case 'color':
          check(typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v))
          break
        case 'x':
        case 'y':
          check(v === 0 || integer(v, 4096))
          break
        case 'level':
          check(integer(v, 6))
          break
        case 'size':
          check(integer(v, 512))
          break
        case 'width':
        case 'height':
        case 'index':
          check(integer(v, 5000))
          break
        default:
          check(false)
      }
    }
  }
  return req
}
async function runPDF(req) {
  const { PDFDocument } = require('pdf-lib')
  const tools = require('../pdf/pdfTools')
  let bytes
  if (req.data) bytes = Buffer.from(req.data, 'base64')
  else {
    const doc = await PDFDocument.create()
    doc.addPage()
    bytes = Buffer.from(await doc.save())
  }
  let doc = await PDFDocument.load(bytes)
  for (const step of req.steps) {
    if (step.op === 'read') continue
    if (step.op === 'blank') bytes = await tools.插入空白页(bytes, step.index ?? doc.getPageCount() + 1)
    else if (step.op === 'rotate') bytes = await tools.旋转页面(bytes, step.pages, step.angle)
    else if (step.op === 'extract') bytes = await tools.提取页面(bytes, step.pages)
    else if (step.op === 'delete') bytes = await tools.删除页面(bytes, step.pages)
    else if (step.op === 'merge') bytes = await tools.合并文档([bytes, Buffer.from(req.append, 'base64')])
    else if (['text', 'note', 'cover'].includes(step.op))
      bytes = await tools.编辑页面(bytes, {
        类型: step.op,
        页码: step.index,
        x: step.x,
        y: step.y,
        文字: step.text,
        字号: step.size,
        颜色: step.color,
        宽: step.width,
        高: step.height,
      })
    else check(false)
    check(bytes.length <= limit)
    doc = await PDFDocument.load(bytes)
  }
  return {
    bytes,
    summary: { pages: doc.getPageCount(), rotation: doc.getPages().map((p) => p.getRotation().angle) },
  }
}
module.exports = { validate, catalog, runPDF, check, limit }
