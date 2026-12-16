// 智能助手输入框居中真实渲染校验：使用 Electron 离屏窗口加载实际组件与样式，
// 不连接线上服务，不读写用户文档。用法：electron scripts/verify-assistant-center.cjs [输出目录]
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const root = path.resolve(__dirname, '..')
const output = path.resolve(process.argv[2] || path.join(root, '.upgrade-private', 'assistant-center'))
app.setPath('userData', path.join(output, 'profile'))
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  let win
  const cases = []
  try {
    fs.mkdirSync(output, { recursive: true })
    const entry = `
      import React from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
      import {App as AntdApp, ConfigProvider, theme as antdTheme} from 'antd';
      import {AppProvider} from './renderer/src/store'; import {SettingsProvider} from './renderer/src/store/settingsStore';
      import Assistant from './renderer/src/assistant/AiAssistant'; import {应用主题} from './renderer/src/styles/themes';
      const mount = createRoot(document.getElementById('root')); let finish;
      window.start = (theme, empty = true) => {
        flushSync(() => mount.render(null)); 应用主题(theme); window.chatCalls = 0;
        window.electronAPI = {
          backupLoad: async () => ({成功:true, 内容:null}), backupSave: async () => ({成功:true}), backupClear: async () => ({成功:true}),
          cloud: { invoke: async () => ({成功:true, 数据:{accountId:'isolated-center-check', verified:true, method:'phone'}}) },
          ai: {
            getConfig: async () => ({成功:true, 数据:{名称:'测试模型', 服务商:'custom', 地址:'https://example.com/chat', 模型:'test', 已配置密钥:false, 上下文令牌:131072}}),
            getSession: async () => ({成功:true, 数据: empty ? null : {摘要:'', 计划:[], 压缩次数:0, 显示消息:[{角色:'user', 内容:'你好'}, {角色:'assistant', 内容:'已收到'}]}}),
            onStream: () => () => {}, onToolCall: () => () => {}, clearSession: async () => ({成功:true}),
            chat: () => { window.chatCalls++; return new Promise(resolve => { finish = resolve }) },
          },
        };
        const dark = theme === '深色';
        flushSync(() => mount.render(<SettingsProvider><ConfigProvider theme={{algorithm:dark?antdTheme.darkAlgorithm:antdTheme.defaultAlgorithm, token:{colorPrimary:dark?'#4A90E2':'#2B6CF6'}}} button={{autoInsertSpace:false}}><AntdApp><AppProvider><Assistant/></AppProvider></AntdApp></ConfigProvider></SettingsProvider>));
      };
      window.complete = () => finish ? finish({成功:true, 数据:{内容:'已收到'}}) : null;
      window.measure = () => {
        const rect = el => { const r = el.getBoundingClientRect(); return {left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:r.width, height:r.height} };
        const layout = document.querySelector('.assistant-drawer__layout');
        const work = document.querySelector('.assistant-drawer__work');
        const composer = document.querySelector('.assistant-drawer__composer');
        const composerBox = document.querySelector('.assistant-composer');
        const controls = document.querySelector('.assistant-mobile-controls');
        const area = rect(layout), c = rect(composerBox), w = rect(work);
        return { empty: layout.classList.contains('assistant-drawer__layout--empty'), layout: area, composer: c,
          group: { top: w.top, bottom: rect(composer).bottom }, controls: controls ? rect(controls) : null,
          rows: document.querySelector('.assistant-composer__input')?.getAttribute('rows'),
          placeholder: document.querySelector('.assistant-composer__input')?.placeholder,
          modal: (()=>{const m=document.querySelector('.assistant-mobile-modal');return m?{style:m.getAttribute('style'),rect:rect(m)}:null})(), overflow: document.documentElement.scrollWidth > innerWidth, viewport: {width: innerWidth, height: innerHeight, dpr: devicePixelRatio}, textareas: document.querySelectorAll('textarea').length };
      };
    `
    await require('esbuild').build({
      stdin: { contents: entry, resolveDir: root, loader: 'tsx' }, bundle: true, platform: 'browser',
      loader: { '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl', '.webp': 'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"', __APP_VERSION__: '"verification"' },
      outfile: path.join(output, 'center.js'),
    })
    const css = [
      fs.readFileSync(path.join(root, 'renderer/src/styles.css'), 'utf8'),
      fs.readFileSync(path.join(root, 'renderer/src/assistant/assistant.css'), 'utf8'),
      fs.readFileSync(path.join(root, 'renderer/src/styles/flatDesktop.css'), 'utf8'),
    ].join('\n')
    fs.writeFileSync(path.join(output, 'center.html'), `<!doctype html><meta charset="utf-8"><style>${css}</style><div id="root"></div><script src="center.js"></script>`)
    win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { offscreen: true, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false } })
    const errors = []
    win.webContents.on('console-message', (_event, level, message) => { if (level >= 2) console.log('PAGE', level, message); if (level >= 3) errors.push(message) })
    await win.loadFile(path.join(output, 'center.html'))
    const js = code => win.webContents.executeJavaScript(code)
    const frame = () => js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    const wait = async condition => { const end = Date.now() + 8000; while (!await js(condition)) { assert.ok(Date.now() < end, condition); await frame() } }
    for (const theme of ['浅色', '深色']) for (const [width, height, mobile] of [[1280, 900, false], [1024, 768, false], [390, 844, true]]) {
      win.setContentSize(width, height)
      await js(`document.documentElement.dataset.sealPlatform = ${mobile ? "'app'" : "''"}; window.start(${JSON.stringify(theme)})`)
      await frame()
      const launcher = '.assistant-mobile-launcher'
      await js(`document.querySelector(${JSON.stringify(launcher)}).click()`)
      await wait("!!document.querySelector('.assistant-empty') && !!document.querySelector('.assistant-composer')")
      await js('new Promise(r=>setTimeout(r,450))')
      await frame()
      const before = await js('measure()')
      assert.equal(before.empty, true, 'Empty conversation uses centered layout')
      assert.equal(before.overflow, false, 'No horizontal overflow')
      const areaTop = before.controls ? before.controls.bottom : before.layout.top
      const center = (before.group.top + before.group.bottom) / 2, target = (areaTop + before.layout.bottom) / 2
      assert.ok(Math.abs(center - target) <= 3, 'Empty welcome block and composer are vertically centered: ' + JSON.stringify({ before, center, target }))
      const leftGap = before.composer.left - before.layout.left, rightGap = before.layout.right - before.composer.right
      assert.ok(Math.abs(leftGap - rightGap) <= 2 && leftGap > 8, 'Composer stays horizontally centered: ' + JSON.stringify({ leftGap, rightGap }))
      if (theme === '浅色' && !mobile) fs.writeFileSync(path.join(output, `empty-${width}.png`), (await win.webContents.capturePage()).toPNG())
      await js(`(()=>{const e=document.querySelector('.assistant-composer__input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'第一行\\n第二行\\n第三行');e.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await js('new Promise(r=>setTimeout(r,200))')
      await frame()
      const multi = await js('measure()')
      assert.ok(multi.composer.height > before.composer.height - 1, 'Multiline input grows naturally: ' + JSON.stringify({ beforeComposer: before.composer, multiComposer: multi.composer, multi }))
      const multiCenter = (multi.group.top + multi.group.bottom) / 2, multiTarget = (areaTop + multi.layout.bottom) / 2
      assert.ok(Math.abs(multiCenter - multiTarget) <= 3, 'Multiline composer stays centered: ' + JSON.stringify({ multi, multiCenter, multiTarget }))
      await js(`window.start(${JSON.stringify(theme)}, false)`)
      await frame()
      await js(`document.querySelector('.assistant-mobile-launcher').click()`)
      await wait("!!document.querySelector('.assistant-message') && !!document.querySelector('.assistant-drawer__layout')")
      await js('new Promise(r=>setTimeout(r,160))')
      await frame()
      const after = await js('measure()')
      assert.equal(after.empty, false)
      const bottomGap = after.layout.bottom - after.composer.bottom
      assert.ok(bottomGap >= 5 && bottomGap <= 30, 'Composer docks to the bottom after a conversation starts: ' + JSON.stringify({ bottomGap, after }))
      if (theme === '浅色' && !mobile) fs.writeFileSync(path.join(output, `chat-${width}.png`), (await win.webContents.capturePage()).toPNG())
      cases.push({ theme, width, height, mobile, before, multi, after, centerDelta: Math.abs(center - target), leftGap, rightGap, bottomGap })
    }
    assert.deepEqual(errors, [], 'No console errors')
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ passed: true, cases }, null, 2))
    console.log(JSON.stringify({ passed: true, cases: cases.length, output }))
    win.destroy(); app.exit(0)
  } catch (error) {
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ passed: false, error: error.message, cases }, null, 2))
    console.error(error); win?.destroy(); app.exit(1)
  }
})
