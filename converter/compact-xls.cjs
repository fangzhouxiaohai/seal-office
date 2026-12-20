// 仅在服务端隔离构建目录应用。SheetJS 0.20.3 的 BIFF 写入器为每个小负载
// 重新分配 16 KiB 缓冲区。把短记录和头写入同一块，其他记录沿用原路径。
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const root = process.cwd()
assert.equal(require(path.join(root,'package.json')).name, 'seal-office-converter')
assert.ok(!fs.existsSync(path.join(root,'package-lock.json')) || !fs.existsSync(path.join(root,'managed.cjs')),
  '请在独立构建目录运行，禁止修改工作区依赖')
const file = path.join(root,'node_modules/xlsx/xlsx.js')
const source = fs.readFileSync(file, 'utf8')
assert.equal(crypto.createHash('sha256').update(source).digest('hex'),
  'fd159f1e2d694e12cd0709c1ec1b63c6e1f045d2c4ce857a346f9b965798cbfa','表格依赖发生变化，请重新检查 BIFF 写入逻辑')
const start = source.indexOf('function write_biff_rec(')
const offset = source.indexOf('var o = ba.next(4);', start)
assert.ok(start > 0 && offset > start && offset < start+240)
const compact = `/* Seal Office: pack small BIFF payloads in the existing block */
  if(len > 0 && len <= 1024 && Buffer.isBuffer(payload) && len === payload.length && (payload.l == null || payload.l === len)) {
    var block = ba.next(4 + len);
    block.write_shift(2, t);
    block.write_shift(2, len);
    payload.copy(block, block.l);
    block.l += len;
    return;
  }
  `
fs.writeFileSync(file, source.slice(0,offset)+compact+source.slice(offset))
