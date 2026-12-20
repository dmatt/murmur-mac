// Browser-only worker. The model's publisher restricts it to research and non-commercial use.
// ONNX Runtime Web 1.30.0, WASM-only distribution from the official onnxruntime-web package.
import * as ort from './ort.wasm.min.mjs'
import {decode} from '../../src/decode.mjs'

ort.env.wasm.numThreads=1
ort.env.wasm.proxy=false
ort.env.wasm.wasmPaths=new URL('./',import.meta.url).href
const root='https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx/resolve/9359b251b8d9b8e2d63bada99013bb92eee3b087/'
const files=[
  ['tokens.json',78452,'97f0f20cfebadaf51f7cdb9e7a26835fa0fbd6a956701434e899a4f9934d979c'],
  ['lipread_ctc.int8.onnx',203357712,'da02d72ee472eb3d7d50f7dd309bfe81973acb4cac8bb770dd86aa97872f195b']
]
const total=files.reduce((sum,[,size])=>sum+size,0)
let loaded=0, previous=-1
async function getAsset([name,size,expected]) {
  const url=root+name
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'})
  if(!response.ok || !response.body) throw new Error('Could not download the English model.')
  const bytes=new Uint8Array(size)
  const reader=response.body.getReader()
  let offset=0
  for(;;) {
    const {done,value}=await reader.read()
    if(done) break
    if(offset+value.length>size) {
      await reader.cancel()
      throw new Error('Unexpected model size.')
    }
    bytes.set(value,offset)
    offset+=value.length
    loaded+=value.length
    const progress=Math.floor(loaded*100/total)
    if(progress!==previous) {postMessage({progress});previous=progress}
  }
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const hex=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')
  if(offset!==size || hex!==expected) throw new Error('The English model failed verification.')
  return bytes
}

let session,tokens
async function initialize() {
  tokens=JSON.parse(new TextDecoder().decode(await getAsset(files[0])))
  const bytes=await getAsset(files[1])
  session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']})
}

async function read(pixels) {
  const frames=pixels.length/7744
  const floats=new Float32Array(pixels.length)
  for(let i=0;i<pixels.length;++i) floats[i]=(pixels[i]/255-.421)/.165
  pixels.fill(0)
  const input=new ort.Tensor('float32',floats,[1,1,frames,88,88])
  try {
    const {log_probs}=await session.run({video:input})
    try {
      const raw=decode(log_probs.data,tokens).text
      const phrase=raw.replace(/[^A-Z0-9' ]+/gi,' ').trim().replace(/\s+/g,' ').toLowerCase().replace(/\bi\b/g,'I')
      return /[a-z0-9]/i.test(phrase)?phrase[0].toUpperCase()+phrase.slice(1)+'.':''
    } finally {log_probs.dispose()}
  } finally {input.dispose();floats.fill(0)}
}

let queue=Promise.resolve()
self.onmessage=({data:{id,pixels}})=>{
  queue=queue.then(async()=>{
    try {
      const text=pixels?await read(pixels):await initialize()
      postMessage({id,text})
    } catch {
      postMessage({id,error:pixels?'Could not read that phrase. Please try again.':'Could not load the English model. Check the connection and try again.'})
    }
  })
}
