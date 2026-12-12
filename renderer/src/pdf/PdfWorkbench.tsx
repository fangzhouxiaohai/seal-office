import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { App as AntdApp, Button, Checkbox, Input, Select } from 'antd'
import { 桥接 } from '../ipc/bridge'
import Icon from '../components/Icon'
import PrintPreview from '../components/PrintPreview'
import PdfViewer from './PdfViewer'
import type { 文字样式 } from './PdfEditLayer'
import { 编码PDF数据 } from './pdfLoader'
import { PDFDocument } from 'pdf-lib'
import { 解析页码, PDF命令表, type PDF命令 } from './pdfCommands'
import { useShortcuts } from '../shortcuts/useShortcuts'
import { 写出PDF文档 } from '../office/writeDocument'
import { 读取本地文件内容 } from '../fileOpen'
import { afterPaint, beginOpen } from '../openProgress'
import './pdf.css'
import { 转换PDF图片, 转换PDF文字 } from './pdfConversion'

const 字体选项 = [
  { value: 'sans', label: '思源黑体' }, { value: 'serif', label: '思源宋体' },
  ...['Helvetica', 'Courier', 'Times'].flatMap(族 =>
    (族 === 'Times' ? ['-Roman', '-Bold', '-Italic', '-BoldItalic'] : ['', '-Bold', '-Oblique', '-BoldOblique'])
      .map(字形 => ({ value: 族 + 字形, label: 族 + 字形 }))),
]

function 匹配字体(名称: string) {
  if (字体选项.some(项 => 项.value === 名称)) return 名称
  return !/sans/i.test(名称) && /serif|simsun|song|ming|宋|明|times/i.test(名称) ? 'serif' : 'sans'
}

interface 本地PDF文件 {
  标识: string
  名称: string
  数据: string
  路径?: string | null
  文件指纹?: string
  警告?: string[]
}

interface 初始PDF文件 {
  路径: string
  名称: string
  数据: string
  文件指纹?: string
  警告?: string[]
}

interface PdfWorkbenchProps {
  初始文件?: 初始PDF文件 | null
  已打开文件?: 本地PDF文件[]
  当前标识?: string | null
  onAdded?: (文件: { 路径: string | null; 名称: string; 数据: string; 文件指纹?: string; 警告?: string[] }) => void
  onSelected?: (标识: string) => void
  onRemoved?: (标识: string) => void
  onSaved?: (路径: string, 数据: string, 文件指纹?: string, 标识?: string, 警告?: string[]) => void
  onEdited?: (数据: string, 标识?: string, 警告?: string[]) => void
  校验保存路径?: (路径: string, 标识?: string) => string | null
}

function 读取PDF文件(文件: File): Promise<本地PDF文件> {
  return new Promise((完成, 失败) => {
    if (/\.spdf$/i.test(文件.name) && 文件.size > 100 * 1024 * 1024) { 失败(new Error(`「${文件.name}」超过海豹文档 100 MiB 大小限制`)); return }
    const 读取器 = new FileReader()
    读取器.onload = async () => {
      const 内容 = typeof 读取器.result === 'string' ? 读取器.result : ''
      const 分隔位置 = 内容.indexOf(',')
      if (分隔位置 < 0 || 分隔位置 === 内容.length - 1) {
        失败(new Error(`「${文件.name}」的文件内容为空`))
        return
      }
      try {
        let 数据 = 内容.slice(分隔位置 + 1)
        let 警告: string[] | undefined
        if (/\.spdf$/i.test(文件.name)) {
          const 结果 = await 桥接.office.readSeal('spdf', 数据)
          if (!结果?.成功 || 结果.类型 !== 'pdf' || typeof 结果.PDF数据 !== 'string') throw new Error(结果?.错误 || '海豹 PDF 内容无效')
          数据 = 结果.PDF数据
          警告 = 结果.警告
        }
        完成({ 标识: `${Date.now()}-${Math.random()}`, 名称: 文件.name, 数据, 路径: null, ...(警告?.length ? { 警告 } : {}) })
      } catch (错误) { 失败(new Error(`无法读取「${文件.name}」：${错误 instanceof Error ? 错误.message : '文件内容无效'}`)) }
    }
    读取器.onerror = () => 失败(new Error(`无法读取「${文件.name}」：${读取器.error?.message ?? '请检查文件权限'}`))
    读取器.readAsDataURL(文件)
  })
}

