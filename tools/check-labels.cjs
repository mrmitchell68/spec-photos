// Labels: picked before shooting, fixed on Review, kept after a restart, and written inside the JPEG. Nothing leaves this machine.
//   node tools/check-labels.cjs   (needs Playwright; TJL_SHOTS=<folder> saves screenshots and the test pictures)
const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),OUT=process.env.TJL_SHOTS||'';
(async()=>{
const srv=http.createServer((q,r)=>{let p=new URL(q.url,'http://x').pathname;if(p==='/')p='/index.html';const f=path.join(ROOT,p);if(!f.startsWith(ROOT)||!fs.existsSync(f)){r.writeHead(404);return r.end();}
  r.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.png':'image/png'}[path.extname(f)]||'application/json'});fs.createReadStream(f).pipe(r);});
await new Promise(r=>srv.listen(0,r));
const b=await chromium.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{
const c=await b.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:2,permissions:['camera'],serviceWorkers:'block'}),pg=await c.newPage(),errors=[];pg.on('pageerror',e=>errors.push(e.message));
await pg.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
// someone already approved on this phone (login.js); with no signal the app opens from that
await pg.addInitScript(()=>{const n=Date.now();localStorage.setItem('login.session.spec',JSON.stringify({uid:'u1',email:'a@b.co',id:'t',refresh:'r',until:n+36e5}));localStorage.setItem('login.access.spec',JSON.stringify({uid:'u1',app:'spec',owner:false,at:n}));});
await pg.goto('http://localhost:'+srv.address().port+'/');await pg.waitForFunction(()=>{const v=document.querySelector('#video');return v.videoWidth>0&&v.readyState>=2;});
const snap=async()=>{const k=await pg.evaluate(()=>+document.querySelector('#badge').textContent);await pg.click('#shutter');await pg.waitForFunction(k=>+document.querySelector('#badge').textContent===k+1&&!document.querySelector('#shutter').classList.contains('wait'),k);};
const chip=(root,t)=>pg.locator(root+' button').filter({hasText:t}).first().click(),shot=async n=>{if(OUT)await pg.screenshot({path:path.join(OUT,n+'.png')});};
await chip('#labels','Mold top view');await snap();await snap();await chip('#labels','Water hoses');await snap();await shot('s1');await chip('#labels','No label');await snap();
await pg.click('#done');await pg.waitForSelector('#review.on');const labs=()=>pg.locator('#grid .lb').allTextContents();
assert.deepEqual(await labs(),['Mold top view','Mold top view','Water hoses','No label']);
await pg.locator('#grid img').nth(1).click();await pg.locator('#grid img').nth(3).click();await shot('s2');
await pg.fill('#labelText','Gate \u00d82');await pg.click('#labelForm button');await pg.waitForFunction(()=>document.querySelectorAll('#grid .lb')[3].textContent==='Gate \u00d82');
await pg.reload();await pg.waitForFunction(()=>document.querySelector('#badge').textContent==='4');await pg.click('#done');
assert.deepEqual(await labs(),['Mold top view','Gate \u00d82','Water hoses','Gate \u00d82'],'labels survive a restart');
// the stored pictures are exactly what gets uploaded, shared or downloaded
const rows=await pg.evaluate(()=>new Promise((res,rej)=>{const o=indexedDB.open('specPhotosApp',1);o.onerror=rej;o.onsuccess=()=>{const g=o.result.transaction('q').objectStore('q').getAll();g.onsuccess=async()=>res(await Promise.all(g.result.filter(r=>r.blob).sort((a,b)=>a.at-b.at).map(async r=>{const u=URL.createObjectURL(r.blob),i=new Image();i.src=u;await i.decode();let s='';new Uint8Array(await r.blob.arrayBuffer()).forEach(x=>s+=String.fromCharCode(x));return {w:i.naturalWidth,b64:btoa(s)};})));};}));
rows.forEach((r,i)=>{const x=Buffer.from(r.b64,'base64'),want=['Mold top view','Gate \u00d82','Water hoses','Gate \u00d82'][i];assert(r.w>0,'picture still opens');assert(x.subarray(0,400).includes(Buffer.from(want+'\0')),'label inside');assert.equal(x.toString('latin1').split('Exif\0\0').length,2,'one label block');if(OUT)fs.writeFileSync(path.join(OUT,'up'+i+'.jpg'),x);});
assert.deepEqual(errors,[]);console.log('Spec Photos label checks passed.');
}catch(e){console.error(e);process.exitCode=1;}finally{await b.close();srv.close();}
})();
