// Login and owner approval (login.js), the same file in Spec Photos and Tooling Job Log. Firebase and the upload script are stand-ins.
//   node tools/check-login.cjs   (needs Playwright; TJL_SHOTS=<folder> saves screenshots)
const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),OUT=process.env.TJL_SHOTS||'',APP=fs.existsSync(path.join(ROOT,'crew'))?'tooling':'spec',OTHER=APP==='spec'?'tooling':'spec';
const READY=APP==='spec'?'#cam.on':'[data-hash="#/settings"]',OPEN=APP==='spec'?'#topbar .loginBtn':'[data-act="loginOpen"]';
// ---- stand-in for Firebase: accounts, and logins/{uid} with the same limits as firestore.rules ----
const users={},docs={},uploads=[],calls=[],log=[{row:2,at:'2026-12-25T12:00:00Z',part:'CP-1',file:'CP-1_01.jpg',url:'https://drive.google.com/file/d/1abcdefghijklmnopqrstuvwxyz012/view',status:'Original',by:'Pat (pat)'}];let noScript=false;let n=0,down=false,t0=Date.parse('2026-12-24T20:00:00Z');
const add=(email,pw,name)=>users[email]={uid:'u'+(++n),email,pw,name};
const owner=add('owner@example.com','ownerpass1','Owner');
const enc=v=>Array.isArray(v)?{arrayValue:{values:v.map(enc)}}:typeof v==='boolean'?{booleanValue:v}:{stringValue:v},dec=v=>v.arrayValue?(v.arrayValue.values||[]).map(dec):'booleanValue' in v?v.booleanValue:v.stringValue;
const out=(id,d)=>({name:'projects/x/databases/(default)/documents/logins/'+id,fields:Object.fromEntries(Object.entries(d).map(([k,v])=>[k,k==='at'||k==='decidedAt'||k==='seen'?{timestampValue:v}:enc(v)]))});
async function fake(route){
  const q=route.request(),u=new URL(q.url()),send=(s,j)=>route.fulfill({status:s,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'},contentType:'application/json',body:JSON.stringify(j)}),no=(s,m)=>send(s,{error:{code:s,message:m}});
  if(down)return route.abort();if(q.method()==='OPTIONS')return send(200,{});
  if(u.host==='identitytoolkit.googleapis.com'){const b=q.postDataJSON(),a=users[b.email],ses=x=>send(200,{localId:x.uid,email:x.email,displayName:x.name,idToken:'tok-'+x.uid,refreshToken:'ref-'+x.uid,expiresIn:'3600'});
    if(/signUp/.test(u.pathname)){if(a)return no(400,'EMAIL_EXISTS');return ses(add(b.email,b.password,b.displayName));}
    if(/signInWithPassword/.test(u.pathname))return a&&a.pw===b.password?ses(a):no(400,'INVALID_LOGIN_CREDENTIALS');return send(200,{});}
  if(u.host==='firestore.googleapis.com'){const uid=(q.headers().authorization||'').replace('Bearer tok-',''),own=uid===owner.uid,p=decodeURIComponent(u.pathname);
    if(p.endsWith('/config/app'))return send(200,{name:'x/app',fields:{ownerUid:{stringValue:owner.uid}}});
    if(p.endsWith(':commit')){const w=q.postDataJSON().writes[0],id=w.update.name.split('/').pop(),d=Object.fromEntries(Object.entries(w.update.fields).map(([k,v])=>[k,dec(v)])),was=docs[id],keys=Object.keys(d);
      const ok=!was?(id===uid&&d.status==='pending'&&!d.spec&&!d.tooling&&w.currentDocument.exists===false&&d.email===`${d.email.split('@')[0]}@${d.asked[0]}.login.uniquelyurs.com`&&d.asked.length===1):own||id===uid&&keys.join()==='uid'&&(w.updateTransforms||[])[0].fieldPath==='seen';
      if(!ok)return no(403,'Missing or insufficient permissions.');docs[id]=Object.assign({},was,d);(w.updateTransforms||[]).forEach(t=>docs[id][t.fieldPath]=new Date(t0+=60000).toISOString());return send(200,{});}
    if(p.endsWith('/logins'))return own?send(200,{documents:Object.entries(docs).map(([k,v])=>out(k,v))}):no(403,'Missing or insufficient permissions.');
    const id=p.split('/').pop();if(q.method()==='DELETE'){if(!own)return no(403,'no');delete docs[id];return send(200,{});}if(!own&&id!==uid)return no(403,'Missing or insufficient permissions.');return docs[id]?send(200,out(id,docs[id])):no(404,'Not found');}
  if(u.host==='script.google.com'){const b=q.postDataJSON(),id=String(b.idToken).replace('tok-',''),ok=id===owner.uid||docs[id]&&docs[id].status==='approved'&&docs[id].spec;
    if(b.action&&b.action!=='parts'){if(id!==owner.uid)return send(200,{ok:false,error:'Only the administrator can do that.'});calls.push(b);const e=Object.keys(users).find(k=>users[k].uid===b.uid);if(b.action==='deleteLogin'){if(noScript)return send(200,{ok:false,error:'x'});delete users[e];}if(b.action==='setPassword')users[e].pw=b.password;if(b.action==='activity')return send(200,{ok:true,more:false,list:log});if(/Photo/.test(b.action))log.find(r=>r.row===b.row).status=b.action==='removePhoto'?'Removed':'Original';return send(200,{ok:true});}
    if(!ok)return send(200,{ok:false,auth:true,error:'This login is not approved for uploads.'});if(b.action==='parts')return send(200,{ok:true,parts:['CP-1']});
    uploads.push({id,part:b.part});return send(200,{ok:true,folderName:b.part,folderUrl:'https://drive.google.com/x',logged:true});}
  return route.abort();
}
(async()=>{
const srv=http.createServer((q,r)=>{let p=new URL(q.url,'http://x').pathname;if(p.endsWith('/'))p+='index.html';const f=path.join(ROOT,p);if(!f.startsWith(ROOT)||!fs.existsSync(f)){r.writeHead(404);return r.end();}
  r.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.png':'image/png'}[path.extname(f)]||'application/json'});fs.createReadStream(f).pipe(r);});
await new Promise(r=>srv.listen(0,r));const URL0='http://localhost:'+srv.address().port+'/';
const b=await chromium.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}),errors=[];
const person=async(w=390,h=844)=>{const c=await b.newContext({viewport:{width:w,height:h},permissions:['camera'],serviceWorkers:'block'});await c.addInitScript(()=>{window.__TJL_LOGIN=true;});await c.route(/^https?:\/\/(?!localhost)/,fake);const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(URL0);return p;};
const shot=async(p,x)=>{if(OUT)await p.screenshot({path:path.join(OUT,APP+'-'+x+'.png')});},text=(p,re)=>p.waitForFunction(s=>new RegExp(s,'i').test((document.querySelector('.lg')||{}).textContent||''),re.source,{timeout:15000});
const signIn=async(p,u,pw)=>{await p.fill('#lgUser',u);await p.fill('#lgPass',pw);await p.click('.lg button[type=submit]');},inside=p=>p.waitForFunction(s=>!document.querySelector('.lg')&&document.querySelector(s),READY,{timeout:15000});
const card=(p,name)=>p.locator('.lg .one').filter({hasText:name});
try{
  // a new person creates a login and is kept out until approved
  const pat=await person();await pat.waitForSelector('#lgUser');await shot(pat,'1-signin');
  if(APP==='tooling')assert.equal(await pat.locator(READY).count(),0,'the app has not started behind the login');else assert.equal(await pat.evaluate(()=>!!document.querySelector('#video').srcObject),false,'no camera before login');
  await signIn(pat,'pat','wrongpass');await text(pat,/wrong/);
  await pat.click('text=First time? Create a login');await signIn(pat,'pat','longenough');await text(pat,/Type your name/);
  await pat.fill('#lgName','Pat <b>Crew</b>');await pat.fill('#lgUser','pat@example.com');await pat.click('.lg button[type=submit]');await text(pat,/not an email/);
  await signIn(pat,'Pat','longenough');await text(pat,/waiting for the administrator/);await shot(pat,'2-waiting');
  const id=users['pat@'+APP+'.login.uniquelyurs.com'].uid;assert.equal(docs[id].status,'pending');assert.deepEqual(docs[id].asked,[APP]);
  // the owner sees the request and approves this app only
  const own=await person(1366,768);await own.waitForSelector('#lgUser');await signIn(own,'owner@example.com','ownerpass1');await inside(own);
  await own.waitForFunction(s=>{const x=document.querySelector(s+' .login-badge');return x&&!x.hidden&&x.textContent==='1';},OPEN);await shot(own,'3-badge');
  await own.click(OPEN);await card(own,'Pat <b>Crew</b>').waitFor();await shot(own,'4-approve');await card(own,'Pat').getByText('Approve').click();await own.waitForFunction(()=>/Approved \(1\)/.test(document.querySelector('.lg').textContent));
  assert.equal(docs[id].status,'approved');assert.equal(docs[id][APP],true);assert.equal(docs[id][OTHER],false);
  await inside(pat);await shot(pat,'5-inside');await pat.click(OPEN);await text(pat,/Your login/);assert(!/Approved|Block/.test(await pat.locator('.lg').textContent()),'only the owner gets the list');await pat.click('.lg >> text=Close');
  if(APP==='spec'){
    const snap=async()=>{await pat.waitForFunction(()=>document.querySelector('#video').videoWidth>0);const k=await pat.evaluate(()=>+document.querySelector('#badge').textContent);await pat.click('#shutter');await pat.waitForFunction(k=>+document.querySelector('#badge').textContent===k+1&&!document.querySelector('#shutter').classList.contains('wait'),k);};
    await snap();await pat.click('#done');await pat.fill('#part','CP-1');await pat.click('#upload');await pat.waitForFunction(()=>/1 saved to CP-1/.test(document.querySelector('#msg').textContent));assert.deepEqual(uploads,[{id,part:'CP-1'}]);
    // no signal: kept, then sent with Retry
    await pat.evaluate(()=>{document.querySelector('#msg').textContent='';});await pat.click('#back');await snap();await pat.click('#done');await pat.fill('#part','CP-1');down=true;await pat.click('#upload');await pat.waitForFunction(()=>/1 photo waiting for signal/.test(document.querySelector('#up').textContent),null,{timeout:30000});await shot(pat,'6-nosignal');
    down=false;await pat.click('#up');assert.equal(await pat.getByText('Share to Drive').count(),0,'crew are not sent to their own Drive');await pat.waitForFunction(()=>document.querySelector('#msg').textContent.includes('1 saved'));await pat.click('#savedBack');await pat.waitForFunction(()=>/1 saved to CP-1/.test(document.querySelector('#msg').textContent));assert.equal(uploads.length,2);
  }
  // approved people can open it without a signal
  down=true;await pat.reload();await inside(pat);down=false;
  // blocking closes it
  await card(own,'Pat').getByText('Block',{exact:true}).click();await own.waitForFunction(()=>/Blocked \(1\)/.test(document.querySelector('.lg').textContent));await pat.reload();await text(pat,/doesn’t have access/);
  down=true;await pat.reload();await text(pat,/No signal/);down=false;
  await own.click('.lg >> text=Unblock');await own.waitForFunction(()=>/Approved \(1\)/.test(document.querySelector('.lg').textContent));await pat.click('text=Check again');await inside(pat);
  // the administrator gives a new password
  await card(own,'Pat').getByText('New password').click();await own.fill('.lg .one input','brandnew99');await shot(own,'7-password');await own.click('text=Save password');await text(own,/New password saved for Pat/);
  const pat2=await person();await signIn(pat2,'pat','longenough');await text(pat2,/wrong/);await signIn(pat2,'pat','brandnew99');await inside(pat2);
  // a login of the other app doesn't work here, and an old shared one doesn't either
  add('sam@'+OTHER+'.login.uniquelyurs.com','othersam1','Sam');add('old@example.com','oldlogin1','Old');docs.zz={uid:'zz',email:'lee@login.uniquelyurs.com',name:'Lee',status:'approved',spec:true,tooling:true,asked:[],at:'2026-12-24T20:00:00Z'};
  const sam=await person();await signIn(sam,'sam','othersam1');await text(sam,/wrong/);await signIn(sam,'old@example.com','oldlogin1');await text(sam,/Each app has its own logins/);
  if(APP==='spec'){await own.click('.lg >> text=Uploads');await own.getByText('Uploaded by Pat').waitFor();await shot(own,'8-uploads');await own.getByText('Remove',{exact:true}).click();await own.click('text=Tap again to remove');await own.getByText('Put back').click();await own.getByText('Remove',{exact:true}).waitFor();assert.deepEqual(calls.slice(-2).map(c=>c.action),['removePhoto','putBackPhoto']);await own.click('.lg .tabs >> text=Logins');}
  // delete: out at once, the username is free again, and the person has to ask again
  await own.click('.lg >> text=Close');await own.click(OPEN);await card(own,'Pat').waitFor();await text(own,/Old shared logins/);await shot(own,'9-logins');
  await card(own,'Pat').getByText('Delete',{exact:true}).click();await own.click('text=Tap again to delete');await text(own,/Deleted Pat/);assert(!docs[id]);assert(!users['pat@'+APP+'.login.uniquelyurs.com']);
  await pat.reload();await text(pat,/no access/);assert.equal(await pat.evaluate(()=>Login.allowed()),false);assert(!docs[id],'no new request by itself');
  noScript=true;await card(own,'Lee').getByText('Delete',{exact:true}).click();await own.click('text=Tap again to delete');await text(own,/Lee can’t get in anymore/);assert(!docs.zz);
  await own.click('.lg >> text=Sign out');await own.waitForSelector('#lgUser');await own.reload();await own.waitForSelector('#lgUser');
  assert.deepEqual(errors,[]);console.log('Login checks passed ('+APP+').');
}catch(e){for(const c of b.contexts())for(const p of c.pages())console.error('SCREEN',(await p.evaluate(()=>(document.querySelector('.lg')||{}).textContent||'')).slice(0,500));console.error(e,errors);process.exitCode=1;}finally{await b.close();srv.close();}
})();
