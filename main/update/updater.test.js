// 更新服务：查询地址、平台判定、安装包下载校验（sha256 与字节数不一致必须拒绝）
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createHash } = require('crypto')
const { 创建更新服务, 判定更新平台 } = require('./updater')

const 安装包 = Buffer.from('seal-office-installer-bytes')
const 正确摘要 = createHash('sha256').update(安装包).digest('hex')
const 新版 = { version: '2.7.1', url: 'https://seal.xingmasoft.com/download/seal-office-setup-2.7.1.exe', sha256: 正确摘要, bytes: 安装包.length }

function 准备(选项 = {}) {
  const 临时目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'seal-updater-'))
  const 请求 = vi.fn(async (地址) => 地址.includes('/v1/updates/latest')
    ? new Response(JSON.stringify(选项.查询结果 ?? { hasUpdate: false }), { status: 选项.状态码 ?? 200 })
    : new Response(选项.安装包 ?? 安装包, { status: 200 }))
  const 启动安装程序 = vi.fn(async () => {})
  const 退出 = vi.fn()
  const 打开外部 = vi.fn(async () => {})
  const 服务 = 创建更新服务({ 当前版本: '2.7.0', 平台: 选项.平台 ?? 'windows', 获取服务地址: () => 'https://seal.xingmasoft.com/api', 请求, 临时目录, 启动安装程序, 退出, 打开外部, 退出延迟: 0 })
  return { 服务, 请求, 启动安装程序, 退出, 打开外部, 临时目录, 清理: () => fs.rmSync(临时目录, { recursive: true, force: true }) }
}

