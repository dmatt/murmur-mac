import {prepare} from './engine.mjs'
import {Segmenter,crops} from '../src/speech.mjs'

const dialog=document.querySelector('#practice')
const find=selector=>dialog.querySelector(selector)
const video=find('video'), progress=find('#progress'), begin=find('#begin')
const copy=find('#output button'), phrase=find('#phrase')
const copyGlyph=copy.querySelector('use')
const badge=find('#cameraBadge'), title=find('#practiceTitle'), hint=find('#instructions')
const notice='Download the English model and support files for research and non-commercial use only.'
const faceHelp={
  angle:['Face the camera','Hold your head level and keep your mouth in view.'],
  multiple:['One face at a time','Practice pauses until only one person is in view.'],
  distance:['Move a little closer','Center your face in the camera preview.'],
  missing:['Looking for you','Face the camera in even light with your mouth in view.']
}
let loading,engine,capture,copyTimer

function message(heading,instructions) {
  if(title.textContent!==heading) title.textContent=heading
  if(hint.textContent!==instructions) hint.textContent=instructions
}
function action(label,fn,icon) {
  begin.disabled=!fn
  begin.onclick=fn
  begin.textContent=label
  if(icon) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    const use=document.createElementNS(svg.namespaceURI,'use')
    use.setAttribute('href','#'+icon)
    svg.setAttribute('aria-hidden','true')
    svg.append(use)
    begin.prepend(svg)
  }
}
function idle() {
  progress.hidden=true
  message('Try silent dictation',notice)
  action('Download model · 203 MB',download,'download')
}
function cancel() {
  loading?.abort()
  loading=null
  idle()
}

async function download() {
  const controller=loading=new AbortController()
  progress.hidden=false
  progress.value=0
  action('Cancel download',cancel,'close')
  message('Downloading English','Your camera is off. Close this window to cancel.')
  try {
    const reader=await prepare({signal:controller.signal,onProgress:p=>{
      if(loading!==controller) return
      progress.value=p
      if(p===100) message('Preparing the model','This can take a moment on slower devices.')
      else if(p%5===0) message('Downloading English',p+'% of the 203 MB model downloaded. Your camera is off.')
    }})
    if(loading!==controller || !dialog.open) {reader.close();return}
    engine=reader
    message('Ready to practice','Allow camera access when prompted. Your words will appear only in this tab.')
    action('Start camera',start,'camera')
  } catch {
    if(loading!==controller) return
    message('Download interrupted','Check your connection and try a recent desktop browser.')
    action('Retry download · 203 MB',download,'download')
  } finally {
    if(loading===controller) {progress.hidden=true;loading=null}
  }
}

function halt() {
  const old=capture
  capture=null
  if(old?.frame!=null) video.cancelVideoFrameCallback(old.frame)
  old?.stream?.getTracks().forEach(track=>track.stop())
  video.srcObject=null
  video.hidden=find('.guide').hidden=true
  find('#poster').hidden=false
  badge.textContent='Camera off'
  old?.gate?.reset()
  old?.scan?.close()
}
function pause() {
  halt()
  message('Practice paused','The camera is off. Resume when you’re ready.')
  action('Resume practice',start,'camera')
}
function cameraError(blocked) {
  halt()
  if(blocked) message('Camera blocked','Open this page in its own tab and allow camera access in your browser settings.')
  else message('Camera unavailable','Check your camera and close other video apps. Try opening this page in its own tab.')
  action('Try camera again',start,'camera')
}

