import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {siteAccess,isMachinePath,createSession} from './site-access.mjs';

const env={CYBERPORT_SITE_PASSWORD:'test-password-for-access-checks-only',CYBERPORT_SESSION_SECRET:'test-session-secret-with-more-than-32-characters'};
const closed={enabled:true,machinePassword:true};
const machineOpen={enabled:true,machinePassword:false};
const origin='https://cyberport-ui-kit.vercel.app';
const basic='Basic '+Buffer.from('cyberport:'+env.CYBERPORT_SITE_PASSWORD).toString('base64');
const request=(path,options={})=>new Request(origin+path,options);
const post=(path,values={},headers={})=>request(path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(values)});
const session=()=>`cyberport_session=${createSession(env.CYBERPORT_SITE_PASSWORD,env.CYBERPORT_SESSION_SECRET)}`;

test('login uses the original DS factories and preserves Origin on native form POST',async()=>{
 const response=await siteAccess(request('/login/'),closed,env);
 // no-referrer makes native form POST send Origin:null, unlike fetch() in cors mode.
 assert.equal(response.headers.get('referrer-policy'),'same-origin');
 assert.match(response.headers.get('content-security-policy'),/script-src 'self'/);
 const html=await response.text();
 assert(html.includes('src="/login/ui.js"'));
 assert(html.includes('href="/login/ui.css"'));
 const js=await fs.readFile(new URL('../dist/login/ui.js',import.meta.url),'utf8');
 for(const name of ['control-core.js','field.js','button.js']){
  const source=(await fs.readFile(new URL('../ui-kit/'+name,import.meta.url),'utf8')).replace(/^import .+;\r?\n/gm,'').replace(/^export /gm,'');
  assert(js.includes(source),'Unmodified DS factory: '+name);
 }
 for(const path of ['/login/ui.js','/login/ui.css'])assert.equal(await siteAccess(request(path),closed,{}),null,'Only login assets are available before auth');
 for(const path of ['/login/ui.js/index.html','/login/other.js','/ui-kit/field.js'])assert.notEqual(await siteAccess(request(path),closed,env),null,'Other paths stay protected');
});

test('all existing manifest documents, sources, icons and downloads retain their paths and both access modes',async()=>{
 const manifest=JSON.parse(await fs.readFile(new URL('../dist/ai/manifest.json',import.meta.url)));
 const urls=new Set([
  '/ai/manifest.json',...Object.values(manifest.entrypoints),manifest.download,
  ...manifest.components.flatMap(c=>[c.markdown,c.rules,c.source].filter(Boolean)),
  ...manifest.review.flatMap(r=>[r.markdown,r.pdf]),
  ...manifest.sourceFiles.flatMap(f=>[f.url,f.runtimeUrl]),...manifest.assetFiles.map(f=>f.url),
  ...Object.values(manifest.typography),manifest.icons.index,manifest.icons.markdown,manifest.icons.guide,manifest.icons.download,
  '/ai/prompt-review.txt','/ai/prompt-handoff.txt','/ai/prompt-prototype.txt'
 ]);
 for(const path of urls){
  assert(isMachinePath(decodeURIComponent(path)),`Machine path: ${path}`);
  const unauthenticated=await siteAccess(request(path),closed,env);
  assert.equal(unauthenticated.status,401,path);
  assert.match(unauthenticated.headers.get('www-authenticate'),/^Basic /);
  assert.equal(await siteAccess(request(path,{headers:{Authorization:basic}}),closed,env),null,path);
  assert.equal(await siteAccess(request(path),machineOpen,env),null,path);
 }
});

test('human pages and search index stay closed in either machine mode',async()=>{
 for(const path of ['/','/index.html','/docs/input/','/docs/input/index.html','/ai/','/ai/index.html','/design-review/','/search-index.json','/categories/fields/','/typography/','/404.html']){
  assert(!isMachinePath(path),path);
  for(const settings of [closed,machineOpen]){
   const response=await siteAccess(request(path),settings,env);
   assert.equal(response.status,302,path);
   assert.match(response.headers.get('location'),/^\/login\/\?next=/);
   assert.equal(await response.text(),'');
   assert.equal(await siteAccess(request(path,{headers:{Cookie:session()}}),settings,env),null);
  }
 }
});

