import type { 文档模型 } from '../office/docModel'
import { 导出为Html } from './exportDoc'

export function 设置打印字号(html: string, 磅: number): string {
  const 副本 = document.createElement('div')
  副本.innerHTML = html
  for (const 元素 of 副本.querySelectorAll<HTMLElement>('p,div,span,font,h1,h2,h3,h4,h5,h6,li,td,th,pre,b,i,strong,em,a')) {
    if (!元素.closest('[hidden],[data-seal-docx-package],[data-seal-native-protected],[data-seal-ooxml-locked]')) {
      元素.style.fontSize = 磅 + 'pt'
    }
  }
  return 副本.innerHTML
}

/** 2.8.4 起全部文字文档统一走内置 HTML 打印预览，不再调用外部办公程序转换。 */
export function wordPdfRoute(_html: string, _model: 文档模型): 'html' {
  return 'html'
}

/** The metadata package is neither visible text nor offline PDF input. Notes
 * and embedded images remain in the rendered content, as in the prior path. */
export function wordPdfHtml(html: string, model: 文档模型, title: string): string {
  const root = document.createElement('div'); root.innerHTML = html
  root.querySelectorAll('[data-seal-docx-package],[data-seal-ooxml-empty],[hidden]').forEach(node => node.remove())
  for (const node of root.querySelectorAll('*')) for (const attribute of Array.from(node.attributes)) if (attribute.name.startsWith('data-seal-') || ['contenteditable', 'spellcheck'].includes(attribute.name)) node.removeAttribute(attribute.name)
  const page = model.页面设置
  return 导出为Html(title, root.innerHTML, page?.页眉Html ?? '', page?.页脚Html ?? '', page?.水印 ?? '无')
}
