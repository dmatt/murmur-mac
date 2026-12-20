'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const base = 'https://huggingface.co/eschmechel/auto-avsr-lrs3-vsr-int8-onnx/resolve/9359b251b8d9b8e2d63bada99013bb92eee3b087/'
const files = [
  ['tokens.json',78452,'97f0f20cfebadaf51f7cdb9e7a26835fa0fbd6a956701434e899a4f9934d979c'],
  ['lipread_ctc.int8.onnx',203357712,'da02d72ee472eb3d7d50f7dd309bfe81973acb4cac8bb770dd86aa97872f195b']
]
const total = files.reduce((s,item)=>s+item[1],0)

async function valid(file, size, digest) {
  try {
    if ((await fs.promises.stat(file)).size!==size) return false
    const hash = createHash('sha256')
    for await (const data of fs.createReadStream(file)) hash.update(data)
    return hash.digest('hex')===digest
  } catch {return false}
}

async function installed(folder) {
  for (const [name,size,hash] of files)
    if(!await valid(path.join(folder,name),size,hash)) return false
  return true
}

async function install(folder, fetch, progress, signal) {
  await fs.promises.mkdir(folder,{recursive:true,mode:0o700})
  let bytes=0
  for (const [name,size,hash] of files) {
    const dest=path.join(folder,name), partial=dest+'.partial'
    if(await valid(dest,size,hash)) { bytes+=size; continue }
    const response=await fetch(base+name,{signal,credentials:'omit',cache:'no-store'})
    if(!response.ok || !response.body) throw new Error('Download failed')
    let n=0
    try {
      await pipeline(Readable.fromWeb(response.body),new Transform({
        transform(chunk,_,next) {
          n+=chunk.length
          if(n>size) return next(new Error('Unexpected file size'))
          progress(Math.floor((bytes+n)*100/total))
          next(null,chunk)
        }
      }),fs.createWriteStream(partial,{mode:0o600}),{signal})
      if(!await valid(partial,size,hash)) throw new Error('Integrity check failed')
      await fs.promises.rename(partial,dest)
    } finally { await fs.promises.rm(partial,{force:true}) }
    bytes+=n
  }
}
module.exports={installed,install,valid}
