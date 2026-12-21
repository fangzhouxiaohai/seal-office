// Record actual production UI input into isolated demonstration storage.
// Only file-picker selection and a denied fullscreen host are fixtures; codecs,
// editing, formula evaluation, save/reopen, reading and diagram models are real.
const {app,BrowserWindow,net,clipboard,nativeImage}=require('electron')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict')
const {spawn,spawnSync}=require('node:child_process')
const {createZoteroLocalApi}=require('../../main/zotero/localApi')
// 旧 Node 云服务及其进程内夹具已删除；PC 版云分享场景需先改接本地 seal-server 实例后才能录制。
const createLocalCollaborationFixture=async()=>{throw new Error('云分享演示场景依赖的旧 Node 云服务夹具已删除，请先改用本地 seal-server 实例再录制 --pc-current')}
const {createShareLinkService}=require('../../main/cloud/shareLink')
const {randomUUID}=require('node:crypto')
const {verifyDeployedWebRecordingSource,fetchPublicUpdate,updatePath,updateEndpoint}=require('./tutorial-source.cjs')
const root=path.resolve(__dirname,'../..'),version=require('../../package.json').version
const pcCurrent=process.argv.includes('--pc-current')
// --dry-run：无配音试录，用占位时长、跳过成品与线上更新核对，只用于检查画面与断言，产物带 dryrun 标记，不能作为成片。
const dryRun=process.argv.includes('--dry-run')
const promoCloudApi=require('./promo-cloud.cjs')
const candidatePaths=require('./candidate-paths.cjs').promoPaths(root,version)
const versionPlan=path.join(root,'docs/promo','current-storyboard-'+version+'.json')
const plan=pcCurrent?require('../../docs/promo/pc-current-storyboard.json'):fs.existsSync(versionPlan)?require(versionPlan):require('../../docs/promo/current-storyboard.json'),out=candidatePaths.output,work=path.join(out,'work-'+version+'-tutorial')
const voices=(()=>{const file=path.join(work,'voice.json');if(fs.existsSync(file)&&!dryRun)return JSON.parse(fs.readFileSync(file,'utf8')).clips
  if(!dryRun)throw Error('缺少配音 voice.json，请先运行 tutorial-voice.py')
  // 占位时长：约每秒 4.3 个字，仅用于试录
  return ['pc','android'].flatMap(platform=>(plan[platform]||[]).map(s=>({platform,id:s.id,seconds:Math.round(s.narration.length/4.3*10)/10,file:'dry-run-silent'})))})()
const requested=process.argv.find(a=>a.startsWith('--platform='))?.split('=')[1]
const probe=process.argv.find(a=>a.startsWith('--probe='))?.split('=')[1]
const ffmpeg=spawnSync('python',['-c','import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8',windowsHide:true}).stdout.trim()
assert(fs.existsSync(ffmpeg),'FFmpeg runtime missing')
app.setPath('userData',path.join(work,'profile-'+process.pid));app.disableHardwareAcceleration();app.commandLine.appendSwitch('force-device-scale-factor','1')
if(!global.fetch)global.fetch=net.fetch.bind(net)
const pause=ms=>new Promise(r=>setTimeout(r,ms)),sha=p=>require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const artifact=platform=>platform==='android'?candidatePaths.androidApk:candidatePaths.webZip
const webRoot=path.resolve(process.env.SEAL_PROMO_WEB_ROOT||path.join(root,'mobile/unpackage/web'))
const mobileRoot=pcCurrent||requested==='pc'?null:dryRun?path.resolve(process.env.SEAL_PROMO_ANDROID_ROOT||webRoot):require('./android-source.cjs').verifyAndroidRecordingSource(
  process.env.SEAL_PROMO_ANDROID_ROOT||path.join(root,'android-studio/app/src/main/assets/apps/__UNI__B52B65B/www/static/office'),
  artifact('android'),version)