const PdfWorkbench = ({ 初始文件, 已打开文件, 当前标识, onAdded, onSelected, onRemoved, onSaved, onEdited, 校验保存路径 }: PdfWorkbenchProps) => {
  const { message, modal } = AntdApp.useApp()
  const [文件列表, set文件列表] = useState<本地PDF文件[]>([])
  const [预览标识, set预览标识] = useState<string | null>(null)
  const [预览代次, set预览代次] = useState(0)
  const [页码, set页码] = useState('1')
  const [命令, set命令] = useState<PDF命令>('extract')
  const [角度, set角度] = useState(90)
  const [插入位置, set插入位置] = useState('1')
  const [插入来源, set插入来源] = useState('')
  const [编辑类型, set编辑类型] = useState<'text' | 'note' | 'image' | 'cover' | 'replace'>('text')
  const [编辑文字, set编辑文字] = useState('')
  const [转换格式, set转换格式] = useState<'docx'|'xlsx'|'txt'|'png'>('docx')
  const [转换范围, set转换范围] = useState('')
  const [扫描页识别, set扫描页识别] = useState(false)
  const [编辑页码, set编辑页码] = useState('1')
  const [编辑横坐标, set编辑横坐标] = useState('50')
  const [编辑纵坐标, set编辑纵坐标] = useState('50')
  const [编辑宽度, set编辑宽度] = useState('150')
  const [编辑高度, set编辑高度] = useState('80')
  const [编辑字号, set编辑字号] = useState('12')
  const [原文样式, set原文样式] = useState<文字样式>()
  const [编辑字体, set编辑字体] = useState('sans')
  const [编辑颜色, set编辑颜色] = useState('#111111')
  const [编辑图片, set编辑图片] = useState('')
  /** 编辑模式：开启后在页面上点选，直接把坐标填进编辑参数 */
  const [文件模式, set文件模式] = useState<Record<string,string>>({})
  const 模式 = 文件模式[预览标识 ?? ''] ?? '只读可复制'
  const 编辑模式 = 模式 === '编辑'
  const [正在读取, set正在读取] = useState(false)
  const [正在处理, set正在处理] = useState(false)
  const [正在保存, set正在保存] = useState(false)
  const 保存锁 = useRef(false)
  const [工具展开, set工具展开] = useState(false)
  const [打印预览, set打印预览] = useState<{ 内容: string; 标题: string } | null>(null)
  const 文件选择器 = useRef<HTMLInputElement | null>(null)
  const 图片选择器 = useRef<HTMLInputElement | null>(null)
  const 编辑标题 = useRef<HTMLHeadingElement | null>(null)
  const 当前文件 = 文件列表.find((文件) => 文件.标识 === 预览标识) ?? null
  const 空白标签 = !初始文件 && !当前文件 && !!当前标识 && !!onEdited
  const 直接追加 = 编辑模式 || 空白标签

  useEffect(() => {
    if (!初始文件) {
      set预览标识(null)
      return
    }
    const 标识 = 当前标识 ?? `path:${初始文件.路径}`
    set文件列表((当前) => {
      const 文件 = { 标识, 名称: 初始文件.名称, 数据: 初始文件.数据, 路径: /^memory:/i.test(初始文件.路径) ? null : 初始文件.路径, 文件指纹: 初始文件.文件指纹, ...(初始文件.警告?.length ? { 警告: 初始文件.警告 } : {}) }
      const 已有位置 = 当前.findIndex((项) => 项.标识 === 标识)
      if (已有位置 < 0) return [...当前, 文件]
      return 当前.map((项, 位置) => 位置 === 已有位置 ? 文件 : 项)
    })
    set预览标识(标识)
  }, [初始文件, 当前标识])

  useEffect(() => {
    if (已打开文件) set文件列表(已打开文件)
  }, [已打开文件])

  const 显示错误 = useCallback((标题: string, 详情: string) => {
    modal.error({ title: 标题, content: 详情, okText: '知道了' })
  }, [modal])

  useEffect(() => { set原文样式(undefined) }, [预览标识, 编辑模式, 预览代次])

  const 填入空白标签 = (数据: string, 警告?: string[]) => {
    if (!当前标识 || !空白标签) return
    onEdited(数据, 当前标识, 警告)
    set文件模式(旧 => ({ ...旧, [当前标识]: '编辑' }))
    set工具展开(true)
  }
  const 创建空白页 = async () => {
    set正在读取(true)
    try {
      const 文档 = await PDFDocument.create()
      文档.addPage()
      填入空白标签(编码PDF数据(await 文档.save()))
    } catch { 显示错误('无法创建空白页', '请检查设备剩余内存后重试。') }
    finally { set正在读取(false) }
  }
  const 追加文档 = async (来源: Array<{ 数据: string; 警告?: string[] }>) => {
    if (!来源.length) return
    const 列表 = 当前文件 ? [当前文件, ...来源] : 来源
    const 警告 = [...new Set(列表.flatMap(文件 => 文件.警告 ?? []))]
    let 数据 = 列表[0].数据
    if (列表.length > 1) {
      const 结果 = await 桥接.pdf.merge(列表.map(文件 => 文件.数据))
      if (!结果?.成功 || !结果.数据) throw new Error(结果?.错误 || '无法合并文件，请检查文档是否已损坏或加密。')
      数据 = 结果.数据
    } else {
      try { await PDFDocument.load(数据) }
      catch { throw new Error('无法编辑这份文档，请检查文件是否损坏或加密。') }
    }
    if (当前文件) 更新当前文档(当前文件, 数据, 警告)
    else 填入空白标签(数据, 警告)
    message.success(`已追加 ${来源.length} 份文档，请保存更改`)
  }

  const 选择文件 = async (待选文件: File[]) => {
    if (正在处理 || 正在保存 || 正在读取) { 显示错误('暂时无法导入', '请等待当前操作完成后重试。'); return }
    if (待选文件.length === 0) return
    const 非PDF = 待选文件.filter((文件) => !/\.(spdf|pdf)$/i.test(文件.name))
    if (非PDF.length > 0) {
      显示错误('文件类型不受支持', `请选择 PDF 或海豹 PDF（.spdf）文件。未添加：${非PDF.map((文件) => 文件.name).join('、')}`)
    }
    if (非PDF.length && 直接追加) return
    const PDF文件 = 待选文件.filter((文件) => /\.(spdf|pdf)$/i.test(文件.name))
    if (PDF文件.length === 0) return
    set正在读取(true)
    try {
      const 结果 = await Promise.allSettled(PDF文件.map(读取PDF文件))
      const 已读取 = 结果.filter((项): 项 is PromiseFulfilledResult<本地PDF文件> => 项.status === 'fulfilled').map((项) => 项.value)
      const 失败项 = 结果.filter((项): 项 is PromiseRejectedResult => 项.status === 'rejected')
      if (失败项.length > 0) {
        显示错误('PDF 文件读取失败', 失败项.map((项) => 项.reason instanceof Error ? 项.reason.message : '文件无法读取').join('；'))
      }
      if (直接追加) {
        if (!失败项.length) await 追加文档(已读取)
        return
      }
      if (已读取.length > 0) {
        set文件列表((当前) => [...当前, ...已读取])
        set预览标识((当前) => 当前 ?? 已读取[0].标识)
        for (const 文件 of 已读取) onAdded?.({ 路径: null, 名称: 文件.名称, 数据: 文件.数据, ...(文件.警告?.length ? { 警告: 文件.警告 } : {}) })
      }
    } catch (错误) {
      显示错误(编辑模式 ? '追加 PDF 失败' : 'PDF 标签打开失败', 错误 instanceof Error ? 错误.message : '无法将文件加入工作区')
    } finally {
      set正在读取(false)
    }
  }

  const 添加PDF文件 = async () => {
    if (!桥接.可用) {
      文件选择器.current?.click()
      return
    }
    set正在读取(true)
    try {
      const 路径列表 = await 桥接.showOpenDialogMany('pdf')
      if (路径列表.length === 0) return
      const 结果 = await Promise.allSettled(路径列表.map(async (路径) => {
        const job = await beginOpen(路径)
        try {
        const 读取结果 = await 读取本地文件内容(路径, job)
        if (读取结果.类型 !== 'pdf' || !读取结果.内容 || /\.ofd$/i.test(路径)) {
          throw new Error(`无法读取「${路径}」：不是有效的 PDF 或海豹 PDF 文件`)
        }
        job?.update({ stage: 'screen' })
        if (job && (路径列表.length > 1 || 当前文件)) afterPaint(job.finish)
        return { 路径, 名称: 路径.split(/[\\/]/).pop() || 'PDF 文件', 数据: 读取结果.内容, 文件指纹: 读取结果.文件指纹, ...(读取结果.警告?.length ? { 警告: 读取结果.警告 } : {}) }
        } catch (error) {
          job?.finish()
          throw error
        }
      }))
      const 已读取 = 结果.filter((项): 项 is PromiseFulfilledResult<{ 路径: string; 名称: string; 数据: string; 文件指纹: string | undefined; 警告?: string[] }> => 项.status === 'fulfilled').map((项) => 项.value)
      const 失败项 = 结果.filter((项): 项 is PromiseRejectedResult => 项.status === 'rejected' && 项.reason?.name !== 'AbortError')
      if (失败项.length > 0) 显示错误('PDF 文件读取失败', 失败项.map((项) => 项.reason instanceof Error ? 项.reason.message : '文件无法读取').join('；'))
      if (直接追加) {
        if (!失败项.length) await 追加文档(已读取)
        return
      }
      if (已读取.length > 0) {
        set文件列表((当前) => [...当前, ...已读取.map((文件) => ({ 标识: `path:${文件.路径}`, 名称: 文件.名称, 数据: 文件.数据, 路径: 文件.路径, 文件指纹: 文件.文件指纹, ...(文件.警告?.length ? { 警告: 文件.警告 } : {}) }))])
        set预览标识(当前 => 当前 ?? `path:${已读取[0].路径}`)
        for (const 文件 of 已读取) onAdded?.(文件)
      }
    } catch (错误) {
      显示错误(编辑模式 ? '追加 PDF 失败' : '添加 PDF 文件失败', 错误 instanceof Error ? 错误.message : '请检查文件路径和读取权限')
    } finally {
      set正在读取(false)
    }
  }

  const 打印当前文件 = async () => {
    const 文件 = 文件列表.find((项) => 项.标识 === 预览标识)
    if (!文件) { 显示错误('无法打印', '请先添加并选择 PDF 文件。'); return }
    set打印预览({ 内容: 文件.数据, 标题: 文件.名称 })
  }
  useShortcuts('pdf', (标识) => {
    if (标识.startsWith('tools.')) {
      const 操作 = 标识.slice(6)
      if (!['extract','merge','delete','rotate','insertBlank','insertPages'].includes(操作)) return false
      展开操作(操作 as PDF命令)
      return
    }
    if (标识 === 'file.save' || 标识 === 'file.saveAs') {
      if (!正在处理 && !正在读取) void 保存当前文件(标识 === 'file.saveAs')
      return
    }
    if (标识 !== 'file.print') return false
    void 打印当前文件()
  }, 当前文件 !== null)

  const 移除文件 = (标识: string) => {
    const 剩余 = 文件列表.filter((文件) => 文件.标识 !== 标识)
    set文件列表(剩余)
    if (预览标识 === 标识) set预览标识(剩余[0]?.标识 ?? null)
    onRemoved?.(标识)
  }

  const 展开操作 = (目标: PDF命令) => {
    set命令(目标)
    set工具展开(true)
  }

  const 导出文字 = async () => {
    if (!当前文件 || 正在处理) return
    set正在处理(true)
    try {
      const 识别并核对 = async (页: number, 图片: Uint8Array) => {
        const { 识别图片文字 } = await import('../scan/recognition')
        const [结果] = await 识别图片文字(modal, [{ 图片, 类型: 'image/png' }], { 表格: 转换格式 === 'xlsx' })
        if (!结果?.文字?.trim()) throw new Error(结果?.错误 || `第 ${页} 页未识别出文字`)
        let 文字 = 结果.文字
        const 已确认 = await modal.confirm({
          title: `核对第 ${页} 页识别结果`,
          content: <Input.TextArea aria-label="识别结果" rows={12} defaultValue={文字} onChange={e => { 文字 = e.target.value }} />,
          okText: '使用核对结果', cancelText: '取消转换',
        })
        if (!已确认) throw new DOMException('已取消转换', 'AbortError')
        return 文字.split(/\r?\n/).filter(行 => 行.trim()).filter(行 =>
          转换格式 !== 'xlsx' || !/^\s*\|?[\s:|-]+\|?\s*$/.test(行)).map(行 =>
          转换格式 === 'xlsx' ? 行.trim().replace(/^\||\|$/g, '').split(/[|\t]/).map(格 => 格.trim()) : [行])
      }
      const {extension,bytes:data} = 转换格式==='png'
        ? await 转换PDF图片(当前文件.数据,转换范围)
        : {extension:转换格式,bytes:await 转换PDF文字(当前文件.数据,转换格式,转换范围,扫描页识别 ? 识别并核对 : undefined)}
      const name = 当前文件.名称.replace(/\.(?:s?pdf)$/i,'') + '.' + extension
      const path = await 桥接.showSaveDialog(name, 转换格式==='png'?undefined:转换格式==='xlsx'?'table':'word')
      if (!path) return
      if (!path.toLowerCase().endsWith('.'+extension)) throw new Error('目标扩展名须为 .'+extension)
      const occupied = 校验保存路径?.(path, 当前文件.标识)
      if (occupied) throw new Error(occupied)
      const result = await 桥接.saveToFile(path,data,转换格式==='txt'?'文本':'二进制')
      if (!result.成功 && !result.已取消) throw new Error(result.错误 || '转换文件保存失败')
      if (result.成功) message.success('转换文件已保存')
    } catch (error) {
      if (!(error instanceof Error && ['AbortError', 'ScanConsentDeclined'].includes(error.name)))
        显示错误('PDF 转换失败',error instanceof Error ? error.message : String(error))
    }
    finally { set正在处理(false) }
  }

  const 写入PDF文件 = async (文件: 本地PDF文件, 另存为: boolean, 默认名称?: string) => {
    if (保存锁.current) return
    保存锁.current = true
    set正在保存(true)
    try {
      const 当前路径 = 文件.路径 && !/^memory:/i.test(文件.路径) ? 文件.路径 : null
      const 原始路径 = !另存为 && 当前路径
        ? 当前路径
        : await 桥接.showSaveDialog(默认名称 ?? 文件.名称.replace(/\.(pdf|spdf)$/i, '') + '.spdf', 'pdf')
      if (!原始路径) return
      const 扩展 = 原始路径.match(/\.[^\\/]+$/)?.[0]?.toLowerCase()
      if (扩展 !== undefined && !['.spdf','.pdf'].includes(扩展)) throw new Error('请选择海豹 PDF（.spdf）或 PDF（.pdf）格式的文件路径。')
      const 路径 = 扩展 === undefined ? `${原始路径}.spdf` : 原始路径
      const 占用错误 = 校验保存路径?.(路径, 文件.标识)
      if (占用错误) throw new Error(占用错误)
      const 输出 = await 写出PDF文档(路径, 文件.数据, 文件.警告)
      if (!输出?.成功 || !输出.数据) throw new Error(输出?.错误 || 'PDF 数据生成失败')
      const 同一路径 = 当前路径?.replace(/\\/g, '/').toLowerCase() === 路径.replace(/\\/g, '/').toLowerCase()
      const 保存 = await 桥接.saveToFile(路径, 输出.数据, '二进制', 同一路径 ? 文件.文件指纹 : undefined)
      if (!保存.成功) { if (!保存.已取消) throw new Error(保存.错误 ?? '请检查目标目录的写入权限后重试。'); return }
      // A later edit may have arrived while encoding/writing. Update the path
      // and fresh disk fingerprint without replacing those newer document bytes.
      const 名称 = 路径.split(/[\\/]/).pop() || 文件.名称
      set文件列表(当前 => 当前.map(f => f.标识 === 文件.标识 ? { ...f, 名称, 路径, 文件指纹: 保存.文件指纹 } : f))
      try { if (文件.警告?.length) onSaved?.(路径, 文件.数据, 保存.文件指纹, 文件.标识, 文件.警告); else onSaved?.(路径, 文件.数据, 保存.文件指纹, 文件.标识) }
      catch (错误) { 显示错误('PDF 标签打开失败', `文件已保存到「${路径}」，但无法更新标签：${错误 instanceof Error ? 错误.message : '未知错误'}`); return }
      message.success('PDF 已保存')
    } catch (错误) { 显示错误('PDF 保存失败', 错误 instanceof Error ? 错误.message : '文件无法保存') }
    finally { 保存锁.current = false; set正在保存(false) }
  }

  const 保存当前文件 = async (另存为 = false) => {
    if (当前文件) await 写入PDF文件({ ...当前文件 }, 另存为)
  }

  const 更新当前文档 = (文件: 本地PDF文件, 数据: string, 警告?: string[]) => {
    // 新字节独立挂载阅读器，先释放旧 PDF 任务，再渲染新文件的页面。
    set预览代次((旧值) => 旧值 + 1)
    set文件列表(当前 => 当前.map(f => f.标识 === 文件.标识 ? { ...f, 数据, ...(警告?.length ? { 警告 } : {}) } : f))
    if (警告?.length) onEdited?.(数据, 文件.标识, 警告); else onEdited?.(数据, 文件.标识)
  }

  const 保存结果 = async (数据: string, 默认名称: string, 警告 = 当前文件?.警告) => {
    if (!当前文件) return
    更新当前文档(当前文件, 数据, 警告)
    await 写入PDF文件({ ...当前文件, 数据, 警告 }, true, 默认名称)
  }

  const 选择编辑图片 = async (事件: ChangeEvent<HTMLInputElement>) => {
    const 文件 = 事件.target.files?.[0]
    if (!文件) return
    if (!['image/png', 'image/jpeg'].includes(文件.type)) { 显示错误('图片格式不支持', '请选择 PNG 或 JPEG 图片。'); return }
    try { set编辑图片((await 读取PDF文件(文件)).数据) }
    catch (错误) { 显示错误('图片读取失败', 错误 instanceof Error ? 错误.message : '无法读取图片') }
  }

  const 执行编辑 = async () => {
    if (!编辑模式) return
    if (!当前文件) { 显示错误('请选择文件', '请先添加 PDF 文件。'); return }
    if (编辑类型 === 'image' && !编辑图片) { 显示错误('请选择图片', '请先选择 PNG 或 JPEG 图片。'); return }
    set正在处理(true)
    try {
      const 结果 = await 桥接.pdf.editPage(当前文件.数据, { 类型: 编辑类型, 页码: Number(编辑页码), x: Number(编辑横坐标), y: Number(编辑纵坐标), 宽: Number(编辑宽度), 高: Number(编辑高度), 字号: Number(编辑字号), 字体: 编辑字体, 颜色: 编辑颜色, 文字: 编辑文字, 图片: 编辑图片 })
      if (!结果.成功 || !结果.数据) { 显示错误('PDF 编辑失败', 结果.错误 || '请检查编辑参数。'); return }
      await 保存结果(结果.数据, '编辑后的文档.spdf')
    } catch (错误) { 显示错误('PDF 编辑失败', 错误 instanceof Error ? 错误.message : '无法编辑 PDF') }
    finally { set正在处理(false) }
  }

  const 执行 = async () => {
    if (!编辑模式) return
    if (文件列表.length === 0 || 当前文件 === null) {
      显示错误('请选择文件', '请先添加需要处理的 PDF 文件。')
      return
    }
    if (命令 === 'merge' && 文件列表.length < 2) {
      显示错误('无法合并文件', '合并至少需要两个 PDF 文件，请继续添加文件。')
      return
    }
    let 页面: number[]
    try { 页面 = ['merge', 'insertBlank'].includes(命令) ? [] : 解析页码(页码) }
    catch (错误) { 显示错误('页码无效', 错误 instanceof Error ? 错误.message : '请输入有效页码，例如 1,3-5。'); return }
    if (!['merge', 'insertBlank'].includes(命令) && 页面.length === 0) {
      显示错误('页码无效', '请输入有效页码，例如 1,3-5。')
      return
    }
    set正在处理(true)
    try {
      const 来源 = 文件列表.find((文件) => 文件.标识 === 插入来源)
      if (命令 === 'insertPages' && !来源) { 显示错误('请选择来源 PDF', '请添加并选择要插入页面的另一个 PDF 文件。'); return }
      const 结果 = 命令 === 'extract'
        ? await 桥接.pdf.extract(当前文件.数据, 页面)
        : 命令 === 'delete'
          ? await 桥接.pdf.delete(当前文件.数据, 页面)
          : 命令 === 'rotate'
            ? await 桥接.pdf.rotate(当前文件.数据, 页面, 角度)
            : 命令 === 'insertBlank' ? await 桥接.pdf.insertBlank(当前文件.数据, Number(插入位置))
              : 命令 === 'insertPages' ? await 桥接.pdf.insertPages(当前文件.数据, 来源!.数据, 页面, Number(插入位置))
                : await 桥接.pdf.merge(文件列表.map((文件) => 文件.数据))
      if (!结果.成功 || !结果.数据) {
        显示错误('PDF 操作失败', 结果.错误 ?? '请检查文件内容和页码后重试。')
        return
      }
      const 来源警告 = 命令 === 'merge' ? 文件列表.flatMap(文件 => 文件.警告 ?? []) : 命令 === 'insertPages' ? [...(当前文件.警告 ?? []), ...(来源?.警告 ?? [])] : 当前文件.警告
      await 保存结果(结果.数据, '处理后的文档.spdf', 来源警告 ? [...new Set(来源警告)] : undefined)
    } catch (错误) {
      显示错误('PDF 操作失败', 错误 instanceof Error ? 错误.message : '请检查文件内容后重试。')
    } finally {
      set正在处理(false)
    }
  }

  return (
    <section data-seal-dropzone={直接追加 ? '追加文档' : undefined}
      onDragOver={事件 => { if (直接追加 && 事件.dataTransfer.types.includes('Files')) 事件.preventDefault() }}
      onDrop={事件 => {
        if (!直接追加 || !事件.dataTransfer.files.length) return
        事件.preventDefault()
        事件.stopPropagation()
        void 选择文件(Array.from(事件.dataTransfer.files))
      }}
      className={`pdf-workbench${工具展开 ? '' : ' pdf-workbench--collapsed'}`}>
      <PdfViewer
        key={`${当前文件?.标识 ?? 'empty'}:${预览代次}`}
        来源路径={当前文件?.路径}
        数据={当前文件?.数据}
        工作区文件标识={当前标识}
        文件名={当前文件?.名称}
        onError={(文本) => 显示错误('PDF 预览失败', 文本)}
        编辑模式={编辑模式 && 当前文件 !== null}
        拖拽模式={模式 === '拖拽查看'}
        on模式切换={当前文件 ? (值) => {
          set文件模式(旧 => ({ ...旧, [当前文件.标识]: 值 }))
          if (值 === '编辑') set工具展开(true)
        } : undefined}
        on页面点选={({ 页码, x, y, 宽, 高, 样式 }) => {
          // 点选只负责定位，不自动提交，避免误点就改写文档
          set编辑页码(String(页码))
          set编辑横坐标(String(x))
          set编辑纵坐标(String(y))
          if (宽 && 高) {
            set编辑宽度(String(宽))
            set编辑高度(String(高))
            if (!['image', 'cover'].includes(编辑类型)) set编辑类型('replace')
          } else {
            set原文样式(样式)
            if (样式 && ['text', 'note', 'replace'].includes(编辑类型)) {
              if (样式.字号 >= 4 && 样式.字号 <= 72) set编辑字号(String(样式.字号))
              if (样式.字体) set编辑字体(匹配字体(样式.字体))
              if (样式.颜色) set编辑颜色(样式.颜色)
            }
          }
          set工具展开(true)
          requestAnimationFrame(() => 编辑标题.current?.scrollIntoView?.({ block: 'nearest' }))
        }}
      />
      <aside className="pdf-workbench__panel">
        <input
          ref={文件选择器}
          className="pdf-workbench__file-input"
          type="file"
          accept=".spdf,.pdf,application/pdf,application/vnd.seal-office.document+zip"
          multiple
          aria-label="选择 PDF 文件"
          onChange={事件 => {
            const 文件 = Array.from(事件.target.files ?? [])
            事件.target.value = ''
            void 选择文件(文件)
          }}
        />
        <div className="pdf-workbench__rail" aria-label="PDF 工具栏">
          <button type="button" className="pdf-workbench__rail-button" aria-label={工具展开 ? '收起 PDF 工具' : '展开 PDF 工具'} title={工具展开 ? '收起工具' : '展开工具'} aria-expanded={工具展开} onClick={() => set工具展开((当前) => !当前)}><Icon name="sliders" size={18} /></button>
          <button type="button" className="pdf-workbench__rail-button" aria-label={编辑模式 ? '追加 PDF 文件' : '添加 PDF 文件'} title={编辑模式 ? '追加 PDF 文件' : '添加 PDF 文件'} disabled={正在读取 || 正在处理 || 正在保存} onClick={() => void 添加PDF文件()}><Icon name="plus" size={18} /></button>
          <button type="button" className="pdf-workbench__rail-button" aria-label="保存 PDF" title="保存 PDF" disabled={!当前文件 || 正在保存 || 正在处理 || 正在读取} onClick={() => void 保存当前文件()}><Icon name="save" size={18} /></button>
          <button type="button" className="pdf-workbench__rail-button" aria-label="PDF 另存为" title="PDF 另存为" disabled={!当前文件 || 正在保存 || 正在处理 || 正在读取} onClick={() => void 保存当前文件(true)}><Icon name="save-as" size={18} /></button>
          <button type="button" className="pdf-workbench__rail-button" aria-label="打印 PDF" title="打印 PDF" disabled={!当前文件} onClick={() => void 打印当前文件()}><Icon name="pdf" size={18} /></button>
          {([
            ['extract', 'export-file'],
            ['merge', 'copy'],
            ['delete', 'trash'],
            ['rotate', 'retry'],
            ['insertBlank', 'plus'],
            ['insertPages', 'copy'],
          ] as Array<[PDF命令, string]>).map(([操作, 图标]) => (
            <button key={操作} type="button" className={`pdf-workbench__rail-button${工具展开 && 命令 === 操作 ? ' pdf-workbench__rail-button--active' : ''}`} aria-label={PDF命令表[操作]} title={PDF命令表[操作]} aria-pressed={工具展开 && 命令 === 操作} onClick={() => 展开操作(操作)}><Icon name={图标} size={18} /></button>
          ))}
        </div>
        {工具展开 && <div className="pdf-workbench__panel-content">
        <div className="pdf-workbench__intro">
          <h1>PDF 工具</h1>
          <p>阅读、复制、编辑内容，以及管理 PDF 页面。</p>
        </div>
        {空白标签 && <Button block onClick={() => void 创建空白页()} disabled={正在读取}>创建空白页</Button>}
        <Button block onClick={() => void 添加PDF文件()} loading={正在读取} disabled={正在处理 || 正在保存}>{编辑模式 ? '追加 PDF 文件' : '添加 PDF 文件'}</Button>
        {文件列表.length > 0 && (
          <div className="pdf-workbench__files">
            <h2>已选文件（{文件列表.length}）</h2>
            <ul>
              {文件列表.map((文件) => (
                <li key={文件.标识} className={文件.标识 === 预览标识 ? 'pdf-workbench__file pdf-workbench__file--active' : 'pdf-workbench__file'}>
                  <button type="button" className="pdf-workbench__file-name" aria-label={`预览 ${文件.名称}`} aria-pressed={文件.标识 === 预览标识} title={文件.名称} onClick={() => { set预览标识(文件.标识); onSelected?.(文件.标识) }}>{文件.名称}</button>
                  <button type="button" className="pdf-workbench__remove" aria-label={`移除 ${文件.名称}`} onClick={() => 移除文件(文件.标识)}>移除</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="pdf-workbench__operation">
          <h2>页面处理</h2>
          {当前文件 && !编辑模式 && <Button onClick={() => set文件模式(旧 => ({ ...旧, [当前文件.标识]: '编辑' }))}>切换到编辑模式</Button>}
          <label htmlFor="pdf-command">操作类型</label>
          <Select
            id="pdf-command"
            aria-label="PDF 操作"
            value={命令}
            onChange={set命令}
            options={Object.entries(PDF命令表).map(([value, label]) => ({ value, label }))}
          />
          {!['merge', 'insertBlank'].includes(命令) && (
            <>
              <label htmlFor="pdf-page-range">处理页码</label>
              <Input id="pdf-page-range" aria-label="处理页码" value={页码} onChange={(事件) => set页码(事件.target.value)} placeholder="例如 1,3-5" />
            </>
          )}
          {命令 === 'rotate' && (
            <>
              <label htmlFor="pdf-angle">旋转角度</label>
              <Select id="pdf-angle" aria-label="旋转角度" value={角度} onChange={set角度} options={[90, 180, 270].map((value) => ({ value, label: `${value} 度` }))} />
            </>
          )}
          {['insertBlank', 'insertPages'].includes(命令) && <><label htmlFor="pdf-insert-position">插入到第几页之前</label><Input id="pdf-insert-position" aria-label="插入位置" type="number" min={1} value={插入位置} onChange={(事件) => set插入位置(事件.target.value)} /></>}
          {命令 === 'insertPages' && <><label htmlFor="pdf-insert-source">来源文件</label><Select id="pdf-insert-source" aria-label="来源 PDF" value={插入来源 || undefined} onChange={set插入来源} options={文件列表.filter((文件) => 文件.标识 !== 当前文件?.标识).map((文件) => ({ value: 文件.标识, label: 文件.名称 }))} /></>}
          <Button type="primary" block onClick={执行} loading={正在处理} disabled={!编辑模式 || 正在读取 || 正在保存}>执行并保存</Button>
        </div>
        <div className="pdf-workbench__operation">
          <h2>转换为</h2>
          <Select aria-label="转换目标格式" value={转换格式} onChange={set转换格式} options={[{value:'docx',label:'Word 可编辑文字（DOCX）'},{value:'xlsx',label:'Excel 表格（XLSX）'},{value:'txt',label:'纯文本（TXT）'},{value:'png',label:'逐页图片（PNG）'}]} />
          <Input aria-label="转换页码范围" placeholder="全部页，或 1,3-5" value={转换范围} onChange={事件 => set转换范围(事件.target.value)} />
          <Button onClick={() => void 导出文字()} disabled={!当前文件 || 正在处理}>转换并另存</Button>
          {转换格式 !== 'png' && <Checkbox checked={扫描页识别} onChange={e => set扫描页识别(e.target.checked)}>在线识别扫描页并核对</Checkbox>}
          <h2 ref={编辑标题}>编辑内容</h2>
          {原文样式 && <div role="status" style={{ overflowWrap: 'anywhere' }}>
            <div>原字体 {原文样式.字体 || '无法识别'}，{原文样式.字号} 磅，取样色 {原文样式.颜色 || '无法识别'}</div>
            {原文样式.文字 && <Button onClick={() => set编辑文字(原文样式.文字)}>使用原文字</Button>}
          </div>}
          <label htmlFor="pdf-edit-type">编辑操作</label>
          <Select id="pdf-edit-type" aria-label="编辑操作" value={编辑类型} onChange={set编辑类型} options={[{ value: 'text', label: '添加文字' }, { value: 'replace', label: '可见文字替换' }, { value: 'note', label: '添加可见批注' }, { value: 'image', label: '插入图片' }, { value: 'cover', label: '遮盖区域' }]} />
          <label htmlFor="pdf-edit-page">页码</label><Input id="pdf-edit-page" aria-label="编辑页码" type="number" min={1} value={编辑页码} onChange={(事件) => set编辑页码(事件.target.value)} />
          <label htmlFor="pdf-edit-x">横坐标 X</label><Input id="pdf-edit-x" aria-label="横坐标 X" type="number" min={0} value={编辑横坐标} onChange={(事件) => set编辑横坐标(事件.target.value)} />
          <label htmlFor="pdf-edit-y">纵坐标 Y</label><Input id="pdf-edit-y" aria-label="纵坐标 Y" type="number" min={0} value={编辑纵坐标} onChange={(事件) => set编辑纵坐标(事件.target.value)} />
          {['text', 'note', 'replace'].includes(编辑类型) && <><label htmlFor="pdf-edit-text">文字内容</label><Input.TextArea id="pdf-edit-text" aria-label="文字内容" value={编辑文字} onChange={(事件) => set编辑文字(事件.target.value)} /><label htmlFor="pdf-edit-family">写入字体</label><Select id="pdf-edit-family" aria-label="写入字体" value={编辑字体} options={字体选项} onChange={set编辑字体} /><label htmlFor="pdf-edit-size">字号</label><Input id="pdf-edit-size" aria-label="字号" type="number" min={4} max={72} value={编辑字号} onChange={(事件) => set编辑字号(事件.target.value)} /></>}
          {['image', 'cover', 'replace'].includes(编辑类型) && <><label htmlFor="pdf-edit-width">宽度</label><Input id="pdf-edit-width" aria-label="宽度" type="number" min={1} value={编辑宽度} onChange={(事件) => set编辑宽度(事件.target.value)} /><label htmlFor="pdf-edit-height">高度</label><Input id="pdf-edit-height" aria-label="高度" type="number" min={1} value={编辑高度} onChange={(事件) => set编辑高度(事件.target.value)} /></>}
          {编辑类型 === 'image' && <><input ref={图片选择器} type="file" accept="image/png,image/jpeg" aria-label="选择插入图片" onChange={(事件) => void 选择编辑图片(事件)} /><span>{编辑图片 ? '图片已就绪' : '请选择图片'}</span></>}
          {编辑类型 !== 'image' && <><label htmlFor="pdf-edit-color">颜色</label><Input id="pdf-edit-color" aria-label="颜色" type="color" value={编辑颜色} onChange={(事件) => set编辑颜色(事件.target.value)} /></>}
          {['cover', 'replace'].includes(编辑类型) && <p>遮盖或可见文字替换只改变显示，原文字仍可能被复制或搜索；请勿用于敏感信息脱敏。</p>}
          <Button type="primary" block onClick={() => void 执行编辑()} loading={正在处理} disabled={!编辑模式 || !当前文件 || 正在保存 || 正在读取}>编辑并另存</Button>
        </div>
        </div>}
      </aside>
      {打印预览 && <PrintPreview 内容={打印预览.内容} 格式="pdf" 标题={打印预览.标题} onClose={() => set打印预览(null)} />}
    </section>
  )
}

export default PdfWorkbench
