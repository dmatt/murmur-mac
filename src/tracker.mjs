import {outline} from './art.mjs'
import { FaceDetector, FaceLandmarker } from './vendor/vision_bundle.mjs'
import { patcher } from './speech.mjs'

export async function tracker() {
  const base = new URL('./vendor/',import.meta.url)
  const assets = {
    wasmLoaderPath:new URL('vision_wasm_internal.js',base).href,
    wasmBinaryPath:new URL('vision_wasm_internal.wasm',base).href
  }
  const options = file => ({
    runningMode:'VIDEO',
    baseOptions:{modelAssetPath:new URL(file,base).href,delegate:'CPU'}
  })
  const detector=await FaceDetector.createFromOptions(assets,{...options('face.tflite'), minDetectionConfidence:.53})
  const mesh=await FaceLandmarker.createFromOptions(assets,{...options('lips.task'), numFaces:1})
  const crop=patcher()
  const canvas=new OffscreenCanvas(2,2)
  const context=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
  let lastStamp = -1
  function scan(image,t,showOutline=false) {
    const width=image.displayWidth || image.videoWidth || image.width
    const height=image.displayHeight || image.videoHeight || image.height
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width
      canvas.height=height
    }
    context.drawImage(image,0,0)
    const stamp=lastStamp=Math.max(t,lastStamp+1)
    const faces=detector.detectForVideo(canvas,stamp).detections
    if(faces.length!==1) return {issue:faces.length?'multiple':'missing'}
    const points=faces[0].keypoints.slice(0,4).flatMap(p=>[p.x*width,p.y*height])
    const span=Math.hypot(points[0]-points[2],points[1]-points[3])
    if (span<33) return {issue:'distance'}
    if (Math.abs(points[1]-points[3])>span*.44 ||
        Math.abs(points[4]-(points[0]+points[2])/2)>.43*span ||
        Math.min(points[6],width-points[6],height-points[7])<span*.55) return {issue:'angle'}
    const m=mesh.detectForVideo(canvas,stamp).faceLandmarks[0]
    if (!m) return {issue:'missing'}
    const d=(a,b)=>Math.hypot((m[a].x-m[b].x)*width,(m[a].y-m[b].y)*height)
    const base=d(33,263)
    if(base<30 || Math.abs(m[13].x*width-points[6])>span*.35) return {issue:'angle'}
    return {t,shape:showOutline?outline(m,width,height):null,open:d(13,14)/base,wide:d(61,291)/base,round:d(0,17)/base,...crop(canvas,points,span)}
  }
  scan.close=()=>{
    canvas.width=1
    detector.close()
    mesh.close()
  }
  return scan
}
