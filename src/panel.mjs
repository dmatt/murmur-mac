import {draw} from './art.mjs'
import {Segmenter,crops} from './speech.mjs'
import {tracker} from './tracker.mjs'

const $=id=>document.getElementById(id)
const api=window.murmur
const act=api.action
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
const reasons={
  typed:'Typed',practice:'Practice',uncertain:'Uncertain · Review before using',
  noField:'Held · No editable field',changed:'Held · Focus or selection changed'
}
const problems={
  camera:['Camera access needed','Allow Murmur in Privacy & Security → Camera. Then quit and reopen the app.'],
  busyCamera:['Camera unavailable','Check the camera in Settings or close other video apps, then try again.'],
  tracking:['Tracker unavailable','Murmur couldn’t start lip tracking. Reopen the app and try again.'],
  disconnected:['Camera disconnected','Reconnect the camera or choose a different one in Settings.'],
  model:['Couldn’t load English','Quit other memory-heavy apps and try again.'],
  download:['Download interrupted','Check your internet connection and available storage, then retry.'],
  permission:['Allow direct typing','Enable Murmur in Accessibility, or choose Practice to try it here.'],
  bridge:['Typing unavailable','Choose Practice to try it here. Restart Murmur to try direct typing again.'],
  settings:['Settings weren’t saved','Check that your Mac has enough free space.'],
  overload:['One phrase skipped','Allow a little more time between phrases.'],
  unclear:['Try that again','Face the camera and mouth a short phrase a little more clearly.'],
  inference:['Couldn’t read that','Try a shorter phrase in brighter light.']
}
const guidance={
  missing:['Looking for you','Face the camera in even light. Keep your mouth in view.'],
  multiple:['More than one face','Tracking pauses until just one face is in view.'],
  distance:['Move a little closer','Keep your face centered so the camera can see your lips.'],
  angle:['Face the camera','Keep your head level and your mouth in view.'],
  opening:['Starting camera','Getting ready to read your lips.']
}
let state, monitor=false, local='opening', activity=false, shape=null
let cameraSession,problemAt=0,copyTimer
const live=()=>state?.running && state.visible && !$('home').hidden && !monitor

function paint() {
  if(state && !state.visible) return
  draw($('mesh'),{shape,active:activity,live:state?.running})
}
function status() {
  const s=state
  let msg
  if(s.issue && problems[s.issue] && !activity) msg=problems[s.issue]
  else if(s.model==='getting') msg=['Downloading English','Once installed, recognition works offline.']
  else if(s.model==='loading') msg=['Loading English','Preparing the on-device lip reader.']
  else if(s.model!=='ready') msg=['Type without a sound.',s.direct?
    'Mouth a phrase, then pause. Murmur types it where your cursor is.':
    'Try silent dictation here. Choose Direct typing to use it in other apps.']
  else if(!s.running && s.direct && !s.access) msg=['Enable direct typing','Allow Accessibility to type into other apps, or choose Practice to try it here.']
  else if(!s.running) msg=s.direct?['Ready to type','Start dictation and click a text field. Mouth a phrase, then pause to insert it.']:
    ['Practice mode','Mouth a short phrase and pause. Your words will only appear here.']
  else if(guidance[local]) msg=guidance[local]
  else if(activity) msg=['Reading lips',s.direct?'Pause briefly to finish the phrase.':'Your phrase will appear below.']
  else if(s.busy) msg=['Reading your phrase','You can keep dictating.']
  else msg=s.direct?['Ready to type','Click a text field, then mouth a phrase. Pause to insert it.']:
    ['Ready to practice','Mouth a short phrase, then pause. Nothing will be typed into other apps.']
  $('home').classList.toggle('onboarding',s.model!=='ready')
  $('title').textContent=msg[0]
  $('hint').textContent=msg[1]
}
function button() {
  const s=state
  let icon='start',label='Start dictation',suffix=s.shortcut?'⌃⌥M':'',cmd='toggle',keys=!!s.shortcut
  if(s.model!=='ready') {
    keys=false
    icon='down'
    suffix=''
    if(s.model==='absent') {label=s.issue==='download'?'Retry download':'Download English model';suffix='203 MB';cmd='download'}
    else if(s.model==='getting') {icon='close';label='Cancel download';suffix=s.progress+'%';cmd='stopDownload'}
    else if(s.model==='retry') {label='Reload model';cmd='download'}
    else {label='Getting ready…';cmd=null}
  } else if(s.running) { icon='pause';label=s.direct?'Pause dictation':'Pause practice' }
  else if(s.direct && !s.access) {icon='keyboard';label='Allow Accessibility';suffix='';keys=false}
  else if(s.issue==='camera') {label='Open Camera settings';cmd='cameraHelp';keys=false;suffix=''}
  else if(!s.direct) label='Start practice'
  $('ctaText').textContent=label
  $('suffix').textContent=keys?'':suffix
  if(keys) for(const key of ['⌃','⌥','M']) {
    const cap=document.createElement('kbd')
    cap.textContent=key
    $('suffix').append(cap)
  }
  $('suffix').classList.toggle('keys',keys)
  $('ctaIcon').firstElementChild.setAttribute('href','#'+icon)
  $('cta').disabled=!cmd
  $('cta').onclick=cmd?()=>act(cmd):null
  $('bar').hidden=s.model!=='getting'
  $('bar').value=s.progress
}

