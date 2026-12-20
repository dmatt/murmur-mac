// Called only from the web practice opt-in. No camera or microphone access here.
export async function prepare({signal,onProgress=()=>{}}={}) {
  if(signal?.aborted) throw signal.reason
  if(!window.isSecureContext || !crypto.subtle || !window.Worker)
    throw new Error('Practice requires a secure connection and a modern browser.')

  const worker=new Worker(new URL('./ort/reader.mjs',import.meta.url),{type:'module'})
  const pending=new Map()
  let stopped=false, serial=0
  const abort=()=>stop(signal.reason)
  const stop=(reason=new DOMException('Practice stopped','AbortError'))=>{
    if(stopped) return
    stopped=true
    signal?.removeEventListener('abort',abort)
    worker.terminate()
    for(const job of pending.values()) {
      clearTimeout(job.timer)
      job.reject(reason)
    }
    pending.clear()
  }
  function request(pixels) {
    if(stopped) return Promise.reject(new DOMException('Practice stopped','AbortError'))
    if(pending.size>=2) return Promise.reject(new Error('Please wait for the previous phrase.'))
    return new Promise((resolve,reject)=>{
      const id=++serial
      const timer=setTimeout(()=>stop(new Error('Practice timed out. Please try again.')),pixels?90000:600000)
      pending.set(id,{timer,resolve,reject})
      try {worker.postMessage({id,pixels})}
      catch(error) {stop(error)}
    })
  }
  worker.onmessage=({data})=>{
    if(stopped) return
    if(data.progress!=null) {
      onProgress(data.progress)
      return
    }
    const job=pending.get(data.id)
    if(!job) return
    clearTimeout(job.timer)
    pending.delete(data.id)
    if(data.error) job.reject(new Error(data.error))
    else job.resolve(data.text)
  }
  worker.onerror=worker.onmessageerror=()=>stop(new Error('The practice engine could not run in this browser.'))
  signal?.addEventListener('abort',abort,{once:true})
  try {await request()}
  catch(error) {stop();throw error}
  return {
    async read(pixels) {
      if(!(pixels instanceof Uint8Array) || pixels.length%7744 || pixels.length<5*7744 || pixels.length>500*7744)
        throw new Error('Expected 5 to 500 grayscale mouth frames.')
      return request(pixels)
    },
    close:()=>stop()
  }
}
