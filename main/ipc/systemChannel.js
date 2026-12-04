const { app, BrowserWindow, shell } = require('electron')
const path = require('path')
const { randomUUID } = require('crypto')
const { 检查安装目录 } = require('../integrity')
const { 创建默认程序服务, 获取关联程序路径 } = require('../windows/defaultApps')

const 未保存风险数量 = new WeakMap()
const 关闭核验请求 = new WeakMap()
const 保存全部请求 = new WeakMap()

function 获取未保存风险数量(窗口) {
  return 未保存风险数量.get(窗口) ?? 0
}

function 查询实时关闭状态(窗口, 超时毫秒 = 15000) {
  return new Promise((完成) => {
    if (!窗口 || 窗口.isDestroyed?.() || 窗口.webContents?.isDestroyed?.()) {
      完成(null)
      return
    }
    const 标识 = randomUUID()
    let 已结束 = false
    const 结束 = (状态) => {
      if (已结束) return
      已结束 = true
      clearTimeout(计时器)
      关闭核验请求.delete(窗口)
      完成(状态)
    }
    const 计时器 = setTimeout(() => 结束(null), 超时毫秒)
    关闭核验请求.set(窗口, { 标识, 结束 })
    try {
      窗口.webContents.send('system.requestCloseState', 标识)
    } catch {
      结束(null)
    }
  })
}

/**
 * 请渲染层保存全部未保存文档；返回 { 成功, 已保存, 失败, 已取消 }。
 * 保存可能包含多个“另存为”对话框，超时按 2 分钟计。
 */
function 请求保存全部(窗口, 超时毫秒 = 120000) {
  return new Promise((完成) => {
    if (!窗口 || 窗口.isDestroyed?.() || 窗口.webContents?.isDestroyed?.()) {
      完成({ 成功: false, 错误: '当前窗口已关闭' })
      return
    }
    const 标识 = randomUUID()
    let 已结束 = false
    const 结束 = (结果) => {
      if (已结束) return
      已结束 = true
      clearTimeout(计时器)
      保存全部请求.delete(窗口)
      完成(结果)
    }
    const 计时器 = setTimeout(() => 结束({ 成功: false, 错误: '保存超时，请手动保存后重试' }), 超时毫秒)
    保存全部请求.set(窗口, { 标识, 结束 })
    try {
      窗口.webContents.send('system.requestSaveAll', 标识)
    } catch {
      结束({ 成功: false, 错误: '无法请求保存' })
    }
  })
}

