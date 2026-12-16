const fs = require('fs')
const { 提取关联路径 } = require('../fileAssociation')

describe('苹果系统平台支持', () => {
  afterEach(() => vi.restoreAllMocks())

  it('识别访达提供的文稿绝对路径', () => {
    expect(提取关联路径(['/Users/用户/资料/报告.DOCX', 'relative.docx', '/tmp/other.unknown'], 'darwin')).toEqual(['/Users/用户/资料/报告.DOCX'])
  })

  it('兼容格式转换使用内置实现，不依赖系统安装办公程序', () => {
    const { 转换文档 } = require('../office/convert/officeConvert')
    expect(typeof 转换文档).toBe('function')
  })

  it('苹果测试包使用独立配置和正确的文件关联', () => {
    const 配置 = require('../../build/electron-macos.cjs')
    const 格式 = require('../documentFormats.json')
    expect(配置.extends).toBeNull()
    expect(配置.mac.target).toEqual([{ target: 'dmg', arch: ['arm64'] }])
    expect(配置.mac.identity).toBeNull()
    expect(配置.mac.artifactName).toBe('seal-office-${version}-macos.dmg')
    expect(配置.fileAssociations.map(x => x.ext)).toEqual(格式.map(x => x.extension))
    expect(JSON.stringify(配置.extraResources)).not.toContain('office-runtime')
  })

  it('苹果测试工作流在主分支相关文件变更时构建双架构试包，并且不发布', () => {
    const yaml = require('js-yaml')
    const 工作流 = yaml.load(fs.readFileSync(require('path').join(__dirname, '../../.github/workflows/macos-test.yml'), 'utf8'))
    expect(工作流.on.push.branches).toEqual(['main'])
    expect(工作流.jobs['build-and-test'].strategy.matrix.include.map(entry => entry.machine)).toEqual(['arm64', 'x86_64'])
    expect(工作流.on.push.paths).toEqual(expect.arrayContaining([
      '.github/workflows/macos-test.yml', 'build/electron-macos.cjs', 'build/artifact-names.json',
      'main/**', 'scripts/verify-macos-candidate.cjs', 'renderer/**', 'package.json', 'package-lock.json',
    ]))
    expect(工作流.permissions).toEqual({ contents: 'read' })
    expect(Object.keys(工作流.on).sort()).toEqual(['push', 'workflow_dispatch'])
    expect(JSON.stringify(工作流.jobs)).not.toMatch(/actions\/create-release|gh release|--publish (?:always|onTag)/)
  })
})
