const assert = require('node:assert/strict')
const { test } = require('node:test')
const crypto = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const { createManagedConverter } = require('../converter/managed.cjs')

test('只有管理通道能取消任务，排队期间不展开正文，取消后名额可复用', async t => {
  const controlToken = crypto.randomBytes(32).toString('hex')
  const token = crypto.randomBytes(32).toString('hex')
  const { server, converter } = await createManagedConverter({controlToken})
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  const post = (path, body, key = controlToken) => fetch('http://127.0.0.1:' + server.address().port + path, {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const config = { enabled: true, concurrency: 1, revision: 'test', policy: { capacity: 2 },
    tokenHash: crypto.createHash('sha256').update(token).digest('hex') }
  assert.equal((await post('/internal/config', config)).status, 200)
  const document = { type:'word', inputFormat:'xml', outputFormat:'doc',
    data: Buffer.from('<?xml version="1.0"?><w:wordDocument xmlns:w="http://schemas.microsoft.com/office/word/2003/wordml"><w:body><w:p><w:r><w:t>0012</w:t></w:r></w:p></w:body></w:wordDocument>').toString('base64') }
  // 人工保持高负载，确保排队状态可重复。
  converter.queue.sample = () => ({ cpu: 98, memory: 50, availableMiB: 3000 })
  converter.queue.tick()
  const jobs = [post('/v1/convert',document,token),post('/internal/convert',document)]
  for (let i=0;i<100 && converter.snapshot().queued!==2;i++) await delay(10)
  const stats = converter.snapshot()
  assert.equal(stats.queued, 2)
  assert.ok(stats.tasks.every(job => !job.inputFormat && !job.inputBytes))
  assert.equal((await post('/internal/convert',document)).status,429)
  const body = { id:stats.tasks[0].id }
  assert.equal((await post('/internal/cancel',body,token)).status,401)
  assert.equal((await post('/internal/cancel',body)).status,200)
  assert.equal((await post('/internal/cancel',body)).status,409)
  assert.equal(converter.snapshot().pending,1)
  converter.queue.sample = () => null
  converter.queue.tick()
  assert.equal(converter.snapshot().effective,1)
  const results = await Promise.all(jobs)
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  assert.equal(converter.snapshot().cancelled,1)
  assert.equal(converter.snapshot().pending,0)
  assert.equal((await post('/internal/convert',document)).status,200)
})
