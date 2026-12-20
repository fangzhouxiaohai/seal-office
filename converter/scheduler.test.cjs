const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Scheduler, policy } = require('./scheduler.cjs')
const { setTimeout: sleep } = require('node:timers/promises')
const resources = { cpu: 10, memory: 45, availableMiB: 3400, serviceMiB: 150, limitMiB: 2048 }

test('20 个任务先进先出，超额拒绝，满载时自动收缩再恢复', async t => {
  let usage = resources
  const q = new Scheduler(() => ({ concurrency: 2, policy: policy() }), () => usage)
  t.after(() => q.close())
  const order = [], releases = []
  const jobs = Array.from({ length: 20 }, (_, i) => q.submit({id: String(i)}, () =>
    new Promise(resolve => { order.push(i); releases.push(resolve) })))
  assert.equal(q.view().queued, 18)
  assert.equal(q.view().active, 2)
  await assert.rejects(q.submit({id:'extra'}, () => {}), { status: 429 })
  usage = { ...resources, cpu: 82 }
  q.tick()
  assert.equal(q.view().effective, 1)
  releases.shift()()
  await sleep(1)
  assert.equal(q.view().active, 1)
  usage = { ...resources, memory: 96 }
  q.tick()
  releases.shift()()
  await sleep(1)
  assert.equal(q.view().active, 0)
  assert.equal(q.view().queued, 18)
  usage = resources
  for (let i=0;i<5;i++) q.tick()
  assert.equal(q.view().active, 2)
  while (releases.length) { releases.shift()(); await sleep(1) }
  await Promise.all(jobs)
  assert.deepEqual(order, Array.from({length:20}, (_,i)=>i))
  assert.equal(q.view().pending, 0)
})

test('取消等待、排队超时、执行超时和故障均释放容量', async t => {
  const q = new Scheduler(() => ({ concurrency: 1, policy: { ...policy(), queueSeconds: 0.04 } }), () => resources, 100)
  t.after(() => q.close())
  const block = signal => new Promise((_,reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const first = assert.rejects(q.submit({id:'first'}, block), {status:504})
  const second = assert.rejects(q.submit({id:'second'}, block), {status:409})
  const third = assert.rejects(q.submit({id:'third'}, block), {status:504})
  assert.ok(q.cancel('second'))
  await Promise.all([first,second,third])
  assert.equal(q.view().timedOut, 2)
  await assert.rejects(q.submit({id:'bad'}, async () => {throw new Error('故障')}))
  assert.equal(await q.submit({id:'ok'}, async () => 42), 42)
  assert.equal(q.view().pending, 0)
})

test('配置校验及手动模式的硬保护', t => {
  for(const p of [{capacity:21},{capacity:0},{cpuLimit:101},{memoryLimit:0},{queueSeconds:91},{adaptive:1}]) assert.throws(()=>policy(p))
  const q = new Scheduler(() => ({concurrency:2,policy:policy({adaptive:false})}), () => ({...resources,serviceMiB:1820}))
  t.after(()=>q.close())
  assert.equal(q.view().effective,0)
})

test('工作进程被终止后释放名额，下一份真实文档自动接续', async t => {
  const { isolatedConvert } = require('./worker.cjs')
  const q = new Scheduler(() => ({concurrency:1,policy:policy()}), () => resources)
  t.after(()=>q.close())
  const input = { inputFormat:'xml', outputFormat:'doc', type:'word',
    bytes:Buffer.from('<?xml version="1.0"?><w:wordDocument xmlns:w="http://schemas.microsoft.com/office/word/2003/wordml"><w:body><w:p><w:r><w:t>0012</w:t></w:r></w:p></w:body></w:wordDocument>') }
  const first = assert.rejects(q.submit({id:'broken'}, signal =>
    isolatedConvert(input,signal,child=>child.kill('SIGKILL'))), {status:503})
  const next = q.submit({id:'next'}, signal => isolatedConvert(input,signal))
  await first
  assert.equal((await next).subarray(0,8).toString('hex'),'d0cf11e0a1b11ae1')
  assert.equal(q.view().crashes,1)
  assert.equal(q.pending,0)
})
