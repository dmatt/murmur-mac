// Build the arm64 app from a clean allowlist on macOS or Linux x64.
// Electron, native dependencies and the Linux signing tool are pinned.
// Ad hoc signatures allow Apple Silicon to load code. They do not provide
// Developer ID verification or Apple notarization.
import { packager } from '@electron/packager'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import * as fs from 'node:fs'
import assert from 'node:assert/strict'
import { checkBundle } from './verify-mac.mjs'

const require = createRequire(import.meta.url)
const plist = createRequire(require.resolve('@electron/packager'))('plist')
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const cache = resolve('dist/build')
fs.mkdirSync(cache, {recursive:true})
const stage = fs.mkdtempSync(join(cache,'murmur-'))
const inputs = join(stage, 'app')
const run = (tool, args, cwd = stage) => execFileSync(tool, args, {cwd, stdio:'inherit'})
const meta = require('../package.json')
const version = meta.devDependencies.electron
assert.equal(version,'45.8.2')
assert.equal(meta.dependencies.koffi,'3.5.1')
assert.equal(meta.dependencies['onnxruntime-node'],'1.31.1')

function download(file, url, expected) {
  const path = join(cache, file)
  const candidate = fs.existsSync(path) ? path : join(stage, file)
  if (candidate !== path)
    run('curl', ['--proto','=https','-fsSL','--retry','2',url,'-o',candidate])
  const hash = createHash('sha256').update(fs.readFileSync(candidate)).digest('hex')
  assert.equal(hash, expected, 'Failed integrity check for ' + path)
  if (candidate !== path) fs.renameSync(candidate, path)
  return path
}

const zip = 'electron-v' + version + '-darwin-arm64.zip'
download(zip, 'https://github.com/electron/electron/releases/download/v' + version + '/' + zip,
  '4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e')
const koffi = download('koffi-3.5.1.tgz',
  'https://registry.npmjs.org/@koromix/koffi-darwin-arm64/-/koffi-darwin-arm64-3.5.1.tgz',
  '6ecf86348be5302bb2edc6c1defc03daffb392e7212ee0512715485ffaae2040')
const ort = 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/'
const license = download('onnxruntime-LICENSE',ort+'LICENSE',
  '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c')
const notices = download('onnxruntime-ThirdPartyNotices.txt',ort+'ThirdPartyNotices.txt',
  '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3')

function include(path) {
  fs.cpSync(path, join(inputs,path), {recursive:true})
}
for (const file of ['src', 'art/trayTemplate.png','art/trayTemplate@2x.png','README.md','NOTICES.md'])
  include(file)
const {name, productName, description, main, dependencies} = meta
fs.writeFileSync(join(inputs,'package.json'), JSON.stringify({
  name, productName, description, main, version:meta.version, dependencies
}))
for (const file of [
  'onnxruntime-common/package.json','onnxruntime-common/dist',
  'onnxruntime-node/package.json','onnxruntime-node/dist','onnxruntime-node/bin/napi-v6/darwin/arm64',
  'koffi/package.json','koffi/LICENSE.txt','koffi/index.cjs','koffi/src/koffi/index.cjs',
  'koffi/src/koffi/src/static.cjs'
]) include('node_modules/' + file)
const native = join(inputs,'node_modules/@koromix/koffi-darwin-arm64')
fs.mkdirSync(native,{recursive:true})
run('tar',['-xzf',koffi,'--strip-components=1','-C',native])
for (const file of [license,notices])
  fs.copyFileSync(file, join(inputs,file.split('/').at(-1)))

const [dir] = await packager({
  dir:inputs, tmpdir:stage, out:join(stage,'dist'), name:productName,
  electronVersion:version, electronZipDir:cache, platform:'darwin', arch:'arm64',
  appBundleId:'app.murmur.dictation', appCategoryType:'public.app-category.productivity',
  extendInfo:{
    LSUIElement:true, LSMinimumSystemVersion:'14.0',
    NSCameraUsageDescription:'Murmur reads mouth movements for silent dictation. Video stays on your Mac.'
  },
  asar:false, asarIntegrityDigest:false,
  prune:false, osxSign:false
})
const app = join(dir,'Murmur.app')
const contents = join(app, 'Contents')
const info = join(contents, 'Info.plist')
const props = plist.parse(fs.readFileSync(info,'utf8'))
for (const name of ['Microphone','AudioCapture','BluetoothAlways','BluetoothPeripheral'])
  delete props['NS'+name+'UsageDescription']
fs.writeFileSync(info,plist.build(props))
for (const file of ['LICENSE','LICENSES.chromium.html'])
  fs.copyFileSync(join(dir,file),join(contents,'Resources',file))
fs.copyFileSync('art/Murmur.icns',join(contents,'Resources',props.CFBundleIconFile))
const packages = join(contents,'Resources/app/node_modules')
for (const file of fs.readdirSync(packages,{recursive:true})) {
  if (file.endsWith('.node') || file.endsWith('.dylib')) {
    const path = join(packages,file)
    fs.chmodSync(path,0o755)
    if (process.platform === 'darwin') run('codesign',['--force','--sign','-',path])
  }
}

if (process.platform === 'darwin') {
  run('codesign',['--force','--deep','--sign','-',app])
  run('codesign',['--verify','--deep','--strict',app])
} else {
  assert(process.platform === 'linux' && process.arch === 'x64', 'Build on macOS or Linux x64')
  const tar = download('rcodesign.tar.gz',
    'https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz',
    'dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002')
  run('tar',['-xzf',tar,'--strip-components=1'])
  run(join(stage,'rcodesign'),['sign','--config-file','/dev/null',app])
}
run('chmod',['-R','u+rwX,go+rX',app])
checkBundle(app)
const archive = join(stage,'Murmur-Mac.zip')
run('zip',['-qryX',archive,'Murmur.app'],dir)
run('unzip',['-tq',archive])
const final = resolve('dist/Murmur-Mac.zip')
fs.renameSync(archive,final)
console.log(final, Math.round(fs.statSync(final).size/1e6)+' MB')
fs.rmSync(stage,{recursive:true,force:true})
