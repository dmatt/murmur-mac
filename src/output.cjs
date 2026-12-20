'use strict'
const {format}=require('./recognize.cjs')

// The renderer can submit cropped frames, never arbitrary text or a destination.
// All macOS references and the final decision to type stay in the main process.
class Output {
  constructor(bridge) {
    this.bridge=bridge
    this.pending=new Map()
    this.counter=0
    this.current=null
    this.previous=null
  }
  begin(options) {
    this.cancel()
    this.current={...options,target:options.direct?this.bridge.capture():null}
  }
  cancel() {
    this.release(this.current)
    this.current=null
  }
  release(job) {
    if(job?.target) this.bridge.release(job.target)
  }
  submit() {
    if(!this.current) return null
    if(this.pending.size>=2) {this.cancel(); return null}
    const id=++this.counter
    this.pending.set(id,this.current)
    this.current=null
    return id
  }
  finish({id,text,strength,peaks,error}) {
    const job=this.pending.get(id)
    if(!job) return null
    this.pending.delete(id)
    try {
      if(error) return {issue:'inference'}
      const phrase=format(text,job.period,job.rules)
      if(!phrase) return {issue:'unclear'}
      const result={phrase,original:text.toLowerCase(),reason:'practice'}
      if(!job.direct) return result
      if(!job.target) result.reason='noField'
      else if(!Number.isFinite(strength) || strength<.46 || (peaks<2 && strength<.82) ||
        phrase.length>500 || /(.{4,}?)\1\1/i.test(phrase)) result.reason='uncertain'
      else {
        // Add a separator only when the user hasn't moved the caret since our last edit.
        const join=this.previous && this.bridge.same(this.previous.target)
        const sent=this.bridge.insert(job.target,(join?' ':'')+phrase)
        result.reason=sent?'typed':'changed'
        this.release(this.previous)
        this.previous=null
        if(sent) this.previous={target:this.bridge.capture()}
      }
      return result
    } finally { this.release(job) }
  }
  reset() {
    this.cancel()
    for(const job of this.pending.values()) this.release(job)
    this.pending.clear()
    this.release(this.previous)
    this.previous=null
  }
}
module.exports={Output}
