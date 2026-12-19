// 智能助手输入框底部对齐真实渲染校验：使用 Electron 离屏窗口加载实际组件与样式，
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
        return { outerBorder: getComputedStyle(composer).borderTopWidth, empty: layout.classList.contains('assistant-drawer__layout--empty'), layout: area, composer: c,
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
    for (const theme of ['浅色', '深色']) for (const [width, height, mobile] of [[1280, 900, false], [1024, 768, false], [1280, 600, false], [390, 844, true], [360, 640, true]]) {
      win.setContentSize(width, height)
      await js(`document.documentElement.dataset.sealPlatform = ${mobile ? "'app'" : "''"}; window.start(${JSON.stringify(theme)})`)
      await frame()
      const launcher = '.assistant-mobile-launcher'
      await js(`document.querySelector(${JSON.stringify(launcher)}).click()`)
      await wait("!!document.querySelector('.assistant-empty') && !!document.querySelector('.assistant-composer')")
      await js('new Promise(r=>setTimeout(r,450))')
      await frame()
      const before = await js('measure()')
      assert.equal(before.outerBorder, '0px', '输入区只能有一层边框')
      assert.ok(before.composer.width >= before.layout.width - 12 && before.composer.height >= 100, '输入区应接近面板全宽并保留足够输入高度')
      assert.equal(before.empty, false, 'Empty layout no longer lifts composer with a special marker')
      assert.equal(before.overflow, false, 'No horizontal overflow')
      const emptyGap = before.layout.bottom - before.composer.bottom
      assert.ok(emptyGap >= 8 && emptyGap <= 24, 'Empty composer stays bottom-aligned with a small bottom gap: ' + JSON.stringify({ emptyGap, before }))
      const leftGap = before.composer.left - before.layout.left, rightGap = before.layout.right - before.composer.right
      assert.ok(Math.abs(leftGap - rightGap) <= 2 && leftGap >= 0 && leftGap <= 6, 'Composer stays horizontally centered: ' + JSON.stringify({ leftGap, rightGap }))
      if (theme === '浅色' && !mobile) fs.writeFileSync(path.join(output, `empty-${width}x${height}.png`), (await win.webContents.capturePage()).toPNG())
      await js(`(()=>{const e=document.querySelector('.assistant-composer__input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'第一行\\n第二行\\n第三行');e.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await js('new Promise(r=>setTimeout(r,200))')
      await frame()
      const multi = await js('measure()')
      assert.ok(multi.composer.height > before.composer.height - 1, 'Multiline input grows naturally: ' + JSON.stringify({ beforeComposer: before.composer, multiComposer: multi.composer, multi }))
      const multiGap = multi.layout.bottom - multi.composer.bottom
      assert.ok(Math.abs(multiGap - emptyGap) <= 1, 'Multiline composer keeps the same bottom gap: ' + JSON.stringify({ multiGap, emptyGap, multi }))
      await js(`window.start(${JSON.stringify(theme)}, false)`)
      await frame()
      await js(`document.querySelector('.assistant-mobile-launcher').click()`)
      await wait("!!document.querySelector('.assistant-message') && !!document.querySelector('.assistant-drawer__layout')")
      await js('new Promise(r=>setTimeout(r,160))')
      await frame()
      const after = await js('measure()')
      assert.equal(after.empty, false)
      const bottomGap = after.layout.bottom - after.composer.bottom
      assert.ok(bottomGap >= 8 && bottomGap <= 24, 'Conversation composer docks to the bottom: ' + JSON.stringify({ bottomGap, after }))
      assert.ok(Math.abs(bottomGap - emptyGap) <= 1, 'Input keeps the same bottom gap before and after conversation: ' + JSON.stringify({ bottomGap, emptyGap, after }))
      if (theme === '浅色' && !mobile) fs.writeFileSync(path.join(output, `chat-${width}x${height}.png`), (await win.webContents.capturePage()).toPNG())
      cases.push({ theme, width, height, mobile, before, multi, after, emptyBottomGap: emptyGap, multiBottomGap: multiGap, bottomGap, leftGap, rightGap })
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