function 注册系统通道(ipcMain, 依赖 = {}) {
  let 默认程序服务
  // 验收专用：把关联写入限制在沙箱注册表项下，绝不能改到本机真实关联
  const 关联测试根 = (() => {
    const 项 = process.argv.find((值) => typeof 值 === 'string' && 值.startsWith('--default-app-test-root='))
    if (!项) return ''
    const 值 = 项.slice('--default-app-test-root='.length)
    return /^Software\\SealOfficeIntegrationTests\\[a-f0-9-]{36}$/.test(值) ? 值 : ''
  })()
  const 获取默认程序服务 = () => {
    if (!默认程序服务) 默认程序服务 = 创建默认程序服务({ 已打包: app.isPackaged, 可执行文件: 获取关联程序路径(app.isPackaged, app.getPath('exe')), 数据目录: app.getPath('userData'), 资源目录: process.resourcesPath, 打开地址: 地址 => shell.openExternal(地址), 测试根: 关联测试根 })
    return 默认程序服务
  }
  require('./slideshowFullscreen').注册放映全屏通道(ipcMain)
  const 窗口管理器 = 依赖.窗口管理器
  const 身份表 = 依赖.窗口身份表
  // 新建演示窗口：沿用同一应用入口，并把视图登记到文稿会话
  ipcMain.handle('system.newPresentationWindow', async (_事件, 文稿标识, 视图标识) => {
    if (!窗口管理器) return { 成功: false, 错误: '当前环境不支持新建窗口' }
    return 窗口管理器.新建窗口(文稿标识, 视图标识)
  })
  // 重排演示窗口：只改变显示位置，不改动文稿内容
  ipcMain.handle('system.tilePresentationWindows', async (_事件, 布局) => {
    if (!窗口管理器) return { 成功: false, 错误: '当前环境不支持重排窗口' }
    return 窗口管理器.重排窗口(布局)
  })
  // 当前窗口的会话身份：新窗口据此接管同一份文稿
  ipcMain.handle('system.presentationSessionIdentity', async (事件) => {
    const 标识 = 事件?.sender?.id
    const 身份 = 身份表 && 标识 !== undefined ? 身份表.get(标识) : undefined
    return 身份 ? { 成功: true, ...身份 } : { 成功: false }
  })
  require('./presenterWindow').注册演讲者通道(ipcMain, {
    BrowserWindow,
    screen: require('electron').screen,
    载入演讲者窗口: (窗口, 标识) => {
      if (app.isPackaged) {
        void 窗口.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { query: { 'seal-presenter': 标识 } })
        return
      }
      void 窗口.loadURL(`http://localhost:5172/?seal-presenter=${encodeURIComponent(标识)}`)
    },
  })
  ipcMain.handle('system.reportUnsavedCount', async (事件, 数量) => {
    if (!Number.isSafeInteger(数量) || 数量 < 0) {
      return { 成功: false, 错误: '未保存文档数量无效' }
    }
    const 窗口 = BrowserWindow.fromWebContents(事件?.sender)
    if (!窗口 || 窗口.isDestroyed?.()) {
      return { 成功: false, 错误: '无法确定当前窗口' }
    }
    未保存风险数量.set(窗口, 数量)
    return { 成功: true }
  })
  ipcMain.handle('system.respondCloseState', async (事件, 标识, 状态) => {
    if (typeof 标识 !== 'string' || typeof 状态 !== 'object' || 状态 === null ||
        !Number.isSafeInteger(状态.未保存数量) || 状态.未保存数量 < 0 ||
        typeof 状态.备份成功 !== 'boolean' ||
        (状态.备份错误 !== undefined && typeof 状态.备份错误 !== 'string')) {
      return { 成功: false, 错误: '关闭前文档状态无效' }
    }
    const 窗口 = BrowserWindow.fromWebContents(事件?.sender)
    const 请求 = 窗口 && 关闭核验请求.get(窗口)
    if (!请求 || 请求.标识 !== 标识) return { 成功: false, 错误: '关闭核验请求已失效' }
    请求.结束(状态)
    return { 成功: true }
  })
  ipcMain.handle('system.respondSaveAll', async (事件, 标识, 结果) => {
    if (typeof 标识 !== 'string' || typeof 结果 !== 'object' || 结果 === null || typeof 结果.成功 !== 'boolean' ||
        typeof 结果.已取消 !== 'boolean' || !Array.isArray(结果.已保存) || !Array.isArray(结果.失败) ||
        结果.已保存.some((项) => typeof 项 !== 'string') ||
        结果.失败.some((项) => typeof 项 !== 'object' || 项 === null || typeof 项.名称 !== 'string' || typeof 项.原因 !== 'string')) {
      return { 成功: false, 错误: '保存结果无效' }
    }
    const 窗口 = BrowserWindow.fromWebContents(事件?.sender)
    const 请求 = 窗口 && 保存全部请求.get(窗口)
    if (!请求 || 请求.标识 !== 标识) return { 成功: false, 错误: '保存请求已失效' }
    请求.结束(结果)
    return { 成功: true }
  })
  // 验收专用：带 --skip-default-app-check 启动时不做任何默认程序改动，避免测试改写本机真实文件关联
  const 验收禁用关联 = process.argv.includes('--skip-default-app-check')
  ipcMain.handle('system.defaultAppCheckState', async () => ({
    成功: true,
    已禁用: 验收禁用关联,
  }))
  // 验收且未给沙箱根时，所有关联写入都只回结果、不落盘
  const 只读关联 = 验收禁用关联 && !关联测试根
  const 只读结果 = { 成功: true, 已全部默认: true, 未生效: [], 清除用户选择的格式: [], 测试模式: true, 提示: '验收模式：未改动系统文件关联' }
  // 全自动设为默认程序：不打开系统设置页面，直接写关联并回读结果
  ipcMain.handle('system.applyDefaultApp', async () => {
    if (只读关联) return 只读结果
    try {
      return await 获取默认程序服务().应用默认程序()
    } catch (错误) {
      return { 成功: false, 错误: 错误 instanceof Error ? 错误.message : '系统默认程序设置失败' }
    }
  })
  // 启动时检查：开关打开时由渲染端调用，不是默认程序就静默设为默认
  ipcMain.handle('system.checkDefaultAppOnStartup', async () => {
    if (只读关联) return { 成功: true, 已全部默认: true, 已处理: false, 测试模式: true }
    try {
      return await 获取默认程序服务().启动检查默认程序()
    } catch (错误) {
      return { 成功: false, 错误: 错误 instanceof Error ? 错误.message : '系统默认程序检查失败' }
    }
  })
  ipcMain.handle('system.setDefaultApp', async () => {
    if (只读关联) return 只读结果
    try {
      return await 获取默认程序服务().设置默认程序()
    } catch (错误) {
      return { 成功: false, 错误: 错误 instanceof Error ? 错误.message : '系统默认程序设置失败' }
    }
  })
  ipcMain.handle('system.checkDefaultAppPrompt', async () => {
    try { return await 获取默认程序服务().检查首次提示() }
    catch (错误) { return { 成功: false, 错误: 错误 instanceof Error ? 错误.message : '系统默认程序检查失败' } }
  })
  ipcMain.handle('system.checkIntegrity', async () => {
    try {
      return { 成功: true, ...检查安装目录(path.join(__dirname, '..', '..')) }
    } catch (错误) {
      return { 成功: false, 错误: 错误 instanceof Error ? 错误.message : '无法检查安装目录' }
    }
  })
  ipcMain.handle('help.getContent', async () => ({
    入门指南: '您可以从首页新建或打开办公文档。',
    文档编辑: '使用顶部功能区编辑文字、表格与演示文稿。',
    文件保存: '首次保存会选择路径，之后可直接使用保存命令。',
    PDF导出: '在文件菜单中选择导出为 PDF。',
  }))
  ipcMain.handle('system.openExternal', async (_事件, 地址) => {
    // 协议白名单在渲染端与主进程各校验一次，避免任意协议被系统打开。
    if (typeof 地址 !== 'string' || !地址 || 地址.length > 2048) return { 成功: false, 错误: '链接地址无效' }
    let 网址
    try { 网址 = new URL(地址) } catch { return { 成功: false, 错误: '链接地址格式无效' } }
    if (!['http:', 'https:', 'mailto:'].includes(网址.protocol)) return { 成功: false, 错误: `链接协议不受支持：${网址.protocol}` }
    try {
      await shell.openExternal(网址.toString())
      return { 成功: true }
    } catch (错误) {
      return { 成功: false, 错误: 错误 instanceof Error ? 错误.message : '系统无法打开该链接' }
    }
  })
  ipcMain.handle('app.getInfo', async () => ({
    名称: '海豹办公', 英文名称: 'Seal Office', 版本: app.getVersion(), 作者: '饮风一笑',
    邮箱: '24519660@qq.com', 说明: '官方软件免费下载使用',
    开源地址: 'https://github.com/fangzhouxiaohai/seal-office', 专业服务: '专业应用开发服务',
  }))
}

module.exports = { 注册系统通道, 获取未保存风险数量, 查询实时关闭状态, 请求保存全部 }