describe('更新服务', () => {
  it('按平台判定：商店版独立识别，Ubuntu 使用自己的发布平台', () => {
    expect(判定更新平台({ platform: 'win32', windowsStore: false, env: {} })).toBe('windows')
    expect(判定更新平台({ platform: 'win32', windowsStore: true, env: {} })).toBe('windows-store')
    expect(判定更新平台({ platform: 'win32', windowsStore: false, env: { PORTABLE_EXECUTABLE_DIR: 'D:\\a' } })).toBe('unsupported')
    expect(判定更新平台({ platform: 'linux', windowsStore: false, env: {} })).toBe('linux')
    expect(判定更新平台({ platform: 'darwin', arch: 'arm64', windowsStore: false, env: {} })).toBe('macos-arm64')
    expect(判定更新平台({ platform: 'darwin', arch: 'x64', windowsStore: false, env: {} })).toBe('macos-intel')
  })

  it('查询使用云服务地址、当前平台与版本，并只保留必要字段', async () => {
    const 环境 = 准备({ 查询结果: { hasUpdate: true, version: '2.7.1', mandatory: true, notes: '安全修复', url: 新版.url, sha256: 正确摘要, bytes: 10, publishedAt: 5, extra: 'x' } })
    try {
      const 结果 = await 环境.服务.检查('stable')
      expect(环境.请求.mock.calls[0][0]).toBe('https://seal.xingmasoft.com/api/v1/updates/latest?platform=windows&version=2.7.0&channel=stable')
      expect(结果).toEqual({ hasUpdate: true, version: '2.7.1', mandatory: true, notes: '安全修复', url: 新版.url, sha256: 正确摘要, bytes: 10, publishedAt: 5 })
    } finally { 环境.清理() }
  })

  it('内置桌面运行时能在下载前重新查询发布，且可取消正在进行的查询', async () => {
    // 桌面端内置的 Node 18.15 仅提供 timeout，未提供 AbortSignal.any。
    vi.stubGlobal('AbortSignal', { timeout: AbortSignal.timeout.bind(AbortSignal) })
    const 环境 = 准备({ 查询结果: { hasUpdate: true, ...新版 } })
    try {
      const 控制 = new AbortController()
      await expect(环境.服务.检查('stable', 控制.signal)).resolves.toEqual({ hasUpdate: true, ...新版 })
      环境.请求.mockImplementationOnce((_地址, { signal }) => new Promise((_完成, 拒绝) => {
        signal.addEventListener('abort', () => 拒绝(signal.reason), { once: true })
      }))
      const 等待查询 = 环境.服务.检查('stable', 控制.signal)
      控制.abort()
      await expect(等待查询).rejects.toMatchObject({ status: 0 })
      expect(环境.请求).toHaveBeenCalledTimes(2)
    } finally {
      环境.清理()
      vi.unstubAllGlobals()
    }
  })

  it('服务端返回错误时带状态码抛出，不伪装成无更新', async () => {
    const 环境 = 准备({ 状态码: 429, 查询结果: { error: '更新检查过于频繁，请稍后再试' } })
    try {
      await expect(环境.服务.检查('stable')).rejects.toMatchObject({ status: 429 })
    } finally { 环境.清理() }
  })

  it('旧服务把匿名更新当作登录请求时明确提示服务尚未部署', async () => {
    const 环境 = 准备({ 状态码: 401, 查询结果: { error: '登录已过期，请重新登录' } })
    try { await expect(环境.服务.检查()).rejects.toMatchObject({ status: 401, message: '更新服务尚未部署或配置不正确，请联系管理员完成后台部署后重试' }) }
    finally { 环境.清理() }
  })

  it('Ubuntu 查询独立平台并打开 DEB 下载地址，不启动 Windows 安装程序', async () => {
    const 环境 = 准备({ 平台: 'linux' })
    try {
      await 环境.服务.检查()
      expect(环境.请求.mock.calls[0][0]).toContain('platform=linux')
      await 环境.服务.安装({ ...新版, url: 'https://seal.xingmasoft.com/seal-office-2.7.1-amd64.deb' })
      expect(环境.打开外部).toHaveBeenCalledWith('https://seal.xingmasoft.com/seal-office-2.7.1-amd64.deb')
      expect(环境.启动安装程序).not.toHaveBeenCalled()
      await expect(环境.服务.安装(新版)).rejects.toThrow('Ubuntu 更新地址必须指向 DEB 安装包')
    } finally { 环境.清理() }
  })

  it('不支持在线更新的平台直接拒绝，不发请求', async () => {
    const 环境 = 准备({ 平台: 'unsupported' })
    try {
      await expect(环境.服务.检查('stable')).rejects.toThrow('当前平台暂不支持在线更新')
      expect(环境.请求).not.toHaveBeenCalled()
    } finally { 环境.清理() }
  })

  it.each([
    ['macos-arm64', 'https://seal.xingmasoft.com/seal-office-2.7.1-macos-arm64.dmg'],
    ['macos-intel', 'https://seal.xingmasoft.com/seal-office-2.7.1-macos-intel.dmg'],
  ])('macOS %s 查询对应芯片的独立平台并打开 DMG 下载地址，保持当前应用运行', async (平台, 地址) => {
    const 环境 = 准备({ 平台 })
    try {
      await 环境.服务.检查()
      expect(环境.请求.mock.calls[0][0]).toContain(`platform=${平台}`)
      expect(await 环境.服务.安装({ ...新版, url: 地址 })).toEqual({ 已打开下载: true })
      expect(环境.打开外部).toHaveBeenCalledWith(地址)
      expect(环境.启动安装程序).not.toHaveBeenCalled()
      expect(环境.退出).not.toHaveBeenCalled()
    } finally { 环境.清理() }
  })

  it.each(['macos-arm64', 'macos-intel'])('macOS %s 拒绝其他平台、明文或带凭据的安装包地址', async 平台 => {
    const 环境 = 准备({ 平台 })
    try {
      for (const url of [新版.url, 'http://example.com/app.dmg', 'https://admin:password@example.com/app.dmg', 'file:///tmp/app.dmg']) {
        await expect(环境.服务.安装({ ...新版, url })).rejects.toThrow('macOS 更新地址必须指向 DMG 安装包')
      }
      expect(环境.打开外部).not.toHaveBeenCalled()
    } finally { 环境.清理() }
  })

  it('sha256 与发布记录不一致时拒绝安装、删除下载文件、不启动安装程序', async () => {
    const 环境 = 准备()
    try {
      await expect(环境.服务.安装({ ...新版, sha256: 'b'.repeat(64) })).rejects.toThrow('安装包校验失败：sha256 与发布记录不一致，已拒绝安装')
      expect(环境.启动安装程序).not.toHaveBeenCalled()
      expect(环境.退出).not.toHaveBeenCalled()
      const 残留 = fs.readdirSync(环境.临时目录, { recursive: true }).filter(名称 => String(名称).endsWith('.exe'))
      expect(残留).toEqual([])
    } finally { 环境.清理() }
  })

  it('字节数不一致或超出时拒绝安装', async () => {
    const 环境 = 准备({ 安装包: Buffer.concat([安装包, Buffer.from('多余内容')]) })
    try {
      await expect(环境.服务.安装(新版)).rejects.toThrow('安装包校验失败：文件大小与发布记录不一致，已拒绝安装')
      expect(环境.启动安装程序).not.toHaveBeenCalled()
    } finally { 环境.清理() }
  })

  it('缺少校验值或地址不是 https 时不下载', async () => {
    const 环境 = 准备()
    try {
      await expect(环境.服务.安装({ ...新版, sha256: null })).rejects.toThrow('发布记录缺少安装包校验值，已拒绝安装')
      await expect(环境.服务.安装({ ...新版, url: 'http://example.com/a.exe' })).rejects.toThrow('安装包地址无效，已拒绝下载')
      expect(环境.请求).not.toHaveBeenCalled()
    } finally { 环境.清理() }
  })

  it('校验一致后启动安装程序并退出应用', async () => {
    const 环境 = 准备()
    try {
      const 结果 = await 环境.服务.安装(新版)
      expect(结果).toEqual({ 已启动安装: true })
      const 文件 = 环境.启动安装程序.mock.calls[0][0]
      expect(path.basename(文件)).toBe('seal-office-setup-2.7.1.exe')
      expect(fs.readFileSync(文件)).toEqual(安装包)
      await new Promise(resolve => setTimeout(resolve, 5))
      expect(环境.退出).toHaveBeenCalledOnce()
    } finally { 环境.清理() }
  })

  it('商店版打开微软商店链接，不下载安装包', async () => {
    const 环境 = 准备({ 平台: 'windows-store' })
    try {
      expect(await 环境.服务.安装({ version: '2.7.1', url: 'ms-windows-store://pdp/?productid=9NGPL705R5Z3' })).toEqual({ 已打开商店: true })
      expect(环境.打开外部).toHaveBeenCalledWith('ms-windows-store://pdp/?productid=9NGPL705R5Z3')
      expect(环境.请求).not.toHaveBeenCalled()
      await expect(环境.服务.安装({ version: '2.7.1', url: 'file:///C:/a.exe' })).rejects.toThrow('无法打开微软商店，请手动在商店中搜索海豹办公')
    } finally { 环境.清理() }
  })

  it('首次连接失败后重试一次，仍失败才报告无法连接', async () => {
    const 临时目录 = fs.mkdtempSync(path.join(os.tmpdir(), 'seal-update-retry-'))
    let 次数 = 0
    const 请求 = vi.fn(async () => { 次数 += 1; throw new Error('ECONNRESET') })
    const 服务 = 创建更新服务({ 当前版本: '2.7.0', 平台: 'windows', 获取服务地址: () => 'https://seal.xingmasoft.com/api', 请求, 临时目录, 启动安装程序: vi.fn(), 退出: vi.fn(), 打开外部: vi.fn() })
    await expect(服务.检查('stable')).rejects.toThrow('无法连接更新服务')
    expect(请求).toHaveBeenCalledTimes(2)
    fs.rmSync(临时目录, { recursive: true, force: true })
  })
})
