'use strict'
const {
  app,BrowserWindow,Menu,Tray,nativeImage,globalShortcut,powerMonitor,systemPreferences,
  protocol,session,net,ipcMain,utilityProcess,clipboard,shell,screen
}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const {pathToFileURL}=require('node:url')
const {rule}=require('./corrections.cjs')
const assets=require('./assets.cjs')
const {Output}=require('./output.cjs')

const home='murmur://app/index.html'
protocol.registerSchemesAsPrivileged([{scheme:'murmur',privileges:{
  standard:true,secure:true,supportFetchAPI:true,corsEnabled:true
}}])
if(!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',()=>show())
  app.whenReady().then(init)
}

const mac=process.platform==='darwin'
const defaults={direct:mac,period:true,pause:680,sensitivity:'balanced',camera:'',rules:[]}
const prefPath=path.join(app.getPath('userData'),'preferences.json')
const modelPath=path.join(app.getPath('userData'),'English')
let prefs={...defaults}
try {Object.assign(prefs, JSON.parse(fs.readFileSync(prefPath,'utf8')))} catch {}
prefs.rules=(Array.isArray(prefs.rules)?prefs.rules:[]).slice(0,60).map(r=>rule(r?.from,r?.to)).filter(Boolean)
if(!mac) prefs.direct=false
const state={...prefs,mac,access:false,login:false,model:'checking',progress:0,shortcut:false,
  running:false,epoch:0,busy:0,last:null,issue:null,visible:false}
