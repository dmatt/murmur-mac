'use strict'
// Isolate native inference from the menu bar, global shortcut and focus checks.
const {openReader}=require('./recognize.cjs')
const port=process.parentPort
openReader(process.argv[2]).then(read=>{
  port.on('message',async ({data:{id,pixels}})=>{
    try { port.postMessage({id,...await read(pixels)}) }
    catch { port.postMessage({id,error:true}) }
    finally {pixels.fill(0)}
  })
  port.postMessage({ready:true})
}).catch(()=>process.exit(1))
