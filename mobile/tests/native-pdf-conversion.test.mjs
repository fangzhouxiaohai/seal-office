import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),{转换文档,configureConversion}=require('../web/conversionBridge.cjs')
const {生成docx}=require('../../main/office/docxWriter.js')
const {写入xlsx}=require('../../main/office/xlsxCodec.js')
const {写入pptx}=require('../../main/office/pptxCodec.js')
test('手机公共转换入口使用内置引擎导出三类办公源文件 PDF，同时拒绝反向和类型伪装',async()=>{
  let remoteCalls=0
  configureConversion({remote:async()=>{remoteCalls++;return Buffer.from('remote result')}})
  const word=await 生成docx({段落:[{类型:'段落',级别:0,对齐:'左',列表:'无',文字:[{文本:'手机 PDF 验收 0012'}]}],未覆盖:[]})
  const table=await 写入xlsx({工作表:[{名称:'表',数据:[['手机 PDF 验收 0012',123]]}]})
  const ppt=await 写入pptx({页面尺寸:{宽:960,高:540},幻灯片:[{id:'p1',背景色:'#FFFFFF',文本框:[{id:'t1',x:40,y:50,width:700,height:90,text:'手机 PDF 验收 0012',字号:24,颜色:'#222222'}]}]})
  for(const [extension,type,bytes] of [['docx','word',word],['xlsx','table',table],['pptx','ppt',ppt]]){
    const copy=Buffer.from(bytes),pdf=await 转换文档(bytes,extension,'pdf',type)
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.deepEqual(bytes,copy)
  }
  assert.equal(remoteCalls,0)
  const bytes=Buffer.from('source unchanged')
  await assert.rejects(转换文档(bytes,'pdf','docx','word'),/格式无效/)
  await assert.rejects(转换文档(bytes,'docx','pdf','pdf'),/无效/)
  await assert.rejects(转换文档(bytes,'xlsx','pdf','word'),/格式无效/)
  await assert.rejects(转换文档(bytes,'docx','docm','word'),/不能直接回写|无效/)
  await assert.rejects(转换文档(bytes,'fake','pdf','word'),/无效/)
  assert.equal(bytes.toString(),'source unchanged')
})
