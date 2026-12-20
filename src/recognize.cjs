'use strict'

const {decode}=require('./decode.mjs')

function format(raw, punctuation=true, rules=[]) {
  const normalized=raw.replace(/[^A-Z0-9' ]+/gi,' ').trim().replace(/\s+/g,' ')
  if(!normalized || !/[a-z0-9]/i.test(normalized)) return ''
  const sentence=require('./corrections.cjs').apply(normalized,rules)
  return sentence+(punctuation && !/[.!?…]$/.test(sentence)?'.':'')
}

async function openReader(directory) {
  const ort=require('onnxruntime-node')
  const path=require('node:path')
  const tokens=JSON.parse(await require('node:fs/promises').readFile(path.join(directory,'tokens.json'),'utf8'))
  const session=await ort.InferenceSession.create(path.join(directory,'lipread_ctc.int8.onnx'), {
    intraOpNumThreads:Math.min(4,require('node:os').availableParallelism()),
    interOpNumThreads:1, executionProviders:['cpu'], graphOptimizationLevel:'all',
    extra:{session:{'intra_op':{allow_spinning:'0'},'inter_op':{allow_spinning:'0'}}}
  })
  return async pixels=>{
    const frames=pixels.length/(88*88)
    if(!Number.isInteger(frames) || frames<5 || frames>500) throw new Error('Invalid clip length')
    const data=new Float32Array(pixels.length)
    for(let i=0;i<data.length;i++) data[i]=(pixels[i]/255-.421)/.165
    const input=new ort.Tensor('float32',data,[1,1,frames,88,88])
    try {
      const result=await session.run({video:input})
      try { return decode(result.log_probs.data,tokens) }
      finally { result.log_probs.dispose() }
    } finally {input.dispose(); data.fill(0)}
  }
}
module.exports={decode,format,openReader}
