const { validate, runPDF } = require('./protocol')
const key = 'a'.repeat(64)
const request = { nonce: key, version: 1, format: 'docx', steps: [{ op: 'paragraph', text: '周报' }] }
describe('一次性本机任务', () => {
  it('回读丢失表格、图片、演示对象或正文时停止交付', () => {
    const { verifyRoundTrip } = require('./protocol')
    expect(typeof verifyRoundTrip).toBe('function')
    expect(() => verifyRoundTrip('docx', { 段落: [{ 类型: '表格' }] }, { html: '<p></p>' })).toThrow()
    expect(() =>
      verifyRoundTrip('xlsx', { 工作表: [{ 名称: '表', 图片: [{}] }] }, { 工作表列表: [{ 名称: '表' }] }),
    ).toThrow()
    expect(() =>
      verifyRoundTrip(
        'pptx',
        { 幻灯片: [{ 文本框: [{ text: '原文' }] }] },
        { 演示文稿: { 幻灯片列表: [{ 文本框列表: [{ text: '变更' }] }] } },
      ),
    ).toThrow()
    expect(() =>
      verifyRoundTrip(
        'pptx',
        { 幻灯片: [{ 对象列表: [{ 类型: '图表' }] }] },
        { 演示文稿: { 幻灯片列表: [{}] } },
      ),
    ).toThrow()
  })
  it('拒绝越权、公式注入、隐藏路径与跨格式参数', () => {
    for (const step of [
      { op: 'write', cell: 'A1', rows: [[' =HYPERLINK(A1)']] },
      { op: 'formula', cell: 'A1', value: '=WEBSERVICE(A2)' },
      { op: 'read', cell: 'A0' },
      { op: 'constructor' },
      { op: 'fill', range: 'A1', color: 'url(file:)' },
      { op: 'read', path: 'C:/file' },
      { op: 'merge' },
    ])
      expect(() => validate({ ...request, format: 'xlsx', steps: [step] }, key)).toThrow()
    expect(() => validate({ ...request, format: 'pdf', steps: [{ op: 'merge' }] }, key)).toThrow()
    expect(() =>
      validate(
        { ...request, format: 'pdf', steps: [{ op: 'note', index: 1, x: 10, y: 10, text: '备注' }] },
        key,
      ),
    ).not.toThrow()
  })
  it('校验会话、版本和请求结构', () => {
    expect(validate(request, key).format).toBe('docx')
    for (const token of [undefined, '', 'b'.repeat(64)]) expect(() => validate(request, token)).toThrow()
    for (const extra of [
      { version: 2 },
      { path: 'file' },
      { format: 'exe' },
      { steps: [] },
      { data: '$$' },
      { steps: Array(201).fill({ op: 'read' }) },
      { steps: [{ op: 'shell' }] },
      { steps: [{ op: 'paragraph', url: 'x' }] },
      { steps: [{ op: 'cell.bold' }] },
    ])
      expect(() => validate({ ...request, ...extra }, key)).toThrow()
  })
  it('使用内置 PDF 编辑器增删、重排和旋转，拒绝越界', async () => {
    const input = {
      format: 'pdf',
      steps: [
        { op: 'blank' },
        { op: 'rotate', pages: [1], angle: 90 },
        { op: 'extract', pages: [2, 1] },
        { op: 'delete', pages: [1] },
      ],
    }
    const result = await runPDF(input)
    expect(result.summary).toEqual({ pages: 1, rotation: [90] })
    await expect(runPDF({ steps: [{ op: 'delete', pages: [3] }] })).rejects.toThrow()
  })
})
