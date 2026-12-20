// Cross-platform smoke checks for our Apple Silicon build. Apple Gatekeeper,
// Accessibility and camera access still require testing on a real Mac.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { join } from 'node:path'

export function checkBundle(app) {
  app = fs.realpathSync(app)
  const contents = join(app,'Contents')
  const resources = join(contents,'Resources','app')
  for (const name of ['src/main.cjs','package.json','NOTICES.md',
    'src/vendor/face.tflite','src/vendor/lips.task','src/vendor/vision_wasm_internal.wasm',
    'node_modules/@koromix/koffi-darwin-arm64/darwin_arm64/koffi.node',
    'node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/onnxruntime_binding.node',
    'node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/libonnxruntime.1.31.1.dylib']) {
    assert(fs.statSync(join(resources,name)).size > 0,name)
  }
  assert(fs.existsSync(join(contents,'_CodeSignature/CodeResources')))
  assert(fs.statSync(join(contents,'MacOS/Murmur')).mode & 0o111)
  let binaries = 0
  for (const stat of fs.readdirSync(contents, {recursive:true, withFileTypes:true})) {
    const file = stat.name
    const path = join(stat.parentPath,file)
    if (stat.isSymbolicLink()) {
      assert(fs.realpathSync(path).startsWith(app+'/'),'Invalid symlink '+file)
      continue
    }
    if (!stat.isFile() || (!(fs.statSync(path).mode & 0o111) && !/\.(node|dylib)$/.test(file))) continue
    if (fs.realpathSync(path) !== path) continue // Already checked via a framework's Versions folder.
    const data = fs.readFileSync(path)
    if (data.length < 32 || data.readUInt32LE(0) !== 0xfeedfacf) continue
    assert.equal(data.readUInt32LE(4),0x0100000c,'Expected arm64 '+file)
    // Locate LC_CODE_SIGNATURE, then the SHA-256 CodeDirectory. An ad hoc
    // signature has page hashes with no certificate or CMS signer.
    let signature
    for (let i=0, pos=32; i<data.readUInt32LE(16); i++, pos+=data.readUInt32LE(pos+4))
      if(data.readUInt32LE(pos) === 0x1d) signature = data.subarray(data.readUInt32LE(pos+8))
    assert(signature,'Missing signature '+file)
    assert.equal(signature.readUInt32BE(0),0xfade0cc0)
    const cd = signature.subarray(signature.readUInt32BE(16))
    assert.equal(cd.readUInt32BE(0),0xfade0c02)
    assert.equal(cd[37],2,'Expected SHA-256 '+file)
    const hashStart = cd.readUInt32BE(16), size = cd.readUInt32BE(32), page = 2**cd[39]
    assert.equal(size,data.length-signature.length)
    if (path === join(contents,'MacOS/Murmur')) {
      for (const [slot, name] of [[1,'Info.plist'],[3,'_CodeSignature/CodeResources']]) {
        const hash = createHash('sha256').update(fs.readFileSync(join(contents,name))).digest()
        const offset = hashStart - 32*slot
        assert(hash.equals(cd.subarray(offset,offset+32)), 'Bundle seal mismatch '+name)
      }
    }
    for (let start=0, offset=hashStart; start<size; start+=page, offset+=32) {
      const block = data.subarray(start,Math.min(size,start+page))
      const hash = createHash('sha256').update(block).digest()
      assert(hash.equals(cd.subarray(offset, offset+32)), 'Code page hash mismatch '+file)
    }
    binaries++
  }
  assert(binaries === 18, 'Missing Mach-O binaries')
  console.log('Verified arm64 code pages in',binaries,'Mach-O files and checked the bundle seal and links.')
}
