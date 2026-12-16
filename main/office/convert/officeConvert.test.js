const fs = require('node:fs')
const path = require('node:path')
const { 转换文档 } = require('./officeConvert')
const { 生成docx } = require('../docxWriter')
const { 读取docx } = require('../docxReader')
const { 写入xlsx, 读取xlsx } = require('../xlsxCodec')
const { 写入pptx, 读取pptx } = require('../pptxCodec')

const wordModel = {
  段落: [
    { 类型: '段落', 级别: 0, 对齐: '左', 列表: '无', 文字: [{ 文本: '中文格式验收 0012', 加粗: true }, { 文本: '普通文字', 倾斜: true }] },
    { 类型: '段落', 级别: 1, 对齐: '中', 列表: '项目符号', 文字: [{ 文本: '二级标题' }] },
    { 类型: '分页符' },
    { 类型: '表格', 行: [[{ 表头: true, 文字: [{ 文本: '编号' }] }, { 表头: true, 文字: [{ 文本: '预算' }] }], [{ 文字: [{ 文本: '0012' }] }, { 文字: [{ 文本: '123' }] }]] },
  ],
  未覆盖: [],
}
const tableModel = { 工作表: [{ 名称: '验收', 数据: [['编号', '预算'], [{ 类型: '文本', 文字: [{ 文本: '0012' }] }, 123]], 页面设置: { 方向: '纵向', 纸张大小: 'A4', 页边距: '常规' } }] }
const pptModel = {
  页面尺寸: { 宽: 960, 高: 540 },
  幻灯片: [
    { id: 'p1', 背景色: '#FFFFFF', 文本框: [{ id: 't1', x: 40, y: 50, width: 700, height: 90, text: '中文格式验收 0012', 字号: 24, 颜色: '#222222' }] },
    { id: 'p2', 背景色: '#EAF2FF', 文本框: [{ id: 't2', x: 40, y: 50, width: 700, height: 90, text: '第二页 0012 内容', 字号: 24, 颜色: '#222222' }] },
  ],
}

let wordBytes, tableBytes, pptBytes
beforeAll(async () => {
  wordBytes = await 生成docx(wordModel)
  tableBytes = await 写入xlsx(tableModel)
  pptBytes = await 写入pptx(pptModel)
})

describe('自主文档转换', () => {
  it('校验格式、类型、只读来源与损坏输入', async () => {
    await expect(转换文档(Buffer.from('x'), 'pdf', 'docx', 'word')).rejects.toThrow()
    await expect(转换文档(Buffer.from('x'), 'docx', 'pdf', 'pdf')).rejects.toThrow()
    await expect(转换文档(Buffer.from('x'), 'xlsx', 'pdf', 'word')).rejects.toThrow()
    for (const target of ['docm', 'dotm', 'pptm', 'wps', 'et', 'dps', 'xla', 'xlsb']) {
      const type = ['docm', 'dotm', 'wps'].includes(target) ? 'word' : ['pptm', 'dps'].includes(target) ? 'ppt' : 'table'
      const source = type === 'word' ? 'docx' : type === 'table' ? 'xlsx' : 'pptx'
      const bytes = type === 'word' ? wordBytes : type === 'table' ? tableBytes : pptBytes
      await expect(转换文档(bytes, source, target, type)).rejects.toThrow()
    }
    await expect(转换文档(Buffer.alloc(0), 'docx', 'rtf', 'word')).rejects.toThrow()
    await expect(转换文档(Buffer.from('not a real rtf document'), 'rtf', 'docx', 'word')).rejects.toThrow()
    await expect(转换文档(Buffer.from('not a zip'), 'odt', 'docx', 'word')).rejects.toThrow()
    await expect(转换文档(Buffer.from('not binary'), 'ppt', 'pptx', 'ppt')).rejects.toThrow()
    await expect(转换文档(Buffer.from('not binary'), 'doc', 'docx', 'word')).rejects.toThrow()
    await expect(转换文档(Buffer.from('bad'), 'xls', 'xlsx', 'table')).rejects.toThrow()
  }, 30000)

  for (const format of ['xls', 'xlt', 'ods', 'ots', 'fods', 'dbf', 'dif', 'slk']) {
    it(`表格 ${format} 写出后可读回`, async () => {
      const output = await 转换文档(tableBytes, 'xlsx', format, 'table')
      expect(output.length).toBeGreaterThan(0)
      const back = await 转换文档(output, format, 'xlsx', 'table')
      const read = await 读取xlsx(back)
      expect(read.html).toContain('0012')
      expect(read.html).toContain('123')
      if (!['dbf', 'dif', 'slk'].includes(format)) expect(read.html).toContain('预算')
    }, 30000)
  }

  it('表格旧格式夹具 excel2003.xml、xlsb、xla 可读取', async () => {
    const dir = path.resolve(__dirname, '../../../scripts/fixtures/documents')
    const xml = await 转换文档(fs.readFileSync(path.join(dir, 'excel2003.xml')), 'xml', 'xlsx', 'table')
    expect((await 读取xlsx(xml)).html).toContain('0012')
    for (const ext of ['xlsb', 'xla']) {
      const bytes = await 转换文档(fs.readFileSync(path.join(dir, `readonly.${ext}`)), ext, 'xlsx', 'table')
      const html = (await 读取xlsx(bytes)).html
      expect(html).toContain('0012')
      expect(html).toContain('123')
    }
  }, 30000)

  for (const format of ['doc', 'dot', 'rtf', 'odt', 'ott', 'fodt']) {
    it(`文字 ${format} 写出后可读回`, async () => {
      const output = await 转换文档(wordBytes, 'docx', format, 'word')
      expect(output.length).toBeGreaterThan(20)
      const back = await 转换文档(output, format, 'docx', 'word')
      const read = await 读取docx(back)
      const text = read.html.replace(/<[^>]+>/g, '')
      expect(text).toContain('中文格式验收 0012')
      expect(text).toContain('普通文字')
      expect(text).toContain('0012')
      expect(text).toContain('123')
      expect(read.html).toMatch(/strong|font-weight:700|<b>/)
    }, 30000)
  }

  it('Word 2003 XML 夹具可读取', async () => {
    const file = path.resolve(__dirname, '../../../scripts/fixtures/documents/word2003.xml')
    const output = await 转换文档(fs.readFileSync(file), 'xml', 'docx', 'word')
    const read = await 读取docx(output)
    expect(read.html.replace(/<[^>]+>/g, '')).toContain('0012')
  }, 30000)

  for (const format of ['ppt', 'pot', 'pps', 'odp', 'otp', 'fodp']) {
    it(`演示 ${format} 写出后可读回`, async () => {
      const output = await 转换文档(pptBytes, 'pptx', format, 'ppt')
      expect(output.length).toBeGreaterThan(20)
      const back = await 转换文档(output, format, 'pptx', 'ppt')
      const read = await 读取pptx(back)
      expect(read.演示文稿.幻灯片列表).toHaveLength(2)
      expect(JSON.stringify(read.演示文稿)).toContain('中文格式验收 0012')
      expect(JSON.stringify(read.演示文稿)).toContain('第二页 0012 内容')
    }, 30000)
  }

  it('PDF 由内置排版生成有效中文文档', async () => {
    const pdf = await 转换文档(wordBytes, 'docx', 'pdf', 'word')
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(1000)
    const { PDFDocument } = require('pdf-lib')
    const doc = await PDFDocument.load(pdf, { throwOnInvalidObject: true })
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2)
  }, 30000)
})
