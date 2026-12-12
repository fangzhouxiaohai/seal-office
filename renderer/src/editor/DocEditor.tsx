import { installImageTransfer } from './imageTransfer'
// 编辑器容器：装配文档标签栏、Ribbon、标尺、编辑区、查找面板与状态栏。
// 全部编辑行为通过 commands.ts 的命令注册表派发，此文件只负责上下文实现与区域编排。
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { App as AntdApp, Input } from 'antd'
import { applyListStyle } from './listStyle'
import { clipboardTextHtml, copyEditorSelection, readEditorClipboard, 粘贴数据HTML, 读取系统剪贴板 } from './clipboard'
import { insertDocumentNote, 注释锚点, 注释锚点范围 } from './notes'
import { insertBookmark, insertField, insertHyperlink } from './inserts'
import { useAppStore } from '../store'
import { 基准文件名, 扩展转类型, 记录最近文档 } from '../fileOpen'
import { 处于受保护查看, 内容风险警告, 应提示保存保真风险 } from '../fileWarnings'
import { 领取待另存副本 } from '../fileOpenChoice'
import { 仅查看提示条, 文件警告弹窗, 警告列表 } from '../ProtectedViewBar'
import { htmlToDocxModel, 命令表, type CommandContext, type InsertableKind, type ViewState, type 选区格式 } from './commands'
import { 桥接 } from '../ipc/bridge'
import { useRealtimeDocument } from '../collaboration/useRealtimeDocument'
import { splitWordModel, joinWordModel, validateWordModel, type CollaborativeWord } from './wordCollaboration'
import { applyTrackedHtml, installTrackedEditing, nextRevision } from './trackedEditing'
import { prepareTrackedFormatting } from './trackedFormatting'
import RevisionPanel, { type RevisionView } from './RevisionPanel'
import { wordPdfRoute, wordPdfHtml, 设置打印字号 } from './wordPdf'
import { 接受修订, 拒绝修订, 提取修订 } from './review'
import './revisions.css'
import { HistoryStack } from './history'
import { countWords } from './wordCount'
import { 下载文本, 导出为Html, 导出为文本, 生成文件名 } from './exportDoc'
import { 检查文本 } from './spellCheck'
import { 提取大纲 } from './toc'
import NavigationPane from './NavigationPane'
import TableGridPicker from './TableGridPicker'
import CompareDialog from './CompareDialog'
import TranslateDialog from './TranslateDialog'
import MailMergeDialog from './MailMergeDialog'
import { 比较文本, 抽取文本, 生成修订Html, 统计差异 } from './compare'
import type { Csl条目, 引文偏好 } from '../citation/types'
import { 默认样式标识, 默认语言 } from '../citation/styles'
import 文献库面板 from '../citation/文献库面板'
import { 插入引文, 插入书目, 刷新域, 执行取消链接 } from '../citation/commands'
import { 读取引文簇 } from '../citation/documentModel'
import RibbonTabs from './ribbon/RibbonTabs'
import { useRibbonActions } from './ribbon/RibbonActionsContext'
import { 保存选区, 恢复选区, 选区覆盖的段落 } from './selection'
import RibbonPanel from './ribbon/RibbonPanel'
import EditorCanvas from './EditorCanvas'
import ImageTools from './ImageTools'
import Ruler from './Ruler'
import FindReplacePanel from './FindReplacePanel'
import { 查找文字, 高亮搜索, 清除搜索高亮, 定位文字, 替换范围 } from './textSearch'
import EditorStatusBar from './EditorStatusBar'
import ContextMenu from '../components/ContextMenu'
import PrintPreview from '../components/PrintPreview'
import type { 菜单节点 } from '../components/ContextMenu'
import type { 文字页面设置 } from '../office/docModel'
import { 读取插入图片, 准备图片保存内容 } from '../office/docImages'
import { 默认文件缩放, use文件缩放, use滚轮缩放, 文字缩放范围 } from './wheelZoom'
import { 构建文字浮窗按钮, 构建颜色菜单组, 构建AI菜单组, 处理颜色菜单命令, 处理AI菜单命令 } from './floatActions'
import { use选区浮窗 } from '../components/SelectionFloatPanel'
import SelectionFloatPanel from '../components/SelectionFloatPanel'
import { 应用精确字号, 规范化字号标记, 读取字号磅值 } from './fontSize'
import { 中文字号表 } from './fontOptions'
import { useShortcuts } from '../shortcuts/useShortcuts'
import { withShortcutLabels } from '../shortcuts/shortcutMenu'
import { useMobileReading } from './useMobileReading'
import MobileReadingToolbar from './MobileReadingToolbar'
import WordReadingView from './WordReadingView'
import { 原生文档类型 } from '../fileFormats'

const 默认视图: ViewState = {
  缩放: 默认文件缩放,
  标尺: true,
  网格线: false,
  段落标记: false,
  视图模式: '页面视图',
  纸张: 'A4',
  纸张方向: '纵向',
  页边距: '常规',
  分栏: '一栏',
  水印: '无',
  页面边框: '无',
  页面颜色: '无',
  文字方向: '横排',
  显示批注: true,
  修订模式: false,
  文档保护: false,
}

const 新文字历史 = (读取页面: () => 文字页面设置 | undefined) => new HistoryStack(
  (a, b) => a.html === b.html && JSON.stringify(a.页面设置) === JSON.stringify(b.页面设置),
  item => ({ ...item, 页面设置: item.页面设置 === undefined ? 读取页面() ?? null : item.页面设置 }),
)
const 修改正文命令 = (标识: string) => /^(font\.|para\.|style\.|insert\.|layout\.|table\.|link\.|comment\.|track\.|merge\.)/.test(标识) || ['clipboard.cut', 'clipboard.paste', 'clipboard.formatPainter', 'edit.undo', 'edit.redo'].includes(标识)

const 布局字段 = ['纸张', '纸张方向', '页边距', '分栏', '水印', '页面边框', '页面颜色', '文字方向', '原始纸张', '原始页边距', '页眉Html', '页脚Html', '行号'] as const

function 提取页面设置(视图: ViewState): 文字页面设置 {
  return Object.fromEntries(布局字段.map((字段) => [字段, 视图[字段]])) as unknown as 文字页面设置
}

/** 个别运行环境不提供 queryCommandState；缺失或抛错时按“未生效”处理，避免浮窗取格式时异常 */
function 安全查询格式(指令: string): boolean {
  try {
    return typeof document.queryCommandState === 'function' ? document.queryCommandState(指令) : false
  } catch {
    return false
  }
}

const 表格模板 = (): string => {
  const 单元格 = '<td style="border:1px solid #E8EBF0;padding:6px 8px">&nbsp;</td>'
  const 行 = `<tr>${单元格.repeat(3)}</tr>`
  return `<table style="border-collapse:collapse;width:100%"><tbody>${行.repeat(3)}</tbody></table><p><br></p>`
}
const 封面模板 = (): string =>
  '<p style="text-align:center"><span style="font-size:32px;font-weight:600">文档标题</span></p>' +
  '<p style="text-align:center"><span style="font-size:14px;color:#5C6472">作者名称</span></p>' +
  '<p style="text-align:center"><span style="font-size:14px;color:#5C6472">2026 年 9 月</span></p>' +
  '<div class="wps-page-break"></div>'