async function start() {
  if(capture || !engine || document.hidden) return
  const live=capture={reading:false,busy:false,issue:'',retry:false}
  const active=()=>capture===live && dialog.open
  action('Cancel',pause,'close')
  message('Starting camera','Allow camera access to practice silent dictation.')
  try {
    const stream=await navigator.mediaDevices.getUserMedia({
      audio:false,video:{width:{ideal:960},height:{ideal:540},frameRate:{ideal:30,max:30},facingMode:'user'}
    })
    if(!active()) {stream.getTracks().forEach(track=>track.stop());return}
    live.stream=stream
    const track=stream.getVideoTracks()[0]
    track.onended=()=>{if(active()) cameraError(false)}
    track.onmute=()=>{if(active()) {live.gate?.cancel();badge.textContent='Paused'}}
    track.onunmute=()=>{if(active()) badge.textContent='Camera on'}
    video.hidden=find('.guide').hidden=false
    find('#poster').hidden=true
    video.srcObject=stream
    badge.textContent='Camera on'
    await video.play()
    if(!active()) return
    action('Pause practice',pause,'pause')
    message('Preparing camera','Center your face in the frame.')
    const {tracker}=await import('../src/tracker.mjs')
    if(!active()) return
    const scan=await tracker()
    if(!active()) {scan.close();return}
    live.scan=scan
    live.gate=new Segmenter((name,clip)=>{
      if(!active()) return
      live.reading=name==='begin'
      if(name==='begin') live.retry=false
      if(name==='end') transcribe(clip)
      update()
    })
    live.frame=video.requestVideoFrameCallback(frame)
  } catch(e) {if(active()) cameraError(e.name==='NotAllowedError')}

  function update() {
    if(live.issue) message(...faceHelp[live.issue])
    else if(live.busy) message('Reading your phrase','The result will appear below.')
    else if(live.reading) message('Reading lips','Pause briefly to finish the phrase.')
    else if(live.retry) message('Try that again','Face the camera and mouth a short phrase in good light.')
    else message('Ready to practice','Mouth a short phrase, then pause. Check the text for mistakes.')
  }

  function frame(_,metadata) {
    if(!active()) return
    try {
      // Scan each presented frame once. CSS mirrors only the preview.
      const t=metadata.mediaTime*1000
      const sample=live.scan(video,t)
      if(sample.issue) {
        live.gate.miss(t,sample.issue==='multiple')
        live.missedAt??=t
        if(sample.issue==='multiple'||t-live.missedAt>200) live.issue=sample.issue
      } else {
        live.issue=''
        live.missedAt=null
        // Bound memory while the CPU is decoding the previous phrase.
        if(!live.busy) live.gate.push(sample)
      }
      update()
      live.frame=video.requestVideoFrameCallback(frame)
    } catch {cameraError(false)}
  }

  async function transcribe(clip) {
    live.busy=true
    try {
      const text=await engine.read(crops(clip))
      if(!active()) return
      if(text) {
        phrase.textContent=text
        find('#output').hidden=false
        resetCopy()
      } else live.retry=true
    } catch {live.retry=true}
    finally {
      live.busy=false
      if(active()) update()
    }
  }
}

function resetCopy() {
  clearTimeout(copyTimer)
  copy.querySelector('svg').replaceChildren(copyGlyph)
  copy.title='Copy last phrase'
}
copy.addEventListener('click',async()=>{
  const value=phrase.textContent
  if(!value) return
  try {
    await navigator.clipboard.writeText(value)
    if(!dialog.open || phrase.textContent!==value) return
    resetCopy()
    const check=document.createElementNS('http://www.w3.org/2000/svg','path')
    check.setAttribute('d','M4 12l5 5L20 6')
    const icon=copy.querySelector('svg')
    icon.setAttribute('viewBox','0 0 24 24')
    icon.replaceChildren(check)
    copy.title='Copied'
    copyTimer=setTimeout(resetCopy,1500)
  } catch {
    const selection=window.getSelection()
    selection.selectAllChildren(phrase)
    copy.title='Press Command+C or Control+C to copy'
  }
})

function dispose() {
  halt()
  cancel()
  engine?.close()
  engine=null
  resetCopy()
  phrase.textContent=''
  find('#output').hidden=true
}
dialog.addEventListener('close',()=>{if(!dialog.open) dispose()})
document.addEventListener('visibilitychange',()=>{if(document.hidden && capture) pause()})
window.addEventListener('pagehide',dispose)

export function openPractice() {
  if(dialog.open) return
  dispose()
  dialog.showModal()
  if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.Worker ||
      !window.WebAssembly || !window.OffscreenCanvas || !video.requestVideoFrameCallback) {
    message('Browser not supported','Open this page over HTTPS in a recent desktop browser to try Murmur.')
    action('Close',()=>dialog.close())
  } else if(document.featurePolicy?.allowsFeature('camera')===false) {
    message('Camera access blocked','Open this page in its own tab and allow camera access to try Murmur.')
    if(window.top!==window.self)
      action('Open in a new tab',()=>window.open(location.href,'_blank','noopener,noreferrer'),'arrow')
    else action('Close',()=>dialog.close())
  }
}
