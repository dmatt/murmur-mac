'use strict'

// Exact sequences of English model words, not fuzzy substitutions. Longest
// matches win, with a single pass so the output cannot trigger another rule.
function rule(from,to) {
  if(typeof from!=='string'||typeof to!=='string') return null
  from=from.trim().replace(/ +/g,' ').toLowerCase()
  to=to.trim()
  if(!/^[a-z0-9]+(?:[ '][a-z0-9]+)*$/.test(from) || from.length>100 ||
    !to.length || to.length>160 || !to.isWellFormed() || /[\p{C}\p{Zl}\p{Zp}]/u.test(to)) return null
  return {from,to}
}

function apply(text, rules) {
  if(!text) return ''
  const pairs=new Map()
  for(const pair of rules||[]) {
    const entry=rule(pair?.from,pair?.to)
    if(entry) pairs.set(entry.from,entry.to)
  }
  const base=text.toLowerCase().replace(/\bi\b/g,'I')
  let value=base.charAt(0).toUpperCase()+base.slice(1)
  if(pairs.size) {
    const pattern=[...pairs.keys()].sort((a,b)=>b.length-a.length).join('|')
    value=value.replace(new RegExp("(?<![a-z0-9'])("+pattern+")(?![a-z0-9'])",'gi'),s=>pairs.get(s.toLowerCase()))
  }
  return value
}

module.exports={rule,apply}