const DocEditor = () => {
  const { message, modal } = AntdApp.useApp()
  const {
    documents,
    activeDocumentId,
    updateEditorHtml,
    更新文字页面设置,
    markDocumentSaved,
    文档路径,
    set文档路径,
    查找保存路径占用,
    更新文件指纹,
    createDoc,
  } = useAppStore()

  const [当前标签, set当前标签] = useState('start')
  const 右侧图标 = useRibbonActions()
  const [缩放, set缩放] = use文件缩放(activeDocumentId)
  const [页面视图, set视图] = useState<ViewState>(默认视图)
  const 视图 = { ...页面视图, 缩放 }
  const [查找打开, set查找打开] = useState(false)
  const 查找位置 = useRef({ 关键词: '', 区分大小写: false, html: '', 序号: -1 })
  const [导航打开, set导航打开] = useState(false)
  const [网格打开, set网格打开] = useState(false)
  const [文献面板打开, set文献面板打开] = useState(false)
  const [引文偏好, set引文偏好] = useState<引文偏好>({ 样式标识: 默认样式标识, 语言: 默认语言 })
  const [引文清单版本, set引文清单版本] = useState(0)
  const [比较面板打开, set比较面板打开] = useState(false)
  const [翻译面板打开, set翻译面板打开] = useState(false)
  const [邮件合并面板打开, set邮件合并面板打开] = useState(false)
  const [文献列表, set文献列表] = useState<Csl条目[]>([])
  const [内容版本, set内容版本] = useState(0)
  const [打印预览, set打印预览] = useState<{ 内容: string; 标题: string } | null>(null)
  const [页数, set页数] = useState(1)
  const 原生Pdf缓存 = useRef<{ key: string; data: string } | null>(null)
  const [修订面板, set修订面板] = useState(false), [修订作者, set修订作者] = useState('本机用户'), [修订视图, set修订视图] = useState<RevisionView>('markup'), [修订处理中, set修订处理中] = useState(false)

  useEffect(() => {
    const back = (event: Event) => {
      const close = 网格打开 ? () => set网格打开(false) : 查找打开 ? () => set查找打开(false) : 导航打开 ? () => set导航打开(false) : null
      if (close) { event.preventDefault(); close() }
    }
    window.addEventListener('seal-before-native-back', back)
    return () => window.removeEventListener('seal-before-native-back', back)
  }, [网格打开, 查找打开, 导航打开])

  // Ctrl+滚轮缩放页面内容，与状态栏的缩放按钮共用同一个视图状态
  use滚轮缩放(缩放, set缩放, 文字缩放范围)
  /** 右键菜单状态 */
  const [菜单可见, set菜单可见] = useState(false)
  const [菜单坐标, set菜单坐标] = useState({ x: 0, y: 0 })

  /** 关闭右键菜单 */
  const 关闭菜单 = (): void => {
    set菜单可见(false)
  }

  /** 构建文字编辑器的右键菜单项 */
  const 构建文字菜单 = (): 菜单节点[] => [
    { type: 'item', commandId: 'clipboard.paste', label: '粘贴', shortcut: 'Ctrl+V' },
    { type: 'item', commandId: 'clipboard.cut', label: '剪切', shortcut: 'Ctrl+X' },
    { type: 'item', commandId: 'clipboard.copy', label: '复制', shortcut: 'Ctrl+C' },
    { type: 'divider' },
    { type: 'group', 标题: '格式', 子项: [
      { type: 'item', commandId: 'clipboard.formatPainter', label: '格式刷' },
      { type: 'divider' },
      { type: 'item', commandId: 'font.bold', label: '加粗', shortcut: 'Ctrl+B' },
      { type: 'item', commandId: 'font.italic', label: '斜体', shortcut: 'Ctrl+I' },
      { type: 'item', commandId: 'font.underline', label: '下划线', shortcut: 'Ctrl+U' },
      { type: 'item', commandId: 'font.strike', label: '删除线' },
      { type: 'divider' },
      { type: 'item', commandId: 'para.bullet', label: '项目符号' },
      { type: 'item', commandId: 'para.number', label: '编号' },
      { type: 'item', commandId: 'para.indentDecrease', label: '减少缩进', shortcut: 'Shift+Tab' },
      { type: 'item', commandId: 'para.indentIncrease', label: '增加缩进', shortcut: 'Tab' },
    ]},
    { type: 'divider' },
    { type: 'group', 标题: '编辑', 子项: [
      { type: 'item', commandId: 'edit.find', label: '查找', shortcut: 'Ctrl+F' },
      { type: 'item', commandId: 'edit.selectAll', label: '全选', shortcut: 'Ctrl+A' },
      { type: 'divider' },
      { type: 'item', commandId: 'edit.undo', label: '撤销', shortcut: 'Ctrl+Z' },
      { type: 'item', commandId: 'edit.redo', label: '重做', shortcut: 'Ctrl+Y' },
    ]},
    { type: 'divider' },
    { type: 'item', commandId: 'comment.new', label: '插入批注' },
    { type: 'item', commandId: 'link.insert', label: '超链接', shortcut: 'Ctrl+K' },
    { type: 'divider' },
    { type: 'item', commandId: 'font.clear', label: '清除格式' },
    ...构建颜色菜单组(),
    { type: 'divider' },
    ...构建AI菜单组(),
  ]

  const 编辑区引用 = useRef<HTMLDivElement | null>(null)
  const 历史表 = useRef<Map<string, HistoryStack>>(new Map())
  const 内部写入内容 = useRef<Map<string, string>>(new Map())
  const 输入计时器 = useRef<number | null>(null)
  const 已提示导入警告 = useRef<Set<string>>(new Set())
  const 执行命令引用 = useRef<(命令标识: string, 参数?: string) => void>(() => {})
  /** 格式刷暂存；使用稳定对象以便命令读写同一份状态 */
  const 格式刷容器 = useRef<{ 值: 选区格式 | null }>({ 值: null })
  /** 下拉浮层打开前的选区快照，供格式化命令恢复选区后再执行 */
  const 选区快照 = useRef<Range | null>(null)
  const 待输入字号 = useRef<number | null>(null)
  const 格式编辑区 = useRef<HTMLElement | null>(null)
  const 格式操作中 = useRef(false)
  const 页面视图引用 = useRef(视图)
  const 页面设置引用 = useRef<文字页面设置 | undefined>(undefined)
  页面视图引用.current = 视图
  const [选区显示格式, set选区显示格式] = useState({ 字体: '宋体', 字号: '五号', 加粗: false, 斜体: false, 下划线: false, 删除线: false })
  /** 右键菜单打开时的选中文本，供颜色与 AI 菜单项使用（菜单点击会改变焦点） */
  const 右键选区文本 = useRef('')

  const 当前文档 = documents.find((项) => 项.id === activeDocumentId) ?? null
  const 文档标识 = 当前文档?.id ?? ''
  const 保护查看 = 处于受保护查看(当前文档?.来源路径, 文档路径[文档标识], 当前文档?.警告)
  const 阅读 = useMobileReading(文档标识, Boolean(当前文档?.来源路径))
  const [全屏阅读,set全屏阅读] = useState(false)
  const 全屏阅读状态=useRef(new Map<string,import('./WordReadingView').WordReadingState>())
  useEffect(()=>{set全屏阅读(false)},[文档标识,阅读.移动端])
  const 正在输入法 = useRef(false), 编辑基准 = useRef<CollaborativeWord | null>(null), 释放输入基准 = useRef<(() => void) | null>(null)
  const 远端应用 = (model: CollaborativeWord) => {
    if (正在输入法.current) return
    const html = joinWordModel(model)
    内部写入内容.current.set(文档标识, html)
    编辑基准.current = model
    if (编辑区引用.current && 编辑区引用.current.innerHTML !== html) 编辑区引用.current.innerHTML = html
    updateEditorHtml(文档标识, html)
    if (model.页面设置) {
      页面设置引用.current = model.页面设置
      页面视图引用.current = { ...页面视图引用.current, ...model.页面设置 }
      set视图(页面视图引用.current); 更新文字页面设置(文档标识, model.页面设置)
    }
  }
  const 协作 = useRealtimeDocument<CollaborativeWord>({ documentId: 当前文档?.id ?? null, type: 'word', model: splitWordModel(当前文档?.html ?? '', 当前文档?.页面设置), onRemote: 远端应用, readOnly: 视图.文档保护 || 阅读.阅读模式 || 保护查看, validate: validateWordModel })
  const 只读 = 视图.文档保护 || 阅读.阅读模式 || 协作.readOnly || 保护查看 || 修订视图 === 'original'
  const 只读引用 = useRef(只读)
  只读引用.current = 只读
  const 只读提示 = 保护查看 ? '当前为仅查看，请先另存副本再编辑' : 协作.readOnly ? '当前共享权限为只读' : 修订视图 === 'original' ? '原始正文视图为只读，请切回全部标记后编辑' : 阅读.阅读模式 ? '当前为阅读模式，请先切换到编辑' : '文档已保护，请先解除保护'
  页面设置引用.current = 当前文档?.页面设置
  const 当前文档标识引用 = useRef(文档标识)
  当前文档标识引用.current = 文档标识

  useEffect(() => {
    格式编辑区.current = null
    待输入字号.current = null
    选区快照.current = null
    set视图((当前) => ({ ...当前, ...提取页面设置(默认视图), 原始纸张: undefined, 原始页边距: undefined, 页眉Html: undefined, 页脚Html: undefined, ...(当前文档?.页面设置 ?? {}) }))
  }, [文档标识])

  // 助手等外部更新直接写入状态层；把新内容加入当前文档历史，保留撤销入口。
  useEffect(() => {
    if (!当前文档 || !文档标识) return
    const 已由编辑器写入 = 内部写入内容.current.get(文档标识)
    if (已由编辑器写入 === 当前文档.html) return
    const 历史 = 历史表.current.get(文档标识) ?? 新文字历史(() => 页面设置引用.current)
    if (!历史表.current.has(文档标识)) 历史表.current.set(文档标识, 历史)
    if (输入计时器.current !== null) {
      window.clearTimeout(输入计时器.current)
      输入计时器.current = null
    }
    if (已由编辑器写入 !== undefined && 历史.current()?.html !== 已由编辑器写入) {
      历史.record({ html: 已由编辑器写入, selection: null })
    }
    if (历史.current()?.html !== 当前文档.html) 历史.record({ html: 当前文档.html, selection: null })
    内部写入内容.current.set(文档标识, 当前文档.html)
  }, [当前文档?.html, 文档标识])

  useEffect(() => {
    const 现有标识 = new Set(documents.map((项) => 项.id))
    for (const 标识 of 已提示导入警告.current) {
      if (!现有标识.has(标识)) {
        已提示导入警告.current.delete(标识)
      }
    }
  }, [documents])

  const 展示导入警告 = (警告: string[]) => {
    modal.warning({
      ...文件警告弹窗,
      title: '文档内容可能未完整导入',
      content: React.createElement('div', null,
        React.createElement('p', null, '本文件的部分内容无法完整导入。为保护原文件，请通过另存为保存副本。'),
        React.createElement(警告列表, { 警告 })
      ),
      okText: '我知道了',
    })
  }

  useEffect(() => {
    // 打开时已在询问弹窗中列出内容风险的文件（仍在来源路径上）不再重复弹出导入警告；
    // 保真风险只在覆盖保存时提示。其余入口（如助手生成、协作恢复）仍提示内容风险。
    const 提示警告 = 内容风险警告(当前文档?.警告)
    if (提示警告.length && !保护查看 && !原生文档类型(当前文档?.来源路径 ?? '') && !已提示导入警告.current.has(当前文档!.id)) {
      已提示导入警告.current.add(当前文档!.id)
      展示导入警告(提示警告)
    }
  }, [当前文档?.id, 当前文档?.警告])

  // 打开时选择“另存副本并编辑”：文档就绪后直接进入现有另存为流程，原文件不改。
  useEffect(() => {
    if (!文档标识 || !保护查看 || !领取待另存副本(文档路径[文档标识])) return
    const 计时 = window.setTimeout(() => 执行命令引用.current('file.saveAs'), 0)
    return () => window.clearTimeout(计时)
  }, [文档标识, 保护查看])

  const 提示保存保真风险 = (警告: string[]) => {
    modal.info({
      ...文件警告弹窗,
      title: '已保存，部分效果将在 Word 或 WPS 中更新',
      content: React.createElement('div', null,
        React.createElement('p', null, '文件已覆盖保存，正文与原有结构均已保留。以下效果沿用原文件或按近似方式处理：'),
        React.createElement(警告列表, { 警告 })
      ),
      okText: '我知道了',
    })
  }

  const 当前保真风险 = 当前文档?.来源路径 && 当前文档.警告?.length
    ? { 来源路径: 当前文档.来源路径, 警告: 当前文档.警告 }
    : null

  /** 查询格式化指令的开关状态，jsdom 等环境不支持时返回 false */
  const 查询状态 = (指令: string): boolean => {
    try {
      return document.queryCommandState(指令)
    } catch {
      return false
    }
  }

  /** 查询格式化指令的取值，不支持时返回空字符串 */
  const 查询取值 = (指令: string): string => {
    try {
      return String(document.queryCommandValue(指令) ?? '')
    } catch {
      return ''
    }
  }

  const 取历史 = (): HistoryStack => {
    const 已有 = 历史表.current.get(文档标识)
    if (已有 !== undefined) {
      return 已有
    }
    const 新栈 = 新文字历史(() => 页面设置引用.current)
    历史表.current.set(文档标识, 新栈)
    return 新栈
  }

  const 刷新 = () => set内容版本((值) => 值 + 1)

  const 记录历史 = (): void => {
    if (输入计时器.current !== null) { window.clearTimeout(输入计时器.current); 输入计时器.current = null }
    const 元素 = 编辑区引用.current
    if (元素 === null) {
      return
    }
    取历史().record({ html: 元素.innerHTML, selection: null, 页面设置: 页面设置引用.current ?? null })
  }

  const 同步内容 = (): void => {
    const 元素 = 编辑区引用.current
    if (元素 !== null && 文档标识.length > 0) {
      const next = splitWordModel(元素.innerHTML, 页面设置引用.current), base = 编辑基准.current ?? splitWordModel(当前文档?.html ?? '', 当前文档?.页面设置)
      if (协作.active) {
        void 协作.publish(next, base).catch(error => { 协作.reportError(error); message.error(error.message || '协作修改尚未安全保存') })
        const merged = 协作.getSnapshot()
        if (merged && joinWordModel(merged) !== 元素.innerHTML) 元素.innerHTML = joinWordModel(merged)
        编辑基准.current = merged ?? next
      } else 编辑基准.current = next
      内部写入内容.current.set(文档标识, 元素.innerHTML); updateEditorHtml(文档标识, 元素.innerHTML)
    }
  }
  const 修订输入配置 = useRef({ enabled: false, author: '', sync: () => {}, composition: (_active: boolean) => {} })
  修订输入配置.current = { enabled: 视图.修订模式, author: 修订作者, sync: () => { 同步内容(); 刷新() }, composition: active => {
    正在输入法.current = active
    if (active) { const base = 编辑基准.current ?? splitWordModel(编辑区引用.current?.innerHTML ?? '', 页面设置引用.current); 编辑基准.current = base; 释放输入基准.current?.(); 释放输入基准.current = 协作.active ? 协作.retainBaseline(base) : null }
    else queueMicrotask(() => { 释放输入基准.current?.(); 释放输入基准.current = null })
  } }
  useEffect(() => {
    const root = 编辑区引用.current; if (!root) return
    编辑基准.current = splitWordModel(root.innerHTML, 页面设置引用.current)
    return installTrackedEditing(root, { enabled: () => 修订输入配置.current.enabled, readOnly: () => 只读引用.current, author: () => 修订输入配置.current.author, notice: text => message.warning(text), composition: active => 修订输入配置.current.composition(active), changed: () => { root.dispatchEvent(new Event('input', { bubbles: true })); 修订输入配置.current.sync() } })
  }, [文档标识])
  useEffect(() => { if (编辑区引用.current) 编辑区引用.current.dataset.sealRevisionView = 修订视图 }, [修订视图, 文档标识])

  useEffect(() => {
    查找位置.current = { 关键词: '', 区分大小写: false, html: '', 序号: -1 }
    清除搜索高亮()
    return 清除搜索高亮
  }, [查找打开, 文档标识, 当前文档?.html])

  const 执行查找 = (关键词: string, 区分大小写: boolean, 方向 = 1) => {
    const 根 = 编辑区引用.current
    if (!根) return { 总数: 0, 当前位置: 0 }
    const 命中 = 查找文字(根, 关键词, 区分大小写), 旧 = 查找位置.current
    const 连续 = 旧.关键词 === 关键词 && 旧.区分大小写 === 区分大小写 && 旧.html === 根.innerHTML
    const 序号 = 命中.length ? ((连续 ? 旧.序号 : 方向 === 1 ? -1 : 0) + 方向 + 命中.length) % 命中.length : -1
    查找位置.current = { 关键词, 区分大小写, html: 根.innerHTML, 序号 }
    高亮搜索(命中, 命中[序号])
    if (序号 >= 0) { 定位文字(根, 命中[序号]); 选区快照.current = 命中[序号].cloneRange() }
    return { 总数: 命中.length, 当前位置: 序号 + 1 }
  }

  const 取格式编辑区 = (): HTMLElement | null => {
    const 正文 = 编辑区引用.current
    if (!正文) return null
    const 纸张 = 正文.closest('.wps-editor-canvas__paper')
    const 范围 = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null
    const 区域 = [正文, ...(纸张?.querySelectorAll<HTMLElement>('.wps-editor-canvas__header,.wps-editor-canvas__footer') ?? [])]
    const 选中区域 = 范围 && 区域.find(x => x.contains(范围.startContainer) && x.contains(范围.endContainer))
    if (选中区域) 格式编辑区.current = 选中区域
    return 格式编辑区.current && 区域.includes(格式编辑区.current) ? 格式编辑区.current : 正文
  }

  const 同步格式区域 = (元素: HTMLElement): void => {
    if (元素 === 编辑区引用.current) { 同步内容(); return }
    const 字段 = 元素.classList.contains('wps-editor-canvas__header') ? '页眉Html' : '页脚Html'
    const 下一个 = { ...页面视图引用.current, [字段]: 元素.innerHTML || undefined }
    页面视图引用.current = 下一个
    页面设置引用.current = 提取页面设置(下一个)
    set视图(下一个)
    if (文档标识) 更新文字页面设置(文档标识, 提取页面设置(下一个))
  }

  useEffect(() => {
    let 格式帧 = 0
    let 上次格式 = ''
    const 更新格式 = () => {
      const 根 = 取格式编辑区()
      const 选择 = window.getSelection()
      if (!根 || !选择?.anchorNode || !根.contains(选择.anchorNode)) return
      const 磅值 = 待输入字号.current ?? 读取字号磅值(根)
      const 节点 = 选择.anchorNode instanceof HTMLElement ? 选择.anchorNode : 选择.anchorNode.parentElement
      // 光标处更改输入字体并不会改动相邻文字，待输入样式由浏览器维护。
      const 输入字体 = 选择.isCollapsed ? 查询取值('fontName') : ''
      const 字体 = (输入字体 || (节点 ? getComputedStyle(节点).fontFamily : '')).split(',')[0].replace(/["']/g, '').trim()
      const 新格式 = { 字体, 字号: 中文字号表.find(x => Math.abs(x.磅值 - 磅值) < 0.02)?.名称 ?? `${Math.round(磅值 * 100) / 100}`,
        加粗: 安全查询格式('bold'), 斜体: 安全查询格式('italic'), 下划线: 安全查询格式('underline'), 删除线: 安全查询格式('strikeThrough') }
      const 序列化 = JSON.stringify(新格式)
      if (序列化 === 上次格式) return
      上次格式 = 序列化
      set选区显示格式(新格式)
    }
    // ArkWeb 会在 contentEditable 的选中/布局变化中重复派发 selectionchange。
    // 若在事件里同步 setState，React 的嵌套更新会触发 #185；合并到下一帧。
    const 调度格式 = () => {
      if (格式帧) return
      格式帧 = requestAnimationFrame(() => { 格式帧 = 0; 更新格式() })
    }
    const 重置输入字号 = (事件: Event) => {
      if (!(事件.target instanceof Node) || !编辑区引用.current?.closest('.wps-editor-canvas__paper')?.contains(事件.target)) return
      if (事件 instanceof KeyboardEvent && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Escape'].includes(事件.key)) return
      待输入字号.current = null
    }
    更新格式()
    document.addEventListener('selectionchange', 调度格式)
    document.addEventListener('mousedown', 重置输入字号, true)
    document.addEventListener('keydown', 重置输入字号, true)
    return () => {
      document.removeEventListener('selectionchange', 调度格式)
      document.removeEventListener('mousedown', 重置输入字号, true)
      document.removeEventListener('keydown', 重置输入字号, true)
      if (格式帧) cancelAnimationFrame(格式帧)
    }
  }, [文档标识, 内容版本])

  const 执行格式化 = (指令: string, 值?: string): void => {
    if (只读引用.current && !['copy', 'selectAll'].includes(指令)) { message.info(只读提示); return }
    const 元素 = 取格式编辑区()
    if (元素 === null) {
      return
    }
    // 先尝试恢复下拉浮层打开前保存的选区；未恢复成功时再退回普通聚焦。
    // 缺少这一步时，浮层抢焦点已折叠选区，focus() 又把光标重置到起始位置，
    // 导致 foreColor 等命令只影响后续输入而非选中文字。
    if (!恢复选区(元素, 选区快照.current)) {
      元素.focus({ preventScroll: true })
    }
    if (['copy', 'cut', 'paste'].includes(指令)) {
      const docId = 文档标识, range = 保存选区(元素), before = 元素.innerHTML
      选区快照.current = null
      void (async () => {
        try {
          if (指令 !== 'paste') {
            if (!range || range.collapsed) return
            await copyEditorSelection(元素)
            if (指令 === 'copy') return
          }
          if (指令 === 'paste') {
            // 功能区或右键“粘贴”：截图类剪贴板只有图片，先按图片插入；读取不到图片时继续走文字粘贴。
            const 系统剪贴板 = await 读取系统剪贴板().catch(() => null)
            if (系统剪贴板?.图片.length) { await 图片文件引用.current(系统剪贴板.图片, range); return }
          }
          let html = 指令 === 'cut' ? '' : await readEditorClipboard()
          if (html === null) {
            html = await new Promise<string | null>(resolve => {
              let text = ''
              modal.confirm({ title: '粘贴内容', content: React.createElement(Input.TextArea, { autoFocus: true, rows: 5, placeholder: '长按输入框，使用系统粘贴', onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => { text = event.target.value } }), okText: '粘贴', cancelText: '取消', onOk: () => resolve(clipboardTextHtml(text)), onCancel: () => resolve(null) })
            })
          }
          if (html === null || 当前文档标识引用.current !== docId || !元素.isConnected) return
          if (元素.innerHTML !== before) throw new Error('文档内容已改变，请重新选择粘贴位置')
          if (!恢复选区(元素, range)) throw new Error('原选区已改变，请重新选择粘贴位置')
          选区快照.current = range
          插入内容(html)
        } catch (error) { message.error(error instanceof Error ? error.message : '剪贴板操作失败') }
      })()
      return
    }
    记录历史()
    if (视图.修订模式 && ['bold', 'italic', 'underline', 'strikeThrough', 'fontName', 'fontSizePt', 'foreColor', 'hiliteColor', 'backColor', 'subscript', 'superscript'].includes(指令)) {
      const tracked = prepareTrackedFormatting(元素, 修订作者)
      if (tracked.error) { message.warning(tracked.error); return }
    }
    格式操作中.current = true
    try { if (指令 === 'fontSizePt') {
      const 磅值 = Number(值)
      if (Number.isFinite(磅值) && 磅值 > 0) 待输入字号.current = 应用精确字号(元素, 磅值) ? null : 磅值
    } else {
      document.execCommand('styleWithCSS', false, 'true')
      if (!applyListStyle(元素, 指令, 值)) document.execCommand(指令, false, 值)
    } } finally { 格式操作中.current = false }
    // 快照已消费，避免后续命令误用过期选区
    选区快照.current = null
    同步格式区域(元素)
    记录历史()
  }

  const 插入内容 = (html: string): void => {
    if (只读引用.current) { message.info(只读提示); return }
    const 元素 = 取格式编辑区()
    if (元素 === null) {
      return
    }
    记录历史()
    if (!恢复选区(元素, 选区快照.current)) 元素.focus({ preventScroll: true })
    选区快照.current = null
    if (视图.修订模式) {
      const result = applyTrackedHtml(元素, html, nextRevision(元素, 修订作者))
      if (result.error) message.warning(result.error)
      if (result.changed) { 同步格式区域(元素); 记录历史() }
      return
    }
    const 实际内容 = html
    格式操作中.current = true
    try {
      if (!document.execCommand('insertHTML', false, 实际内容)) {
        const range = 保存选区(元素) ?? document.createRange()
        if (!元素.contains(range.startContainer)) { range.selectNodeContents(元素); range.collapse(false) }
        range.deleteContents()
        const fragment = range.createContextualFragment(实际内容), last = fragment.lastChild
        range.insertNode(fragment)
        if (last) range.setStartAfter(last)
        range.collapse(true)
        const selection = window.getSelection()
        selection?.removeAllRanges(); selection?.addRange(range)
      }
    } finally { 格式操作中.current = false }
    同步格式区域(元素)
    记录历史()
  }

  const 插入图片文件 = async (文件列表: File[], 插入位置: Range | null): Promise<void> => {
    if (只读引用.current) { message.info(只读提示); return }
    const 目标标识 = 当前文档标识引用.current
    const 原编辑区 = 编辑区引用.current
    const 原内容 = 原编辑区?.innerHTML
    try {
      if (!原编辑区 || !文件列表.length) return
      const 样式 = window.getComputedStyle(原编辑区)
      const 栏数 = Math.max(1, parseInt(样式.columnCount) || 1)
      const 间距 = 栏数 > 1 ? parseFloat(样式.columnGap) || 0 : 0
      const 可用宽 = (原编辑区.clientWidth - 间距 * (栏数 - 1)) / 栏数
      if (!可用宽) throw new Error('未能获取正文可用宽度，请返回文档后重新插入。')
      const 图片列表 = await Promise.all(文件列表.map(文件 => 读取插入图片(文件, 可用宽)))
      if (当前文档标识引用.current !== 目标标识 || 编辑区引用.current !== 原编辑区 || !原编辑区.isConnected) throw new Error('当前文档已经切换，请在目标文档中重新插入图片')
      if (只读引用.current || 原编辑区.contentEditable === 'false') throw new Error('当前文档处于只读状态，无法插入图片')
      if (原编辑区.innerHTML !== 原内容) throw new Error('读取图片期间文档已改变，请重新选择插入位置')
      const 范围 = 插入位置 ?? document.createRange()
      if (!插入位置) { 范围.selectNodeContents(原编辑区); 范围.collapse(false) }
      if (!恢复选区(原编辑区, 范围)) throw new Error('原插入位置已改变，请重新选择插入位置')
      选区快照.current = 范围
      图片插入引用.current(图片列表.join(''))
    } catch (错误) {
      modal.error({ title: '图片插入失败', content: 错误 instanceof Error ? 错误.message : '图片读取失败', okText: '确定' })
    }
  }
  const 图片插入引用 = useRef(插入内容)
  图片插入引用.current = 插入内容
  const 图片文件引用 = useRef(插入图片文件)
  图片文件引用.current = 插入图片文件
  useEffect(() => {
    const root = 编辑区引用.current
    if (!root) return
    return installImageTransfer(root, (files, range) => { void 图片文件引用.current(files, range) })
  }, [文档标识])
  // Ctrl+V 产生的原生粘贴：图片已在捕获阶段由图片传输处理，修订模式由修订编辑处理，
  // 这里接管普通文字粘贴，沿用编辑器的纯文本转义与本会话复制格式，避免外部样式混入。
  useEffect(() => {
    const root = 编辑区引用.current
    if (!root) return
    const 粘贴 = (事件: ClipboardEvent) => {
      if (事件.defaultPrevented || 修订输入配置.current.enabled || !事件.clipboardData) return
      事件.preventDefault()
      if (只读引用.current) { message.info(只读提示); return }
      const html = 粘贴数据HTML(事件.clipboardData)
      if (html === null) { message.info('剪贴板中没有可粘贴的文字或图片'); return }
      图片插入引用.current(html)
    }
    root.addEventListener('paste', 粘贴)
    return () => root.removeEventListener('paste', 粘贴)
  }, [文档标识])

  const 选择图片 = (): void => {
    const 原编辑区 = 编辑区引用.current
    const 目标标识 = 当前文档标识引用.current
    const 插入位置 = 原编辑区 ? 保存选区(原编辑区) : null
    const 输入 = document.createElement('input')
    输入.type = 'file'
    输入.accept = 'image/png,image/jpeg,image/gif,image/bmp,.png,.jpg,.jpeg,.gif,.bmp'
    输入.multiple = true
    输入.onchange = () => {
      if (当前文档标识引用.current !== 目标标识 || 编辑区引用.current !== 原编辑区) return
      void 图片文件引用.current(Array.from(输入.files ?? []), 插入位置)
    }
    输入.click()
  }

  const 仅供网页或Pdf = (名称: string, 继续插入: () => void): void => {
    modal.confirm({
      title: `${名称}无法保存为 DOCX`,
      content: `当前版本可在编辑区预览${名称}并导出网页或 PDF，但无法把它写入 DOCX。插入后，保存 DOCX 会被阻止以避免内容丢失。`,
      okText: '仍要插入',
      cancelText: '取消',
      onOk: 继续插入,
    })
  }

  const 提示不可用插入项 = (名称: string): void => {
    modal.warning({
      title: `${名称}暂不可用`,
      content: `当前版本尚无法创建并完整保存${名称}。文档内容未修改。`,
      okText: '确定',
    })
  }

  const 插入资源 = (类型: InsertableKind): void => {
    switch (类型) {
      case '页眉':
      case '页脚': {
        const 键 = 类型 === '页眉' ? '页眉Html' : '页脚Html'
        const 当前 = 视图[键] ?? ''
        const 解析容器 = document.createElement('div')
        解析容器.innerHTML = 当前
        let 输入 = 解析容器.textContent ?? ''
        modal.confirm({
          title: `编辑${类型}`,
          content: React.createElement('textarea', {
            defaultValue: 输入,
            rows: 4,
            style: { width: '100%' },
            onChange: (事件: React.ChangeEvent<HTMLTextAreaElement>) => { 输入 = 事件.target.value },
          }),
          okText: '应用', cancelText: '取消',
          onOk: () => {
            const 安全 = 输入.replace(/[&<>"']/g, (字符) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[字符] ?? 字符)
            const 下一个 = { ...视图, [键]: 安全 ? `<p>${安全}</p>` : undefined }
            set视图(下一个)
            if (文档标识) 更新文字页面设置(文档标识, 提取页面设置(下一个))
          },
        })
        break
      }
      case '封面':
        插入内容(封面模板())
        break
      case '空白页':
        插入内容('<div class="wps-page-break"></div><p><br></p>')
        break
      case '分页符':
        插入内容('<div class="wps-page-break"></div>')
        break
      case '表格':
        插入内容(表格模板())
        break
      case '图片':
        选择图片()
        break
      case '形状':
        // 用段落边框表达，DOCX 可完整写回；不再阻断保存。
        插入内容('<div style="border:1.6px solid #2B6CF6;border-radius:6px;padding:10px 12px;min-height:44px"><p><br></p></div><p><br></p>')
        break
      case '文本框':
        插入内容('<div style="border:1px solid #E8EBF0;padding:8px 10px;border-radius:6px"><p>文本框内容</p></div><p><br></p>')
        break
      case '艺术字':
        插入内容('<p style="font-size:28px;font-weight:700;color:#2B6CF6">艺术字</p>')
        break
      case '日期时间': {
        const 当前时间 = new Date()
        const 文本 = `${当前时间.getFullYear()} 年 ${当前时间.getMonth() + 1} 月 ${当前时间.getDate()} 日`
        插入内容(文本)
        break
      }
      case '符号':
        插入内容('※')
        break
      case '超链接': {
        const root = 编辑区引用.current
        if (!root) break
        // 选区必须在弹窗之前取快照，否则焦点被输入框抢走后无法定位
        const range = 选区快照.current ?? 保存选区(root)
        const 选中文字 = range && !range.collapsed ? range.toString() : ''
        let 地址 = '', 文字 = 选中文字
        modal.confirm({
          title: '插入超链接',
          content: React.createElement('div', { className: 'local-form' },
            React.createElement(Input, {
              'aria-label': '链接地址', placeholder: 'https://example.com 或 #书签名', autoFocus: true,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => { 地址 = event.target.value },
            }),
            React.createElement(Input, {
              'aria-label': '显示文字', placeholder: '显示文字（留空则用地址）', defaultValue: 选中文字,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => { 文字 = event.target.value },
            })),
          okText: '插入', cancelText: '取消',
          onOk: () => {
            const 目标 = 地址.trim()
            if (!目标) { message.warning('请输入链接地址'); return Promise.reject(new Error('缺少地址')) }
            // 只放行 http(s)、mailto、tel 与文档内锚点，其余（javascript: 等）直接拒绝
            if (!/^(https?:\/\/|mailto:|tel:|#)/i.test(目标)) { message.error('链接需以 http(s)://、mailto:、tel: 或 # 开头'); return Promise.reject(new Error('协议不支持')) }
            if (!root.isConnected) { message.error('文档已关闭，请重新打开后再插入'); return Promise.reject(new Error('已关闭')) }
            记录历史()
            try { insertHyperlink(root, 目标, 文字, range) }
            catch (error) { message.error(error instanceof Error ? error.message : '超链接插入失败'); return Promise.reject(error) }
            选区快照.current = null
            同步内容(); 记录历史()
          },
        })
        break
      }
      case '书签': {
        const root = 编辑区引用.current
        if (!root) break
        const range = 选区快照.current ?? 保存选区(root)
        let 名称 = ''
        modal.confirm({
          title: '插入书签',
          content: React.createElement(Input, {
            'aria-label': '书签名称', placeholder: '书签名称，如 第一章', autoFocus: true,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => { 名称 = event.target.value },
          }),
          okText: '插入', cancelText: '取消',
          onOk: () => {
            if (!名称.trim()) { message.warning('请输入书签名称'); return Promise.reject(new Error('缺少名称')) }
            if (!root.isConnected) { message.error('文档已关闭，请重新打开后再插入'); return Promise.reject(new Error('已关闭')) }
            记录历史()
            try { insertBookmark(root, 名称, range) }
            catch (error) { message.error(error instanceof Error ? error.message : '书签插入失败'); return Promise.reject(error) }
            选区快照.current = null
            同步内容(); 记录历史()
          },
        })
        break
      }
      case '页码': {
        const root = 编辑区引用.current
        if (!root) break
        const range = 选区快照.current ?? 保存选区(root)
        记录历史()
        try { insertField(root, 'PAGE', '1', range) }
        catch (error) { message.error(error instanceof Error ? error.message : '页码插入失败'); break }
        选区快照.current = null
        同步内容(); 记录历史()
        break
      }
      case '脚注':
      case '尾注': {
        const root = 编辑区引用.current, docId = 文档标识
        if (!root) break
        // 弹窗打开会把焦点移到输入框并折叠编辑区选区，所以必须在弹窗之前
        // 就把光标位置存成快照；同时改为记录段落锚点，即使 DOM 有轻微
        // 变动（如撤销历史重绘）也能定位回原段落。
        const range = 选区快照.current ?? 保存选区(root)
        const 锚点 = 注释锚点(root, range)
        const before = root.innerHTML
        let text = ''
        modal.confirm({
          title: `插入${类型}`,
          content: React.createElement(Input.TextArea, {
            autoFocus: true, rows: 4, placeholder: `${类型}内容`,
            onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => { text = event.target.value },
          }),
          okText: '插入', cancelText: '取消',
          onOk: () => {
            if (!text.trim()) { message.warning('请输入注释内容'); return Promise.reject(new Error('请输入注释内容')) }
            if (当前文档标识引用.current !== docId || !root.isConnected) { message.error('文档已切换，请重新插入注释'); return }
            // 内容被外部改动时用锚点重新定位，而不是直接失败
            const 位置 = root.innerHTML === before ? range : 注释锚点范围(root, 锚点)
            记录历史()
            try { insertDocumentNote(root, 类型 === '脚注' ? 'footnote' : 'endnote', text, 位置) }
            catch (error) { message.error(error instanceof Error ? error.message : '注释插入失败'); return Promise.reject(error) }
            选区快照.current = null
            同步内容(); 记录历史()
          },
        })
        break
      }
      default:
        提示不可用插入项(类型)
        break
    }
  }

  const 设置段落样式 = (样式: {
    lineHeight?: string
    textAlign?: string
    backgroundColor?: string
  }): void => {
    const 元素 = 取格式编辑区()
    if (元素 === null) {
      return
    }
    // 行距与底纹同样经下拉触发，需先恢复选区再定位目标段落
    恢复选区(元素, 选区快照.current)
    选区快照.current = null

    const 目标 = 选区覆盖的段落(元素)
    if (目标.length === 0) {
      message.info('请先将光标置于段落中')
      return
    }
    记录历史()
    目标.forEach((块) => {
      if (样式.lineHeight !== undefined) delete 块.dataset.sealLineRule
      Object.assign(块.style, 样式)
    })
    同步格式区域(元素)
    记录历史()
  }

  const 应用样式 = (样式名: string): void => {
    if (样式名 === '正文') {
      执行格式化('formatBlock', 'p')
      return
    }
    const 级别 = 样式名.replace('标题 ', '')
    执行格式化('formatBlock', `h${级别}`)
  }

  const 导出 = (格式: 'html' | 'text'): void => {
    const 元素 = 编辑区引用.current
    if (元素 === null) {
      return
    }
    const 文档名 = 当前文档?.name ?? '未命名文档.docx'
    const 标题 = 文档名.replace(/\.[^.]+$/, '')
    if (格式 === 'html') {
      下载文本(导出为Html(标题, 元素.innerHTML), 生成文件名(文档名, 'html'), 'text/html')
    } else {
      下载文本(导出为文本(元素.innerHTML), 生成文件名(文档名, 'txt'), 'text/plain')
    }
    message.success('已导出文件')
  }

  const 检查拼写 = (): void => {
    const 元素 = 编辑区引用.current
    if (元素 === null) {
      return
    }
    const 问题列表 = 检查文本(元素.textContent ?? '')
    if (问题列表.length === 0) {
      message.success('未发现明显的拼写问题')
      return
    }
    message.warning(
      `发现 ${问题列表.length} 处可疑内容，首处为「${问题列表[0].片段}」：${问题列表[0].建议}`
    )
  }

  const 切换全选 = (): void => {
    const 元素 = 编辑区引用.current
    if (元素 === null) {
      return
    }
    const 范围 = document.createRange()
    范围.selectNodeContents(元素)
    const 选区 = window.getSelection()
    选区?.removeAllRanges()
    选区?.addRange(范围)
  }

  /** 在选区所在段落上切换类名；无明确选区时作用于全部段落 */
  const 切换段落类名 = (类名: string): void => {
    const 元素 = 编辑区引用.current
    if (元素 === null) {
      return
    }
    const 选区 = window.getSelection()
    let 块: HTMLElement | null = null
    if (选区 !== null && 选区.anchorNode !== null) {
      let 节点: Node | null = 选区.anchorNode
      while (节点 !== null && 节点 !== 元素) {
        if (节点 instanceof HTMLElement && /^(P|H[1-6]|DIV|LI)$/.test(节点.tagName)) {
          块 = 节点
          break
        }
        节点 = 节点.parentNode
      }
    }
    记录历史()
    if (块 === null) {
      元素.querySelectorAll('p, h1, h2, h3, h4, h5, h6').forEach((项) => 项.classList.toggle(类名))
    } else {
      块.classList.toggle(类名)
    }
    同步内容()
  }

  const 读取选区格式 = (): 选区格式 => ({
    加粗: 查询状态('bold'),
    斜体: 查询状态('italic'),
    下划线: 查询状态('underline'),
    字体: 查询取值('fontName'),
    字号: String(读取字号磅值(取格式编辑区()!)),
    颜色: 查询取值('foreColor'),
  })

  const 应用选区格式 = (格式: 选区格式): void => {
    const 元素 = 取格式编辑区()
    if (元素 === null) {
      return
    }
    // 与 执行格式化 同理：优先恢复选区，否则格式刷会作用到光标而非选中文字
    if (!恢复选区(元素, 选区快照.current)) {
      元素.focus({ preventScroll: true })
    }
    选区快照.current = null
    格式操作中.current = true
    try {
    document.execCommand('styleWithCSS', false, 'true')
    if (格式.加粗 !== 查询状态('bold')) {
      document.execCommand('bold')
    }
    if (格式.斜体 !== 查询状态('italic')) {
      document.execCommand('italic')
    }
    if (格式.下划线 !== 查询状态('underline')) {
      document.execCommand('underline')
    }
    if (格式.字体.length > 0) {
      document.execCommand('fontName', false, 格式.字体)
    }
    if (格式.字号.length > 0) {
      const 磅值 = Number(格式.字号)
      待输入字号.current = 应用精确字号(元素, 磅值) ? null : 磅值
    }
    if (格式.颜色.length > 0) {
      document.execCommand('foreColor', false, 格式.颜色)
    }
    } finally { 格式操作中.current = false }
    同步格式区域(元素)
    记录历史()
  }

  /**
   * 引文域操作。
   * 根元素每帧可能重建，所以每次调用都重新取当前编辑区，不缓存 DOM。
   * 所有失败都换成中文提示，不把 citeproc 的英文异常抛给用户。
   */
  const 引文操作 = {
    取上下文: (): Parameters<typeof 插入引文>[0] => {
      const 根 = 编辑区引用.current
      if (根 === null) throw new Error('编辑区尚未就绪，请稍后重试')
      return {
        根,
        条目: Object.fromEntries(文献列表.map((项) => [项.id, 项])),
        偏好: 引文偏好,
        插入内容: (html: string) => 插入内容(html),
        notify: (文本: string) => message.info(文本),
      }
    },
    插入: (ids: string[]) => {
      try {
        插入引文(引文操作.取上下文(), ids)
        记录历史()
        set引文清单版本((值) => 值 + 1)
      } catch (错误) {
        modal.error({ title: '插入引文失败', content: 错误 instanceof Error ? 错误.message : '请稍后重试' })
      }
    },
    书目: () => {
      try {
        插入书目(引文操作.取上下文())
        记录历史()
        set引文清单版本((值) => 值 + 1)
      } catch (错误) {
        modal.error({ title: '生成参考文献表失败', content: 错误 instanceof Error ? 错误.message : '请稍后重试' })
      }
    },
    刷新: () => {
      try {
        刷新域(引文操作.取上下文())
        记录历史()
        set引文清单版本((值) => 值 + 1)
      } catch (错误) {
        modal.error({ title: '刷新引文失败', content: 错误 instanceof Error ? 错误.message : '请稍后重试' })
      }
    },
    取消链接: () => {
      try {
        执行取消链接(引文操作.取上下文())
        记录历史()
        set引文清单版本((值) => 值 + 1)
      } catch (错误) {
        modal.error({ title: '取消链接失败', content: 错误 instanceof Error ? 错误.message : '请稍后重试' })
      }
    },
  }

  /** 当前文档全部引文，供侧栏「引文」页签与计数展示 */
  const 引文列表 = useMemo(() => {
    const 根 = 编辑区引用.current
    if (根 === null) return []
    return 读取引文簇(根).簇.map((簇) => ({
      标识: 簇.citationID,
      文字: 簇.citationItems
        .map((项) => 文献列表.find((文献项) => 文献项.id === 项.id)?.title ?? 项.id)
        .join('、'),
      条目: 簇.citationItems.map((项) => 项.id),
    }))
    // 内容版本与清单版本变化时都要重算，否则插入后侧栏不更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [内容版本, 引文清单版本, 文献列表, 文档标识])

  const 上下文: CommandContext = {
    root: 编辑区引用.current ?? document.createElement('div'),
    history: 取历史(),
    refresh: 刷新,
    notify: (文本: string) => {
      if (文本 === '文件已保存' || 文本 === '文件已另存为') message.info({ content: 文本, key: `document-save-${文档标识}` })
      else message.info(文本)
    },
    view: 视图,
    setView: (部分) => {
      if (部分.缩放 !== undefined) set缩放(部分.缩放)
      const 下一个 = { ...视图, ...部分 }
      if (部分.纸张 !== undefined) 下一个.原始纸张 = undefined
      if (部分.页边距 !== undefined) 下一个.原始页边距 = undefined
      页面视图引用.current = 下一个
      if (布局字段.some((字段) => Object.prototype.hasOwnProperty.call(部分, 字段))) 页面设置引用.current = 提取页面设置(下一个)
      set视图(下一个)
      if (文档标识 && 布局字段.some((字段) => Object.prototype.hasOwnProperty.call(部分, 字段))) {
        更新文字页面设置(文档标识, 提取页面设置(下一个))
      }
      set内容版本((值) => 值 + 1)
    },
    执行格式化,
    查询格式: (指令: string) => {
      if (指令 === 'fontSizePt') return String(待输入字号.current ?? 读取字号磅值(取格式编辑区()!))
      try {
        return String(document.queryCommandValue(指令) ?? '')
      } catch {
        return ''
      }
    },
    应用内容: (html: string, _选区) => {
      const 元素 = 编辑区引用.current
      if (元素 === null) {
        return
      }
      元素.innerHTML = html
      const 页面快照 = 取历史().current()?.页面设置 as 文字页面设置 | null | undefined
      if (页面快照 !== undefined) {
        const 下一个 = { ...页面视图引用.current, ...提取页面设置(默认视图), ...(页面快照 ?? {}) }
        页面视图引用.current = 下一个
        页面设置引用.current = 页面快照 ?? undefined
        set视图(下一个)
        if (文档标识) 更新文字页面设置(文档标识, 页面快照 ?? undefined)
      }
      同步内容()
    },
    插入内容,
    读取内容: () => 编辑区引用.current?.innerHTML ?? '',
    准备保存内容: (原生) => {
      const 根 = 编辑区引用.current
      if (!根 || 当前文档标识引用.current !== 文档标识) throw new Error('当前文档已切换，请在目标文档中重新保存')
      // Native HTML stores the actual layout, including relative image sizes;
      // it does not need to reduce those objects to the DOCX subset.
      if (!原生) 准备图片保存内容(根)
      同步内容()
      return 根.innerHTML
    },
    生成原生Pdf: () => 生成原生Pdf(),
    下载: (内容: string, 文件名: string, 类型: string) => 下载文本(内容, 文件名, 类型),
    打开查找: () => set查找打开(true),
      打开修订历史: () => set修订面板(value => !value),
    导出,
    检查拼写,
    切换全选,
    插入资源,
    确认仅供网页或Pdf: 仅供网页或Pdf,
    设置段落样式,
    应用样式,
    切换段落类名,
    读取选区格式,
    应用选区格式,
    格式刷暂存: 格式刷容器.current,
    当前文档名: 当前文档?.name ?? '未命名文档',
    当前文档路径: 文档路径[文档标识] ?? null,
    当前文件指纹: 当前文档?.文件指纹,
    打开新文档: (类型, 内容, 路径, 警告, 页面设置, 文件指纹) => createDoc(类型, 内容, { 路径, 警告, 页面设置, 文件指纹 }),
    显示文件错误: (标题, 内容) => modal.error({ title: 标题, content: 内容 }),
    检查保存路径: (路径) => {
      const 占用 = 查找保存路径占用(文档标识, 路径)
      if (!占用) return true
      modal.warning({
        title: '目标文件已在其他标签打开',
        content: `「${占用.name}」正在使用该路径。请先关闭对应标签，或选择其他保存位置。`,
        okText: '确定',
      })
      return false
    },
    保真风险: 当前保真风险,
    提示保真风险: (警告: string[]) => {
      modal.warning({
        ...文件警告弹窗,
        title: '已阻止覆盖来源文件',
        content: React.createElement('div', null,
          React.createElement('p', null, '此文件含本机暂不支持的内容，直接保存会丢失以下内容。请通过另存为保存到不同路径。'),
          React.createElement(警告列表, { 警告 })
        ),
        okText: '我知道了',
      })
    },
    确认保真另存: (警告: string[]) => new Promise<boolean>((完成) => {
      modal.confirm({
        ...文件警告弹窗,
        title: '确认保存副本',
        content: React.createElement('div', null,
          React.createElement('p', null, '部分内容未完整导入，保存的副本可能缺少以下内容：'),
          React.createElement(警告列表, { 警告 })
        ),
        okText: '保存副本',
        cancelText: '取消',
        onOk: () => 完成(true),
        onCancel: () => 完成(false),
      })
    }),
    设置文档路径: (路径: string, 已保存内容?: string, 文件指纹?: string, 页面设置快照?: 文字页面设置) => {
      markDocumentSaved(文档标识, 已保存内容 ?? 编辑区引用.current?.innerHTML ?? '', undefined, { 页面设置: 页面设置快照 })
      if (文件指纹) 更新文件指纹(文档标识, 文件指纹)
      set文档路径(文档标识, 路径)
      // 覆盖保存含保真风险的来源文件后提示一次（同一文档本次会话只提示一次）。
      const 保真提示 = 应提示保存保真风险(文档标识, 当前文档?.来源路径, 路径, 当前文档?.警告)
      if (保真提示) 提示保存保真风险(保真提示)
      // 保存成功后计入最近文档，按扩展名归类。
      记录最近文档(路径, 基准文件名(路径), 扩展转类型(路径))
    },
    打开表格网格: () => set网格打开(true),
    打开文献管理: () => set文献面板打开(true),
    插入引文: (ids: string[]) => 引文操作.插入(ids),
    插入书目: () => 引文操作.书目(),
    刷新引文域: () => 引文操作.刷新(),
    取消引文链接: () => 引文操作.取消链接(),
    打开比较面板: () => set比较面板打开(true),
    打开翻译面板: () => set翻译面板打开(true),
    打开邮件合并面板: () => set邮件合并面板打开(true),
    切换导航窗格: () => set导航打开((当前) => !当前),
    文献列表,
  }

  const 处理修订 = async (action: 'accept' | 'reject', id?: string, part?: string) => {
    if (只读引用.current || 修订处理中) return
    const root = 编辑区引用.current; if (!root) return
    const entries = 提取修订(root.innerHTML), selected = entries.filter(entry => (!id || entry.标识 === id) && (!part || entry.部件 === part)), groups = new Set(selected.filter(entry => entry.组).map(entry => `${entry.部件}:${entry.组}`))
    const targets = entries.filter(entry => selected.includes(entry) || entry.组 && groups.has(`${entry.部件}:${entry.组}`))
    if (!targets.length) { message.info('没有需要处理的修订'); return }
    const before = root.innerHTML, docId = 文档标识; 记录历史(); set修订处理中(true)
    try {
      let html: string, page = 页面设置引用.current
      if (root.querySelector('[data-seal-docx-package],[data-seal-format-change],[data-seal-paragraph-revision],[data-seal-revision-type]')) {
        const model = htmlToDocxModel(before, page)
        model.修订动作 = targets.map(entry => ({ 标识: entry.标识, 操作: action, 部件: entry.部件 }))
        const written = await 桥接.office.writeDocx(model)
        if (!written.成功 || !written.数据) throw new Error(written.错误 || '修订处理失败，原文保留')
        const read = await 桥接.office.readDocx(written.数据)
        if (!read.成功 || typeof read.html !== 'string') throw new Error(read.错误 || '审阅后文档无法重开，原文保留')
        html = read.html; page = read.页面设置 ?? page
      } else html = (action === 'accept' ? 接受修订 : 拒绝修订)(before, id).文本
      if (当前文档标识引用.current !== docId || root.innerHTML !== before) throw new Error('处理期间正文已变化，请重新审阅；原文保留')
      root.innerHTML = html
      if (page) { 页面设置引用.current = page; 更新文字页面设置(docId, page); set视图(value => ({ ...value, ...page })) }
      同步内容(); 记录历史(); 刷新()
    } catch (error) { message.error(error instanceof Error ? error.message : '修订处理失败，原文保留') }
    finally { set修订处理中(false) }
  }
  const 生成原生Pdf = async (磅?: number) => {
    const root = 编辑区引用.current; if (!root) throw new Error('正文尚未就绪')
    const docId = 文档标识
      同步内容()
      if (协作.active && 协作.connected) await 协作.flush()
      else if (协作.active) message.info('当前离线；预览使用本机草稿，协作修改仍待同步')
      const 原文 = 准备图片保存内容(root)
      const html = 磅 ? 设置打印字号(原文, 磅) : 原文
      const model = htmlToDocxModel(html, 页面设置引用.current), route = wordPdfRoute(html, model), key = JSON.stringify({ model, html, route })
      if (原生Pdf缓存.current?.key === key) return 原生Pdf缓存.current.data
      const result = route === 'native'
        ? await 桥接.office.writeCompatible('word', 'pdf', model)
        : await 桥接.printPreview(wordPdfHtml(html, model, 当前文档?.name ?? '未命名文档'), 'html')
      if (!result.成功 || !result.数据) throw new Error(result.错误 || '完整文档 PDF 预览生成失败')
      if (当前文档标识引用.current !== docId) throw new Error('文档已切换，请重新生成预览')
      原生Pdf缓存.current = { key, data: result.数据 }
      return result.数据 as string
  }
  const 原生打印 = async () => {
    const close = message.loading('正在按完整文档生成 PDF 预览…', 0)
    try {
      const data = await 生成原生Pdf()
      set打印预览({ 内容: data, 标题: 当前文档?.name ?? '未命名文档' })
    } catch (error) { message.error(error instanceof Error ? error.message : '打印预览生成失败') }
    finally { close() }
  }
  const 执行命令 = (命令标识: string, 参数?: string): void => {
    执行命令实现(命令标识, 参数)
  }
  执行命令引用.current = 执行命令
  function 执行命令实现(命令标识: string, 参数?: string): void {
    if (只读引用.current && 修改正文命令(命令标识)) { message.info(只读提示); return }
    if (输入计时器.current !== null) 记录历史()
    if (协作.active && ['edit.undo', 'edit.redo'].includes(命令标识)) { if (!(命令标识 === 'edit.undo' ? 协作.undo() : 协作.redo())) message.info('没有可撤销的本机协作操作'); return }
    if (命令标识 === 'track.history') { set修订面板(value => !value); return }
    if (命令标识 === 'track.accept' || 命令标识 === 'track.reject') { void 处理修订(命令标识 === 'track.accept' ? 'accept' : 'reject'); return }
    if (命令标识 === 'file.print') {
      const 正文 = 编辑区引用.current?.innerHTML
      if (!正文) { message.warning('文档为空，无法打印'); return }
      void 原生打印()
      return
    }
    const 命令 = 命令表[命令标识]
    if (命令 === undefined) {
      modal.error({ title: '操作失败', content: '该功能未正确加载，请重新打开文档后重试。', okText: '确定' })
      return
    }
    if (!['edit.undo', 'edit.redo'].includes(命令标识)) 记录历史()
    if (命令标识 === 'file.save' || 命令标识 === 'file.saveAs') {
      同步内容()
      if (协作.active) {
        void (async () => { if (协作.connected) await 协作.flush(); else message.info('已保留本机修改；离线保存副本不会表示云端已同步'); 命令.run(上下文, 参数) })().catch(error => message.error(error.message))
        return
      }
    }
    命令.run(上下文, 参数)
    if (!['edit.undo', 'edit.redo'].includes(命令标识)) { 记录历史(); 同步内容() }
  }

  // 自定义键位与默认键位都走同一命令链路，继续遵守文档保护与撤销历史。
  useShortcuts('word', (标识, 参数) => {
    if (标识 === 'file.new') { createDoc('word'); return }
    if (标识 === 'view.reading') {
      if (!阅读.移动端) return false
      切换阅读模式(!阅读.阅读模式)
      return
    }
    if (标识 === 'edit.findNext' || 标识 === 'edit.findPrevious') {
      set查找打开(true)
      const 查询 = 查找位置.current
      if (查询.关键词) 执行查找(查询.关键词, 查询.区分大小写, 标识 === 'edit.findPrevious' ? -1 : 1)
      return
    }
    if (标识 === 'view.documentStart' || 标识 === 'view.documentEnd') {
      const 元素 = 编辑区引用.current
      if (!元素) return false
      const candidates = Array.from(元素.querySelectorAll<HTMLElement>('p,h1,h2,h3,h4,h5,h6,li,td,th')).filter(node => !node.closest('[hidden],[aria-hidden="true"],[data-seal-docx-package]'))
      const 目标 = 标识 === 'view.documentStart' ? candidates[0] : candidates[candidates.length - 1]
      const 范围 = document.createRange()
      范围.selectNodeContents(目标 ?? 元素)
      范围.collapse(标识 === 'view.documentStart')
      const 选区 = window.getSelection()
      选区?.removeAllRanges()
      选区?.addRange(范围)
      ;(目标 ?? 元素).scrollIntoView({ block: 标识 === 'view.documentStart' ? 'start' : 'end' })
      return
    }
    执行命令(标识, 参数)
  })

  const 文本内容 = (() => {
    void 内容版本
    return 编辑区引用.current?.textContent ?? ''
  })()
  const 统计 = countWords(文本内容)

  // 选区浮窗：选中正文后浮出格式与 AI 快捷动作，不抢焦点、滚动即收起
  const 取选区文本 = (): string => {
    const 选择 = window.getSelection()
    const 元素 = 编辑区引用.current
    if (!选择 || !元素 || 选择.rangeCount === 0) return ''
    if (选择.anchorNode && !元素.contains(选择.anchorNode)) return ''
    return 选择.toString()
  }
  const 处理菜单命令 = (命令标识: string): boolean => {
    // 右键菜单点击会改变焦点，颜色与 AI 动作都要用“打开菜单那一刻”的选区
    const 快照文本 = 右键选区文本.current
    if (处理颜色菜单命令(命令标识, 执行格式化)) return true
    return 处理AI菜单命令(命令标识, () => 快照文本 || 取选区文本())
  }

  const 选区浮窗 = use选区浮窗({
    容器: 编辑区引用,    取按钮: () => 构建文字浮窗按钮({
      执行命令,
      执行格式化,
      取选区文本,
      // 个别运行环境不提供格式查询接口，取不到时按未生效处理，避免浮窗因异常不显示
      读取格式: () => ({
        加粗: 安全查询格式('bold'),
        斜体: 安全查询格式('italic'),
        下划线: 安全查询格式('underline'),
        删除线: 安全查询格式('strikeThrough'),
      }),
    }).map(项 => ({ ...项, 禁用: 只读 && 修改正文命令(项.id) })),
  })

  const 切换阅读模式 = (开启: boolean) => {
    if (!阅读.移动端) return
    if (输入计时器.current !== null) 记录历史()
    // 收起软键盘和修改浮层，保留正文节点、选区、页面布局及撤销栈。
    if (开启 && document.activeElement instanceof HTMLElement && 编辑区引用.current?.closest('.wps-editor-canvas__paper')?.contains(document.activeElement)) document.activeElement.blur()
    set菜单可见(false)
    set网格打开(false)
    选区浮窗.关闭()
    阅读.设置阅读(开启)
  }

  return React.createElement(
    React.Fragment,
    null,
    阅读.移动端 && 文档标识 ? React.createElement(MobileReadingToolbar, {
      阅读: 阅读.阅读模式,
      字号: 阅读.字号,
      设置阅读: 切换阅读模式,
      设置字号: 阅读.设置字号,
      全屏: () => set全屏阅读(true),
      查找: () => set查找打开(当前 => !当前),
      目录: () => set导航打开(当前 => !当前),
    }) : null,
    保护查看 ? React.createElement(仅查看提示条, { 警告: 当前文档?.警告, 另存副本: () => 执行命令('file.saveAs') }) : null,
    !阅读.阅读模式 && React.createElement(RibbonTabs, { activeKey: 当前标签, onChange: set当前标签, 右侧图标 }),
    修订面板 && React.createElement(RevisionPanel, { html: 当前文档?.html ?? '', author: 修订作者, setAuthor: set修订作者, view: 修订视图, setView: set修订视图, busy: 修订处理中, readOnly: 只读, resolve: (action, id, part) => void 处理修订(action, id, part) }),
    !阅读.阅读模式 && React.createElement(RibbonPanel, {
      activeKey: 当前标签,
      缩放: 视图.缩放,
      onCommand: 执行命令,
      获取禁用态: (标识: string) => 只读 && 修改正文命令(标识),
      获取禁用原因: (标识: string) => 只读 && 修改正文命令(标识) ? 只读提示 : undefined,
      获取当前值: (标识: string) => 标识 === 'font.name' ? 选区显示格式.字体 : 标识 === 'font.size' ? 选区显示格式.字号 : undefined,
      // 浮层打开瞬间抓取选区，此时尚未被浮层折叠
      onDropdownOpen: (beforeFocus?: boolean) => {
        选区浮窗.关闭()
        const 元素 = 取格式编辑区()
        const current = 元素 === null ? null : 保存选区(元素)
        if (current && (beforeFocus || !current.collapsed || !选区快照.current)) 选区快照.current = current
      },
      获取激活态: (命令标识: string) => {
        if (命令标识 === 'layout.lineNumbers') return !!视图.行号
        if (命令标识 === 'font.bold') return 选区显示格式.加粗
        if (命令标识 === 'font.italic') return 选区显示格式.斜体
        if (命令标识 === 'font.underline') return 选区显示格式.下划线
        if (命令标识 === 'font.strike') return 选区显示格式.删除线
        if (命令标识 === 'track.enable') {
          return 视图.修订模式
        }
        if (命令标识 === 'comment.show') {
          return 视图.显示批注
        }
        if (命令标识 === 'protect.start') {
          return 视图.文档保护
        }
        if (命令标识 === 'view.ruler') {
          return 视图.标尺
        }
        if (命令标识 === 'view.gridlines') {
          return 视图.网格线
        }
        if (命令标识 === 'view.paragraphMark') {
          return 视图.段落标记
        }
        if (命令标识 === 'view.navigation') {
          return 导航打开
        }
        return false
      },
    }),
    查找打开
      ? React.createElement(FindReplacePanel, {
          open: 查找打开,
          readOnly: 阅读.阅读模式,
          onClose: () => set查找打开(false),
          onQueryChange: () => { 查找位置.current.序号 = -1; 清除搜索高亮() },
          getRoot: () => 编辑区引用.current,
          documentId: 文档标识,
          onPrevious: (关键词, 区分大小写) => 执行查找(关键词, 区分大小写, -1),
          onFind: (关键词: string, 区分大小写: boolean) => {
            return 执行查找(关键词, 区分大小写)
          },
          onReplace: (关键词: string, 替换为: string, 区分大小写: boolean) => {
            const 元素 = 编辑区引用.current
            if (元素 === null) {
              return 0
            }
            if (只读引用.current) { message.info(只读提示); return 0 }
            const 命中 = 查找文字(元素, 关键词, 区分大小写)
            const 旧 = 查找位置.current
            const 序号 = 旧.关键词 === 关键词 && 旧.区分大小写 === 区分大小写 && 旧.html === 元素.innerHTML && 旧.序号 >= 0 ? 旧.序号 : 0
            const 计数 = 命中[序号] ? 1 : 0
            if (计数 > 0) {
              记录历史()
              替换范围(命中[序号], 替换为)
              同步内容()
              记录历史()
              查找位置.current = { 关键词, 区分大小写, html: 元素.innerHTML, 序号: 序号 - 1 }
              执行查找(关键词, 区分大小写)
            }
            return 计数
          },
          onReplaceAll: (关键词: string, 替换为: string, 区分大小写: boolean) => {
            const 元素 = 编辑区引用.current
            if (元素 === null) {
              return 0
            }
            if (只读引用.current) { message.info(只读提示); return 0 }
            const 命中 = 查找文字(元素, 关键词, 区分大小写)
            const 计数 = 命中.length
            if (计数 > 0) {
              记录历史()
              for (const 范围 of 命中.reverse()) 替换范围(范围, 替换为)
              同步内容()
              记录历史()
              查找位置.current.序号 = -1
              清除搜索高亮()
            }
            return 计数
          },
        })
      : null,
    React.createElement(TableGridPicker, {
      open: 网格打开,
      onClose: () => set网格打开(false),
      onPick: (行数: number, 列数: number) => {
        set网格打开(false)
        const 表头 =
          '<tr>' +
          Array.from({ length: 列数 }, () => '<td style="border:1px solid #E8EBF0;padding:6px 8px">&nbsp;</td>').join('') +
          '</tr>'
        const 数据行 =
          '<tr>' +
          Array.from({ length: 列数 }, () => '<td style="border:1px solid #E8EBF0;padding:6px 8px">&nbsp;</td>').join('') +
          '</tr>'
        插入内容(
          `<table style="border-collapse:collapse;width:100%"><tbody>${表头}${数据行.repeat(Math.max(0, 行数 - 1))}</tbody></table><p><br></p>`
        )
        message.success(`已插入 ${行数} 行 ${列数} 列的表格`)
      },
    }),
    React.createElement(文献库面板, {
      open: 文献面板打开,
      onClose: () => set文献面板打开(false),
      条目: 文献列表,
      onChange: set文献列表,
      偏好: 引文偏好,
      on偏好变更: set引文偏好,
      on插入引文: (ids: string[]) => 引文操作.插入(ids),
      on插入书目: () => 引文操作.书目(),
      on刷新: () => 引文操作.刷新(),
      on取消链接: () => 引文操作.取消链接(),
      引文列表,
    }),
    React.createElement(CompareDialog, {
      open: 比较面板打开,
      onClose: () => set比较面板打开(false),
      onCompare: (另一版本: string) => {
        const 元素 = 编辑区引用.current
        if (元素 === null) {
          return
        }
        const 差异 = 比较文本(抽取文本(元素.innerHTML), 抽取文本(另一版本))
        if (差异.length === 0) {
          message.warning('两个版本都没有可比较的内容')
          return
        }
        const 统计 = 统计差异(差异)
        message.info(`共比对 ${差异.length} 段，其中新增 ${统计.新增} 处、删除 ${统计.删除} 处`)
      },
      onMerge: (另一版本: string) => {
        if (只读引用.current) { message.info(只读提示); return }
        const 元素 = 编辑区引用.current
        if (元素 === null) {
          return
        }
        const 差异 = 比较文本(抽取文本(元素.innerHTML), 抽取文本(另一版本))
        const html = 生成修订Html(差异)
        if (html.length === 0) {
          message.warning('没有可合并的差异')
          return
        }
        记录历史()
        元素.innerHTML = html
        同步内容()
        set比较面板打开(false)
        message.success('已合并为修订标记，可用接受修订或拒绝修订收敛')
      },
    }),
    React.createElement(TranslateDialog, {
      open: 翻译面板打开,
      onClose: () => set翻译面板打开(false),
    }),
    React.createElement(MailMergeDialog, {
      open: 邮件合并面板打开,
      templateHtml: 编辑区引用.current?.innerHTML ?? 当前文档?.html ?? '',
      onClose: () => set邮件合并面板打开(false),
      onGenerate: (html: string) => createDoc('word', html, { 名称: '邮件合并结果.docx' }),
    }),
    视图.标尺 && !阅读.阅读模式 ? React.createElement(Ruler, null) : null,
    React.createElement(
      'div',
      { className: `wps-editor-workspace${阅读.阅读模式 ? ' wps-editor-workspace--reading' : ''}`, style: 阅读.阅读模式 ? { '--seal-reading-font-size': `${阅读.字号 / 16}rem` } as React.CSSProperties : undefined },
      导航打开
        ? React.createElement(NavigationPane, {
            标题: 提取大纲(当前文档?.html ?? ''),
            onClose: () => set导航打开(false),
            onSelect: (序号: number) => {
              const 标题 = Array.from(编辑区引用.current?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? [])
                .filter((节点) => (节点.textContent ?? '').trim().length > 0)
              标题[序号]?.scrollIntoView({ block: 'start' })
            },
          })
        : null,
      React.createElement(
        'div',
        { className: 'wps-editor-stage' },
        React.createElement(EditorCanvas, {
        html: 当前文档?.html ?? '<p><br></p>',
        onPagination: set页数,
        editable: !只读,
        showParagraphMark: 视图.段落标记,
        gridlines: 视图.网格线,
        lineNumbers: 视图.行号,
        vertical: 视图.文字方向 === '竖排',
        showComments: 视图.显示批注,
        scale: 视图.缩放,
        paper: 视图.纸张,
        orientation: 视图.纸张方向,
        margin: 视图.页边距,
        columns: 视图.分栏,
        watermark: 视图.水印,
        pageBorder: 视图.页面边框,
        pageColor: 视图.页面颜色,
        customPaper: 视图.原始纸张,
        customMargin: 视图.原始页边距,
        headerHtml: 视图.页眉Html,
        footerHtml: 视图.页脚Html,
        onHeaderChange: (html: string) => {
          if (只读引用.current) return
          if (格式操作中.current) return
          记录历史()
          const 下一个 = { ...视图, 页眉Html: html || undefined }
          页面视图引用.current = 下一个
          页面设置引用.current = 提取页面设置(下一个)
          set视图(下一个)
          if (文档标识) 更新文字页面设置(文档标识, 提取页面设置(下一个))
          同步内容()
          记录历史()
        },
        onFooterChange: (html: string) => {
          if (只读引用.current) return
          if (格式操作中.current) return
          记录历史()
          const 下一个 = { ...视图, 页脚Html: html || undefined }
          页面视图引用.current = 下一个
          页面设置引用.current = 提取页面设置(下一个)
          set视图(下一个)
          if (文档标识) 更新文字页面设置(文档标识, 提取页面设置(下一个))
          同步内容()
          记录历史()
        },
        onReady: (元素: HTMLDivElement) => {
          编辑区引用.current = 元素
          取历史().record({ html: 元素.innerHTML, selection: null })
          if (文档标识) 内部写入内容.current.set(文档标识, 元素.innerHTML)
        },
        onChange: (html: string) => {
          if (只读引用.current || 正在输入法.current) return
          同步内容()
          html = 编辑区引用.current?.innerHTML ?? html
          if (文档标识.length > 0) {
            内部写入内容.current.set(文档标识, html)
            updateEditorHtml(文档标识, html)
          }
          // 输入停止 300 毫秒后记录一次历史，使撤销能回到输入前的状态
          if (输入计时器.current !== null) {
            window.clearTimeout(输入计时器.current)
          }
          输入计时器.current = window.setTimeout(() => {
            取历史().record({ html, selection: null })
            输入计时器.current = null
          }, 300)
          set内容版本((值) => 值 + 1)
        },
        onBeforeChange: (元素: HTMLDivElement) => {
          if (只读引用.current) return
          if (待输入字号.current !== null) 规范化字号标记(元素, 待输入字号.current)
        },
        onContextMenu: (x: number, y: number) => {
          if (阅读.阅读模式) return
          // 记录选区与选中文本：菜单点击会改变焦点，命令需要据此恢复选区
          const 元素 = 编辑区引用.current
          选区快照.current = 元素 ? 保存选区(元素) : null
          右键选区文本.current = 取选区文本()
          set菜单坐标({ x, y })
          set菜单可见(true)
        },
        })
      )
    ),
    全屏阅读 ? React.createElement(WordReadingView, { key: 文档标识, html: 编辑区引用.current?.innerHTML ?? 当前文档?.html ?? '', title: 当前文档?.name ?? '文档阅读', fontSize: 阅读.字号, revisionView:修订视图, initialState:全屏阅读状态.current.get(文档标识), onStateChange: state=>{全屏阅读状态.current.set(文档标识,state)}, onClose: () => set全屏阅读(false) }) : null,
    React.createElement(ImageTools, {
      编辑区: 编辑区引用,
      文档标识,
      只读,
      开始修改: () => {
        if (输入计时器.current !== null) { window.clearTimeout(输入计时器.current); 输入计时器.current = null }
        记录历史()
      },
      完成修改: () => { 记录历史(); 同步内容(); 刷新() },
    }),
    React.createElement(ContextMenu, {
      open: 菜单可见,
      x: 菜单坐标.x,
      y: 菜单坐标.y,
      items: withShortcutLabels(构建文字菜单(), 'word'),
      onCommand: (命令标识: string, 参数?: string) => {
        if (命令标识 === '__close__') {
          关闭菜单()
          return
        }
        // 颜色与 AI 快捷动作由本模块解析，其余仍走命令表
        if (处理菜单命令(命令标识)) {
          关闭菜单()
          return
        }
        执行命令(命令标识, 参数)
        关闭菜单()
      },
    }),
    React.createElement(SelectionFloatPanel, {
      打开: !阅读.阅读模式 && !菜单可见 && 选区浮窗.打开,
      位置: 选区浮窗.位置,
      按钮: 选区浮窗.按钮,
      on关闭: 选区浮窗.关闭,
      名称: '选中内容操作',
    }),
    React.createElement(EditorStatusBar, {
      页码: 1,
      总页数: 页数,
      字数: 统计.词数,
      缩放: 视图.缩放,
      视图模式: 视图.视图模式,
      on缩放变化: set缩放,
    }),
    打印预览 ? React.createElement(PrintPreview, { 内容: 打印预览.内容, 格式: 'pdf', 标题: 打印预览.标题, 排版: 生成原生Pdf, onClose: () => set打印预览(null) }) : null
  )
}

export default DocEditor
