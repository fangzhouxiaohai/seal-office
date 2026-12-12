import { PDFDocument } from 'pdf-lib'
import { Buffer } from 'buffer'

export function 调整墨色(像素: Uint8ClampedArray, 深度: number) {
  for (let i = 0; i < 像素.length; i += 4) {
    for (let j = i; j < i + 3; j++) 像素[j] = 255 - (255 - 像素[j]) * 深度 / 100
  }
}

// 固定版式打印页直接嵌入，避免经过富文本转换器后丢失纸张、分页与缩放。
export async function 移动打印文件(html: string) {
  const 容器 = document.createElement('template')
  容器.innerHTML = html
  const 文件 = await PDFDocument.create()
  for (const 页 of 容器.content.querySelectorAll<HTMLElement>('.sheet[data-print-width]')) {
    const 宽 = Number(页.dataset.printWidth), 高 = Number(页.dataset.printHeight)
    const 比例 = Number(页.dataset.printScale) / 100, 深度 = Number(页.dataset.printDepth)
    const 源 = 页.querySelector('img')?.getAttribute('src')
    if (!源?.startsWith('data:image/png;base64,') || !(宽 > 0 && 高 > 0 && 比例 > 0 && 比例 <= 1 && 深度 > 0 && 深度 <= 200)) throw new Error('打印页面信息不完整，请重新预览')
    let 图片 = 源
    if (深度 !== 100) {
      const 图 = new Image()
      图.src = 源
      await 图.decode()
      const 画布 = document.createElement('canvas')
      画布.width = 图.naturalWidth
      画布.height = 图.naturalHeight
      const 画笔 = 画布.getContext('2d')
      if (!画笔) throw new Error('无法调整打印深度，请检查可用内存')
      画笔.drawImage(图, 0, 0)
      const 内容 = 画笔.getImageData(0, 0, 画布.width, 画布.height)
      调整墨色(内容.data, 深度)
      画笔.putImageData(内容, 0, 0)
      图片 = 画布.toDataURL()
      画布.width = 0
    }
    const 图像 = await 文件.embedPng(Buffer.from(图片.split(',')[1], 'base64'))
    文件.addPage([宽, 高]).drawImage(图像, { x: 宽 * (1 - 比例) / 2, y: 高 * (1 - 比例) / 2, width: 宽 * 比例, height: 高 * 比例 })
    await 图像.embed()
  }
  if (!文件.getPageCount()) throw new Error('缺少可打印页面，请重新预览')
  return 文件.save()
}