test('login keeps the destination and creates a signed, secure, HttpOnly cookie',async()=>{
 const response=await siteAccess(post('/login/',{password:env.CYBERPORT_SITE_PASSWORD,next:'/docs/input/?test=1'}),closed,env);
 assert.equal(response.status,303);
 assert.equal(response.headers.get('location'),'/docs/input/?test=1');
 const cookie=response.headers.get('set-cookie');
 for(const value of ['HttpOnly','Secure','SameSite=Strict','Path=/','Max-Age=604800'])assert(cookie.includes(value),value);
 assert(!cookie.includes(env.CYBERPORT_SITE_PASSWORD));
 assert.equal(await siteAccess(request('/ai/manifest.json',{headers:{Cookie:cookie.split(';')[0]}}),closed,env),null);
});

test('incorrect passwords, empty credentials, forged cookies, expired sessions and rotated secrets fail',async()=>{
 const bad=await siteAccess(post('/login/',{password:'wrong'}),closed,env);
 assert.equal(bad.status,401);assert.equal(bad.headers.get('set-cookie'),null);
 const attempts=[
  {Cookie:'cyberport_session=fake.fake'},
  {Cookie:`cyberport_session=${createSession(env.CYBERPORT_SITE_PASSWORD,env.CYBERPORT_SESSION_SECRET,Date.now()-8*24*60*60*1000)}`},
  {Authorization:'Basic '+Buffer.from('other:'+env.CYBERPORT_SITE_PASSWORD).toString('base64')},
  {Authorization:'Basic '+Buffer.from('cyberport:').toString('base64')},
  {Authorization:'Basic '+Buffer.from('cyberport:wrong').toString('base64')}
 ];
 for(const headers of attempts)assert.equal((await siteAccess(request('/ai/manifest.json',{headers}),closed,env)).status,401);
 for(const changed of [{...env,CYBERPORT_SITE_PASSWORD:'changed-password-with-enough-length'},{...env,CYBERPORT_SESSION_SECRET:'changed-secret-with-more-than-32-characters'}]){
  assert.equal((await siteAccess(request('/ai/manifest.json',{headers:{Cookie:session()}}),closed,changed)).status,401);
 }
});

test('CSRF, external return addresses and HTML injection are rejected or escaped',async()=>{
 assert.equal((await siteAccess(post('/login/',{password:env.CYBERPORT_SITE_PASSWORD},{Origin:'https://other.invalid'}),closed,env)).status,403);
 assert.equal((await siteAccess(post('/login/',{password:env.CYBERPORT_SITE_PASSWORD},{Origin:'null','Sec-Fetch-Site':'same-origin'}),closed,env)).status,403);
 assert.equal((await siteAccess(post('/logout/',{}, {'Sec-Fetch-Site':'cross-site'}),closed,env)).status,403);
 for(const next of ['https://other.invalid','//other.invalid','/\\other.invalid','/login/','/logout/','/login?next=1','/%5c%5cother.invalid','/%2e%2e//other.invalid']){
  const response=await siteAccess(post('/login/',{password:env.CYBERPORT_SITE_PASSWORD,next}),closed,env);
  assert.equal(response.headers.get('location'),'/',next);
 }
 const response=await siteAccess(request('/login/?next='+encodeURIComponent('/?x="><script>alert(1)</script>')),closed,env);
 assert(!(await response.text()).includes('<script>'));
});

test('machine access cannot accidentally expose HTML through encoded or misleading paths',async()=>{
 for(const path of ['/ai/index.html','/ai/manifest.json/index.html','/ai/sources/field.js.txt.html','/icon-library/index.html','/downloads/other.zip','/docs/input/index.md/','/assets/test.html','/ai/%252e%252e%252findex.html','/ai/%5cindex.html']){
  assert.notEqual(await siteAccess(request(path),machineOpen,env),null,path);
 }
});

test('missing configuration fails closed; public-machine switch remains independent',async()=>{
 for(const path of ['/','/ai/manifest.json'])assert.equal((await siteAccess(request(path),closed,{})).status,503);
 assert.equal(await siteAccess(request('/ai/manifest.json'),machineOpen,{}),null);
 assert.equal(await siteAccess(request('/'),{enabled:false},{}),null);
});

test('logout clears the session, HEAD login has no body and auth responses forbid caching/indexing',async()=>{
 const logout=await siteAccess(post('/logout/'),closed,env);
 assert.equal(logout.status,303);assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await siteAccess(request('/logout/'),closed,env)).status,405);
 assert.equal(await(await siteAccess(request('/login/',{method:'HEAD'}),closed,env)).text(),'');
 for(const path of ['/','/login/','/ai/manifest.json']){
  const response=await siteAccess(request(path),closed,env);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.match(response.headers.get('x-robots-tag'),/noindex/);
 }
});
