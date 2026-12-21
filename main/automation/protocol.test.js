const { validate, runPDF } = require('./protocol')
const key = 'a'.repeat(64)
const request = { nonce: key, version: 1, format: 'docx', steps: [{ op: 'paragraph', text: '周报' }] }
describe('一次性本机任务', () => {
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