// 分镜声明 cloud:true 时连接本机隔离云服务（seal-server 测试类路径演示启动器）
const useCloud=pcCurrent||plan.cloud===true
const visible="e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden]')&&!e.closest('.ant-modal-wrap[style*=\"display: none\"]')"
const sel=s=>`[...document.querySelectorAll(${JSON.stringify(s)})].filter(${visible})[0]`
const btn=(label,scope='document')=>`[...${scope}.querySelectorAll('button,[role="tab"]')].filter(${visible}).find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)}||e.textContent.replace(/\\s/g,'')===${JSON.stringify(label.replace(/\s/g,''))})`
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{let server,win,recording,loop,encoder,cloudFixture,cloudClient,shareLinks,originalClipboard,promoCloud,cloudInvoke,demoFolders
try{
 fs.mkdirSync(work,{recursive:true})
 const webEvidence=!pcCurrent&&!dryRun&&requested!=='android'?await verifyDeployedWebRecordingSource(webRoot,version):null
 const updateQueries=[]
 if(!pcCurrent&&!probe&&!dryRun){
  const platforms=requested==='pc'?[]:['android']
  await Promise.all(platforms.map(async platform=>{
    const url=new URL(updateEndpoint)
    url.search=new URLSearchParams({platform,version,channel:'stable'})
    const result=await fetchPublicUpdate(url,'GET',version)
    assert(result.status===200&&result.hasUpdate===false,
      `线上更新服务尚未确认 ${platform} ${version} 为最新版本（HTTP ${result.status}）`)
  }))
 }
 if(!pcCurrent&&useCloud)promoCloud=await promoCloudApi.启动隔离云服务(work)
 if(pcCurrent)originalClipboard={text:clipboard.readText(),image:clipboard.readImage()}
 if(pcCurrent){cloudFixture=await createLocalCollaborationFixture(null,{clients:false});cloudClient=await cloudFixture.client('13800111001');shareLinks=createShareLinkService(cloudClient);const saved=await cloudClient.save({linkId:randomUUID(),name:'项目计划-分享演示.txt',data:Buffer.from('项目计划分享链接演示资料。此文件仅用于本地隔离录制。').toString('base64')});assert.equal(saved.statuses[saved.id],'云端已保存')}
 const zotero=createZoteroLocalApi()
 server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost')
  if(!pcCurrent&&u.pathname===updatePath){
    try{
      const result=await fetchPublicUpdate(u,req.method,version)
      updateQueries.push({endpoint:updateEndpoint,platform:u.searchParams.get('platform'),version:u.searchParams.get('version'),channel:u.searchParams.get('channel'),status:result.status,hasUpdate:result.hasUpdate,receivedAt:new Date().toISOString()})
      res.writeHead(result.status,{'Content-Type':'application/json'});res.end(result.body)
    }catch(error){
      updateQueries.push({endpoint:updateEndpoint,platform:u.searchParams.get('platform'),version,status:502,error:error.message})
      res.writeHead(502,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'连接线上更新服务失败'}))
    }
    return
  }
  if(u.pathname==='/api/clipboard'){if(!pcCurrent){res.writeHead(404);res.end();return}let body='';req.on('data',chunk=>{body+=chunk;if(body.length>200000)req.destroy()});req.on('end',()=>{try{const value=JSON.parse(body).text;if(typeof value!=='string')throw Error('复制文字无效');clipboard.writeText(value);res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({成功:true}))}catch(error){res.writeHead(400);res.end(error.message)}});return}if(u.pathname==='/api/cloud'){if(!useCloud){res.writeHead(404);res.end();return}let body='';req.on('data',chunk=>body+=chunk);req.on('end',async()=>{try{const {action,input}=JSON.parse(body);if(cloudInvoke){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(await cloudInvoke(action,input)));return}const allowed={status:()=>cloudClient.status(),list:()=>cloudClient.list(),pending:()=>cloudClient.pending(),shareLinkCreate:()=>shareLinks.shareLinkCreate(input),shareLinkList:()=>shareLinks.shareLinkList()};if(!allowed[action])throw Error('录制环境不支持此云操作');const data=await allowed[action]();res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({成功:true,数据:data}))}catch(error){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({成功:false,错误:error.message}))}});return}if(u.pathname==='/api/zotero'){if(!pcCurrent){res.writeHead(404);res.end();return}zotero.列条目({关键词:'海豹办公二点六演示文献',上限:5}).then(data=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({成功:true,数据:data}))}).catch(error=>{res.writeHead(502,{'Content-Type':'application/json'});res.end(JSON.stringify({成功:false,错误:error.message}))});return}if(u.pathname.startsWith('/api/')){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({version:1,collaboration:1,realtime:1,diagramRealtime:1,passwordAuth:1,accountDeletion:1,sms:false}));return}
  const base=u.pathname.startsWith('/android/')?mobileRoot:webRoot,file=path.resolve(base,'.'+decodeURIComponent(u.pathname).replace(/^\/(?:pc|android)\//,'/').replace(/\/$/,'/index.html'))
  if(!file.startsWith(base+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
  if(useCloud&&path.basename(file)==='index.html'){const inject=`<script>Object.defineProperty(window,'electronAPI',{configurable:true,get(){return this.__tutorialBridge},set(api){${pcCurrent?'':'if(api.cloud)api.cloud.invoke=async(action,input)=>{const r=await fetch(\'/api/cloud\',{method:\'POST\',headers:{\'Content-Type\':\'application/json\'},body:JSON.stringify({action,input})});return r.json()};this.__tutorialBridge=api;return;'}api.zotero.invoke=async()=>{const r=await fetch('/api/zotero');return r.json()};api.cloud.invoke=async(action,input)=>{const r=await fetch('/api/cloud',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,input})});return r.json()};this.__tutorialBridge=api}})</script>`;res.writeHead(200,{'Content-Type':'text/html'});res.end(fs.readFileSync(file,'utf8').replace('<script type="module"',inject+'<script type="module"'));return}
  res.writeHead(200,{'Content-Type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ttf':'font/ttf'})[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res)
 });await new Promise(r=>server.listen(0,'127.0.0.1',r))
 for(const platform of requested?[requested]:(pcCurrent?['pc']:['pc','android'])){
  assert(['pc','android'].includes(platform))
  // 每个画幅使用独立的演示账号与初始演示文件，互不影响
  if(promoCloud){cloudClient=await promoCloudApi.准备演示账号(promoCloud,work,platform==='android'?'13800138001':'13800138000');demoFolders=await promoCloudApi.写入演示文件(cloudClient);cloudInvoke=promoCloudApi.云调用通道(cloudClient)}
  const mobile=platform==='android',width=mobile?432:1600,height=mobile?708:820,base=mobile?mobileRoot:webRoot
  const build=JSON.parse(fs.readFileSync(base+'/build-info.json','utf8'));assert.equal(build.desktopVersion,version)
  const entry=mobile&&fs.existsSync(base+'/office.js')?'office.js':fs.readFileSync(base+'/index.html','utf8').match(/src="\.\/(assets\/index-[^"]+\.js)"/)[1]
  const directCapture=mobile||process.platform==='darwin'||!pcCurrent&&fs.existsSync(versionPlan)
  win=new BrowserWindow({show:directCapture,title:'海豹办公 · 操作教程录制',useContentSize:true,width,height,webPreferences:{partition:'tutorial-'+platform+'-'+process.pid,offscreen:!directCapture,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});win.setContentSize(width,height);win.removeMenu()
  const wc=win.webContents,errors=[],assertions=[],actions=[],steps=[];let frame=null,frames=0,activeStep=null,running=false,cursor={x:width*.55,y:height*.58}
  wc.setFrameRate(30);wc.on('paint',(_event,_dirty,image)=>{const size=image.getSize();if(size.width===width&&size.height===height)frame=image.toBitmap()})
  let captureBusy=false;const captureTimer=directCapture?setInterval(async()=>{if(captureBusy||!win||win.isDestroyed())return;captureBusy=true;try{const shot=await win.capturePage();if(!shot.isEmpty()){let bitmap=shot.resize({width,height}).toBitmap({scaleFactor:1});if(bitmap.length!==width*height*4)bitmap=nativeImage.createFromBuffer(shot.toPNG()).resize({width,height}).toBitmap();if(bitmap.length===width*height*4)frame=bitmap}}catch{}finally{captureBusy=false}},65):null
  wc.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message)})
  if(pcCurrent){wc.session.setPermissionCheckHandler((_contents,permission)=>['clipboard-read','clipboard-sanitized-write'].includes(permission));wc.session.setPermissionRequestHandler((_contents,permission,callback)=>callback(['clipboard-read','clipboard-sanitized-write'].includes(permission)))}
  wc.on('will-prevent-unload',e=>e.preventDefault());wc.session.on('will-download',(_e,item)=>item.cancel())
  const ev=async code=>{const value=await wc.executeJavaScript(`(async()=>{try{return{value:await(${code})}}catch(e){return{error:e.stack}}})()`,true);if(value.error)throw Error(value.error+'\n'+code.slice(0,180));return value.value}
  const until=async(code,label,timeout=20000)=>{const begin=Date.now();while(Date.now()-begin<timeout){if(await ev(code))return;await pause(100)}throw Error('UI condition: '+label)}
  const check=async(code,label)=>{assert(await ev(code),label);assertions.push({step:activeStep,label,passed:true,frame:frames})}
  const log=(type,data={})=>actions.push({step:activeStep,type,frame:frames,seconds:frames/20,...data})
  await win.loadURL('http://127.0.0.1:'+server.address().port+'/'+platform+'/');await until(`!!window.electronAPI&&!!document.querySelector('.wps-app')`,'production app ready')
  if(directCapture){wc.focus();wc.debugger.attach('1.3')}
  if(mobile)await wc.debugger.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
  await ev(`(()=>{
    const style=document.createElement('style');style.textContent=
      '#tutorial-overlay{position:fixed;inset:0;z-index:2147483647;pointer-events:none!important;contain:strict}' +
      '#tutorial-target{position:absolute;border:2px solid #a855f7;border-radius:7px;box-shadow:0 0 0 2px #c084fc55,0 0 14px 5px #a855f780,inset 0 0 5px #a855f71a;opacity:0;transition:opacity .18s;pointer-events:none}' +
      '.tutorial-current-target{outline:2px solid #a855f7!important;outline-offset:2px!important;box-shadow:0 0 0 2px #c084fc55,0 0 14px 5px #a855f770!important}' +
      '#tutorial-cursor{position:absolute;width:26px;height:32px;filter:drop-shadow(0 2px 2px #30104d66);transform:translate(0px,0px)}' +
      '.tutorial-ring{position:absolute;width:28px;height:28px;margin:-14px;border:2px solid #a855f7;border-radius:50%;box-shadow:0 0 12px #a855f7;animation:tutorial-click .9s ease-out forwards}' +
      '.tutorial-touch{position:absolute;width:24px;height:24px;margin:-12px;background:#a855f733;border:2px solid #a855f7;border-radius:50%;box-shadow:0 0 13px #a855f7}' +
      '@keyframes tutorial-click{from{transform:scale(.45);opacity:.95}to{transform:scale(2.2);opacity:0}}' +
      '@media(prefers-reduced-motion:reduce){.tutorial-ring{animation:none;opacity:.5}#tutorial-target{transition:none}}';document.head.append(style);
    const overlay=document.createElement('div');overlay.id='tutorial-overlay';overlay.setAttribute('aria-hidden','true');overlay.innerHTML='<div id="tutorial-target"></div><div id="tutorial-cursor"><svg width="26" height="32" viewBox="0 0 26 32"><path d="M3 2L3 25L9 20L14 30L19 27L14 18L23 17Z" fill="white" stroke="#7e22ce" stroke-width="2.2" stroke-linejoin="round"/></svg></div>';document.body.append(overlay);
    window.__tutorialCursor=(x,y)=>{document.getElementById('tutorial-cursor').style.transform='translate('+x+'px,'+y+'px)'};
    window.__tutorialRing=(x,y)=>{const ring=document.createElement('i');ring.className='tutorial-ring';ring.style.left=x+'px';ring.style.top=y+'px';overlay.append(ring);setTimeout(()=>ring.remove(),1000)};
    window.__tutorialFocus=(rect)=>{const t=document.getElementById('tutorial-target');if(!rect){t.style.opacity='0';return};Object.assign(t.style,{left:rect.x+'px',top:rect.y+'px',width:rect.width+'px',height:rect.height+'px',opacity:'1'})};
    window.__tutorialMark=(element)=>{document.querySelectorAll('.tutorial-current-target').forEach(n=>n.classList.remove('tutorial-current-target'));window.__tutorialFocus(null);if(element)element.classList.add('tutorial-current-target')};
    document.addEventListener('input',event=>{if(!(event.target instanceof Element)||!event.target.closest('.wps-editor-canvas__content'))return;const node=getSelection()?.anchorNode,element=node instanceof Element?node:node?.parentElement;window.__tutorialMark(element?.closest('p,h1,h2,h3,h4,li')||event.target)},true);
    window.__tutorialTouches=(points)=>{overlay.querySelectorAll('.tutorial-touch').forEach(n=>n.remove());for(const p of points){const n=document.createElement('i');n.className='tutorial-touch';n.style.left=p.x+'px';n.style.top=p.y+'px';overlay.append(n)}};
    window.__tutorialSaveCalls=[];const a=window.electronAPI,save=a.saveToFile.bind(a),dialog=a.showSaveDialog.bind(a);
    ${pcCurrent?"a.zotero.invoke=async()=>{const r=await fetch('/api/zotero');return r.json()};":''}
    ${useCloud?"a.cloud.invoke=async(action,input)=>{const r=await fetch('/api/cloud',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,input})});return r.json()};":''}
    ${pcCurrent?"Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{const r=await fetch('/api/clipboard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});if(!r.ok)throw Error('剪贴板写入失败')}});":''}
    a.showSaveDialog=async(...args)=>dialog(window.__tutorialSaveName||args[0],...args.slice(1));
    a.saveToFile=async(...args)=>{const r=await save(...args);window.__tutorialSaveCalls.push({path:args[0],success:r.成功});return r};
    return true
  })()`)
  const fixture=await ev(`(async()=>{const a=window.electronAPI,out={},sheet=await a.office.writeXlsx({工作表:[{名称:'项目预算',数据:[['项目','数量','单价','预算'],['设计资料',3,120,360],['产品演示',2,480,960],['渠道培训',4,260,1040],['合计','','','']]}]}),word=await a.office.writeDocx({段落:[{类型:'段落',级别:1,对齐:'左',列表:'无',文字:[{文本:'每周工作计划 · 阅读示例',加粗:true}]},...Array.from({length:22},(_,i)=>({类型:'段落',级别:0,对齐:'左',列表:'无',文字:[{文本:(i+1)+'．整理项目资料，核对预算，准备团队汇报。明确本周目标，记录具体行动，逐项跟进完成情况。',字号:14}]}))],未覆盖:[]});for(const [id,result,name]of [['sheet',sheet,'项目预算.xlsx'],['reading',word,'阅读示例.docx']]){if(!result.成功)throw Error(result.错误);const p=await a.showSaveDialog(name),r=await a.saveToFile(p,result.数据,'二进制');if(!r.成功)throw Error(r.错误);out[id]=p}window.__tutorialSaveCalls=[];return out})()`)
  const focus=async(expr,label,scroll=true)=>{
    const rect=await ev(`(()=>{const e=${expr};if(!e)throw Error('Missing target: '+${JSON.stringify(label)});if(e.disabled)throw Error('Disabled: '+${JSON.stringify(label)});${scroll?"e.scrollIntoView({block:'nearest',inline:'nearest'});":''}const r=e.getBoundingClientRect(),x=Math.max(2,r.left),y=Math.max(2,r.top),right=Math.min(innerWidth-2,r.right),bottom=Math.min(innerHeight-2,r.bottom);if(right<=x||bottom<=y)throw Error('Target outside viewport: '+${JSON.stringify(label)});const rect={x:x-2,y:y-2,width:right-x+4,height:bottom-y+4};window.__tutorialMark(e);return {...rect,cx:(x+right)/2,cy:(y+bottom)/2}})()`)
    log('highlight',{label,rect});return rect
  }
  const sendMouse=async(type,x,y,button='none',clickCount=0)=>{
    if(process.platform==='darwin'&&!mobile){
      const eventType={mouseDown:'mousePressed',mouseUp:'mouseReleased',mouseMove:'mouseMoved'}[type]
      await wc.debugger.sendCommand('Input.dispatchMouseEvent',{type:eventType,x,y,button,clickCount,buttons:Number(button==='left'&&type!=='mouseUp')})
    }else wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),...(button==='left'?{button}:{}),...(clickCount?{clickCount}:{})})
  }
  const move=async(x,y,ms=350)=>{const from={...cursor},count=Math.max(2,Math.ceil(ms/35));for(let i=1;i<=count;i++){const k=i/count,t=k*k*(3-2*k);cursor={x:from.x+(x-from.x)*t,y:from.y+(y-from.y)*t};await ev(`window.__tutorialCursor(${cursor.x},${cursor.y})`);await sendMouse('mouseMove',cursor.x,cursor.y);await pause(ms/count)}}
  const tap=async(expr,label,count=1)=>{const r=await focus(expr,label);await move(r.cx,r.cy);await pause(180);await ev(`window.__tutorialRing(${r.cx},${r.cy})`);for(let i=0;i<count;i++){await sendMouse('mouseDown',r.cx,r.cy,'left',i+1);await pause(65);await sendMouse('mouseUp',r.cx,r.cy,'left',i+1);if(count>1)await pause(75)}log(count>1?'double-click':'click',{label,x:r.cx,y:r.cy});await pause(330)}
  const click=label=>tap(btn(label),label)
  const key=async(keyCode,modifiers=[])=>{const textEnter=keyCode==='Enter'&&await ev(`Boolean(document.activeElement?.isContentEditable)`);wc.sendInputEvent({type:'keyDown',keyCode,modifiers});if(textEnter)wc.sendInputEvent({type:'char',keyCode:'\r'});wc.sendInputEvent({type:'keyUp',keyCode,modifiers});await pause(120)}
  const type=async(expr,text,label,replace=false)=>{await tap(expr,label);if(replace){await key('A',['control']);await key('Backspace')}else if(await ev(`Boolean((${expr}).isContentEditable)`))await key('End',['control']);log('typing-start',{label,text});for(const c of text){if(c==='\n')await key('Enter');else{await wc.insertText(c);await pause(/[\u4e00-\u9fff]/.test(c)?65:90)}}log('typing',{label,text});await pause(280)}
  const home=async()=>{await tap(sel(mobile?'.seal-mobile-nav [aria-label="返回首页"]':'.wps-global-tabs__home'),'返回首页');await pause(250)}
  const newWord=async()=>{await home();if(mobile){await click('服务');await tap(sel('[data-document-type="word"]'),'新建文字文档')}else{await tap(sel('.wps-homesidebar__actions button:first-child'),'新建');await tap(`[...document.querySelectorAll('.wps-newdoc-option')].find(e=>e.querySelector('strong')?.textContent==='文字文档')`,'文字文档')};await until(`!!document.querySelector('.wps-editor-canvas__content')`,'new word')}
  const openFile=async(pathname,kind)=>{await home();await ev(`(()=>{window.electronAPI.showOpenDialog=async()=>${JSON.stringify(pathname)};return true})()`);await tap(mobile?btn('导入文件'):sel('.wps-homesidebar__actions button:nth-child(2)'),'打开 '+kind);await until(kind==='sheet'?`!!document.querySelector('[aria-label="公式栏"]')`:kind==='pdf'?`!!document.querySelector('.pdf-viewer__stage')`:`!!document.querySelector('.wps-editor-canvas__content')`,'open '+kind);await pause(350);if(await ev(`!!(${btn('我知道了')})`))await click('我知道了')}
  const save=async(name,saveAs=false)=>{const prior=await ev(`window.__tutorialSaveCalls.length`);await ev(`window.__tutorialSaveName=${JSON.stringify(name)}`);await click(saveAs?'另存为':'保存');await until(`window.__tutorialSaveCalls.length>${prior}&&window.__tutorialSaveCalls.at(-1).success`,'actual save succeeded');await pause(400);const value=await ev(`window.__tutorialSaveCalls.at(-1)`);assertions.push({step:activeStep,label:'native format save succeeded',passed:true,path:value.path});return value.path}
  const nav=async(keyName,label)=>{await home();if(mobile){await click('服务');await tap(sel('[data-nav-key="'+keyName+'"]'),label)}else await click(label);await pause(250)}
  const createProject=async(name,kind='脑图')=>{await click('新建'+kind+'项目');await until(`!!document.querySelector('#diagram-project-name')`,'project name');await type(sel('#diagram-project-name'),name,'项目名称',true);await click('创建项目');await until(`!!document.querySelector('[data-diagram-editor]')`,'project editor')}
  const templatePreview=async()=>{await home();await click(mobile?'模板':'演示模板市场');await until(`!!document.querySelector('.seal-market-grid article')`,'template market');await click('精选推荐');await until(`document.querySelectorAll('.seal-market-grid img').length>0&&[...document.querySelectorAll('.seal-market-grid img')].every(i=>i.complete&&i.naturalWidth>0)`,'loaded template pictures');await tap(sel('.seal-market-cover'),'预览演示模板');await until(`!!(${btn('使用并编辑副本')})`,'template preview');await pause(500)}
  const useTemplate=async()=>{await click('使用并编辑副本');await until(`!!document.querySelector('.wps-ppt-canvas')`,'editable deck');await focus(sel('.wps-ppt-canvas'),'可编辑的演示画布')}
  const formula=async()=>{await type(sel('[aria-label="名称框"]'),'D5','名称框选择 D5',true);await key('Enter');await type(sel('[aria-label="公式栏"]'),'=SUM(D2:D4)','输入求和公式',true);await key('Enter');await check(`document.querySelector('[data-地址="D5"]')?.textContent.includes('2360')`,'formula computed 2360');await focus(sel('[data-地址="D5"]'),'查看合计 2360')}
  const segment=label=>`[...document.querySelectorAll('.ant-segmented-item')].filter(${visible}).find(e=>e.textContent.trim()===${JSON.stringify(label)})`
  const brand=hex=>check(`getComputedStyle(document.documentElement).getPropertyValue('--brand').trim().toUpperCase()===${JSON.stringify(hex)}`,'skin brand colour '+hex)
  const hover=async(expr,label,ms=1600)=>{const r=await focus(expr,label);await move(r.cx,r.cy);log('hover',{label,x:r.cx,y:r.cy});await pause(ms);await move(r.cx,r.cy-90)}
  const switchState=(label,value)=>`(${btn(label)})?.getAttribute('aria-checked')===${JSON.stringify(String(value))}`
  const compact=`document.querySelector('.wps-app')?.dataset.compactWorkspace==='true'`
  const zoom=btn('恢复百分之百')
  const confirmZoom=async percent=>{
    const condition=`(${zoom})?.textContent.trim()===${JSON.stringify(percent+'%')}`
    await until(condition,'显示比例为 '+percent+'%')
    await check(condition,'显示比例为 '+percent+'%')
    await focus(zoom,'当前显示比例 '+percent+'%')
  }
  const settings=async({fromEditor=false}={})=>{
    if(fromEditor&&await ev(`!!(${btn('设置中心')})`)) await click('设置中心')
    else if(mobile){
      await click('我的')
      await tap(`[...document.querySelectorAll('.seal-mobile-profile__links button')].find(e=>e.textContent.startsWith('应用设置'))`,'应用设置')
    }else{
      await click('全局设置')
      await tap(`[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.textContent.trim()==='全局设置')`,'打开全局设置')
    }
    await until(`!!document.querySelector('.settings-page')`,'设置中心已打开')
  }
  const wordTab=`[...document.querySelectorAll('.wps-global-tab__select')].find(e=>e.querySelector('.wps-global-tab__name')?.textContent==='每周工作计划.sldoc')`
  const returnToWord=async()=>{
    await tap(wordTab,'返回每周工作计划')
    await until(`!!document.querySelector('.wps-editor-canvas__content')`,'返回同一份已保存文档')
  }
  const confirmCompact=async value=>{
    const condition=value
      ? `(${compact})&&!document.querySelector('.wps-titlebar,.wps-ribbon-group__name,.wps-ribbon-button__label')&&!!document.querySelector('.wps-ribbon-button[aria-label],.wps-ribbon-tab')`
      : `!(${compact})&&!!document.querySelector('.wps-titlebar')&&!!document.querySelector('.wps-ribbon-group__name,.wps-ribbon-button__label')`
    await until(condition,value?'简洁工作区保留工具':'完整标题和工具文字已恢复')
    await check(condition,value?'简洁工作区保留工具':'完整标题和工具文字已恢复')
    await focus(sel('.wps-ribbon-panel'),'当前工具区')
    const dimensions=await ev(`(()=>{
      const size=element=>{const {width,height}=element.getBoundingClientRect();return {width,height}}
      const buttonSize=element=>({label:element.getAttribute('aria-label')||element.title||element.textContent.trim(),...size(element)})
      const panel=document.querySelector('.wps-ribbon-panel')
      const navigation=[...document.querySelectorAll('.wps-workspace-navigation button')].map(buttonSize)
      const tools=[...panel.querySelectorAll('.wps-ribbon-button')].filter(${visible}).map(buttonSize)
      return {ribbon:size(panel),navigation,tools}
    })()`)
    log('display-layout',{compact:value,...dimensions})
  }
  let wordPath
  const operations={
    'skins-open':async()=>{await nav('skins','皮肤市场');await until(`document.querySelectorAll('.seal-skin-card').length===10`,'ten built-in skins');await focus(sel('.seal-skin-grid'),'内置皮肤')},
    'skins-apply':async()=>{await hover(btn('预览 深海蓝'),'临时预览深海蓝');await brand('#6A5CF5');await click('应用 深海蓝');await brand('#2563EB');await focus(sel('.seal-skin-card.is-active'),'当前使用深海蓝')},
    'skins-rules':async()=>{await tap(segment('开发规则'),'开发规则');await until(`!!document.querySelector('.seal-skin-rules')`,'skin rules');await focus(sel('.seal-skin-rules ol'),'皮肤格式与可读性规则');await pause(2600);await tap(segment('内置皮肤'),'内置皮肤');await click('应用 海豹紫');await brand('#6A5CF5')},
    'skins':async()=>{await nav('skins','皮肤市场');await until(`document.querySelectorAll('.seal-skin-card').length===10`,'ten built-in skins');await click('应用 樱花粉');await brand('#DB2777');await focus(sel('.seal-skin-card.is-active'),'当前使用樱花粉');await pause(2200);await click('应用 海豹紫');await brand('#6A5CF5')},
    'new-word':newWord,
    'word-title':async()=>{await type(sel('.wps-editor-canvas__content'),'每周工作计划','输入标题');await key('Enter');await check(`document.querySelector('.wps-editor-canvas__content').textContent.includes('每周工作计划')`,'title entered')},
    'word-body':async()=>{const text=mobile?'每周工作计划\n本周目标：整理产品资料，完成预算核对。\n周一梳理需求，周三准备汇报，周五完成交付。':'本周目标：整理产品资料，完成预算核对。\n周一梳理需求，周三准备汇报，周五完成交付。';await type(sel('.wps-editor-canvas__content'),text,'填写计划正文');await check(`document.querySelector('.wps-editor-canvas__content').textContent.includes('完成交付')&&document.querySelector('.wps-editor-canvas__content').children.length>=3`,'body entered in separate paragraphs')},
    'word-save':async()=>{wordPath=await save('每周工作计划.sldoc');await check(`document.querySelector('.wps-global-tab--active')?.textContent.includes('.sldoc')&&!document.querySelector('.wps-global-tab--active .wps-global-tab__dirty')`,'saved SLDOC tab clean')},
    'display-default':async()=>{await confirmCompact(true);await pause(1200);await confirmZoom(100)},
    'display-full':async()=>{
      await settings({fromEditor:true})
      await check(switchState('简洁模式',true),'简洁模式默认开启')
      await check(switchState('默认放大至 150%',false),'默认放大开关默认关闭')
      await click('简洁模式')
      await check(switchState('简洁模式',false),'简洁模式已关闭')
      await pause(1200)
      await returnToWord()
      await confirmCompact(false)
    },
    'display-compact':async()=>{
      await home()
      await settings()
      await click('简洁模式')
      await check(switchState('简洁模式',true),'简洁模式已重新开启')
      await pause(1200)
      await returnToWord()
      await confirmCompact(true)
    },
    'display-zoom-option':async()=>{
      await settings()
      await click('简洁模式')
      await check(switchState('简洁模式',true),'简洁模式已重新开启')
      await click('默认放大至 150%')
      await check(switchState('默认放大至 150%',true),'默认放大开关已开启')
      await pause(1200)
      await returnToWord()
      await check(compact,'同一文件恢复简洁工作区')
      await confirmCompact(true)
      await confirmZoom(100)
    },
    'word-reopen':async()=>{
      await tap(sel('.wps-global-tab--active .wps-global-tab__close'),'关闭已保存文档')
      await openFile(wordPath,'word')
      await check(`document.querySelector('.wps-editor-canvas__content').textContent.includes('完成交付')`,'重新打开后正文完整')
      await confirmZoom(150)
    },
    'sheet-open':()=>openFile(fixture.sheet,'sheet'),
    'sheet-formula':formula,
    'sheet-save':async()=>{await click('自适应列宽');await save('项目预算.slxls',true)},
    'template-open':templatePreview,
    'template-use':async()=>{await useTemplate();await until(`document.querySelectorAll('.wps-ppt-thumb').length>=2`,'template has multiple editable pages');await tap(`document.querySelectorAll('.wps-ppt-thumb')[1]`,'查看第二张幻灯片');await check(`document.querySelectorAll('.wps-ppt-thumb')[1].classList.contains('wps-ppt-thumb--active')`,'selected template second slide')},
    'templates':async()=>{await templatePreview();await useTemplate()},
    'mindmap-create':async()=>{await nav('mindmap','脑图');await createProject('新品发布计划')},
    'mindmap-edit':async()=>{await type(sel('.diagram-inspector input:not([type="number"])'),'新品发布','修改中心主题',true);await click('保存文字');await click('添加节点');await type(sel('.diagram-inspector input:not([type="number"])'),'产品资料','填写分支文字',true);await click('保存文字');await click('适配画布');await check(`document.querySelector('.diagram-board').textContent.includes('产品资料')||[...document.querySelectorAll('.diagram-node')].some(n=>n.getAttribute('aria-label')==='产品资料')`,'diagram branch updated')},
    'mindmap-list':async()=>{await click('返回项目列表');await createProject('团队工作分解');await click('返回项目列表');await check(`document.querySelectorAll('.diagram-project-card').length===2`,'two independent mindmap projects')},
    'flow':async()=>{await nav('flow','流程图');await createProject('资料审核流程','流程图');await click('添加节点');await click('适配画布');await check(`document.querySelectorAll('.diagram-node').length>1`,'flow node added')},
    'navigation':async()=>{await click('服务');await type(sel('.seal-mobile-services input'),'脑图','搜索办公服务');await check(`document.querySelector('.seal-mobile-services').textContent.includes('脑图')`,'service search visible');await type(sel('.seal-mobile-services input'),'','清空服务搜索',true)},
    'reading-enter':async()=>{await openFile(fixture.reading,'word');await ev(`(()=>{HTMLElement.prototype.requestFullscreen=()=>Promise.reject(new DOMException('Demonstration uses WebView viewport fullscreen fallback','NotAllowedError'));return true})()`);await click('全屏左右翻页阅读');await until(`!!document.querySelector('.seal-word-reader[data-reading-controls="hidden"]')`,'fullscreen chrome hidden');await check(`Number(document.querySelector('[data-reading-pages]').dataset.readingPages)>1`,'reader has multiple pages');await focus(sel('.seal-word-reader__viewport'),'全屏正文',false)},
    'reading-swipe':async()=>{const r=await focus(sel('.seal-word-reader__viewport'),'左右滑动阅读区域',false);if(!wc.debugger.isAttached())wc.debugger.attach('1.3');const x0=r.x+r.width*.8,x1=r.x+r.width*.2,y=r.y+r.height*.5;const command=(type,points)=>wc.debugger.sendCommand('Input.dispatchTouchEvent',{type,touchPoints:points});await command('touchStart',[{x:x0,y,id:1}]);for(let i=1;i<=16;i++){const x=x0+(x1-x0)*i/16;await ev(`window.__tutorialTouches([{x:${x},y:${y}}])`);await command('touchMove',[{x,y,id:1}]);await pause(35)}await command('touchEnd',[]);await ev(`window.__tutorialTouches([])`);log('touch-swipe',{label:'向左滑动翻页'});await until(`Number(document.querySelector('[data-reading-page]').dataset.readingPage)>1`,'actual next page after swipe');assertions.push({step:activeStep,label:'swipe changed page',passed:true});await pause(1500)},
    'reading-controls':async()=>{await tap(sel('.seal-word-reader__viewport'),'双击唤出阅读工具栏',2);await until(`!!document.querySelector('.seal-word-reader[data-reading-controls="visible"]')`,'double click revealed chrome');await ev(`window.__tutorialMark(null)`);await until(`!!document.querySelector('.seal-word-reader[data-reading-controls="hidden"]')`,'chrome auto hidden after 3s',6000);assertions.push({step:activeStep,label:'double click reveals then timer hides reader controls',passed:true})},
    'reading-zoom':async()=>{const r=await focus(sel('.seal-word-reader__viewport'),'双指缩放阅读区域',false);if(!wc.debugger.isAttached())wc.debugger.attach('1.3');const cx=r.x+r.width*.5,cy=r.y+r.height*.45;const points=d=>[{x:cx-d,y:cy,id:1},{x:cx+d,y:cy,id:2}];await wc.debugger.sendCommand('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(45)});for(let i=1;i<=14;i++){const p=points(45+i*2);await ev(`window.__tutorialTouches(${JSON.stringify(p)})`);await wc.debugger.sendCommand('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:p});await pause(45)}await wc.debugger.sendCommand('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await ev(`window.__tutorialTouches([])`);await check(`Number(document.querySelector('[data-reading-zoom]').dataset.readingZoom)>1`,'pinch increased reading zoom');log('touch-pinch',{label:'双指放大'});await pause(900);await tap(sel('.seal-word-reader__viewport'),'唤出返回按钮',2);await until(`!!document.querySelector('.seal-word-reader[data-reading-controls="visible"]')`,'toolbar visible');await click('退出全屏阅读')},
    'assistant-drag':async()=>{const r=await focus(btn('打开智能助手'),'拖动海豹 Logo 悬浮球');await move(r.cx,r.cy);wc.sendInputEvent({type:'mouseDown',x:Math.round(r.cx),y:Math.round(r.cy),button:'left',clickCount:1});await pause(150);await move(Math.min(width-45,r.cx-95),Math.max(110,r.cy-100),1000);wc.sendInputEvent({type:'mouseUp',x:Math.round(cursor.x),y:Math.round(cursor.y),button:'left',clickCount:1});log('drag',{label:'移动海豹助手',from:{x:r.cx,y:r.cy},to:{...cursor}});await pause(900);const after=await ev(`(()=>{const r=(${btn('打开智能助手')}).getBoundingClientRect();return{x:r.x,y:r.y}})()`);assert(Math.abs(after.y-(r.cy-28))>15,'assistant moved');await click('打开智能助手');await until(`!!document.querySelector('[aria-label="助手目标文件"]')`,'assistant opened')},
    'assistant-modes':async()=>{await focus(sel('[aria-label="助手目标文件"]'),'当前目标文件');await pause(800);await click('对话模式');await check(`(${btn('对话模式')}).getAttribute('aria-pressed')==='true'`,'chat mode selected');await click('工作模式');await check(`(${btn('工作模式')}).getAttribute('aria-pressed')==='true'`,'work mode selected');await check(`document.querySelector('.assistant-mobile-mode-hint').textContent.includes('自动应用')`,'work mode applies edits directly');await focus(sel('.assistant-mobile-mode-hint'),'工作模式说明');await pause(900)},
    'assistant-target':async()=>{await click('打开智能助手');await tap(sel('[aria-label="助手目标文件"]'),'选择已打开的目标文件');await key('Home');await key('Enter');await click('对话模式');await check(`(${btn('对话模式')}).getAttribute('aria-pressed')==='true'`,'target file and chat mode selected');await tap(btn('收起智能助手'),'关闭助手')},
    'projects':async()=>{await nav('mindmap','脑图');await createProject('新品发布计划');await click('返回项目列表');await createProject('团队工作分解');await click('返回项目列表');await check(`document.querySelectorAll('.diagram-project-card').length===2`,'two independent mobile projects')},
    'check-update':async()=>{
      if(mobile)await home()
      await settings({fromEditor:!mobile})
      const current=sel('.settings-update-control .settings-wps-row__status')
      await until(`(${current})?.textContent.trim()===${JSON.stringify(version)}`,'设置中心显示当前发行版本')
      await focus(sel('.settings-update-control'),'关于与更新')
      await pause(800)
      const before=updateQueries.length
      await click('检查更新')
      const result=sel('.settings-update-control [role="status"]')
      await until(`!!(${result})`,'等待线上更新检查结果')
      const request=updateQueries.slice(before).at(-1)
      assert(request&&request.platform===(mobile?'android':'web')&&request.status===200&&request.hasUpdate===false,
        '线上更新接口未确认当前版本为最新：'+JSON.stringify(request))
      await check(`(${result}).textContent.trim()===${JSON.stringify('已是最新版本（'+version+'）')}`,'界面显示线上更新检查结果')
      log('public-update-response',request)
      await focus(result,'已是最新版本 '+version)
    },
    'outro':async()=>{await home();await focus(sel('.wps-global-tabs'),'已打开文件与项目');await pause(1800)}
  }
  if(pcCurrent){
    const pdfSource=path.join(work,'项目计划-演示.pdf')
    const applySkin=operations['skins-apply']
    assert(fs.existsSync(pdfSource),'隔离 PDF 演示资料不存在')
    const pdfPath=await ev(`(async()=>{const a=window.electronAPI,p=await a.showSaveDialog('项目计划-演示.pdf'),r=await a.saveToFile(p,${JSON.stringify(fs.readFileSync(pdfSource).toString('base64'))},'二进制');if(!r.成功)throw Error(r.错误);return p})()`)
    Object.assign(operations,{
      'home':async()=>{await home();await focus(sel('.wps-homesidebar__actions'),'新建与打开入口');await pause(1200)},
      'skins-apply':async()=>{await applySkin();await click('应用 海豹紫');await brand('#6A5CF5')},
      'new-word':newWord,
      'word-body':async()=>{await type(sel('.wps-editor-canvas__content'),'项目计划与资料复核\n相关说明请访问海豹办公项目页。\n以下内容用于演示文献、链接与页面编辑。','逐字输入项目说明');await check(`document.querySelector('.wps-editor-canvas__content').textContent.includes('项目计划与资料复核')`,'演示正文已写入')},
      'word-link':async()=>{await click('插入');await click('超链接');await until(`!!document.querySelector('[aria-label="链接地址"]')`,'超链接弹窗');await type(sel('[aria-label="链接地址"]'),'https://github.com/fangzhouxiaohai/seal-office','输入链接目标',true);await type(sel('[aria-label="显示文字"]'),'项目发行页','输入显示文字',true);await tap(btn('插入','document.querySelector(".ant-modal")'),'确认插入超链接');await check(`document.querySelector('.wps-editor-canvas__content a[data-seal-link="https://github.com/fangzhouxiaohai/seal-office"]')?.textContent==='项目发行页'`,'真实超链接已插入')},
      'word-bookmark':async()=>{await click('书签');await until(`!!document.querySelector('[aria-label="书签名称"]')`,'书签弹窗');await type(sel('[aria-label="书签名称"]'),'项目说明','输入书签名称',true);await tap(btn('插入','document.querySelector(".ant-modal")'),'确认插入书签');await check(`!!document.querySelector('.wps-editor-canvas__content [data-seal-bookmark="项目说明"]')`,'书签标记已插入')},
      'word-page':async()=>{await click('页码');await check(`!!document.querySelector('.wps-editor-canvas__content [data-seal-field="PAGE"]')`,'页码域已插入');await focus(sel('.wps-editor-canvas__content [data-seal-field="PAGE"]'),'可更新页码域')},
      'citation-open':async()=>{await click('引用');await click('管理源');await until(`document.querySelector('.ant-modal')?.textContent.includes('文献与引文')`,'文献与引文面板');await focus(sel('.ant-modal'),'文献与引文管理')},
      'citation-zotero':async()=>{await tap(btn('Zotero 文库'),'Zotero 文库');await type(sel('[aria-label="搜索 Zotero 文献"]'),'海豹办公二点六演示文献','只检索隔离演示文献',true);await click('读取文库');await until(`document.querySelector('[aria-label="Zotero 文库"]')?.textContent.includes('海豹办公二点六演示文献')`,'本机 Zotero 返回演示文献');await check(`document.querySelectorAll('[aria-label="Zotero 文库"] li').length===1`,'仅显示一条演示文献');await focus(sel('[aria-label="Zotero 文库"] li'),'Zotero 文献结果')},
      'citation-insert':async()=>{await tap(btn('加入','document.querySelector("[aria-label=\\"Zotero 文库\\"]")'),'将文献加入当前文档');await tap(btn('文献库'),'文献库');await until(`document.querySelector('[aria-label="文档文献库"]')?.textContent.includes('海豹办公二点六演示文献')`,'演示文献已加入');await tap(sel('[aria-label="文档文献库"] input[type="checkbox"]'),'勾选演示文献');await tap(btn('插入引文','document.querySelector(".ant-modal")'),'插入文献引文');await until(`!!document.querySelector('.wps-editor-canvas__content [data-seal-citation]')`,'引文域已插入正文');await check(`!!document.querySelector('.wps-editor-canvas__content [data-seal-citation]')`,'引文域已插入正文')},
      'citation-bibliography':async()=>{await tap(`[...document.querySelectorAll('.ant-tabs-tab')].find(e=>e.textContent.includes('引文（'))`,'当前文档引文');await click('插入参考文献表');await check(`!!document.querySelector('.wps-editor-canvas__content [data-seal-bibliography]')`,'参考文献表已生成');await click('刷新全部域')},
      'citation-style':async()=>{await tap(btn('样式'),'引文样式');await tap(sel('[aria-label="引文样式"]'),'内置样式列表');await until(`document.querySelectorAll('.ant-select-item-option').length>=6`,'六套内置样式');await check(`document.querySelectorAll('.ant-select-item-option').length>=6`,'六套内置样式可选');await key('Escape')},
      'word-save':async()=>{await tap(sel('.ant-modal-close'),'关闭文献面板');await click('开始');wordPath=await save('项目计划与资料复核.sldoc');await check(`!!document.querySelector('.wps-editor-canvas__content a[data-seal-link]')&&!!document.querySelector('.wps-editor-canvas__content [data-seal-bookmark]')&&!!document.querySelector('.wps-editor-canvas__content [data-seal-field="PAGE"]')`,'链接书签页码保存后仍可见')},
      'word-reopen':async()=>{await tap(sel('.wps-global-tab--active .wps-global-tab__close'),'关闭已保存文字文档');await openFile(wordPath,'word');await check(`!!document.querySelector('.wps-editor-canvas__content a[data-seal-link="https://github.com/fangzhouxiaohai/seal-office"]')`,'超链接关闭重开后保留');await check(`!!document.querySelector('.wps-editor-canvas__content [data-seal-bookmark="项目说明"]')`,'书签关闭重开后保留');await check(`!!document.querySelector('.wps-editor-canvas__content [data-seal-field="PAGE"]')`,'页码域关闭重开后保留')},
      'cloud-open':async()=>{await nav('my-cloud','我的云空间');await until(`document.querySelector('.seal-drive-file-name')?.textContent.includes('项目计划-分享演示')`,'隔离云文件已同步');await focus(sel('.seal-drive-file'),'隔离演示云文件')},
      'cloud-share':async()=>{await tap(sel('.seal-drive-file-more'),'演示文件更多操作');await tap(`[...document.querySelectorAll('.ant-dropdown-menu-item')].find(e=>e.textContent.includes('生成分享链接'))`,'生成分享链接');await until(`!!document.querySelector('[aria-label="分享链接有效期"]')`,'分享链接设置');await focus(sel('.seal-share-link'),'有效期与访问码设置')},
      'cloud-link':async()=>{await click('生成链接');await until(`document.querySelector('[aria-label="分享链接"]')?.value.includes('/share/?v=2#/s/')`,'真实分享链接已生成',30000);await check(`document.querySelector('.seal-share-link__tags')?.textContent.includes('无需访问码')`,'默认七天无需访问码');const url=await ev(`document.querySelector('[aria-label="分享链接"]').value`),id=url.match(/\/s\/([0-9a-f-]{36})/)?.[1];assert(id,'分享链接缺少标识');const publicInfo=await cloudFixture.request('/v1/share-links/'+id);assert.equal(publicInfo.status,200,'匿名分享信息可访问');await click('复制链接');await until(`document.body.textContent.includes('链接已复制')`,'分享链接已复制');assert.equal(clipboard.readText(),url,'分享链接已写入剪贴板');await focus(sel('[aria-label="分享链接"]'),'已复制的分享链接')},
      'assistant-open':async()=>{await click('打开智能助手');await until(`!!document.querySelector('.assistant-drawer__scope')`,'海豹助手已打开');await check(`document.querySelector('.assistant-scope__name')?.textContent.includes('商务演示')`,'助手目标为当前演示文稿');await focus(sel('.assistant-drawer__scope'),'当前文件范围');await type(sel('[aria-label="发送给智能助手的消息"]'),'请为当前演示文稿列出三点修改建议','输入演示文稿任务',true);await check(`document.querySelector('[aria-label="发送给智能助手的消息"]')?.value.includes('三点修改建议')`,'任务草稿已输入');await click('收起智能助手')},
      'pdf-open':async()=>{await openFile(pdfPath,'pdf');await until(`document.querySelector('.pdf-viewer__counter')?.textContent.includes('共 2 页')`,'两页 PDF 已打开');await until(`document.querySelector('[aria-label="第 2 页可选择的 PDF 文字"]')?.textContent.includes('项目计划')`,'第二页已经完成预览');await focus(sel('.pdf-viewer__stage'),'两页项目计划演示资料')},
      'pdf-copy':async()=>{await click('关闭查找');await click('复制本页文字');await until(`document.querySelector('.pdf-viewer__copy-status')?.textContent.includes('已复制本页文字')`,'PDF 本页文字已复制');await focus(sel('.pdf-viewer__copy-status'),'复制结果提示');await click('复制全文文字');await until(`document.querySelector('.pdf-viewer__copy-status')?.textContent.includes('已复制全文')`,'PDF 全文已复制');await key('F',['control']);await until(`!!document.querySelector('[aria-label="查找关键词"]')`,'恢复查找栏供下步关闭')},
      'pdf-find':async()=>{await focus(sel('.pdf-viewer__stage'),'PDF 阅读区');await key('F',['control']);await until(`!!document.querySelector('[aria-label="查找关键词"]')`,'PDF 查找栏');await type(sel('[aria-label="查找关键词"]'),'项目计划','逐字输入查找关键词',true);await until(`document.querySelector('.pdf-viewer__find-count')?.textContent.includes('1 / 4')`,'四个跨页命中');await check(`document.querySelectorAll('.pdf-viewer__hit').length>=2`,'当前页查找结果已高亮')},
      'pdf-next':async()=>{await click('下一个匹配');await until(`document.querySelector('.pdf-viewer__find-count')?.textContent.includes('2 / 4')`,'跳到第二处');await click('下一个匹配');await until(`document.querySelector('.pdf-viewer__find-count')?.textContent.includes('3 / 4')`,'跳到第三处');await check(`document.querySelector('.pdf-viewer__counter')?.textContent.includes('第 2 页')`,'跨页跳转到第二页');await click('上一个匹配');await until(`document.querySelector('.pdf-viewer__find-count')?.textContent.includes('2 / 4')`,'返回第二处');await check(`document.querySelector('.pdf-viewer__counter')?.textContent.includes('第 1 页')`,'返回第一页')},
      'pdf-locate':async()=>{await click('关闭查找');await click('展开 PDF 工具');await click('点选定位：关');await until(`!!${btn('点选定位：开（点页面取坐标）')}`,'点选定位已开启');await tap(sel('[aria-label="在第 1 页点选编辑位置"]'),'点击 PDF 第一页目标位置');await check(`Number(document.querySelector('[aria-label="横坐标 X"]')?.value)>100&&Number(document.querySelector('[aria-label="纵坐标 Y"]')?.value)>100`,'页码与坐标按点击位置回填')},
      'pdf-edit':async()=>{await tap(sel('[aria-label="编辑操作"]'),'选择 PDF 编辑操作');await tap(`[...document.querySelectorAll('.ant-select-item-option')].find(e=>e.textContent.trim()==='添加可见批注')`,'添加可见批注');await type(sel('[aria-label="文字内容"]'),'演示批注：项目计划已复核','输入可见批注',true);const prior=await ev(`window.__tutorialSaveCalls.length`);await ev(`window.__tutorialSaveName='编辑后的项目计划.pdf'`);await click('编辑并另存');await until(`window.__tutorialSaveCalls.length>${prior}&&window.__tutorialSaveCalls.at(-1).success`,'PDF 编辑另存成功',30000);await until(`document.querySelector('.pdf-viewer__counter')?.textContent.includes('共 2 页')&&document.querySelector('.pdf-viewer__text-layer')?.textContent.includes('演示批注')&&document.querySelector('[aria-label="第 2 页可选择的 PDF 文字"]')?.textContent.includes('项目计划')`,'编辑后的 PDF 两页均已完成预览',30000);await pause(700);await check(`document.querySelector('.pdf-viewer__text-layer')?.textContent.includes('演示批注')`,'可见批注已显示在 PDF 页面');await check(`!document.body.textContent.includes('PDF 预览失败')`,'编辑后无 PDF 预览错误')},
      'outro':async()=>{await check(`!document.body.textContent.includes('PDF 预览失败')`,'片尾无 PDF 预览错误');await focus(sel('.pdf-viewer__page'),'已保存的 PDF 页面');await pause(1700)},
    })
    const 打开工作簿 = operations['sheet-open']
    operations['sheet-open'] = async () => { await click('完成'); await 打开工作簿() }
  }
  // 2.8.0 介绍：云盘文件信息、拖放与批量移动、预览修补、账号面板、界面语言。全部连接本机隔离云服务的真实接口。
  if(plan.version==='2.8.0'){
    const row=name=>`[...document.querySelectorAll('.seal-drive-file')].filter(${visible}).find(e=>e.querySelector('.seal-drive-file-name')?.textContent.trim()===${JSON.stringify(name)})`
    const rowOpen=name=>`(${row(name)})?.querySelector('.seal-drive-file-open')`
    const rowCheck=name=>`(${row(name)})?.querySelector('.seal-drive-file-check')`
    const rowSize=name=>`(${row(name)})?.querySelector('.seal-drive-file-size')`
    const toast=text=>`[...document.querySelectorAll('.ant-message-notice')].some(e=>e.textContent.includes(${JSON.stringify(text)}))`
    const openCloud=async()=>{
      if(mobile){await tap(btn('云盘'),'云盘')}else await nav('my-cloud','我的云空间')
      await until(`!!(${row('季度汇报.docx')})`,'隔离演示云文件已列出',30000)
    }
    const view=async mode=>{const label=mode==='list'?'列表视图':'网格视图';if(await ev(`(${btn(label)})?.getAttribute('aria-pressed')!=='true'`))await click(label);await until(`!!document.querySelector('.seal-drive-files--${mode}')`,label)}
    const root=async()=>{await tap(`[...document.querySelectorAll('.seal-drive-path button')].filter(${visible}).find(e=>e.textContent.trim()==='全部文件')`,'回到全部文件');await until(`!!(${row('合同归档')})`,'根目录')}
    // 鼠标或触屏把 source 拖到 target：悬停 300ms 后松开（少于 600ms，避免自动进入文件夹）
    const drag=async(sourceName,targetName)=>{
      const a=await focus(rowOpen(sourceName),'按住 '+sourceName),b=await ev(`(()=>{const r=(${row(targetName)}).getBoundingClientRect();return {cx:r.left+r.width*.45,cy:r.top+r.height/2}})()`)
      if(mobile){
        if(!wc.debugger.isAttached())wc.debugger.attach('1.3')
        const touch=(type,x,y)=>wc.debugger.sendCommand('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:Math.round(x),y:Math.round(y),id:1}]})
        await ev(`window.__tutorialTouches([{x:${a.cx},y:${a.cy}}])`);await touch('touchStart',a.cx,a.cy);log('long-press',{label:sourceName});await pause(520)
        await until(`!!document.querySelector('.seal-drive-drag-preview')`,'长按后进入拖动')
        for(let i=1;i<=18;i++){const x=a.cx+(b.cx-a.cx)*i/18,y=a.cy+(b.cy-a.cy)*i/18;await touch('touchMove',x,y);await ev(`window.__tutorialTouches([{x:${x},y:${y}}])`);await pause(45)}
        // 到达目标后 600ms 内松手，避免触发悬停自动进入文件夹
        await check(`!!document.querySelector('.seal-drive-file.is-drop-target')`,'目标文件夹高亮');await ev(`window.__tutorialMark(${row(targetName)})`);await pause(150)
        await touch('touchEnd',b.cx,b.cy);await ev(`window.__tutorialTouches([])`);log('drop',{source:sourceName,target:targetName})
      }else{
        await move(a.cx,a.cy);await pause(150);await sendMouse('mouseDown',a.cx,a.cy,'left',1);log('drag-start',{label:sourceName})
        const from={...cursor};for(let i=1;i<=8;i++){const k=i/8;cursor={x:from.x+(b.cx-from.x)*k,y:from.y+(b.cy-from.y)*k};await ev(`window.__tutorialCursor(${cursor.x},${cursor.y})`);await sendMouse('mouseMove',cursor.x,cursor.y,'left');await pause(30)}
        await check(`!!document.querySelector('.seal-drive-drag-preview')&&!!document.querySelector('.seal-drive-file.is-drop-target')`,'拖动预览与目标高亮');await ev(`window.__tutorialMark(${row(targetName)})`);await pause(250)
        await sendMouse('mouseUp',b.cx,b.cy,'left',1);await ev(`window.__tutorialRing(${b.cx},${b.cy})`);log('drop',{source:sourceName,target:targetName})
      }
      await until(`!(${row(sourceName)})&&${toast('已移动 1 项')}`,'文件已移入目标文件夹',20000)
      await check(`!(${row(sourceName)})`,sourceName+' 已从根目录移出')
    }
    const openAccount=async()=>{
      if(await ev(`!!(${btn('关闭预览')})`))await tap(btn('关闭预览'),'关闭预览')
      if(mobile){await tap(btn('我的'),'我的');await tap(btn('账号与安全'),'账号与安全')}else{await home();await tap(sel('.wps-titlebar__avatar'),'账号与云空间')}
      await until(`!!document.querySelector('.seal-account-summary')`,'账号与云空间面板')
    }
    Object.assign(operations,{
      'intro':async()=>{await home();await focus(sel(mobile?'.seal-mobile-nav':'.wps-homesidebar__actions'),mobile?'底部导航':'首页入口');await pause(1500)},
      'cloud-size':async()=>{
        await openCloud();if(!mobile)await view('list')
        await until(`/KB|MB/.test((${rowSize('季度汇报.docx')})?.textContent||'')`,'文件显示大小')
        if(!mobile)await focus(sel('.seal-drive-list-labels'),'大小列表头')
        await pause(900);await focus(rowSize('季度汇报.docx')||row('季度汇报.docx'),'季度汇报.docx 的大小');await pause(1100)
        await check(`/KB|MB|B/.test((${rowSize('项目资料')})?.textContent||'')`,'文件夹显示汇总大小')
        await focus(row('项目资料'),'文件夹显示其中文件的总量')
      },
      'cloud-sort':async()=>{
        await click('排序');await tap(`[...document.querySelectorAll('.ant-dropdown-menu-item')].filter(${visible}).find(e=>e.textContent.trim()==='大小从大到小')`,'大小从大到小')
        const largestFirst=`[...document.querySelectorAll('.seal-drive-file')].filter(${visible}).map(e=>e.querySelector('.seal-drive-file-name').textContent).find(n=>n.includes('.'))==='季度汇报.docx'`
        await until(largestFirst,'最大的文件排在最前')
        await check(largestFirst,'按大小降序排列');await focus(row('季度汇报.docx'),'最大的文件')
      },
      'cloud-hover':async()=>{
        await view('grid');const r=await focus(rowOpen('季度汇报.docx'),'悬停在季度汇报.docx');await move(r.cx,r.cy)
        await until(`!!document.querySelector('#seal-drive-hover-card')`,'悬停信息卡出现')
        await check(`['大小','创建时间','修改时间'].every(t=>document.querySelector('#seal-drive-hover-card').textContent.includes(t))`,'信息卡显示大小与时间')
        await focus(sel('#seal-drive-hover-card'),'悬停信息卡',false);await pause(2400)
      },
      'cloud-open':async()=>{await openCloud();await focus(sel('.seal-drive-files'),'隔离演示云文件');await pause(1500)},
      'cloud-drag':async()=>{if(!mobile){await move(cursor.x,cursor.y-160);await view('list')}await drag('会议纪要.docx','项目资料')},
      'cloud-multi':async()=>{
        for(const name of ['合作协议.docx','需求清单.txt'])await tap(rowCheck(name),'勾选 '+name)
        await click('移动到…');await until(`!!document.querySelector('.ant-modal-confirm .ant-select')`,'选择目标文件夹')
        const folderOption=`[...document.querySelectorAll('.ant-select-item-option')].filter(${visible}).find(e=>e.textContent.trim()==='合同归档')`
        await ev(`Promise.all(document.querySelector('.ant-modal-confirm').getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})))`)
        await pause(400)
        await tap(sel('.ant-modal-confirm .ant-select-selector'),'目标文件夹')
        if(!await ev(`!!(${folderOption})`)){
          await ev(`document.querySelector('.ant-modal-confirm [role="combobox"]').focus()`)
          await key('Down')
        }
        await until(`!!(${folderOption})`,'目标文件夹选项已打开')
        await tap(folderOption,'合同归档')
        await tap(sel('.ant-modal-confirm-btns .ant-btn-primary'),'确认移动')
        await until(`!(${row('合作协议.docx')})&&!(${row('需求清单.txt')})&&${toast('已移动 2 项')}`,'两个文件已移动',20000)
        await check(`!(${row('合作协议.docx')})&&!(${row('需求清单.txt')})`,'两个文件已离开根目录')
      },
      'cloud-folder':async()=>{
        await tap(rowOpen('合同归档'),'打开合同归档')
        await until(`!!(${row('合作协议.docx')})&&!!(${row('需求清单.txt')})`,'合同归档中出现两个文件')
        await check(`!!(${row('合作协议.docx')})&&!!(${row('需求清单.txt')})`,'移动结果与服务端一致')
        await focus(sel('.seal-drive-files'),'合同归档中的文件')
      },
      'preview':async()=>{
        await root()
        await tap(`(${row('季度汇报.docx')})?.querySelector('.seal-drive-file-more')`,'季度汇报更多操作')
        await tap(`[...document.querySelectorAll('.ant-dropdown-menu-item')].filter(${visible}).find(e=>e.textContent.trim()==='预览')`,'预览')
        await until(`!!document.querySelector('.seal-preview-modal')`,'预览弹窗')
        // 预览组件把正文渲染在 Shadow DOM / 同源 iframe 中，逐层读取文本
        const previewText=`(()=>{const walk=n=>{let t=n.textContent||'';for(const e of n.querySelectorAll('*')){if(e.shadowRoot)t+=walk(e.shadowRoot);if(e.tagName==='IFRAME'&&e.contentDocument)t+=walk(e.contentDocument.documentElement)}return t};const b=document.querySelector('.seal-preview-body');return b?walk(b):''})()`
        await until(`${previewText}.includes('预算执行')`,'DOCX 正文已渲染',40000)
        await check(`!/Namespace prefix|parsererror|预览失败/.test(${previewText})`,'未出现 XML 解析错误')
        await focus(sel('.seal-preview-body'),'正常显示的正文',false);await pause(1800)
        await focus(btn('打印'),'新增打印');await pause(900);await focus(btn('导出 HTML'),'新增导出 HTML')
      },
      'account':async()=>{
        await openAccount();await focus(sel('.seal-account-summary'),'账号信息');await pause(1100)
        await check(`/MB/.test(document.querySelector('.seal-account-meter__text')?.textContent||'')`,'云空间用量与进度条')
        await focus(sel('.seal-account-card'),'云空间用量');await pause(1300);await focus(sel('.seal-danger-zone'),'独立的危险区');await pause(1100)
      },
      'password':async()=>{
        await click('修改登录密码');await until(`!!document.querySelector('#seal-password-settings .ant-segmented')`,'修改密码表单')
        await tap(segment('短信验证码'),'切换为短信验证码');await until(`!!document.querySelector('#seal-security-code')`,'验证码输入')
        await focus(sel('.seal-account-field__row'),'验证码与获取按钮同一行');await pause(1200)
        if(!mobile){
          await click('获取账号安全验证码')
          const code=promoCloud.读取验证码('13800138000')
          assert.match(code,/^\d{6}$/)
          await type(sel('#seal-security-code'),code,'逐字输入隔离演示验证码')
          await check(`document.querySelector('#seal-security-code').value.length===6`,'验证码已填入表单')
        }
        await focus(sel('#seal-password-settings .seal-account-card__actions .ant-btn-primary'),'保存按钮')
      },
      'language':async()=>{
        if(await ev(`!!document.querySelector('.seal-account-modal .ant-modal-close')`))await tap(sel('.seal-account-modal .ant-modal-close'),'关闭账号面板')
        await home();await click('切换界面语言');await tap(`[...document.querySelectorAll('[role="menuitem"]')].filter(${visible}).find(e=>e.textContent.trim()==='English')`,'English')
        const side=`(document.querySelector('.wps-homesidebar')?.textContent||'')`
        await until(`${side}.includes('Recent')&&${side}.includes('New')`,'首页切换为英文')
        await check(`${side}.includes('Recent')&&!${side}.includes('最近')`,'侧栏文字已变为英文')
        await focus(sel('.wps-homesidebar'),'英文界面');await pause(2200)
        await tap(`[...document.querySelectorAll('button')].filter(${visible}).find(e=>/language/i.test(e.getAttribute('aria-label')||''))`,'Switch language')
        await tap(`[...document.querySelectorAll('[role="menuitem"]')].filter(${visible}).find(e=>['简体中文','Simplified Chinese'].includes(e.textContent.trim()))`,'Simplified Chinese')
        await until(`${side}.includes('最近')`,'切回中文')
        await check(`${side}.includes('最近')`,'切回中文无需重启')
      },
      'outro':async()=>{await home();await focus(sel(mobile?'.seal-mobile-nav':'.wps-homesidebar__actions'),'海豹办公 2.8.0');await pause(1800)},
    })
  }
  const eye=sel('.seal-eye-button')
  const eyeState=enabled=>until(`(${eye})?.getAttribute('aria-pressed')==='${enabled}'`,'护眼模式状态 '+enabled)
  const changeEye=async enabled=>{
    await eyeState(!enabled)
    await focus(eye,'护眼模式')
    await pause(1100)
    await tap(eye,enabled?'开启护眼模式':'恢复原色')
    await eyeState(enabled)
    await check(`(${eye}).getAttribute('aria-pressed')==='${enabled}'`,'护眼开关状态已更新')
  }
  Object.assign(operations,{
    'eye-word':async()=>{
      await newWord()
      await type(sel('.wps-editor-canvas__content'),'项目周报\n本周完成预算核对，下周准备产品演示。','逐字输入周报')
      await check(`document.querySelector('.wps-editor-canvas__content').innerText.includes('预算核对')`,'周报正文')
      await eyeState(false)
    },
    'eye-on':()=>changeEye(true),
    'eye-slides':async()=>{
      await eyeState(true)
      await home()
      if(mobile){await click('服务');await tap(sel('[data-document-type="ppt"]'),'新建演示文稿')}
      else{await tap(sel('.wps-homesidebar__actions button:first-child'),'新建');await tap(`[...document.querySelectorAll('.wps-newdoc-option')].find(e=>e.querySelector('strong')?.textContent==='演示文稿')`,'演示文稿')}
      await until(`!!document.querySelector('.wps-ppt-canvas')`,'演示页面')
      await pause(1300)
      await changeEye(false)
    },
    'eye-pdf':async()=>{
      const file=await ev(`(async()=>{const a=window.electronAPI,r=await a.printPreview('<h1>项目周报</h1><h2>本周进展</h2><p>项目预算核对完成，产品演示材料已整理。</p><h2>下周计划</h2><p>周二进行产品演示，周五整理反馈。</p>','html');if(!r.成功)throw Error(r.错误);const file=await a.showSaveDialog('项目周报.pdf');const result=await a.saveToFile(file,r.数据,'二进制');if(!result.成功)throw Error(result.错误);return file})()`)
      await openFile(file,'pdf')
      await until(`document.querySelector('.pdf-viewer__canvas')?.width>0`,'PDF 页面完成渲染')
      await changeEye(true)
    },
    'eye-off':()=>changeEye(false),
  })
  const fontControl=sel('[data-seal-command-menu="font.name"]')
  const printControl=label=>sel('.seal-print-settings label:nth-last-child('+(label==='深度'?2:1)+') select')
  const assistantInput=sel('[aria-label="发送给智能助手的消息"]')
  Object.assign(operations,{
    'new-intro':async()=>{await home();await focus(sel(mobile?'.seal-mobile-nav':'.wps-homesidebar__actions'),'海豹办公 '+version)},
    'new-font':async()=>{
      await newWord()
      await type(sel('.wps-editor-canvas__content'),'项目计划','逐字输入项目计划')
      await key('A',['control'])
      await check(`getSelection().toString().includes('项目计划')`,'项目计划已选中')
      const floatingClose=sel('.wps-float-panel__close')
      if(await ev(`!!(${floatingClose})`))await tap(floatingClose,'收起遮挡工具栏的选区面板')
      await tap(fontControl,'打开字体列表')
      const option=`[...document.querySelectorAll('.seal-font-menu__item')].filter(${visible}).find(e=>e.querySelector('.seal-font-menu__name')?.textContent==='SealNotoSerif')`
      await until(`!!(${option})`,'字体菜单有宋体选项')
      const name=await ev(`(${option}).querySelector('.seal-font-menu__name').textContent.trim()`)
      await tap(option,'选择 '+name)
      const fontChanged=`(${fontControl}).textContent.includes(${JSON.stringify(name)})||(${fontControl}).title.includes(${JSON.stringify(name)})`
      await until(fontChanged,'工具栏完成字体更新')
      await check(fontChanged,'工具栏显示所选字体')
      await focus(fontControl,'当前字体 '+name)
    },
    'new-print':async()=>{
      await click('打印')
      await until(`!!document.querySelector('.seal-print-settings')`,'打印预览设置已打开')
      await until(`!!document.querySelector('.seal-print-preview canvas')`,'打印页已绘制',30000)
      const select=async (expression,label,value)=>{
        await focus(expression,label)
        const delta=await ev(`(()=>{const e=(${expression});e.focus();const index=[...e.options].findIndex(o=>o.value===${JSON.stringify(value)});return index<0?null:index-e.selectedIndex})()`)
        assert(delta!==null,label)
        for(let i=0;i<Math.abs(delta);i++)await key(delta>0?'Down':'Up')
        const selected=`(${expression}).value===${JSON.stringify(value)}`
        await until(selected,label+'切换到 '+value)
        await check(selected,label+'已更新')
      }
      await select(printControl('深度'),'打印深度','150')
      await select(printControl('缩放'),'页面缩放','90')
      await focus(sel('.seal-print-preview .pdf-viewer__page'),'查看加深及缩放后的预览')
      await pause(1000)
    },
    'new-series':async()=>{
      await tap(sel('.seal-print-preview .ant-modal-footer button:first-of-type'),'关闭打印预览')
      await until(`!document.querySelector('.seal-print-preview .seal-print-settings')`,'打印预览已关闭')
      await openFile(fixture.sheet,'sheet')
      await tap(sel('[data-地址="C2"]'),'选择序列起点')
      for(let row=0;row<3;row++)await key('Down',['shift'])
      await check(`document.querySelector('[aria-label="名称框"]')?.value==='C2:C5'`,'范围 C2 到 C5 已选中')
      await key('S',['control','alt'])
      const result=sel('[data-地址="C5"]')
      await until(`(${result})?.textContent.includes('1200')`,'序列填充后末格为 1200')
      await check(`(${result})?.textContent.includes('1200')`,'序列结果已核对')
      await focus(result,'自动填充结果 1200')
      await pause(850)
    },
    'new-pdf':async()=>{
      const files=await ev(`(async()=>{const a=window.electronAPI;const paths=[];for(const title of ['演示计划','补充资料']){const r=await a.printPreview('<h1>'+title+'</h1><p>整理资料并核对交付内容。</p>','html');if(!r.成功)throw Error(r.错误);const file=await a.showSaveDialog(title+'.pdf');const result=await a.saveToFile(file,r.数据,'二进制');if(!result.成功)throw Error(result.错误);paths.push(file)}return paths})()`)
      await openFile(files[0],'pdf')
      await click('展开 PDF 工具')
      await click('切换到编辑模式')
      if(mobile)await click('收起 PDF 工具')
      const pdfText=sel('.pdf-viewer__text-layer span')
      await until(`!!(${pdfText})&&!!document.querySelector('.pdf-viewer__edit-layer')`,'PDF 文字和编辑定位层已显示')
      await tap(pdfText,'点击 PDF 文字放置坐标标记')
      await check(`!!document.querySelector('.pdf-edit-point')`,'坐标标记已显示')
      await pause(850)
      await ev(`(()=>{window.electronAPI.showOpenDialogMany=async()=>[${JSON.stringify(files[1])}];return true})()`)
      await click('追加 PDF 文件')
      const pages=sel('.pdf-viewer__counter')
      await until(`(${pages})?.textContent.includes('共 2 页')`,'当前文档追加成功')
      await check(`(${pages}).textContent.includes('共 2 页')`,'合并页数已核对')
      await focus(pages,'当前 PDF 已有两页')
    },
    'new-assistant':async()=>{
      await click('打开智能助手')
      await until(`!!(${assistantInput})`,'助手输入区已打开')
      const before=await ev(`(${assistantInput}).getBoundingClientRect().height`)
      await type(assistantInput,'整理关键任务和交付时间。补充需要团队确认的问题。核对资料是否齐全，并列出下一步行动。最后写一行可以直接发给同事的提醒。','逐字输入助手草稿')
      await until(`(${assistantInput}).getBoundingClientRect().height>${before}+5`,'多行输入框已增高')
      await check(`(${assistantInput}).getBoundingClientRect().height>${before}+5`,'助手输入框实际变高')
      await focus(assistantInput,'查看多行输入结果')
    }
  })
  // Mobile sheet starts after the assistant demonstration; close only its modal.
  if(mobile){const original=operations['sheet-open'];operations['sheet-open']=async()=>{if(await ev(`!!(${btn('收起智能助手')})`))await tap(btn('收起智能助手'),'关闭助手');await original()}}
  await pause(450);await until(`document.fonts.status==='loaded'`,'fonts loaded');await pause(500)
  const rawFile=path.join(work,platform+(probe?'-probe':'')+(dryRun?'-dryrun':'')+'-operations.mp4');encoder=spawn(ffmpeg,['-y','-hide_banner','-loglevel','error','-f','rawvideo','-pixel_format','bgra','-video_size',width+'x'+height,'-framerate','20','-i','pipe:0','-an','-c:v','libx264','-preset','ultrafast','-crf','19','-pix_fmt','yuv420p','-threads','2',rawFile],{windowsHide:true,stdio:['pipe','ignore','pipe']});let encoderErrors='';encoder.stderr.on('data',b=>encoderErrors+=b);encoder.stdin.on('error',()=>{})
  const finished=new Promise((resolve,reject)=>encoder.on('exit',code=>code===0?resolve():reject(Error('Recording encoder '+code+': '+encoderErrors))));finished.catch(()=>{})
  let frameError
  running=true;loop=(async()=>{while(running){const tick=Date.now();if(frame){await new Promise((resolve,reject)=>encoder.stdin.write(frame,error=>error?reject(error):resolve()));frames++}await pause(Math.max(1,50-(Date.now()-tick)))}})().catch(error=>{frameError=error})
  const waitFrames=async target=>{const limit=Date.now()+45000;while(frames<target){if(frameError||encoder.exitCode!==null)throw new Error('视频编码提前结束：'+(encoderErrors||frameError?.message||encoder.exitCode));if(Date.now()>limit)throw new Error('录制窗口在时限内未产生足够画面：'+frames+'/'+target);await pause(35)}}
  const scenes=probe==='display'
    ? plan[platform].slice(0,plan[platform].findIndex(s=>s.id===(mobile?'reading-enter':'sheet-open')))
    : probe==='reading'?plan[platform].filter(s=>s.id.startsWith('reading-')):probe==='word'?plan[platform].filter(s=>['new-word','word-title','word-body'].includes(s.id)):probe==='cloud'?plan[platform].filter(s=>s.id.startsWith('cloud-')):probe==='pdf'?plan[platform].filter(s=>s.id.startsWith('pdf-')||s.id==='outro'):probe==='after-cloud'?plan[platform].slice(plan[platform].findIndex(s=>s.id==='sheet-open')):plan[platform]
  for(const [index,scene]of scenes.entries()){
    activeStep=scene.id;const startFrame=frames,voice=voices.find(v=>v.platform===platform&&v.id===scene.id);assert(voice)
    if(index>0)await ev(`window.__tutorialMark(null)`)
    await waitFrames(startFrame+8);await operations[scene.id]();
    await waitFrames(startFrame+Math.ceil((probe?2:Math.max(scene.minimumSeconds,voice.seconds+1.3))*20))
    await ev(`window.__tutorialMark(null)`);await waitFrames(frames+8)
    const item={id:scene.id,index,title:scene.title,chapter:scene.chapter,narration:scene.narration,startFrame,endFrame:frames,start:startFrame/20,end:frames/20,audio:voice.file,audioSeconds:voice.seconds}
    steps.push(item);const shot=path.join(work,platform+'-'+scene.id+'-verified.png');fs.writeFileSync(shot,(await win.capturePage()).toPNG());item.endScreenshot=path.relative(root,shot).replaceAll('\\','/');item.endScreenshotSha256=sha(shot)
    console.log(JSON.stringify({platform,step:scene.id,seconds:(frames-startFrame)/20,actions:actions.filter(a=>a.step===scene.id).length,assertions:assertions.length}),true)
  }
  running=false;await loop;encoder.stdin.end();await finished;encoder=null
  const sourceArchive=mobile&&!dryRun?{name:path.basename(artifact('android')),sha256:sha(artifact('android'))}:null
  const report={passed:true,dryRun,version,platform,build,sourceArchive,webDeployment:mobile?null:webEvidence,bundleSha256:sha(path.join(base,entry)),width,height,fps:20,frames,durationSeconds:frames/20,source:'Actual production UI with trusted Electron mouse/keyboard input, isolated demonstration storage and recording-only purple target/cursor overlays.',nativeDeviceRecording:false,productionAccountsUsed:0,modelRequests:0,errors,assertions,actions,steps,recording:path.relative(root,rawFile).replaceAll('\\','/'),recordingSha256:sha(rawFile)}
  fs.writeFileSync(path.join(work,platform+(probe?'-probe':'')+(dryRun?'-dryrun':'')+'-recording.json'),JSON.stringify(report,null,2)+'\n');assert.equal(errors.length,0,errors.join('\n'));clearInterval(captureTimer);win.destroy();win=null
 }
}catch(e){console.error(e.stack);process.exitCode=1;if(win&&!win.isDestroyed()){try{fs.writeFileSync(path.join(work,'failure.png'),(await win.capturePage()).toPNG());fs.writeFileSync(path.join(work,'failure-dom.txt'),await win.webContents.executeJavaScript('document.body.innerText'))}catch{}}encoder?.kill()
}finally{if(win&&!win.isDestroyed())win.destroy();server?.closeAllConnections?.();server?.close();await cloudFixture?.cleanup?.();promoCloud?.停止();if(originalClipboard){if(!originalClipboard.image.isEmpty())clipboard.writeImage(originalClipboard.image);else clipboard.writeText(originalClipboard.text)}app.exit(process.exitCode||0)}})
