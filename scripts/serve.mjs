import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {siteAccess} from './site-access.mjs';
const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const access=JSON.parse(await fs.readFile(path.join(projectRoot,'content/site.json'),'utf8')).access;
const localEnv=await fs.readFile(path.join(projectRoot,'.env.local'),'utf8').catch(()=> '');
for(const name of ['CYBERPORT_SITE_PASSWORD','CYBERPORT_SESSION_SECRET']){
 const match=localEnv.match(new RegExp(`^${name}=([^\\r\\n]+)$`,'m'));
 if(!process.env[name]&&match)process.env[name]=match[1];
}
if(!process.argv.includes('--no-build'))await import('./build.mjs');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../dist');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.otf':'font/otf','.md':'text/markdown; charset=utf-8','.txt':'text/plain; charset=utf-8','.pdf':'application/pdf','.zip':'application/zip'};
const port=Number(process.env.PORT||4173);
http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);
  const method=req.method||'GET';
  let body;
  if(!['GET','HEAD'].includes(method)){
   const chunks=[];let size=0;
   for await(const chunk of req){size+=chunk.length;if(size>8192){res.writeHead(413);return res.end('Request too large');}chunks.push(chunk);}
   body=Buffer.concat(chunks);
  }
  const requestHeaders=new Headers(req.headers);
  // The in-app browser uses an opaque origin for local pages. Trust its same-origin
  // marker only on this loopback-only preview; production keeps strict Origin checks.
  if(requestHeaders.get('origin')==='null'&&requestHeaders.get('sec-fetch-site')==='same-origin'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))requestHeaders.set('origin',url.origin);
  const request=new Request(url,{method,headers:requestHeaders,body});
  const gate=await siteAccess(request,access,process.env);
  if(gate){res.writeHead(gate.status,Object.fromEntries(gate.headers));return res.end(method==='HEAD'?undefined:Buffer.from(await gate.arrayBuffer()));}
  res.setHeader('X-Robots-Tag','noindex, noarchive');
  const decoded=decodeURIComponent(url.pathname);
  let target=path.resolve(root,'.'+decoded);
  if(!target.startsWith(root+path.sep)&&target!==root){res.writeHead(403);return res.end();}
  // Review artifact lives outside dist and is never published by the static build.
  if(decoded==='/__local/icons/'||decoded==='/__local/icons'){
   const data=await fs.readFile(path.resolve(root,'../output/site/icon-review.html')).catch(()=>null);
   if(data){res.writeHead(200,{'Content-Type':types['.html'],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(data);}
  }
  let stat;try{stat=await fs.stat(target);}catch{}
  if(stat?.isDirectory()){
   if(!url.pathname.endsWith('/')){res.writeHead(308,{Location:url.pathname+'/'+url.search});return res.end();}
   target=path.join(target,'index.html');
  }
  let data,status=200;try{data=await fs.readFile(target);}catch{data=await fs.readFile(path.join(root,'404.html'));status=404;target='404.html';}
  res.writeHead(status,{'Content-Type':types[path.extname(target)]||'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(method==='HEAD'?undefined:data);
 }catch{res.writeHead(400);res.end('Bad request');}
}).listen(port,'127.0.0.1',()=>console.log(`Local: http://localhost:${port}/`));
