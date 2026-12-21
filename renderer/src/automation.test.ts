import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
import { 查找命令 } from './editor/commands'
import { 查找表格命令 } from './sheet/sheetCommands'
import { 查找演示命令 } from './ppt/pptCommands'

const { catalog } = createRequire(import.meta.url)('../../main/automation/protocol')
const editors = { docx: 查找命令, xlsx: 查找表格命令, pptx: 查找演示命令 }

for (const [format, lookup] of Object.entries(editors)) {
  it(format + ' 的功能区操作都能找到实现', () => {
    for (const name of Object.keys(catalog[format]).filter(key => key.includes('.'))) {
      expect(lookup(name)?.run, name).toBeTypeOf('function')
    }
  })
}
