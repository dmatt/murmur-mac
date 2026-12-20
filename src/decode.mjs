const logsum = (a,b) => {
  if(a===-Infinity) return b
  if(b===-Infinity) return a
  return Math.max(a,b)+Math.log1p(Math.exp(-Math.abs(a-b)))
}

// CTC prefix search. A repeated symbol needs a blank in between to extend the string.
// Keep separate blank and nonblank path mass so adjacent identical letters survive.
export function decode(logProbs, tokens, width=7) {
  const vocab=tokens.length
  let beam=[{key:'',last:0, blank:0, mark:-Infinity, total:0}]
  let peakMass=0, peaks=0, prev=0
  for(let base=0;base<logProbs.length;base+=vocab) {
    const top=[]
    for(let i=1;i<vocab-1;i++) {
      const score=logProbs[base+i]
      if(score< -12 || (top.length===10 && score<=logProbs[base+top[9]])) continue
      let j=top.length
      while(j && score>logProbs[base+top[j-1]]) j--
      top.splice(j,0,i)
      if(top.length>10) top.pop()
    }
    const blank=logProbs[base]
    const best=top.length && logProbs[base+top[0]]>blank ? top[0] : 0
    if(best && best!==prev) {peakMass+=logProbs[base+best]; peaks++}
    prev=best
    const paths=new Map()
    function get(key,last) {
      let p=paths.get(key)
      if(!p) {p={key,last,blank:-Infinity,mark:-Infinity}; paths.set(key,p)}
      return p
    }
    for(const p of beam) {
      const old=get(p.key,p.last)
      old.blank=logsum(old.blank,p.total+blank)
      for(const i of top) {
        const score=logProbs[base+i]
        if(i===p.last) old.mark=logsum(old.mark,p.mark+score)
        const next=get(p.key+String.fromCharCode(i),i)
        next.mark=logsum(next.mark,(i===p.last?p.blank:p.total)+score)
      }
    }
    beam=Array.from(paths.values())
    for(const p of beam) p.total=logsum(p.blank,p.mark)
    beam.sort((a,b)=>b.total-a.total)
    beam.length=Math.min(width,beam.length)
  }
  const text=Array.from(beam[0].key,k=>tokens[k.charCodeAt(0)]).join('')
    .replace(/<unk>/g,' ').replace(/▁/g,' ').replace(/\s+/g,' ').trim()
  return { text, strength:peaks?Math.exp(peakMass/peaks):0, peaks }
}
