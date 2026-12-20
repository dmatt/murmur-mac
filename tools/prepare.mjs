// Fetch the tracking weights at build time, never from a live camera session.
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const dest = 'src/vendor/'
await mkdir(dest, {recursive:true})
for (const name of ['vision_bundle.mjs','wasm/vision_wasm_internal.js','wasm/vision_wasm_internal.wasm']) {
  await copyFile('node_modules/@mediapipe/tasks-vision/'+name, dest+name.split('/').at(-1))
}
const digest = b => createHash('sha256').update(b).digest('hex')
for (const [path, target, hash] of [
  ['face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite', 'face.tflite','b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f'],
  ['face_landmarker/face_landmarker/float16/1/face_landmarker.task','lips.task','64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff']
]) {
  const old = await readFile(dest+target).catch(()=>null)
  if (old && digest(old)===hash) continue
  const data = execFileSync('curl', ['--fail','--silent','--show-error','--location','--retry','2',
    'https://storage.googleapis.com/mediapipe-models/'+path], {maxBuffer:8*1024*1024})
  if (digest(data)!==hash) throw new Error('Integrity check failed for '+target)
  await writeFile(dest+target, data)
}

// Resolve the browser runtime via the same integrity-locked install as the app.
for (const file of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  await copyFile('node_modules/onnxruntime-web/dist/'+file, 'web/ort/'+file)
}
