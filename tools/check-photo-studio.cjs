// Sharpest-of-four, shaky warning, press screen mode, and the photo editor (auto fix, sliders, color match, straighten, crop, originals).
// The camera is a drawing; nothing leaves this machine.   node tools/check-photo-studio.cjs   (needs Playwright; TJL_SHOTS=<folder> saves screenshots)
const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),OUT=process.env.TJL_SHOTS||'';
(async()=>{
const srv=http.createServer((q,r)=>{let p=new URL(q.url,'http://x').pathname;if(p==='/')p='/index.html';const f=path.join(ROOT,p);if(!f.startsWith(ROOT)||!fs.existsSync(f)){r.writeHead(404);return r.end();}
  r.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.png':'image/png'}[path.extname(f)]||'application/json'});fs.createReadStream(f).pipe(r);});
await new Promise(r=>srv.listen(0,r));
const b=await chromium.launch({args:['--no-sandbox']});
try{
const c=await b.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:2,serviceWorkers:'block'}),pg=await c.newPage(),errors=[];pg.on('pageerror',e=>errors.push(e.message));
await pg.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
await pg.addInitScript(()=>{const n=Date.now();localStorage.setItem('login.session.spec',JSON.stringify({uid:'u1',email:'a@b.co',id:'t',refresh:'r',until:n+36e5}));localStorage.setItem('login.access.spec',JSON.stringify({uid:'u1',app:'spec',owner:false,at:n}));
  let seed=5;const R=()=>(seed=seed*16807%2147483647)/2147483647;
  const still=document.createElement('canvas');still.width=1350;still.height=1800;
  window.scene=kind=>{const g=still.getContext('2d');seed=5;if(kind==='part'){g.fillStyle='#8a8f96';g.fillRect(0,0,1350,1800);for(let i=0;i<900;i++){const v=40+R()*190|0;g.fillStyle=`rgb(${v},${v},${v+6})`;g.fillRect(R()*1350,R()*1800,6+R()*90,4+R()*60);}}
    else{g.fillStyle='#0a0805';g.fillRect(0,0,1350,1800);const w=kind==='far'?560:kind==='cut'?1500:1240,h=w/1.5,x=kind==='cut'?-220:(1350-w)/2,y=(1800-h)/2;g.fillStyle='#ffb81e';g.font='bold '+w/46+'px monospace';for(let r=0;r<24;r++){let t='';for(let i=0;i<76;i++)t+=R()<.25?' ':'0123456789ABCDEFGHKMNPRSTUX'[R()*27|0];g.fillText(t,x,y+h*(r+.8)/24);}g.strokeStyle='#ffb81e';g.lineWidth=3;g.strokeRect(x,y,w,h);}};
  window.shake=()=>0;scene('part');const live=document.createElement('canvas');live.width=1350;live.height=1800;const g=live.getContext("2d");let tick=0;
  setInterval(()=>{const s=window.shake(tick++);g.globalAlpha=1;g.filter='none';if(s==='blur')g.filter='blur(6px)';g.drawImage(still,0,0);if(s==='double'){g.globalAlpha=.5;g.drawImage(still,6,9);}},40);
  navigator.mediaDevices.getUserMedia=async()=>{const s=live.captureStream(25),t=s.getVideoTracks()[0];t.getCapabilities=()=>({exposureCompensation:{min:-4,max:4,step:.5}});window.asked=[];t.applyConstraints=async q=>{window.asked.push(q.advanced[0]);};return s;};delete window.ImageCapture;});
await pg.goto('http://localhost:'+srv.address().port+'/');await pg.waitForFunction(()=>{const v=document.querySelector('#video');return v.videoWidth>0&&v.readyState>=2;});
const shot=async n=>{if(OUT)await pg.screenshot({path:path.join(OUT,n+'.png')});},count=()=>pg.evaluate(()=>+document.querySelector('#badge').textContent);
const snap=async()=>{const k=await count();await pg.click('#shutter');await pg.waitForFunction(k=>+document.querySelector('#badge').textContent===k+1&&!document.querySelector('#shutter').classList.contains('wait'),k);};
const rows=()=>pg.evaluate(()=>new Promise((res,rej)=>{const o=indexedDB.open('specPhotosApp',1);o.onerror=rej;o.onsuccess=()=>{const g=o.result.transaction('q').objectStore('q').getAll();g.onsuccess=async()=>res(await Promise.all(g.result.filter(r=>r.blob).sort((a,b)=>a.at-b.at).map(async r=>{const d=await PhotoEdit.pixels(r.blob,400);let s=[0,0,0];for(let i=0;i<d.data.length;i+=4)for(let k=0;k<3;k++)s[k]+=d.data[i+k];const full=await createImageBitmap(r.blob);
  return {id:r.id,label:r.label,warn:r.warn,adj:r.adj,orig:!!r.orig,origSize:r.orig&&r.orig.size,size:r.blob.size,send:r.send,archive:r.archive,mean:s.map(v=>v/(d.data.length/4)),w:full.width,h:full.height,check:PhotoTools.check(await PhotoEdit.pixels(r.blob,1350))};})));};}));

// most frames are blurry: the sharp one is kept
await pg.evaluate(()=>{window.shake=n=>n%6<3?'':'blur';});await snap();await pg.evaluate(()=>{window.shake=()=>'';});
let r=await rows();assert.equal(r[0].check.ok,true,'the sharpest frame was kept '+JSON.stringify(r[0].check));
// always shaking: warned, and Take it again replaces that photo
await pg.waitForTimeout(300);await pg.evaluate(()=>{window.shake=()=>'double';});await pg.waitForTimeout(200);await snap();await pg.waitForSelector('#shaky:not([hidden])');assert.match(await pg.textContent('#shakyTxt'),/Shaky/);await shot('p1');
await pg.evaluate(()=>{window.shake=()=>'';});await pg.waitForTimeout(200);const bad=(await rows())[1].id;await pg.click('#shakyAgain');await pg.waitForFunction(()=>!document.querySelector('#shutter').classList.contains('wait'));await pg.waitForTimeout(1500);
r=await rows();assert.equal(r.length,2);assert.ok(!r.some(x=>x.id===bad),'the shaky photo is replaced');assert.equal(await pg.locator('#shaky:not([hidden])').count(),0);
await pg.evaluate(()=>{window.shake=()=>'blur';});await pg.waitForTimeout(200);await snap();await pg.waitForSelector('#shaky:not([hidden])');assert.match(await pg.textContent('#shakyTxt'),/Blurry/);await pg.click('#shakyKeep');await pg.evaluate(()=>{window.shake=()=>'';});

// press screen mode
await pg.click('#scrBtn');assert.ok((await pg.evaluate(()=>asked)).some(q=>q.exposureCompensation===-1),'darker for the bright letters');
const says=t=>pg.waitForFunction(t=>document.querySelector('#guideTxt').textContent.includes(t),t);
await says('Fill the frame');await pg.evaluate(()=>scene('far'));await says('Move closer');await pg.evaluate(()=>scene('cut'));await says('cut off');await snap();await pg.waitForSelector('#shaky:not([hidden])');assert.match(await pg.textContent('#shakyTxt'),/cut off/);await pg.click('#shakyKeep');
await pg.evaluate(()=>scene('full'));await says('✓ Good');await shot('p2');await snap();r=await rows();assert.equal(r.at(-1).label,'Press screen');await pg.click('#scrBtn');assert.ok((await pg.evaluate(()=>asked)).some(q=>q.exposureCompensation===0));assert.equal(await pg.textContent('#labels .act'),'No label');
await pg.waitForTimeout(1200);

// review: auto fix all leaves the press screens, keeps every original
await pg.click('#done');await pg.waitForSelector('#review.on');await shot('p3');const before=await rows();
const fix=async t=>{await pg.locator('#fixPanel button').filter({hasText:t}).first().click();},done=()=>pg.waitForFunction(()=>/✅|↩/.test(document.querySelector('#msg').textContent)&&!document.querySelector('#fixPanel button').disabled);
const clear=()=>pg.evaluate(()=>{document.querySelector('#msg').textContent='';});
await fix('Auto fix all');await done();assert.match(await pg.textContent('#msg'),/3 photos fixed.*2 photos of a press screen left as shot/);
r=await rows();assert.deepEqual(r.map(x=>x.orig),[true,true,true,false,false]);assert.equal(r[0].origSize,before[0].size,'the original is untouched');assert.equal(r[4].size,before[4].size);await shot('p4');
await clear();await fix('All originals');await done();r=await rows();assert.ok(r.every((x,i)=>!x.orig&&x.size===before[i].size),'back to the very same pictures');

// one photo: sliders, turn, crop, save; label stays inside
await pg.locator('#grid img').nth(0).click();await pg.fill('#labelText','Gate');await pg.click('#labelForm button');await pg.waitForFunction(()=>document.querySelector('#grid .lb').textContent==='Gate');
await pg.locator('#grid img').nth(0).click();await fix('Adjust');await pg.waitForSelector('#pe canvas');
const set=(k,v)=>pg.evaluate(([k,v])=>{const i=document.querySelector(`#pe input[data-k=${k}]`);i.value=v;i.oninput();},[k,v]),tab=t=>pg.locator('#pe .tabs button').filter({hasText:t}).click();
await set('light',40);await pg.waitForTimeout(300);await shot('p5');await pg.locator('#pe button').filter({hasText:'Save as my look'}).click();
await tab('Color');await set('warmth',30);await tab('Straighten');await pg.locator('#pe button').filter({hasText:'⟳ Turn'}).click();await pg.waitForTimeout(200);await tab('Crop');await pg.waitForSelector('#pe .crop');
const h=await pg.locator('#pe .crop i').nth(3).boundingBox();await pg.mouse.move(h.x+22,h.y+22);await pg.mouse.down();await pg.mouse.move(h.x-80,h.y-60,{steps:5});await pg.mouse.up();await shot('p6');
await pg.locator('#pe .bot .pri').click();await pg.waitForFunction(()=>!document.querySelector('#pe'));
r=await rows();assert.ok(r[0].w<1800&&r[0].h<1350&&r[0].w>r[0].h,'turned and cropped '+r[0].w+'x'+r[0].h);assert.ok(r[0].mean[0]>before[0].mean[0]+15,'brighter');assert.ok(r[0].mean[0]-r[0].mean[2]>before[0].mean[0]-before[0].mean[2]+8,'warmer');assert.equal(r[0].label,'Gate');
assert.ok(await pg.evaluate(()=>new Promise(res=>{const o=indexedDB.open('specPhotosApp',1);o.onsuccess=()=>{const g=o.result.transaction('q').objectStore('q').getAll();g.onsuccess=async()=>{const x=g.result.filter(r=>r.label==='Gate')[0];res(new TextDecoder('latin1').decode(await x.blob.slice(0,400).arrayBuffer()).includes('Gate\0'));};};})),'label inside the edited picture');
// match color + my look
await clear();await pg.locator('#grid img').nth(1).click();await fix('Match color');await pg.locator('#grid img').nth(0).click();await done();r=await rows();const d0=Math.abs(r[1].mean[0]-r[1].mean[2]-(r[0].mean[0]-r[0].mean[2])),d1=Math.abs(before[1].mean[0]-before[1].mean[2]-(r[0].mean[0]-r[0].mean[2]));assert.ok(d0<d1*.5,'color moved to the other photo '+d0+' / '+d1);
await clear();await pg.locator('#grid img').nth(2).click();await fix('My look');await done();assert.equal((await rows())[2].adj.light,40);
// survives a restart; cancel changes nothing
await pg.reload();await pg.waitForFunction(()=>document.querySelector('#badge').textContent==='5');await pg.click('#done');assert.equal(await pg.locator('#grid .mk').filter({hasText:'Edited'}).count()+await pg.locator('#grid .mk.bad').count(),4);
await pg.locator('#grid img').nth(0).click();await fix('Adjust');await pg.waitForSelector('#pe canvas');assert.equal(await pg.evaluate(()=>document.querySelector('#pe input[data-k=light]').value),'40','the sliders are where they were');await pg.locator('#pe .bot button').first().click();
// sending: the edited picture goes, the untouched one stays on the phone for 30 days
await pg.fill('#part','Test 1');await pg.click('#upload');await pg.waitForFunction(()=>/on the way/.test(document.querySelector('#msg').textContent));r=await rows();
const sent=r.filter(x=>x.send),kept=r.filter(x=>x.archive);assert.equal(sent.length,5);assert.ok(sent.every(x=>!x.orig));assert.equal(kept.length,3);assert.ok(kept.every(x=>/_original\.jpg$/.test(x.archive.name)&&x.archive.until>Date.now()+29*864e5));
await pg.click('#savedBatches');assert.match(await pg.textContent('#savedList'),/Untouched originals/);
await pg.evaluate(()=>new Promise(res=>{const o=indexedDB.open('specPhotosApp',1);o.onsuccess=()=>{const s=o.result.transaction('q','readwrite').objectStore('q'),g=s.getAll();g.onsuccess=()=>{g.result.filter(r=>r.archive).forEach(r=>{r.archive.until=1;s.put(r);});s.transaction.oncomplete=res;};};}));await pg.reload();await pg.waitForTimeout(800);assert.equal((await rows()).filter(x=>x.archive).length,0,'old originals are cleared');
assert.deepEqual(errors,[]);console.log('Spec Photos studio checks passed.');
}catch(e){console.error(e);process.exitCode=1;}finally{await b.close();srv.close();}
})();
