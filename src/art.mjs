// The preview uses the same landmarks as recognition. Draw only the mouth,
// stabilized for head movement so the preview remains legible at a small size.
const outer=[61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146]
const inner=[78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95]

export function outline(landmarks,width,height) {
  const a=landmarks[61], b=landmarks[291]
  const dx=(b.x-a.x)*width, dy=(b.y-a.y)*height
  const factor=146/Math.max(1,dx*dx+dy*dy)
  return outer.concat(inner).map(idx=>{
    const x=(landmarks[idx].x-(a.x+b.x)/2)*width
    const y=(landmarks[idx].y-(a.y+b.y)/2)*height
    return [(x*dx+y*dy)*factor,(y*dx-x*dy)*factor]
  })
}

const idle=[
  [-73,0],[-59,-8],[-43,-16],[-29,-23],[-15,-25],[0,-21],[15,-25],[29,-23],[43,-16],[59,-8],[73,0],
  [61,8],[48,16],[34,22],[17,26],[0,27],[-17,26],[-34,22],[-48,16],[-61,8],
  [-66,0],[-53,-1],[-39,-3],[-26,-6],[-13,-6],[0,-4],[13,-6],[26,-6],[39,-3],[53,-1],
  [66,0],[53,2],[39,4],[26,7],[13,8],[0,9],[-13,8],[-26,7],[-39,4],[-53,2]
]

export function draw(canvas,{shape,active,live}={}) {
  const c=canvas.getContext('2d')
  const ratio=Math.max(2,window.devicePixelRatio||1)
  const width=388,height=166
  if(canvas.width!==Math.round(width*ratio) || canvas.height!==Math.round(height*ratio)) {
    canvas.width=Math.round(width*ratio)
    canvas.height=Math.round(height*ratio)
  }
  c.setTransform(ratio,0,0,ratio,0,0)
  c.clearRect(0,0,width,height)
  c.translate(width/2,height/2+5)
  const color=live?'#ff6947':'#c5c5bc'
  const points=shape||idle
  const min=Math.min(...points.map(p=>p[1])),max=Math.max(...points.map(p=>p[1]))
  const scale=Math.min(1.08,84/(max-min))
  const yMid=(min+max)/2
  c.strokeStyle='#fb4d28'
  c.lineWidth=1.7
  for(const x of [-1,1]) for(const y of [-1,1]) {
    c.beginPath()
    c.moveTo(85*x,51*y); c.lineTo(99*x,51*y); c.lineTo(99*x,37*y)
    c.stroke()
  }
  c.scale(scale,scale)
  c.translate(0,-yMid)
  const get=(i,t)=>points[i].map((v,j)=>v*(1-t)+points[i+20][j]*t)
  c.lineWidth=.72
  for (let i=0;i<20;i++) {
    c.strokeStyle=active?'#ff623c66':'#fffff740'
    c.beginPath()
    c.moveTo(...points[i])
    c.lineTo(...points[20+i])
    c.lineTo(...points[(i+1)%20])
    c.stroke()
  }
  for(const t of [0,.5,1]) {
    c.beginPath()
    for(let j=0;j<20;j++) c.lineTo(...get(j,t))
    c.closePath()
    c.strokeStyle=t===.5?'#fffff744':color
    c.stroke()
    if(t===.5)continue
    c.fillStyle=active?'#ff613c':'#fafaf5'
    for(let j=0;j<20;j++) {
      c.beginPath();c.arc(...get(j,t),t===0?1.85:1.25,0,Math.PI*2);c.fill()
    }
  }
}