let panel,tray,output,reader,download,quitting=false,launching=false
let ready=false,accessPoll,readerTimeout
const iconPath=path.join(__dirname,'../art/trayTemplate.png')
const cameraPane='x-apple.systempreferences:com.apple.preference.security?Privacy_Camera'
const accessPane='x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
function publish(patch) {
  Object.assign(state,patch)
  if(panel && !panel.isDestroyed() && !panel.webContents.isDestroyed())
    panel.webContents.send('update',state)
}
function show() {
  if(!panel || panel.isDestroyed()) return
  if(!panel.isVisible() && tray && mac) {
    const anchor=tray.getBounds()
    if(anchor.width) {
      const bounds=screen.getDisplayMatching(anchor).workArea
      const [w,h]=panel.getSize()
      panel.setPosition(Math.round(Math.max(bounds.x+8,Math.min(bounds.x+bounds.width-w-8,
        anchor.x+anchor.width/2-w/2))),Math.max(bounds.y,Math.min(bounds.y+bounds.height-h,anchor.y+anchor.height+6)))
    }
  }
  panel.show()
  panel.focus()
}
function status() {
  if(!tray) return
  tray.setToolTip('Murmur · '+(state.running?(state.direct?'Direct typing':'Practice'):'Camera off'))
  if(mac) tray.setTitle(state.running?' •':'')
}
function pause(issue=null) {
  launching=false
  output?.reset()
  publish({running:false,epoch:state.epoch+1,busy:0,issue})
  status()
}
function fail(issue) {
  pause(issue)
  show()
}
function access() { return mac && systemPreferences.isTrustedAccessibilityClient(false) }
function checkAccess() {
  const ok=access()
  if(state.access!==ok) {
    publish({access:ok,issue:ok && state.issue==='permission'?null:state.issue})
    if(!ok && state.direct && state.running) fail('permission')
  }
  if(ok) clearInterval(accessPoll)
}
function authorize() {
  if(!mac) return
  systemPreferences.isTrustedAccessibilityClient(true)
  clearInterval(accessPoll)
  accessPoll=setInterval(checkAccess,1200)
  shell.openExternal(accessPane).catch(()=>{})
}
function warm() {
  if(reader) return
  const worker=utilityProcess.fork(path.join(__dirname,'reader.cjs'),[modelPath],{
    serviceName:'Murmur English',stdio:'ignore'
  })
  reader=worker
  readerTimeout=setTimeout(()=>{if(!ready && reader===worker) worker.kill()},45000)
  worker.on('message',message=>{
    if(worker!==reader) return
    if(message.ready) {
      clearTimeout(readerTimeout)
      ready=true
      publish({model:'ready',issue:null})
      return
    }
    const result=output.finish(message)
    if(result) {
      publish({busy:output.pending.size,issue:result.issue||null,...(result.phrase?{last:result}:{})})
      if(mac && result.reason && !['typed','practice'].includes(result.reason) && !state.visible) {
        tray.setToolTip('Murmur · Phrase held for review')
        tray.setTitle(' !')
      } else status()
    }
  })
  worker.on('exit',()=>{
    if(reader!==worker) return
    clearTimeout(readerTimeout)
    reader=null
    ready=false
    if(!quitting) {publish({model:'retry'}); fail('model')}
  })
}
async function setup(downloadNow) {
  if(download || reader) return
  publish({model:'checking',issue:null})
  if(!await assets.installed(modelPath)) {
    if(!downloadNow) return publish({model:'absent'})
    const controller=new AbortController()
    download=controller
    publish({model:'getting',progress:0})
    try {
      await assets.install(modelPath,(...a)=>net.fetch(...a),p=>{
        if(state.progress!==p) publish({progress:p})
      },AbortSignal.any([controller.signal,AbortSignal.timeout(600000)]))
    } catch {
      return publish({model:'absent',issue:controller.signal.aborted?null:'download'})
    } finally {download=null}
  }
  publish({model:'loading',progress:100})
  try {warm()} catch {publish({model:'retry'});fail('model')}
}
async function toggle() {
  if(state.running || launching) return pause()
  if(!ready) return show()
  checkAccess()
  if(state.direct && !output.bridge) return fail('bridge')
  if(state.direct && !state.access) { fail('permission'); authorize(); return }
  launching=true
  const epoch=state.epoch
  if(mac) {
    const permission=systemPreferences.getMediaAccessStatus('camera')
    const granted=permission==='granted' || (permission==='not-determined' &&
      await systemPreferences.askForMediaAccess('camera').catch(()=>false))
    if(epoch!==state.epoch) return
    if(!granted) {fail('camera'); shell.openExternal(cameraPane).catch(()=>{}); return}
  }
  launching=false
  publish({running:true,epoch:epoch+1,issue:null})
  status()
}
function setting(name,value) {
  if(name==='rules') {
    if(!Array.isArray(value)) return
    const [op,from,to]=value
    const rest=prefs.rules.filter(r=>r.from!==from)
    if(op==='add') {
      const entry=rule(from,to)
      if(!entry) return
      const next=prefs.rules.filter(r=>r.from!==entry.from)
      if(next.length>=60) return
      value=[entry,...next]
    } else if(op==='remove') value=rest
    else return
  }
  if(name==='login' && mac) {
    app.setLoginItemSettings({openAtLogin:!!value,args:[]})
    return publish({login:app.getLoginItemSettings().openAtLogin})
  }
  const valid={rules:Array.isArray(value),direct:mac && typeof value==='boolean',period:typeof value==='boolean',
    pause:[480,680,980].includes(value),sensitivity:['gentle','balanced','deliberate'].includes(value),
    camera:typeof value==='string' && value.length<=256}
  if(!Object.hasOwn(valid,name) || !valid[name]) return
  if(launching || state.running) pause()
  prefs[name]=value
  publish({[name]:value,issue:null})
  try {fs.writeFileSync(prefPath,JSON.stringify(prefs),{mode:0o600})}
  catch {publish({issue:'settings'})}
}
function action(name,value) {
  switch(name) {
    case 'toggle': return toggle()
    case 'pause': return pause()
    case 'hide': return panel.hide()
    case 'quit': return app.quit()
    case 'access': return authorize()
    case 'download': if(['absent','retry'].includes(state.model)) setup(true); break
    case 'stopDownload': return download?.abort()
    case 'set': if(Array.isArray(value)) setting(value[0],value[1]); break
    case 'clear': publish({last:null,issue:null}); break
    case 'copy': if(state.last) clipboard.writeText(state.last.phrase); break
    case 'captureError':
      if(value?.epoch===state.epoch && state.running)
        fail(['camera','busyCamera','tracking','disconnected'].includes(value.code)?value.code:'tracking')
      break
    case 'cameraHelp': if(mac) shell.openExternal(cameraPane).catch(()=>{}); break
  }
}
function segment(name,epoch,pixels) {
  if(!state.running || !ready || epoch!==state.epoch) return
  if(name==='begin') {
    checkAccess()
    if(state.running) output.begin({direct:state.direct,period:state.period,rules:state.rules})
  } else if(name==='cancel') output.cancel()
  else if(name==='end' && pixels instanceof Uint8Array && pixels.length<=500*7744 && pixels.length%7744===0) {
    const id=output.submit()
    if(id==null) return publish({issue:'overload'})
    publish({busy:output.pending.size,issue:null})
    reader.postMessage({id,pixels})
  }
}
async function init() {
  let bridge=null
  if(mac) {
    app.dock?.hide()
    try {bridge=require('./mac.cjs').createMac()} catch {state.issue='bridge'}
    state.login=app.getLoginItemSettings().openAtLogin
  }
  output=new Output(bridge)
  checkAccess()
  protocol.handle('murmur',request=>{
    const url=new URL(request.url)
    const file=url.pathname.slice(1)
    if(url.host!=='app' || !/^(?:index\.html|[a-z]+\.(?:css|mjs)|(?:vendor|visuals)\/[a-z_.0-9]+)$/.test(file) || file.includes('..'))
      return new Response('Missing',{status:404})
    return net.fetch(pathToFileURL(path.join(__dirname,file)).href)
  })
  const allowed=(wc,permission)=>permission==='media' && wc===panel?.webContents && wc.getURL()===home && state.running
  session.defaultSession.setPermissionCheckHandler((wc,perm,origin,details)=>
    allowed(wc,perm) && details.mediaType!=='audio')
  session.defaultSession.setPermissionRequestHandler((wc,perm,done,details)=>
    done(allowed(wc,perm) && details.mediaTypes?.length===1 && details.mediaTypes[0]==='video'))
  panel=new BrowserWindow({width:432,height:586,show:false,frame:false,resizable:false,maximizable:false,
    fullscreenable:false,backgroundColor:'#f8f8f4',roundedCorners:true,skipTaskbar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,
      contextIsolation:true,backgroundThrottling:false,devTools:!app.isPackaged}})
  panel.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  panel.webContents.on('will-navigate',event=>event.preventDefault())
  panel.webContents.on('unresponsive',()=>pause('tracking'))
  panel.webContents.on('render-process-gone',()=>{pause(); if(!quitting) panel.reload()})
  panel.on('focus',checkAccess)
  panel.on('close',event=>{if(!quitting){event.preventDefault();panel.hide()}})
  panel.on('hide',()=>publish({visible:false}))
  panel.on('show',()=>{publish({visible:true});status()})
  app.on('activate',()=>show())
  for(const event of ['suspend','lock-screen','user-did-resign-active'])
    powerMonitor.on(event,()=>{pause();publish({last:null});panel.hide()})
  const trusted=e=>e.sender===panel.webContents && e.senderFrame?.url===home
  ipcMain.handle('init',e=>trusted(e)?state:null)
  ipcMain.on('action',(e,...args)=>{if(trusted(e)) action(...args)})
  ipcMain.on('segment',(e,...args)=>{if(trusted(e)) segment(...args)})
  const icon=nativeImage.createFromPath(iconPath)
  icon.setTemplateImage(true)
  tray=new Tray(icon)
  tray.on('click',()=>panel.isVisible()?panel.hide():show())
  tray.on('right-click',()=>tray.popUpContextMenu(Menu.buildFromTemplate([
    {label:'Open Murmur',click:show},
    {label:state.running?'Pause':'Start',enabled:ready,click:toggle},
    {type:'separator'},{label:'Quit Murmur',click:()=>app.quit()}
  ])))
  status()
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Murmur',submenu:[
    {label:'Hide panel',accelerator:'CommandOrControl+W',click:()=>panel.hide()},
    {role:'quit'}]},{role:'editMenu'}]))
  state.shortcut=globalShortcut.register('Control+Alt+M',toggle)
  app.on('before-quit',()=>{
    quitting=true
    globalShortcut.unregisterAll()
    download?.abort()
    output.reset()
    reader?.kill()
  })
  await panel.loadURL(home)
  if(!mac || !app.getLoginItemSettings().wasOpenedAtLogin) show()
  setup(false)
}