function render(s) {
  const changed=s.epoch!==state?.epoch
  const wasVisible=state?.visible
  state=s
  if(changed) {
    stopCamera()
    if(s.running) startCamera(s)
  }
  if(!s.visible && wasVisible) {monitor=false; settings(false)}
  $('direct').checked=s.direct
  $('direct').disabled=!s.mac
  $('access').textContent=s.access?'Allowed':'Allow'
  $('access').disabled=s.access||!s.mac
  $('period').checked=s.period
  $('pauseTime').value=String(s.pause)
  $('sensitivity').value=s.sensitivity
  $('login').checked=s.login
  $('login').disabled=!s.mac
  $('shortcutHelp').textContent=s.shortcut?'Press Control + Option + M to start or pause from any app.':'Shortcut unavailable. Use the Murmur menu bar icon to start or pause.'
  $('privacy').hidden=s.model==='ready'
  $('review').hidden=!$('privacy').hidden
  const result=s.last
  $('teach').hidden=!result
  $('count').textContent=s.rules?.length||0
  if(!$('corrections').hidden) listRules()
  $('copyButton').disabled=$('clear').disabled=!result
  $('copyButton').hidden=$('clear').hidden=!result
  $('resultTitle').textContent=result?reasons[result.reason]:'Last phrase'
  $('phrase').classList.toggle('empty',!result)
  $('phrase').textContent=result?result.phrase:'Your words will appear here.'
  $('badge').classList.toggle('live',s.running)
  $('badge').lastElementChild.textContent=s.running?'Camera on':'Camera off'
  $('hide').title=s.running?'Hide and keep reading lips  ⌘W':'Hide in menu bar  ⌘W'
  status()
  button()
  updatePreview()
}
async function cameras() {
  const choices=$('camera')
  choices.length=1
  try {
    const devices=await navigator.mediaDevices.enumerateDevices()
    for(const device of devices.filter(d=>d.kind==='videoinput' && d.deviceId))
      choices.add(new Option(device.label||'Camera '+choices.length,device.deviceId))
  } catch {}
  if(state.camera && !Array.from(choices.options).some(o=>o.value===state.camera))
    choices.add(new Option('Previous camera',state.camera))
  choices.value=state.camera
}
function settings(open) {
  $('corrections').hidden=true
  $('form').reset()
  $('from').setCustomValidity('')
  $('settings').hidden=!open
  $('home').hidden=open
  if(open) cameras()
  paint()
}
function updatePreview() {
  $('preview').hidden=!state.running
  $('preview').title=monitor?'Hide camera':'Show camera'
  $('preview').setAttribute('aria-label',$('preview').title)
  $('preview').setAttribute('aria-pressed',monitor)
  $('monitor').hidden=!monitor
  $('mesh').hidden=monitor
  const source=monitor?cameraSession?.stream||null:null
  if($('video').srcObject!==source) $('video').srcObject=source
  paint()
}
function stopCamera() {
  const c=cameraSession
  cameraSession=null
  c?.stream?.getTracks().forEach(t=>t.stop())
  c?.reader?.cancel().catch(()=>{})
  c?.gate?.reset()
  c?.scan?.close()
  problemAt=0
  monitor=activity=false
  local='opening'
  shape=null
}
function changeLocal(text) {
  if(text===local) return
  local=text
  status()
}
async function startCamera(s) {
  const c=cameraSession={epoch:s.epoch}
  const current=()=>cameraSession===c && state.running
  const error=code=>{
    if(current()) {
      stopCamera()
      act('captureError',{epoch:s.epoch,code})
    }
  }
  try {
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:false,video:{width:{ideal:960},height:{ideal:540},frameRate:{ideal:30,max:30},
        ...(s.camera?{deviceId:{exact:s.camera}}:{facingMode:'user'})}
    })
    if(!current()) {stream.getTracks().forEach(t=>t.stop());return}
    c.stream=stream
    updatePreview()
    const track=stream.getVideoTracks()[0]
    track.onended=()=>error('disconnected')
    track.onmute=()=>{if(current()) {c.gate?.cancel();changeLocal('missing')}}
    const scan=await tracker()
    if(!current()) {scan.close(); return}
    c.scan=scan
    c.gate=new Segmenter((name,clip)=>{
      if(!current()) return
      activity=name==='begin'
      api.segment(name,s.epoch,clip?crops(clip):undefined)
      status()
    },s)
    // Read the capture stream directly. No animation timer or visible video is
    // needed, so closing the panel does not stop background recognition.
    c.reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader()
    while(current()) {
      const {done,value}=await c.reader.read()
      if(done) {error('disconnected');break}
      try {
        if(!current()) break
        const t=value.timestamp/1000
        const f=scan(value,t,live() && !reduced.matches)
        if(f.issue) {
          c.gate.miss(t,f.issue==='multiple')
          if(shape){shape=null;paint()}
          if(!problemAt) problemAt=performance.now()
          if(f.issue==='multiple' || performance.now()-problemAt>210) changeLocal(f.issue)
        } else {
          problemAt=0
          changeLocal('')
          c.gate.push(f)
          if(live() && !reduced.matches){
            shape=f.shape||null
            paint()
          }
        }
      } finally {value.close()}
    }
  } catch (e) {
    error(e.name==='NotAllowedError'?'camera':c.stream?'tracking':'busyCamera')
  }
}

