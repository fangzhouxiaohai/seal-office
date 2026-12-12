import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PdfViewer from './PdfViewer'
import { SettingsProvider, useSettings } from '../store/settingsStore'
import { saveShortcutOverrides, SHORTCUT_STORAGE_KEY } from '../shortcuts/shortcuts'

const PDF模拟 = vi.hoisted(() => ({ 取文档: vi.fn() }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: PDF模拟.取文档,
  GlobalWorkerOptions: { workerSrc: '' },
}))

describe('PDF 阅读预览', () => {
  afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks()})
  beforeEach(() => {
    localStorage.removeItem(SHORTCUT_STORAGE_KEY)
    vi.clearAllMocks()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
  })

  it('150% 偏好仅用于下一份 PDF，窄窗口初始显示仍适配页宽', async () => {
    PDF模拟.取文档.mockImplementation(() => ({
      promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }), getTextContent: async () => ({ items: [] }) }) }),
      destroy: vi.fn(),
    }))
    const 偏好按钮 = () => {
      const 设置 = useSettings()
      return <button onClick={() => 设置.设置默认放大?.(true)}>切换放大偏好</button>
    }
    const 内容 = (文件: string) => <SettingsProvider><偏好按钮 /><PdfViewer 数据={btoa(文件)} /></SettingsProvider>
    try {
      const view = render(内容('first'))
      const 舞台 = view.container.querySelector('.pdf-viewer__stage') as HTMLDivElement
      Object.defineProperty(舞台, 'clientWidth', { configurable: true, value: 400 })
      舞台.style.padding = '24px'
      fireEvent(window, new Event('resize'))
      expect(await screen.findByText('100%')).toBeInTheDocument()
      await screen.findByText('第 1 页 / 共 1 页')
      fireEvent.click(screen.getByRole('button', { name: '放大' }))
      expect(screen.getByText('110%')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '切换放大偏好' }))
      expect(screen.getByText('110%')).toBeInTheDocument()
      view.rerender(内容('second'))
      expect(await screen.findByText('150%')).toBeInTheDocument()
      await waitFor(() => expect(view.container.querySelector<HTMLCanvasElement>('.pdf-viewer__canvas')?.style.width).toBe('352px'))
    } finally {
      localStorage.removeItem('seal-display-preferences')
    }
  })

  it('移动全屏默认隐藏操作栏，翻页不唤出工具，双击显示并在3秒后隐藏，Esc仍可返回',async()=>{
    vi.spyOn(window,'matchMedia').mockImplementation(query=>({matches:true,media:query,onchange:null,addEventListener:vi.fn(),removeEventListener:vi.fn(),addListener:vi.fn(),removeListener:vi.fn(),dispatchEvent:vi.fn()}))
    PDF模拟.取文档.mockReturnValue({promise:Promise.resolve({numPages:3,getPage:vi.fn(async()=>({getViewport:({scale}:{scale:number})=>({width:600*scale,height:800*scale}),render:()=>({promise:Promise.resolve(),cancel:vi.fn()}),getTextContent:async()=>({items:[]})}))}),destroy:vi.fn()})
    render(<PdfViewer 数据={btoa('%PDF-1.7')} />)
    await screen.findByText('第 1 页 / 共 3 页')
    fireEvent.click(screen.getByRole('button',{name:'全屏左右翻页阅读'}))
    const reader=screen.getByRole('dialog',{name:'PDF 阅读预览'}),stage=reader.querySelector<HTMLElement>('.pdf-viewer__stage')!
    expect(reader).toHaveAttribute('data-reading-controls','hidden')
    expect(screen.queryByRole('button',{name:'退出全屏阅读'})).toBeNull()
    Object.defineProperty(stage,'clientWidth',{configurable:true,value:390});Object.defineProperty(stage,'clientHeight',{configurable:true,value:600});fireEvent(window,new Event('resize'))
    stage.scrollLeft=390;fireEvent.scroll(stage)
    expect(reader).toHaveAttribute('data-reading-controls','hidden')
    fireEvent.doubleClick(stage)
    expect(screen.getByRole('button',{name:'退出全屏阅读'})).toBeVisible()
    vi.useFakeTimers();fireEvent.click(screen.getByRole('button',{name:'放大'}))
    act(()=>{vi.advanceTimersByTime(3000)})
    expect(reader).toHaveAttribute('data-reading-controls','hidden')
    fireEvent.keyDown(reader,{key:'Escape'})
    expect(screen.queryByRole('dialog',{name:'PDF 阅读预览'})).toBeNull()
    expect(screen.getByRole('button',{name:'全屏左右翻页阅读'})).toBeVisible()
  })

  it('退出全屏先按原阅读区实际宽度排版，再恢复同一物理页，避免旧宽度定位落到下一页', async () => {
    const rect=HTMLElement.prototype.getBoundingClientRect,computed=window.getComputedStyle
    vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockImplementation(function(this:HTMLElement){return this.classList.contains('pdf-viewer__stage')?(this.dataset.viewMode==='pages'?390:300):0})
    vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockImplementation(function(this:HTMLElement){return this.classList.contains('pdf-viewer__stage')?600:0})
    vi.spyOn(window,'getComputedStyle').mockImplementation((node,pseudo)=>{const style=computed(node,pseudo);if(node instanceof HTMLElement&&node.classList.contains('pdf-viewer__stage'))return {...style,paddingLeft:node.dataset.viewMode==='pages'?'0px':'24px',paddingRight:node.dataset.viewMode==='pages'?'0px':'24px'} as CSSStyleDeclaration;return style})
    vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){if(this.classList.contains('pdf-viewer__stage'))return {top:0,bottom:600,left:0,right:this.clientWidth,width:this.clientWidth,height:600} as DOMRect;if(this.dataset.pdfPage){const stage=this.closest<HTMLElement>('.pdf-viewer__stage')!,index=Number(this.dataset.pdfPage)-1,height=Number.parseFloat(this.style.height),top=stage.dataset.viewMode==='pages'?12:24+index*(height+24)-stage.scrollTop;return {top,bottom:top+height,left:0,right:300,width:300,height} as DOMRect}return rect.call(this)})
    PDF模拟.取文档.mockReturnValue({promise:Promise.resolve({numPages:3,getPage:vi.fn(async()=>({getViewport:({scale}:{scale:number})=>({width:600*scale,height:800*scale}),render:()=>({promise:Promise.resolve(),cancel:vi.fn()}),getTextContent:async()=>({items:[]})}))}),destroy:vi.fn()})
    const {container}=render(<PdfViewer 数据={btoa('%PDF-1.7')} />)
    await screen.findByText('第 1 页 / 共 3 页')
    await waitFor(()=>expect(container.querySelector<HTMLCanvasElement>('canvas')?.style.width).toBe('252px'))
    fireEvent.click(screen.getByRole('button',{name:'全屏左右翻页阅读'}))
    fireEvent.click(screen.getByRole('button',{name:'下一页'}));await screen.findByText('第 2 页 / 共 3 页')
    fireEvent.click(screen.getByRole('button',{name:'放大'}))
    fireEvent.click(screen.getByRole('button',{name:'退出全屏阅读'}))
    await waitFor(()=>expect(container.querySelector<HTMLCanvasElement>('canvas')?.style.width).toBe('252px'))
    expect(screen.getByText('第 2 页 / 共 3 页')).toBeInTheDocument()
    const stage=container.querySelector<HTMLElement>('.pdf-viewer__stage')!
    expect(stage.scrollTop).toBeCloseTo(384)
  })

  it('左右分页沿用真实页码、全屏双指缩放后返回连续阅读并恢复原缩放和焦点', async () => {
    PDF模拟.取文档.mockReturnValue({promise:Promise.resolve({numPages:3,getPage:vi.fn(async()=>({getViewport:({scale}:{scale:number})=>({width:600*scale,height:800*scale}),render:()=>({promise:Promise.resolve(),cancel:vi.fn()}),getTextContent:async()=>({items:[]})}))}),destroy:vi.fn()})
    const {container}=render(<PdfViewer 数据={btoa('%PDF-1.7')} />)
    await screen.findByText('第 1 页 / 共 3 页')
    const original=container.querySelector('.pdf-viewer__stage') as HTMLElement
    Object.defineProperty(original,'clientWidth',{configurable:true,value:390});Object.defineProperty(original,'clientHeight',{configurable:true,value:600});fireEvent(window,new Event('resize'))
    fireEvent.click(screen.getByRole('button',{name:'全屏左右翻页阅读'}))
    const reader=screen.getByRole('dialog',{name:'PDF 阅读预览'}),stage=reader.querySelector('.pdf-viewer__stage') as HTMLElement
    Object.defineProperty(stage,'clientWidth',{configurable:true,value:390});Object.defineProperty(stage,'clientHeight',{configurable:true,value:600});fireEvent(window,new Event('resize'))
    expect(stage).toHaveAttribute('data-view-mode','pages');expect(reader.querySelectorAll('[data-pdf-slide]')).toHaveLength(3)
    await waitFor(()=>expect(reader.querySelector<HTMLCanvasElement>('.pdf-viewer__canvas')?.style.width).toBe('366px'))
    stage.scrollLeft=390;fireEvent.scroll(stage);await screen.findByText('第 2 页 / 共 3 页')
    const touch=(type:string,points:number[][])=>{const event=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(event,'touches',{value:points.map(([clientX,clientY])=>({clientX,clientY}))});fireEvent(stage.querySelector('[data-pdf-slide="2"]')!,event);return event}
    expect(touch('touchstart',[[100,150],[200,150]]).defaultPrevented).toBe(true)
    touch('touchmove',[[50,150],[250,150]]);touch('touchend',[])
    await screen.findByText('200%')
    fireEvent.click(screen.getByRole('button',{name:'退出全屏阅读'}))
    expect(screen.queryByRole('dialog',{name:'PDF 阅读预览'})).toBeNull()
    expect(container.querySelector('.pdf-viewer__stage')).toHaveAttribute('data-view-mode','continuous')
    expect(screen.getByText('100%')).toBeInTheDocument()
    await waitFor(()=>expect(screen.getByRole('button',{name:'全屏左右翻页阅读'})).toHaveFocus())
    expect(screen.queryByText('连续滚动')).toBeNull()
  })

  it('兼容 WPS PDF 缩放键位：实际大小、适应页宽与整页，并允许改绑导航', async () => {
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({ numPages: 3, getPage: vi.fn(async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }), getTextContent: async () => ({ items: [] }) })) }),
      destroy: vi.fn(),
    })
    const { container } = render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="缩放快捷键.pdf" />)
    const stage = container.querySelector('.pdf-viewer__stage') as HTMLElement
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 400 })
    Object.defineProperty(stage, 'clientHeight', { configurable: true, value: 500 })
    stage.style.padding = '24px'
    fireEvent(window, new Event('resize'))
    const canvas = await waitFor(() => {
      const node = container.querySelector('.pdf-viewer__canvas') as HTMLCanvasElement
      expect(node?.style.width).toBe('352px')
      return node
    })
    fireEvent.keyDown(stage, { key: '1', ctrlKey: true })
    await waitFor(() => expect(Number.parseFloat(canvas.style.width)).toBeCloseTo(600))
    fireEvent.keyDown(stage, { key: '2', ctrlKey: true })
    await waitFor(() => expect(Number.parseFloat(canvas.style.width)).toBeCloseTo(352))
    fireEvent.keyDown(stage, { key: '0', ctrlKey: true })
    await waitFor(() => expect(Number.parseFloat(canvas.style.height)).toBeCloseTo(452))
    const pageInput = screen.getByRole('spinbutton', { name: '跳转页码' })
    fireEvent.keyDown(pageInput, { key: '1', ctrlKey: true })
    expect(Number.parseFloat(canvas.style.height)).toBeCloseTo(452)
    saveShortcutOverrides({ 'pdf:view.nextPage': ['Ctrl+Alt+N'] })
    const old = new KeyboardEvent('keydown', { key: 'ArrowDown', ctrlKey: true, bubbles: true, cancelable: true })
    fireEvent(stage, old)
    expect(old.defaultPrevented).toBe(true)
    const remapped = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, altKey: true, bubbles: true, cancelable: true })
    fireEvent(stage, remapped)
    expect(remapped.defaultPrevented).toBe(true)
    localStorage.removeItem(SHORTCUT_STORAGE_KEY)
  })

  it('显示真实页数，并允许翻页和调整缩放', async () => {
    const 渲染 = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
    const 取视口 = vi.fn(({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }))
    const 取页面 = vi.fn(async () => ({ getViewport: 取视口, render: 渲染, getTextContent: async () => ({ items: [] }) }))
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({ numPages: 3, getPage: 取页面 }),
      destroy: vi.fn(),
    })

    render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="样本.pdf" onError={vi.fn()} />)

    expect(await screen.findByText('第 1 页 / 共 3 页')).toBeInTheDocument()
    await waitFor(() => expect(取页面).toHaveBeenCalledWith(1))
    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    await waitFor(() => expect(取页面).toHaveBeenCalledWith(2))
    fireEvent.click(screen.getByRole('button', { name: '放大' }))
    await waitFor(() => expect(取视口).toHaveBeenCalledWith({ scale: 1.1 }))
    expect(screen.getByText('110%')).toBeInTheDocument()
  })

  it('窄阅读区先适配页面宽度，放大后允许横向滚动', async () => {
    const 渲染 = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: vi.fn(async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: 渲染, getTextContent: async () => ({ items: [] }) })) }),
      destroy: vi.fn(),
    })
    const { container } = render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="样本.pdf" onError={vi.fn()} />)
    const 舞台 = container.querySelector('.pdf-viewer__stage') as HTMLDivElement
    Object.defineProperty(舞台, 'clientWidth', { configurable: true, value: 400 })
    舞台.style.padding = '24px'
    fireEvent(window, new Event('resize'))
    const 画布 = await waitFor(() => {
      const 节点 = container.querySelector('.pdf-viewer__canvas') as HTMLCanvasElement | null
      expect(节点?.style.width).toBe('352px')
      return 节点!
    })
    fireEvent.click(screen.getByRole('button', { name: '放大' }))
    await waitFor(() => expect(Number.parseFloat(画布.style.width)).toBeCloseTo(352 * 1.1, 1))
  })

  it('解析失败时通知工作台并显示失败状态', async () => {
    const 报错 = vi.fn()
    const 失败 = Promise.reject(new Error('文件结构损坏'))
    void 失败.catch(() => {})
    PDF模拟.取文档.mockReturnValue({ promise: 失败, destroy: vi.fn() })

    render(<PdfViewer 数据={btoa('bad')} 文件名="损坏.pdf" onError={报错} />)

    await waitFor(() => expect(报错).toHaveBeenCalledWith('无法打开「损坏.pdf」：文件结构损坏'))
    expect(screen.getByText('无法预览这份 PDF 文件')).toBeInTheDocument()
  })

  it('单页首次无法取得画布上下文时自动换新画布重试，其余页保持可读', async () => {
    const 渲染页码: number[] = []
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({
        numPages: 3,
        getPage: vi.fn(async (页码: number) => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
          render: () => { 渲染页码.push(页码); return { promise: Promise.resolve(), cancel: vi.fn() } },
          getTextContent: async () => ({ items: [] }),
        })),
      }),
      destroy: vi.fn(),
    })
    const 原方法 = HTMLCanvasElement.prototype.getContext
    let 第三页首次失败 = true
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      if (this.getAttribute('aria-label') === '第 3 页' && 第三页首次失败) {
        第三页首次失败 = false
        return null
      }
      return 原方法.call(this, '2d')
    })
    const 报错 = vi.fn()
    const { container } = render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="样本.pdf" onError={报错} />)
    await waitFor(() => expect(渲染页码).toContain(3))
    expect(渲染页码).toContain(1)
    expect(渲染页码).toContain(2)
    expect(container.querySelector('[aria-label="第 3 页"].pdf-viewer__canvas')).not.toBeNull()
    expect(报错).not.toHaveBeenCalled()
  })

  it('单页画布持续失败时可手动重试，不中断其他页', async () => {
    const 渲染页码: number[] = []
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({
        numPages: 3,
        getPage: vi.fn(async (页码: number) => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
          render: () => { 渲染页码.push(页码); return { promise: Promise.resolve(), cancel: vi.fn() } },
          getTextContent: async () => ({ items: [] }),
        })),
      }),
      destroy: vi.fn(),
    })
    const 原方法 = HTMLCanvasElement.prototype.getContext
    let 第三页持续失败 = true
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return this.getAttribute('aria-label') === '第 3 页' && 第三页持续失败 ? null : 原方法.call(this, '2d')
    })
    const 报错 = vi.fn()
    render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="样本.pdf" onError={报错} />)
    const 重试 = await screen.findByRole('button', { name: '重试第 3 页' })
    expect(渲染页码).toContain(1)
    expect(渲染页码).toContain(2)
    expect(报错).toHaveBeenCalledWith(expect.stringContaining('第 3 页'))
    第三页持续失败 = false
    fireEvent.click(重试)
    await waitFor(() => expect(渲染页码).toContain(3))
    expect(screen.queryByRole('button', { name: '重试第 3 页' })).toBeNull()
  })

  it('替换已编辑的 PDF 时忽略旧文档销毁产生的页面错误', async () => {
    let 旧页读取次数 = 0
    const 页面 = () => ({
      getViewport: () => ({ width: 600, height: 800, convertToViewportPoint: () => [10, 30] }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      getTextContent: async () => ({ items: [] }),
    })
    const 旧文档 = {
      numPages: 2,
      getPage: vi.fn((页码: number) => {
        if (页码 === 2 && ++旧页读取次数 > 1) return Promise.reject(new Error('Transport destroyed'))
        return Promise.resolve(页面())
      }),
    }
    const 新文档 = { numPages: 2, getPage: vi.fn(async () => 页面()) }
    PDF模拟.取文档
      .mockReturnValueOnce({ promise: Promise.resolve(旧文档), destroy: vi.fn() })
      .mockReturnValueOnce({ promise: Promise.resolve(新文档), destroy: vi.fn() })
    const 报错 = vi.fn()
    const view = render(<PdfViewer 数据={btoa('old')} 文件名="旧文件.pdf" onError={报错} />)
    await waitFor(() => expect(旧文档.getPage).toHaveBeenCalledWith(2))
    view.rerender(<PdfViewer 数据={btoa('new')} 文件名="新文件.pdf" onError={报错} />)
    await waitFor(() => expect(PDF模拟.取文档).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(新文档.getPage).toHaveBeenCalledWith(2))
    expect(报错).not.toHaveBeenCalled()
  })

  it('另存后只更新文件名时复用已打开的 PDF 文档', async () => {
    const 取页面 = vi.fn(async () => ({
      getViewport: () => ({ width: 600, height: 800, convertToViewportPoint: () => [10, 30] }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      getTextContent: async () => ({ items: [] }),
    }))
    PDF模拟.取文档.mockReturnValue({ promise: Promise.resolve({ numPages: 2, getPage: 取页面 }), destroy: vi.fn() })
    const 数据 = btoa('%PDF-1.7')
    const view = render(<PdfViewer 数据={数据} 文件名="原件.pdf" onError={vi.fn()} />)
    await waitFor(() => expect(取页面).toHaveBeenCalledWith(2))
    const 初始读取次数 = 取页面.mock.calls.length
    view.rerender(<PdfViewer 数据={数据} 文件名="编辑后的原件.pdf" onError={vi.fn()} />)
    await act(async () => { await Promise.resolve() })
    expect(PDF模拟.取文档).toHaveBeenCalledTimes(1)
    expect(取页面).toHaveBeenCalledTimes(初始读取次数)
  })

  it('可复制本页和全文的可选中文字', async () => {
    const 写入 = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: 写入 } })
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({ numPages: 2, getPage: vi.fn(async (页码: number) => ({
        getViewport: () => ({ width: 600, height: 800, convertToViewportPoint: () => [10, 30] }),
        render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
        getTextContent: async () => ({ items: [{ str: `第${页码}页合同`, transform: [1, 0, 0, 12, 10, 30], width: 60, height: 12 }] }),
      })) }), destroy: vi.fn(),
    })
    render(<PdfViewer 数据={btoa('%PDF-1.7')} />)
    const 本页按钮 = screen.getByRole('button', { name: '复制本页文字' })
    const 全文按钮 = screen.getByRole('button', { name: '复制全文文字' })
    // 工具条按钮统一为 32×32 的图标按钮，文案只保留在提示与无障碍名称里
    expect(本页按钮).toHaveTextContent('')
    expect(全文按钮).toHaveTextContent('')
    expect(本页按钮.querySelector('svg')).not.toBeNull()
    expect(全文按钮.querySelector('svg')).not.toBeNull()
    expect(本页按钮.getAttribute('title')).toBe('复制本页文字')
    await waitFor(() => expect(本页按钮).toBeEnabled())
    fireEvent.click(本页按钮)
    await waitFor(() => expect(写入).toHaveBeenCalledWith('第1页合同'))
    fireEvent.click(全文按钮)
    await waitFor(() => expect(写入).toHaveBeenCalledWith('第1页合同\n第2页合同'))
  })

  it('Ctrl+滚轮缩放阅读视口，未按 Ctrl 时不缩放', async () => {
    const 渲染 = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
    const 取视口 = vi.fn(({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }))
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: vi.fn(async () => ({ getViewport: 取视口, render: 渲染, getTextContent: async () => ({ items: [] }) })) }),
      destroy: vi.fn(),
    })

    render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="样本.pdf" onError={vi.fn()} />)
    expect(await screen.findByText('第 1 页 / 共 1 页')).toBeInTheDocument()

    const 滚 = (deltaY: number, ctrlKey = true) =>
      fireEvent(window, new WheelEvent('wheel', { deltaY, ctrlKey, cancelable: true }))
    滚(-100)
    await waitFor(() => expect(取视口).toHaveBeenCalledWith({ scale: 1.1 }))
    expect(screen.getByText('110%')).toBeInTheDocument()
    // 未按 Ctrl 时不缩放
    滚(-100, false)
    await waitFor(() => expect(screen.getByText('110%')).toBeInTheDocument())
    // 从默认 100% 放大：110% → 125% → 150%，继续滚动最终停在上限 6400%
    for (let 次 = 0; 次 < 2; 次 += 1) 滚(-100)
    await waitFor(() => expect(screen.getByText('150%')).toBeInTheDocument())
    for (let 次 = 0; 次 < 40; 次 += 1) 滚(-100)
    await waitFor(() => expect(screen.getByText('6400%')).toBeInTheDocument())
  })

  it('高倍缩放的渲染画布受像素预算限制，显示尺寸仍按缩放', async () => {
    const 渲染 = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }))
    const 取视口 = vi.fn(({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }))
    PDF模拟.取文档.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: vi.fn(async () => ({ getViewport: 取视口, render: 渲染, getTextContent: async () => ({ items: [] }) })) }),
      destroy: vi.fn(),
    })
    const { container } = render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="样本.pdf" onError={vi.fn()} />)
    await screen.findByText('第 1 页 / 共 1 页')
    for (let 次 = 0; 次 < 40; 次 += 1) fireEvent(window, new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true }))
    await waitFor(() => expect(screen.getByText('6400%')).toBeInTheDocument())
    const 画布 = container.querySelector('.pdf-viewer__canvas') as HTMLCanvasElement
    // 6400% 下按显示尺寸分配画布会申请数亿像素，实际渲染按预算降采样
    expect(画布.width * 画布.height).toBeLessThanOrEqual(16_000_000)
    expect(Number.parseFloat(画布.style.width)).toBeCloseTo(600 * 64, 0)
  })

  it('普通文档连续渲染全部页，滚动更新页码并保留指定页跳转', async () => {
    const 取页面 = vi.fn(async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      getTextContent: async () => ({ items: [] }),
    }))
    PDF模拟.取文档.mockReturnValue({ promise: Promise.resolve({ numPages: 2, getPage: 取页面 }), destroy: vi.fn() })
    const { container } = render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="两页文档.pdf" />)
    await screen.findByText('第 1 页 / 共 2 页')
    const 舞台 = container.querySelector('.pdf-viewer__stage') as HTMLDivElement
    const 页 = [...container.querySelectorAll<HTMLElement>('[data-pdf-page]')]
    expect(页).toHaveLength(2)
    expect(舞台).toHaveAttribute('data-view-mode', 'continuous')
    expect(screen.queryByText('连续滚动')).toBeNull()
    expect(screen.getByRole('button',{name:'切换左右翻页'})).toBeInTheDocument()
    await waitFor(() => expect(页.every((节点) => 节点.querySelector('canvas'))).toBe(true))
    Object.defineProperty(舞台, 'clientHeight', { configurable: true, value: 600 })
    舞台.getBoundingClientRect = () => ({ top: 0, bottom: 600 } as DOMRect)
    页.forEach((节点, 索引) => {
      节点.getBoundingClientRect = () => ({ top: 索引 * 1000 - 舞台.scrollTop, bottom: (索引 + 1) * 1000 - 舞台.scrollTop } as DOMRect)
    })
    fireEvent.scroll(舞台)
    await waitFor(() => expect(页[0].querySelector('canvas')).not.toBeNull())
    expect(页[1].querySelector('canvas')).not.toBeNull()

    舞台.scrollTop = 1100
    fireEvent.scroll(舞台)
    await screen.findByText('第 2 页 / 共 2 页')
    await waitFor(() => expect(页[1].querySelector('canvas')).not.toBeNull())
    expect(页[0].querySelector('canvas')).not.toBeNull()

    舞台.scrollTop = 0
    fireEvent.change(screen.getByRole('spinbutton', { name: '跳转页码' }), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '跳转到指定页' }))
    await screen.findByText('第 2 页 / 共 2 页')
    expect(舞台.scrollTop).toBe(1000)
    await waitFor(() => expect(页[1].querySelector('canvas')).not.toBeNull())
    expect(取页面).toHaveBeenCalledWith(2)
  })

  it('长文档保留全部连续页面占位，但只渲染阅读区附近的画布', async () => {
    const 取页面 = vi.fn(async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      getTextContent: async () => ({ items: [] }),
    }))
    PDF模拟.取文档.mockReturnValue({ promise: Promise.resolve({ numPages: 30, getPage: 取页面 }), destroy: vi.fn() })
    const { container } = render(<PdfViewer 数据={btoa('%PDF-1.7')} 文件名="超长文档.pdf" />)
    await screen.findByText('第 1 页 / 共 30 页')
    const 页 = [...container.querySelectorAll<HTMLElement>('[data-pdf-page]')]
    expect(页).toHaveLength(30)
    await waitFor(() => expect(页[0].querySelector('canvas')).not.toBeNull())
    expect(页[29].querySelector('canvas')).toBeNull()
    expect(取页面).not.toHaveBeenCalledWith(30)
  })
})

