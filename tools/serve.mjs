// Local practice server. Serve only public browser assets and the optional local build.
import http from 'node:http'
import {createReadStream,statSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const project=fileURLToPath(new URL('..',import.meta.url))
const types={html:'text/html; charset=utf-8',mjs:'text/javascript',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2',wasm:'application/wasm',task:'application/octet-stream',tflite:'application/octet-stream',zip:'application/zip',txt:'text/plain'}
http.createServer((req,res)=>{
  let uri
  try{uri=new URL(req.url,'http://localhost').pathname}catch{return res.writeHead(400).end()}
  if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
  const download=uri==='/Murmur-Mac.zip'
  if(!download && !/^\/(?:src\/(?:visuals\/|vendor\/)?|web\/(?:ort\/)?)?[\w.-]*$/.test(uri))return res.writeHead(404).end()
  if(uri==='/'||uri==='/index.html')uri='/web/index.html'
  if(!download && !uri.startsWith('/web/')&&!uri.startsWith('/src/'))uri='/web'+uri
  const file=path.join(project,download?'dist':'.',uri)
  const ext=path.extname(file).slice(1)
  const stat=statSync(file,{throwIfNoEntry:false})
  if(download && !stat?.isFile()) {
    res.writeHead(303, {location:'https://github.com/dmatt/murmur-mac#install-on-a-mac'})
    return res.end()
  }
  if(!stat?.isFile()||!Object.hasOwn(types,ext)||(!download && ext==='zip'))return res.writeHead(404).end()
  res.setHeader('content-security-policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; media-src 'self' blob:; img-src 'self' data:; connect-src 'self' https://huggingface.co https://*.hf.co https://*.huggingface.co; base-uri 'none'; object-src 'none'; frame-ancestors 'none'")
  res.setHeader('permissions-policy','microphone=(),camera=(self)')
  res.setHeader('referrer-policy','no-referrer')
  res.setHeader('x-content-type-options','nosniff')
  res.setHeader('content-type',types[ext])
  res.setHeader('content-length',stat.size)
  res.setHeader('cache-control','no-cache')
  if(download)res.setHeader('content-disposition','attachment; filename="'+path.basename(uri)+'"')
  if(req.method==='HEAD')return res.end()
  createReadStream(file).on('error',()=>res.destroy()).pipe(res)
}).listen(Number(process.env.PORT || 3000),'127.0.0.1',function(){
  console.log('Murmur is ready at http://127.0.0.1:'+this.address().port)
})
