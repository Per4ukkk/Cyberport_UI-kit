import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

const cookieName='cyberport_session';
const sessionSeconds=7*24*60*60;
const headers={
 'Cache-Control':'private, no-store',
 'X-Robots-Tag':'noindex, noarchive',
 'X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const equal=(a,b)=>timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());

// Machine paths stay stable. This list never opens HTML pages or the search index.
export function isMachinePath(pathname){
 return /^\/ai\/(?:[a-z0-9-]+\.(?:json|md|txt)|components\/[a-z0-9-]+\.md|sources\/[a-z0-9.-]+\.txt)$/.test(pathname)
  || /^\/llms(?:-full)?\.txt$/.test(pathname)
  || /^\/docs\/[a-z0-9-]+\/index\.md$/.test(pathname)
  || /^\/design-review\/(?:index\.md|handoff\/index\.md|sources\/(?:checklist|handoff)\.pdf)$/.test(pathname)
  || /^\/icon-library\/(?:index\.(?:json|md)|README\.md|svg\/[a-z0-9.-]+\.svg)$/.test(pathname)
  || /^\/downloads\/cyberport-(?:ui-kit|icons)\.zip$/.test(pathname)
  || /^\/ui-kit\/[a-z0-9.-]+\.(?:js|css)$/.test(pathname)
  || /^\/(?:assets|fonts|Icons)\/.+\.(?:svg|webp|png|jpg|jpeg|woff2|otf)$/.test(pathname);
}

function normalizedPath(url){
 try{
  const value=decodeURIComponent(url.pathname);
  if(/[\\%\0]/.test(value)||value.split('/').some(part=>part==='.'||part==='..')||value.includes('//'))return null;
  return value;
 }catch{return null;}
}
function safeNext(value){
 if(!value?.startsWith('/')||value.startsWith('//')||/[\\\r\n]/.test(value))return '/';
 try{
  const url=new URL(value,'https://local.invalid');
  if(url.origin!=='https://local.invalid'||!normalizedPath(url)||/^\/(?:login|logout)(?:\/|$)/.test(url.pathname))return '/';
  return url.pathname+url.search+url.hash;
 }catch{return '/';}
}
function signingKey(password,secret){return createHmac('sha256',secret).update(password).digest();}
function signature(payload,key){return createHmac('sha256',key).update(payload).digest('base64url');}
export function createSession(password,secret,now=Date.now()){
 const payload=Buffer.from(JSON.stringify({v:1,exp:Math.floor(now/1000)+sessionSeconds,nonce:randomBytes(16).toString('hex')})).toString('base64url');
 return `${payload}.${signature(payload,signingKey(password,secret))}`;
}
function validSession(value,password,secret){
 if(!value||value.length>1024)return false;
 const parts=value.split('.');
 if(parts.length!==2||!equal(parts[1],signature(parts[0],signingKey(password,secret))))return false;
 try{
  const {v,exp}=JSON.parse(Buffer.from(parts[0],'base64url'));
  const now=Math.floor(Date.now()/1000);
  return v===1&&Number.isSafeInteger(exp)&&exp>now&&exp<=now+sessionSeconds;
 }catch{return false;}
}
function hasSession(request,password,secret){
 const cookie=request.headers.get('cookie')||'';
 const value=cookie.split(';').map(part=>part.trim()).find(part=>part.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 return validSession(value,password,secret);
}
function hasBasicAuth(request,password){
 const authorization=request.headers.get('authorization')||'';
 if(authorization.length>8192||!/^Basic /i.test(authorization))return false;
 const credentials=Buffer.from(authorization.slice(6),'base64').toString('utf8');
 const separator=credentials.indexOf(':');
 return separator>=0&&equal(credentials.slice(0,separator),'cyberport')&&equal(credentials.slice(separator+1),password);
}
function sameOrigin(request){
 const origin=request.headers.get('origin');
 return (!origin||origin===new URL(request.url).origin)&&request.headers.get('sec-fetch-site')!=='cross-site';
}
function cookie(value,request,age=sessionSeconds){
 return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol==='https:'?'; Secure':''}`;
}
function respond(text,status=200,extra={}){return new Response(text,{status,headers:{...headers,...extra}});}
function loginPage(next,error=''){
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, noarchive"><title>Вход — Cyberport UI Kit</title><style>*{box-sizing:border-box}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:#f7f9fa;color:#262c31;font:16px/1.5 system-ui,-apple-system,sans-serif}.card{width:100%;max-width:400px;padding:32px;background:#fff;border:1px solid #e1e4e6;border-radius:16px}.brand{margin:0 0 32px;font-size:20px;letter-spacing:-.6px}.brand span{color:#0095ff}h1{font-size:28px;line-height:1.2;margin:0 0 12px}.intro{margin:0 0 24px;color:#667785}label{display:block;margin-bottom:8px}input,button{font:inherit;width:100%;border-radius:8px}input{padding:10px 12px;border:1px solid #cbd2d8;background:#fff;color:inherit}input:focus-visible,button:focus-visible{outline:2px solid #0095ff;outline-offset:3px}button{margin-top:20px;padding:11px 16px;border:0;background:#0095ff;color:#fff;cursor:pointer}button:hover{background:#0085e6}.error{color:#b3261e;margin:12px 0 0}</style></head><body><main class="card"><p class="brand"><span>cyberport</span> ui kit</p><h1>Вход в UI-kit</h1><p class="intro">Введите пароль доступа.</p><form method="post" action="/login/"><input type="hidden" name="next" value="${esc(next)}"><label for="password">Пароль</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus${error?' aria-invalid="true" aria-describedby="login-error"':''}>${error?`<p id="login-error" class="error" role="alert">${esc(error)}</p>`:''}<button type="submit">Войти</button></form></main></body></html>`;
}

// Return null to continue serving the original static response, without rewriting URLs.
export async function siteAccess(request,settings={},env=process.env){
 if(settings.enabled!==true)return null;
 const url=new URL(request.url),pathname=normalizedPath(url);
 if(!pathname)return respond('Bad request',400);
 if(pathname==='/robots.txt'||pathname==='/favicon.svg')return null;
 const machine=isMachinePath(pathname);
 if(machine&&settings.machinePassword===false)return null;
 const password=env.CYBERPORT_SITE_PASSWORD,secret=env.CYBERPORT_SESSION_SECRET;
 // Missing server configuration never opens the site by accident.
 if(!password||password.length<16||!secret||secret.length<32)return respond('Доступ временно недоступен. Попробуйте позже.',503,{'Content-Type':'text/plain; charset=utf-8'});
 const authorized=hasSession(request,password,secret)||hasBasicAuth(request,password);
 if(pathname==='/logout/'||pathname==='/logout'){
  if(request.method!=='POST')return respond('Method not allowed',405,{Allow:'POST'});
  if(!sameOrigin(request))return respond('Forbidden',403);
  return respond(null,303,{Location:'/login/','Set-Cookie':cookie('',request,0)});
 }
 if(pathname==='/login/'||pathname==='/login'){
  if(request.method==='GET'||request.method==='HEAD'){
   const next=safeNext(url.searchParams.get('next'));
   if(authorized)return respond(null,303,{Location:next});
   return respond(request.method==='HEAD'?null:loginPage(next),200,{'Content-Type':'text/html; charset=utf-8'});
  }
  if(request.method!=='POST')return respond('Method not allowed',405,{Allow:'GET, HEAD, POST'});
  if(!sameOrigin(request))return respond('Forbidden',403);
  if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type')||''))return respond('Unsupported media type',415);
  if(Number(request.headers.get('content-length'))>8192)return respond('Request too large',413);
  let body;try{body=await request.text();}catch{return respond('Bad request',400);}
  if(Buffer.byteLength(body)>8192)return respond('Request too large',413);
  const form=new URLSearchParams(body),next=safeNext(form.get('next'));
  if(!equal(form.get('password')||'',password))return respond(loginPage(next,'Неверный пароль. Попробуйте ещё раз.'),401,{'Content-Type':'text/html; charset=utf-8'});
  return respond(null,303,{Location:next,'Set-Cookie':cookie(createSession(password,secret),request)});
 }
 if(authorized)return null;
 if(machine)return respond('Authentication required',401,{'Content-Type':'text/plain; charset=utf-8','WWW-Authenticate':'Basic realm="Cyberport UI Kit", charset="UTF-8"'});
 return respond(null,302,{Location:`/login/?next=${encodeURIComponent(url.pathname+url.search)}`});
}
