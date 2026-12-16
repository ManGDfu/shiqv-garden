import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

// Opt-in live verification. The user types credentials into the visible browser.
// Sessions are copied only in memory, never written to disk or printed.
if(process.env.SHIQU_LIVE_CLOUDBASE!=='1')throw new Error('Set SHIQU_LIVE_CLOUDBASE=1 to run against your own environment.');
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const launch={...(process.platform==='win32'?{channel:'chrome'}:{})};
const interactive=await chromium.launch({...launch,headless:false});
let testing;
const results=[];
let completed=false;
try{
  const context=await interactive.newContext({viewport:{width:1100,height:780}}),page=await context.newPage();
  await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'登录与云存档',exact:true}).click();
  if(process.env.SHIQU_LIVE_REGISTER==='1')await page.getByRole('button',{name:'注册账号',exact:true}).click();
  console.log('等待用户在新开的游戏窗口登录专用验收账号；不会读取或输出输入框中的密码/验证码。');
  await page.locator('.account-heading').waitFor({timeout:15*60*1000});
  const state=await context.storageState({indexedDB:true});
  results.push(process.env.SHIQU_LIVE_REGISTER==='1'?'用户通过真实邮箱验证码完成注册并登录':'用户通过真实邮箱和密码登录已注册账号');
  console.log('已检测到登录成功，开始两个隔离浏览器环境的真实 SDK 存档测试。');
  testing=await chromium.launch({...launch,headless:true});
  const contexts=[];
  async function client(){
    const c=await testing.newContext({storageState:state}),p=await c.newPage();contexts.push(c);
    await p.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
    await p.goto(base,{waitUntil:'domcontentloaded'});
    const info=await p.evaluate(async()=>{
      const {createCloudBaseBackend}=await import('/src/cloud/cloudbase.ts');
      const {CloudSync}=await import('/src/cloud/sync.ts');const {Store}=await import('/src/storage.ts');
      const config=await(await fetch('/cloudbase-config.json')).json(),backend=await createCloudBaseBackend(config),user=await backend.currentUser();
      if(!user)throw new Error('真实会话未恢复');
      const store=await Store.open(`${backend.providerId}:${user.id}`),sync=new CloudSync(store,backend,user.id,()=>{},{autoSync:false});
      window.liveCloud={backend,user,store,sync};
      const existing=await backend.readSave(user.id);
      return{loggedIn:true,existing:!!existing,hasProgress:!!existing?.payload?.handoverDone};
    });return{c,p,info};
  }
  const a=await client(),b=await client();
  if(a.info.hasProgress)throw new Error('验收账号已有云进度；为保护原档，未执行写入测试。请使用新注册的专用账号。');
  await a.p.evaluate(()=>liveCloud.sync.start());await b.p.evaluate(()=>liveCloud.sync.start());
  await a.p.evaluate(async()=>{await liveCloud.store.dispatch({type:'handover',nickname:'验收小园',appearance:'girl'});await liveCloud.store.dispatch({type:'clean',zone:'clean_a'});await liveCloud.sync.flush();});
  assert.equal(await a.p.evaluate(()=>liveCloud.sync.status.phase),'synced');
  await b.p.evaluate(()=>liveCloud.sync.flush());
  assert.equal(await b.p.evaluate(()=>liveCloud.store.state.player.nickname),'验收小园');
  assert.deepEqual(await b.p.evaluate(()=>liveCloud.store.state.cleanedZones),['clean_a']);results.push('浏览器A上传真实PG记录，独立浏览器B下载相同进度');
  await b.p.evaluate(async()=>{await liveCloud.store.dispatch({type:'clean',zone:'clean_b'});await liveCloud.sync.flush();});await a.p.evaluate(()=>liveCloud.sync.flush());
  assert.deepEqual(await a.p.evaluate(()=>liveCloud.store.state.cleanedZones),['clean_a','clean_b']);results.push('浏览器B更新后，A能够读回新进度');
  await a.p.evaluate(()=>liveCloud.store.dispatch({type:'clean',zone:'clean_c'}));
  await b.p.evaluate(()=>liveCloud.store.dispatch({type:'settings',settings:{effects:.2}}));
  await a.p.evaluate(()=>liveCloud.sync.flush());await b.p.evaluate(()=>liveCloud.sync.flush());
  assert.equal(await b.p.evaluate(()=>liveCloud.sync.status.phase),'conflict');
  await b.p.evaluate(()=>liveCloud.sync.resolveConflict('cloud'));
  assert.deepEqual(await b.p.evaluate(()=>liveCloud.store.state.cleanedZones),['clean_a','clean_b','clean_c']);results.push('真实CAS冲突被检测，选择云端后恢复正确进度');
  const denied=await a.p.evaluate(async()=>{
    // Access SDK client directly here so this checks the server, not the
    // adapter's client-side owner guard.
    const db=liveCloud.backend.database;
    const read=await db.from('shiqu_saves').select('owner_id');
    const spoof=await db.from('shiqu_saves').insert({owner_id:'shiqu-live-invalid-owner',version:1,payload:{verification:true}}).select('owner_id');
    return{ownRowsOnly:!read.error&&read.data.every(row=>row.owner_id===liveCloud.user.id),spoofDenied:!!spoof.error};
  });assert.deepEqual(denied,{ownRowsOnly:true,spoofDenied:true});results.push('真实登录请求只读到本人记录，伪造归属写入被服务端拒绝');
  const anon=await testing.newContext(),anonPage=await anon.newPage();
  await anonPage.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await anonPage.goto(base,{waitUntil:'domcontentloaded'});
  assert.equal(await anonPage.evaluate(async()=>{const config=await(await fetch('/cloudbase-config.json')).json();const {createCloudBaseBackend}=await import('/src/cloud/cloudbase.ts');const backend=await createCloudBaseBackend(config);const result=await backend.database.from('shiqu_saves').select('owner_id');return!!result.error;}),true);results.push('无登录会话的真实SDK请求无法读取存档表');await anon.close();
  const version=await b.p.evaluate(()=>liveCloud.sync.status.version);
  await b.p.evaluate(async()=>{liveCloud.sync.stop();await liveCloud.store.close();});await b.p.reload({waitUntil:'domcontentloaded'});
  assert.equal(await b.p.evaluate(async()=>{const {createCloudBaseBackend}=await import('/src/cloud/cloudbase.ts');const config=await(await fetch('/cloudbase-config.json')).json(),backend=await createCloudBaseBackend(config),user=await backend.currentUser();const row=await backend.readSave(user.id);return row.version;}),version);results.push('关闭运行对象并重载页面后，真实会话及云版本仍可读取');
  // The dedicated verification account finishes with a fresh garden.
  await a.p.evaluate(async()=>{liveCloud.sync.stop();const {createSave}=await import('/src/domain.ts');const row=await liveCloud.backend.readSave(liveCloud.user.id);await liveCloud.backend.writeSave(liveCloud.user.id,createSave(),row.version);await liveCloud.store.close();});
  results.push('验收专用账号恢复为新游戏状态，测试未改动其他账号');
  for(const c of contexts)await c.close();
  completed=true;
  console.log(JSON.stringify({passed:results.length,results},null,2));
}catch(error){console.error(error instanceof Error?error.message:'Live verification failed');process.exitCode=1;}
finally{
  await writeFile('docs/cloudbase-live-checks.json',JSON.stringify({date:new Date().toISOString(),envId:'shiqu-garden-d7guc7twt4e78daf3',origin:new URL(base).origin,completed,scope:'Live Auth + PostgreSQL using two isolated browser storage contexts; not a published mobile URL test',results},null,2));
  await testing?.close();await interactive.close();
}
