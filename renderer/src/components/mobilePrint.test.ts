import { expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { 组装打印HTML } from './printPages'
import { 移动打印文件, 调整墨色 } from '../../../mobile/web/printFile'

it('移动端按打印原件逐页保留横竖纸张和墨色', async () => {
  const 像素 = new Uint8ClampedArray([215, 255, 60, 255])
  调整墨色(像素, 150)
  expect([...像素]).toEqual([195,255,0,255])
  const 图片 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const 数据 = await 移动打印文件(组装打印HTML([{ 图片, 宽pt: 500, 高pt: 700 }, { 图片, 宽pt: 700, 高pt: 500 }], '原件', { 缩放: 90 }))
  expect((await PDFDocument.load(数据)).getPages().map(页 => 页.getSize())).toEqual([{width:500,height:700},{width:700,height:500}])
})
