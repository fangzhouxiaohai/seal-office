// 只在本机随机回环端口用合成文档压测，不接收外部地址或生产凭据。
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { createManagedConverter } = require('./managed.cjs')
const { validatePdf } = require('./pdf.cjs')
const { 写入pptx, 读取pptx } = require('../main/office/pptxCodec')
const { 读取docx } = require('../main/office/docxReader')
const XLSX = require('xlsx')
const dual = process.argv.includes('--dual')
const text = '测试编号 0012'
function workbook(rows) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(Array.from({length:rows}, (_,i) =>
    ['单号'+(100000+i),'海豹办公',i,1000-i,300+i,1,2,3,i%20,600])), '测试')
  return XLSX.write(book,{bookType:'xlsx', type:'buffer', compression:true})
}
function verifyTable(bytes, rows) {
  const sheet = XLSX.read(bytes,{type:'buffer'}).Sheets['测试']
  assert.equal(sheet['C'+rows].v, rows-1)
  assert.equal(sheet.B1.v,'海豹办公')
}
async function stress(size) {
  const xml = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><w:wordDocument xmlns:w="http://schemas.microsoft.com/office/word/2003/wordml"><w:body><w:p><w:r><w:t>'+text+'</w:t></w:r></w:p></w:body></w:wordDocument>')
  const table = workbook(5000)
  const slides = await 写入pptx({页面尺寸:{宽:960,高:540},幻灯片:[{id:'a',文本框:[{id:'t',x:12,y:20,width:600,height:50,text,字号:22}]}]})
  const cases = [
    [xml,'xml','docx','word',async b=>assert.ok((await 读取docx(b)).html.includes(text))],
    [table,'xlsx','xls','table',b=>verifyTable(b,5000)],
    [slides,'pptx','odp','ppt',async b=> {
      const { convertDocument } = require('./engine.cjs')
      assert.ok(JSON.stringify(await 读取pptx(await convertDocument(b,'odp','pptx','ppt'))).includes(text))
    }],
    [xml,'xml','pdf','word',validatePdf],
  ]
  const controlToken = crypto.randomBytes(32).toString('hex')
  const { server, converter } = await createManagedConverter({controlToken})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const url='http://127.0.0.1:'+server.address().port+'/internal/'
  const headers={Authorization:'Bearer '+controlToken, 'Content-Type':'application/json'}
  const post=(endpoint,data)=>fetch(url+endpoint,{method:'POST',headers,body:JSON.stringify(data)})
  let active=0,queued=0,peak=0,latency=0
  const watch = setInterval(()=>{
    const s=converter.snapshot()
    active=Math.max(active,s.active)
    queued=Math.max(queued,s.queued)
    peak=Math.max(peak,s.pending)
  },15)
  try {
    assert.equal((await post('config',{enabled:true,concurrency:2,policy:{adaptive:!dual},revision:'isolated',tokenHash:crypto.randomBytes(32).toString('hex')})).status,200)
    if (dual) await new Promise(resolve=>setTimeout(resolve,3200))
    const start=Date.now()
    const jobs=Array.from({length:size},async (_,i)=>{
      const [data,inputFormat,outputFormat,type,verify]=cases[i%cases.length]
      const response=await post('convert',{inputFormat,outputFormat,type,data:data.toString('base64')})
      const out=await response.json()
      assert.equal(response.status,200,out.error)
      assert.equal(out.outputFormat,outputFormat)
      await verify(Buffer.from(out.data,'base64'))
    })
    const probe=(async()=>{
      for(let i=0;i<8;i++) {
        await new Promise(resolve=>setTimeout(resolve,100))
        const now=Date.now()
        const status=await (await fetch(url+'status',{headers})).json()
        assert.equal(status.engine.ready,true)
        latency=Math.max(latency,Date.now()-now)
      }
    })()
    const outcomes=await Promise.allSettled([...jobs,probe])
    const s=converter.snapshot()
    console.log({size,active,queued,peak,totalMs:Date.now()-start,avgMs:s.averageMs,maxMs:s.longestMs,statusMaxMs:latency,success:s.succeeded,failed:s.failed,rejected:s.rejected})
    for(const item of outcomes) if(item.status==='rejected') throw item.reason
    assert.equal(s.succeeded,size)
    assert.equal(peak,size)
    assert.ok(active<=2)
    if (dual) assert.equal(active,2)
    assert.equal(s.pending,0)
    assert.equal(s.rejected,0)
  } finally {
    clearInterval(watch)
    server.close()
    server.closeAllConnections()
  }
}
async function main(){
  if(process.argv.includes('--memory')){
    const input=workbook(5000)
    const output=await require('./engine.cjs').convertDocument(input,'xlsx','xls','table')
    console.log({input:input.length,output:output.length,peakMiB:Math.round(process.resourceUsage().maxRSS/1024),digest:crypto.createHash('sha256').update(output).digest('hex')})
    assert.equal(crypto.createHash('sha256').update(output).digest('hex'),'44d61c562452d48d1b24dca52dd69336d922c182abcb0306b33ed972921bc39b')
    verifyTable(output,5000)
    assert.ok(process.resourceUsage().maxRSS < 512*1024,'5 万单元格转换应低于 512 MiB')
    return
  }
  for (const size of process.argv.includes('--smoke') ? [2] : dual ? [20] : [2,4,8,10,20]) await stress(size)
}
main().catch(e=>{console.error(e);process.exitCode=1})