describe('编辑层', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
  it.each([true, false])('点选提取样式遵循复制权限（%s），反向拖动框选，缩放后标记仍能取消', async 允许复制 => {
    vi.stubGlobal('PointerEvent', MouseEvent)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getImageData: () => ({ data: [255,255,255,255,16,32,48,255] }) } as unknown as CanvasRenderingContext2D)
    PDF模拟.取文档.mockReturnValue({promise:Promise.resolve({numPages:1,getPermissions:async()=>允许复制 ? null : new Set(),getPage:async()=>({
      commonObjs:{ has:()=>true,get:()=>({name:'ABCDEF+SimSun'}) },
      getViewport:({scale}:{scale:number})=>({width:600*scale,height:800*scale,convertToViewportPoint:()=>[100*scale,120*scale]}),
      render:()=>({promise:Promise.resolve(),cancel:vi.fn()}),
      getTextContent:async()=>({items:[{str:'示例',transform:[12,0,0,12,100,680],width:24,height:12,fontName:'f1'}]})
    })}),destroy:vi.fn()})
    const 点选 = vi.fn()
    render(<PdfViewer 数据={btoa('%PDF-1.7')} 编辑模式 on页面点选={点选} />)
    await screen.findByText('示例')
    const 层 = screen.getByLabelText('在第 1 页点选编辑位置')
    vi.spyOn(层,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:300,height:400} as DOMRect)
    fireEvent.click(层,{clientX:55,clientY:56})
    expect(点选).toHaveBeenCalledWith(expect.objectContaining({x:110,y:112,样式:{文字:允许复制 ? '示例' : '',字体:'SimSun',字号:12,颜色:'#102030'}}))
    fireEvent.pointerDown(层,{clientX:120,clientY:90,button:0})
    fireEvent.pointerMove(层,{clientX:50,clientY:50})
    fireEvent.pointerUp(层,{clientX:50,clientY:50})
    expect(点选).toHaveBeenLastCalledWith(expect.objectContaining({x:100,y:100,宽:140,高:80}))
    fireEvent.click(screen.getByRole('button',{name:'放大'}))
    fireEvent.click(screen.getByRole('button',{name:'取消编辑标记'}))
    expect(screen.queryByRole('button',{name:'取消编辑标记'})).toBeNull()
  })
})