for(const [id,name] of Object.entries({hide:'hide',quit:'quit',clear:'clear',access:'access'}))
  $(id).onclick=()=>act(name)
// The two visible segments set an explicit mode. The checkbox also exposes
// the selected mode to keyboard and assistive-technology users.
document.querySelectorAll('.modes span').forEach((button,i)=>{
  button.onclick=event=>{
    event.preventDefault()
    if(!$('direct').disabled && state.direct!==(i===0)) act('set',['direct',i===0])
  }
})
for(const name of ['direct','period','login']) $(name).onchange=()=>act('set',[name,$(name).checked])
for(const name of ['sensitivity','camera']) $(name).onchange=()=>act('set',[name,$(name).value])
$('pauseTime').onchange=()=>act('set',['pause',Number($('pauseTime').value)])
$('settingsButton').onclick=()=>settings(true)
$('backButton').onclick=()=>settings(false)
$('preview').onclick=()=>{monitor=!monitor;updatePreview()}
$('copyButton').onclick=()=>{
  act('copy')
  const use=$('copyButton').querySelector('use')
  use.setAttribute('href','#check')
  clearTimeout(copyTimer)
  copyTimer=setTimeout(()=>use.setAttribute('href','#copy'),1400)
}
window.onkeydown=e=>{
  if(e.key==='Escape') {
    if(!$('corrections').hidden) settings(fromSettings)
    else if(!$('settings').hidden) settings(false)
    else if(state.running) act('toggle')
    else act('hide')
  }
  if(e.metaKey && e.key===',') settings(true)
}
let fromSettings=false
function listRules() {
  const rows=(state.rules||[]).map(r=>{
    const row=document.createElement('div')
    row.className='row'
    const edit=document.createElement('button')
    edit.textContent=r.from+'  →  '+r.to
    edit.onclick=()=>{$('from').value=r.from; $('to').value=r.to; $('to').focus()}
    const remove=document.createElement('button')
    remove.className='icon small'
    remove.title='Remove correction'
    remove.setAttribute('aria-label','Remove '+r.from)
    remove.append($('clear').firstElementChild.cloneNode(true))
    remove.onclick=()=>act('set',['rules',['remove',r.from]])
    row.append(edit,remove)
    return row
  })
  $('pairs').replaceChildren(...rows)
}
function editRules(useLast) {
  fromSettings=!useLast
  if(state.running) act('pause')
  $('settings').hidden=$('home').hidden=true
  $('corrections').hidden=false
  $('from').value=useLast?state.last.original.slice(0,100):''
  $('from').setCustomValidity('')
  $('to').value=''
  listRules()
  $(useLast?'to':'from').focus()
}
$('teach').onclick=()=>editRules(true)
$('manage').onclick=()=>editRules(false)
$('rulesBack').onclick=()=>settings(fromSettings)
$('from').oninput=$('to').oninput=()=>$('from').setCustomValidity('')
$('form').onsubmit=e=>{
  e.preventDefault()
  const a=$('from').value.trim().toLowerCase().replace(/ +/g,' '), b=$('to').value.trim()
  if(!/^[a-z0-9]+(?:[ '][a-z0-9]+)*$/.test(a) || !b || /[\p{C}\p{Zl}\p{Zp}]/u.test(b))
    $('from').setCustomValidity('Use English words, numbers and apostrophes on the left and plain text on the right.')
  else if(state.rules.length>=60 && !state.rules.some(r=>r.from===a))
    $('from').setCustomValidity('Remove a correction first. You can save up to 60.')
  if(!$('form').reportValidity()) return
  act('set',['rules',['add',a,b]])
  $('form').reset()
  $('from').focus()
}
reduced.onchange=()=>{shape=null;paint()}
api.listen(render)
const initial=await api.init()
if(!state) render(initial)
