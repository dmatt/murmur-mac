import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crops,resample,Segmenter} from '../src/speech.mjs'
import {Output} from '../src/output.cjs'
import {decode,format} from '../src/recognize.cjs'
import {rule} from '../src/corrections.cjs'
import {valid,installed,install} from '../src/assets.cjs'

test('resampling tracks time at 25 fps, without increasing the model limit',()=>{
  const frames=Array.from({length:31},(_,i)=>({t:i*1000/30}))
  assert.equal(resample(frames).length,26)
  assert.equal(resample([{t:0},{t:30000}]).length,500)
  assert.deepEqual(resample([]),[])
})
test('similarity alignment preserves a centered mouth and 88 x 88 pixel shape',()=>{
  const gray=new Uint8Array(192*192)
  gray.fill(230,96*192+94,96*192+99)
  const f={gray,scale:1,points:[102,94,156,94,129,136,129,158]}
  const video=crops([0,40,80].map(t=>({...f,t})))
  assert.equal(video.length,88*88*3)
  for(let i=0;i<3;i++) assert.equal(video[i*7744+44*88+44],230)
})
function exercise() {
  const events=[]
  const gate=new Segmenter((name,frames)=>events.push({name,frames}))
  let t=0
  function feed(n,fn=()=>0) {
    for(let i=0;i<n;i++) {gate.push({t,open:fn(i),wide:.4,round:.25});t+=40}
  }
  return {events,gate,feed}
}
test('motion gate ignores jitter and a static opening, keeps pre-roll, ends after stillness',()=>{
  const {feed,events}=exercise()
  feed(40,i=>i%2*.004)
  feed(40,()=>.12)
  assert.equal(events.filter(e=>e.name==='end').length,0)
  feed(25,i=>i%3*.07)
  feed(25)
  const end=events.filter(e=>e.name==='end')
  assert.equal(end.length,1)
  assert.ok(end[0].frames.length>=30)
  assert.ok(end[0].frames[0].t<3200)
})
test('a second face, tracking loss or pause discards the partial phrase',()=>{
  for(const interrupt of [g=>g.miss(800,true),g=>g.miss(1400),g=>g.cancel()]) {
    const {feed,events,gate}=exercise()
    feed(20,i=>i%2*.09)
    interrupt(gate)
    feed(30)
    assert.deepEqual(events.map(e=>e.name),['begin','cancel'])
  }
})
test('CTC merges repetitions, handles internal blanks and SentencePiece word boundaries',()=>{
  const tokens=['<blank>','<unk>','▁B','O','K','▁I','<eos>']
  const rows=[0,2,2,3,0,3,4,0,5].flatMap(i=>tokens.map((_,j)=>i===j?-.01:-11))
  const result=decode(rows,tokens)
  assert.equal(result.text,'BOOK I')
  assert.equal(result.peaks,5)
  assert.ok(result.strength>.9)
  assert.equal(decode([0,-12,-13,-14,-15,-16,-18],tokens).text,'')
})
test('corrections are literal, longest first, bounded by words and never recursive',()=>{
  const rules=[rule('air','sky'),rule('air drop','AirDrop'),rule('airdrop','wrong'),rule('cue','Q?')]
  assert.equal(format('USE AIR DROP BEFORE AIR OR HAIR',true,rules),'Use AirDrop before sky or hair.')
  assert.equal(format('CUE',true,rules),'Q?')
  assert.equal(format("THEN I'LL GO",false),"Then I'll go")
  assert.equal(rule('.*','anything'),null)
  assert.equal(rule('input','unsafe\nkey'),null)
  assert.equal(format("''"),'')
})

function mock() {
  const writes=[],live=new Set()
  let field=1
  const out=new Output({
    capture() {const t={field}; live.add(t); return t},
    same(t) {return live.has(t)&&field===t.field},
    release(t) {assert.ok(live.delete(t))},
    insert(t,phrase) {if(!this.same(t)) return false;writes.push(phrase); return true}
  })
  const begin=(direct=true,rules=[])=>{out.begin({direct,rules});return out.submit()}
  const finish=(id,strength=.8)=>out.finish({id,text:'GOOD DAY',strength,peaks:2})
  return {out,writes,begin,finish,live,move(){field++}}
}
test('in-flight recognition cannot type after pause or a focus change',()=>{
  const {out,writes,begin,finish,move,live}=mock()
  const first=begin()
  move()
  assert.equal(finish(first).reason,'changed')
  const second=begin()
  out.reset()
  assert.equal(finish(second),null)
  assert.deepEqual(writes,[])
  assert.equal(live.size,0)
})
test('practice and low-strength phrases stay local, direct inserts at the locked caret only',()=>{
  const {out,writes,begin,finish,move,live}=mock()
  assert.equal(finish(begin(false)).reason,'practice')
  assert.equal(finish(begin(),.15).reason,'uncertain')
  assert.deepEqual(writes,[])
  assert.equal(finish(begin()).reason,'typed')
  assert.equal(finish(begin(true,[rule('good day','Hello')])).phrase,'Hello.')
  move()
  finish(begin())
  assert.deepEqual(writes,['Good day.',' Hello.','Good day.'])
  out.reset()
  assert.equal(live.size,0)
})
test('offline checks never accept a corrupted asset or a failed partial download',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'murmur-test-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  const file=join(folder,'tokens.json')
  await writeFile(file,'xyz')
  assert.equal(await valid(file,3,'abc'),false)
  await assert.rejects(install(folder,async()=>new Response('bad data'),()=>{},new AbortController().signal),/Integrity/)
  assert.equal(await installed(folder),false)
})
