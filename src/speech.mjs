// Adapted for JavaScript from Auto-AVSR, Copyright 2023 Imperial College London
// (Pingchuan Ma). Reference data under Apache-2.0. See NOTICES.md.
// Four BlazeFace points on the Auto-AVSR 256px reference face, in image order.
const REF = [102.073943,94.272304, 156.361305,93.578156, 129.003738,135.90343, 129.313373,157.822996]
const SIDE = 192
const GAP = 40 // milliseconds at the model's 25 fps

function centered(points) {
  const x = (points[0]+points[2]+points[4]+points[6])/4
  const y = (points[1]+points[3]+points[5]+points[7])/4
  return points.map((v,i)=>v-(i%2?y:x))
}
const template = centered(REF)

// Smooth scale, rotation and relative landmark motion, preserving head translation.
// The inverse similarity transform maps each output pixel into the source patch.
export function align(frames, index, out, offset=0) {
  const radius = Math.min(6, index, frames.length-1-index)
  const mean = new Float64Array(8)
  for (let j=index-radius; j<=index+radius; ++j) {
    const p = frames[j].points
    for (let k=0; k<8; ++k) mean[k] += p[k]/(2*radius+1)
  }
  const frame = frames[index]
  const src = centered(mean), delta = centered(frame.points)
  let dot=0, cross=0, norm=0
  for (let j=0;j<8;j+=2) {
    dot += src[j]*template[j]+src[j+1]*template[j+1]
    cross += src[j+1]*template[j]-src[j]*template[j+1]
    norm += src[j]**2+src[j+1]**2
  }
  const factor = frame.scale*norm/(dot*dot+cross*cross)
  const a=dot*factor, b=cross*factor
  const cx=SIDE/2+(src[6]-delta[6])*frame.scale
  const cy=SIDE/2+(src[7]-delta[7])*frame.scale
  const gray = frame.gray
  for (let y=-44;y<44;y++) {
    let x0=cx-44*a-b*y, y0=cy-44*b+a*y
    for (let x=0;x<88;x++, x0+=a, y0+=b) {
      const u=Math.floor(x0), v=Math.floor(y0), dx=x0-u, dy=y0-v
      const p=v*SIDE+u
      out[offset++] = u<0 || u>=SIDE-1 || v<0 || v>=SIDE-1 ? 0 :
        (gray[p]*(1-dx)+gray[p+1]*dx)*(1-dy) + (gray[p+SIDE]*(1-dx)+gray[p+SIDE+1]*dx)*dy
    }
  }
}

export function resample(frames) {
  if (!frames.length) return []
  const out = []
  let j = 0
  for(let t=frames[0].t; t<=frames.at(-1).t+GAP/2 && out.length<500; t+=GAP) {
    while (j+1<frames.length && t*2>=frames[j].t+frames[j+1].t) ++j
    out.push(frames[j])
  }
  return out
}

export function crops(frames) {
  const sequence = resample(frames)
  const pixels = new Uint8ClampedArray(88*88*sequence.length)
  for(let i=0;i<sequence.length;i++) align(sequence,i,pixels,i*88*88)
  return new Uint8Array(pixels.buffer)
}

export function patcher() {
  const canvas = new OffscreenCanvas(SIDE,SIDE)
  const ctx = canvas.getContext('2d',{willReadFrequently:true,alpha:false})
  return function patch(image, points, eyeSpan) {
    const size = eyeSpan*2.55
    ctx.fillRect(0,0,SIDE,SIDE)
    ctx.drawImage(image,points[6]-size/2,points[7]-size/2,size,size,0,0,SIDE,SIDE)
    const rgba = ctx.getImageData(0,0,SIDE,SIDE).data
    const gray = new Uint8Array(SIDE*SIDE)
    for(let i=0,j=0; i<gray.length; i++,j+=4)
      gray[i]=(77*rgba[j]+150*rgba[j+1]+29*rgba[j+2]+128)>>8
    return {points,gray,scale:SIDE/size}
  }
}

// Distances are fractions of the distance between the outer eye corners.
// Look for repeated changes in lip aperture and width, not head motion or a held smile.
function change(a,b) {
  return Math.max(Math.abs(a.open-b.open), .72*Math.abs(a.wide-b.wide), .7*Math.abs(a.round-b.round))
}
export class Segmenter {
  constructor(handler, {pause=680, sensitivity='balanced'}={}) {
    this.emit=handler
    this.pause=pause
    this.threshold=({gentle:.014, balanced:.024, deliberate:.038})[sensitivity] || .024
    this.reset()
  }
  reset() {
    this.frames=[]
    this.hits=[]
    this.active=false
    this.lastMovement=-Infinity
  }
  cancel() {
    if(this.active) this.emit('cancel')
    this.reset()
  }
  miss(t, multiple=false) {
    if (multiple || (this.frames.length && t-this.frames.at(-1).t>180)) this.cancel()
  }
  push(frame) {
    const t=frame.t, prev=this.frames.at(-1)
    if (prev && (t-prev.t>180 || t<=prev.t || (frame.points && prev.points &&
      Math.hypot(frame.points[6]-prev.points[6],frame.points[7]-prev.points[7])*prev.scale>55))) this.cancel()
    const list = this.frames
    let move=0
    for(let i=list.length-1;i>=0 && t-list[i].t<125;i--) move=Math.max(move,change(frame,list[i]))
    list.push(frame)
    if (move > this.threshold) {
      this.hits.push(t)
      this.lastMovement=t
    }
    if(!this.active) {
      while(list.length && t-list[0].t>410) list.shift()
      while(this.hits.length && t-this.hits[0]>210) this.hits.shift()
      if(this.hits.length>=2 && this.hits.at(-1)-this.hits[0]>=28) {
        this.active=true
        this.emit('begin')
      }
    }
    if (this.active && (t-this.lastMovement>=this.pause || t-list[0].t>=12000)) {
      const duration=this.lastMovement-this.hits[0]
      const clip=list.filter(f=>f.t<=this.lastMovement+180)
      // Require articulated movement. Brief twitches and a single opening do not qualify.
      const n = clip.length
      const enough = duration>=200 && this.hits.length>=5 && n>=8 &&
        n*1000/Math.max(1,clip.at(-1).t-clip[0].t)>=14
      this.reset()
      if (enough) this.emit('end',clip)
      else this.emit('cancel')
    }
    return move
  }
}
