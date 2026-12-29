// The upload line: shoot on while photos go up, the background helper (service worker) finishes them after the app is closed, a frozen page
// loses its turn, refused photos don't hold up the rest, nothing is sent twice. Google is a stand-in; nothing leaves this machine.
//   node tools/check-background-upload.cjs   (needs Playwright; TJL_SHOTS=<folder> saves screenshots)
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS='1';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),OUT=process.env.TJL_SHOTS||'',sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const srv=http.createServer((q,r)=>{let p=new URL(q.url,'http://x').pathname;if(p==='/')p='/index.html';const f=path.join(ROOT,p);if(!f.startsWith(ROOT)||!fs.existsSync(f)){r.writeHead(404);return r.end();}
  r.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.png':'image/png'}[path.extname(f)]||'application/json'});r.end(p==='/upload-queue.js'?'self.__quietMs=1500;'+fs.readFileSync(f):fs.readFileSync(f));});
await new Promise(r=>srv.listen(0,r));const U='http://localhost:'+srv.address().port+'/';
const b=await chromium.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
const c=await b.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:2,permissions:['camera']}),errors=[];
let mode='ok',delay=300,tries=0;const got=[],from=[];   // got = what the script saved, once per id, like the real one
await c.route(/^https?:\/\/(?!localhost)/,async route=>{const q=route.request(),u=new URL(q.url()),send=j=>route.fulfill({headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:JSON.stringify(j)}).catch(()=>{});
  if(u.host==='securetoken.googleapis.com')return mode==='down'?route.abort():send({id_token:'fresh',refresh_token:'r2',expires_in:'3600'});
  if(u.host!=='script.google.com')return route.abort();
  const d=q.postDataJSON();if(d.action)return send({ok:true,parts:[]});tries++;if(mode==='down')return route.abort();if(mode==='hang')return;
  await sleep(delay);if(d.part==='Bad')return send({ok:false,error:'Folder not allowed'});assert.match(d.dataUrl,/^data:image\/jpeg;base64,\/9j\//);
  from.push(q.serviceWorker()?'helper':'page');if(!got.some(g=>g.id===d.id))got.push({id:d.id,part:d.part,token:d.idToken});send({ok:true,folderName:d.part,folderUrl:'https://drive.google.com/x',logged:true});});
await c.addInitScript(()=>{const n=Date.now();if(!localStorage.getItem('login.session.spec')&&!localStorage.getItem('out')){localStorage.setItem('login.session.spec',JSON.stringify({uid:'u1',email:'a@b.co',id:'t',refresh:'r',until:n+36e5}));localStorage.setItem('login.access.spec',JSON.stringify({uid:'u1',app:'spec',owner:false,at:n}));}});
const open=async()=>{const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(U);await p.waitForFunction(()=>navigator.serviceWorker.controller&&document.querySelector('#video').videoWidth>0);return p;};
const snap=async(p,n)=>{await p.waitForFunction(()=>{const v=document.querySelector('#video');return v.videoWidth>0&&v.readyState>=2;});for(let i=0;i<n;i++){const k=await p.evaluate(()=>+document.querySelector('#badge').textContent);await p.click('#shutter');await p.waitForFunction(k=>+document.querySelector('#badge').textContent===k+1&&!document.querySelector('#shutter').classList.contains('wait'),k);}};
const done=async(p,part)=>{await p.click('#done');await p.fill('#part',part);await p.click('#upload');await p.waitForFunction(()=>!document.querySelectorAll('#grid img').length);},up=p=>p.textContent('#up'),shot=async(p,n)=>{if(OUT)await p.screenshot({path:path.join(OUT,n+'.png')});};
const rows=p=>p.evaluate(()=>SpecQueue.rows().then(L=>L.length)),until=async(f,m)=>{for(let i=0;i<150;i++){if(await f())return;await sleep(100);}assert.fail(m);};
// ---- shoot the next part while the first is going up ----
let p=await open();delay=700;await snap(p,3);await done(p,'Lid');assert.match(await p.textContent('#msg'),/3 photos on the way to Lid/);assert.match(await up(p),/Uploading 1 of 3 · Lid/);await shot(p,'b1');
await p.click('#back');await p.waitForFunction(()=>document.querySelector('#video').videoWidth>0);await snap(p,2);assert(await p.locator('#upload').isHidden(),'only one screen shows');await shot(p,'b2');await done(p,'Base');
await until(()=>got.length===5,'all five');assert.deepEqual(got.map(g=>g.part),['Lid','Lid','Lid','Base','Base']);await p.waitForFunction(()=>/2 saved to Base/.test(document.querySelector('#msg').textContent));assert.match(await up(p),/✅ 2 saved to Base/);assert.equal(await rows(p),0);await shot(p,'b3');
// ---- no signal, app closed, then Android wakes the helper: it finishes without the app ----
mode='down';await p.click('#back');await snap(p,2);await done(p,'Clip');await p.waitForFunction(()=>/2 photos waiting for signal/.test(document.querySelector('#up').textContent),null,{timeout:20000});await shot(p,'b4');
const blank=await c.newPage();await blank.goto(U+'manifest.webmanifest');await p.close();mode='ok';delay=200;got.length=from.length=0;
await blank.evaluate(()=>new Promise(r=>{const o=indexedDB.open('specPhotosApp',1);o.onsuccess=()=>{const t=o.result.transaction('q','readwrite'),q=t.objectStore('q'),g=q.get('!session');g.onsuccess=()=>q.put(Object.assign(g.result,{until:1}));t.oncomplete=()=>{o.result.close();r();};};}));   // the login copy ran out meanwhile
const cdp=await c.newCDPSession(blank),regs=[];cdp.on('ServiceWorker.workerRegistrationUpdated',e=>regs.push(...e.registrations));await cdp.send('ServiceWorker.enable');await until(()=>regs.length,'helper found');
const sync=()=>cdp.send('ServiceWorker.dispatchSyncEvent',{origin:U.slice(0,-1),registrationId:regs[0].registrationId,tag:'spec-upload',lastChance:false});
await sync();await until(()=>got.length===2,'helper uploads');await sleep(300);assert(from.every(x=>x==='helper'),'the helper did it: '+from);assert(got.every(g=>g.part==='Clip'&&g.token==='fresh'),'with a fresh login');
p=await open();await p.waitForFunction(()=>/✅ 2 saved to Clip/.test(document.querySelector('#up').textContent));assert.equal(await rows(p),0);
// ---- the page is frozen in the middle of a photo: the helper takes over, nothing twice ----
got.length=from.length=0;mode='hang';await snap(p,2);await done(p,'Rod');await until(()=>tries&&p.evaluate(()=>navigator.locks.query().then(q=>q.held.length===1)),'page has the turn');
mode='ok';const t0=Date.now();await sync();await until(()=>got.length===2,'helper takes over');assert(Date.now()-t0>1000,'only after the page went quiet');assert(from.every(x=>x==='helper'));await p.waitForFunction(()=>/2 saved to Rod/.test(document.querySelector('#msg').textContent));assert.equal(await rows(p),0);
// ---- a refused batch doesn't hold up the next one; the photos stay ----
got.length=0;await p.click('#back');await snap(p,1);await done(p,'Bad');await p.click('#back');await snap(p,1);await done(p,'Good');await until(()=>got.length===1,'good one goes');
await p.waitForFunction(()=>/1 photo not uploaded/.test(document.querySelector('#up').textContent),null,{timeout:15000});await p.click('#savedBatches');assert.match(await p.textContent('#savedList'),/Folder not allowed/);assert.equal(await rows(p),1);await shot(p,'b5');
// ---- an unfinished batch from the version before, and signing out ----
await p.evaluate(()=>SpecQueue.rows().then(L=>SpecQueue.store('readwrite',s=>{const r=L[0];delete r.send;s.put(r);s.put({id:'!batch-folder',part:'Old lid',ids:[r.id],sentAt:5});})));got.length=0;await p.reload();await until(()=>got.length===1&&got[0].part==='Old lid','older batch goes on');
assert(await p.evaluate(()=>SpecQueue.get('!session')));await p.evaluate(()=>{localStorage.setItem('out','1');Login.signOut();});await until(()=>p.evaluate(()=>SpecQueue.get('!session').then(s=>!s)),'login copy removed');
assert.deepEqual(errors,[]);console.log('Background upload checks passed.');
}catch(e){console.error(e);process.exitCode=1;}finally{await b.close();srv.close();}
})();
