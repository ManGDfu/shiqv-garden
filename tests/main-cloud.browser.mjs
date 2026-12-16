import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {tsImport} from 'tsx/esm/api';
import {chromium,expect} from '@playwright/test';

// Keep the real main.ts, AccountUI, CloudSync and IndexedDB Store. Only the
// authentication/network adapter boundary is replaced; no real account is used.
const {createSave,reduce}=await tsImport('../src/domain.ts',import.meta.url);
const {saveChecksum}=await tsImport('../src/storage.ts',import.meta.url);
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const USER={id:'main-regression-player',email:'main-regression@example.test'};
const PROVIDER='cloudbase:main-regression';
const PROFILE=`${PROVIDER}:${USER.id}`;
const results=[],errors=[],unexpectedNetwork=[];
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
await mkdir('test-results',{recursive:true});
function deferred(){let release;const promise=new Promise(resolve=>release=resolve);return{promise,release};}
function garden(nickname='云端旧园',zones=['clean_a','clean_b']){
  let save=reduce(createSave(),{type:'handover',nickname,appearance:'girl'});
  for(const zone of zones)save=reduce(save,{type:'clean',zone});return save;
}
function cloudState(payload=garden(),version=3){return{record:payload?{payload:structuredClone(payload),version,updatedAt:'2026-11-27T00:00:00.000Z'}:null,reads:0,writes:0,failReads:false,readGate:null};}
const backendModule=`
import {CloudConflictError} from '/src/cloud/types.ts';
const listeners=new Set();
async function request(path,body){const response=await fetch('/__main_cloud/'+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});const data=await response.json();if(response.status===409)throw new CloudConflictError(data.latest);if(!response.ok)throw new TypeError(data.error||'Network unavailable');return data;}
export async function createCloudBaseBackend(){return{
  providerId:${JSON.stringify(PROVIDER)},
  currentUser:()=>request('session'),
  onUserChange(fn){listeners.add(fn);return()=>listeners.delete(fn);},
  async signIn(email,password){const user=await request('login',{email,password});for(const listener of listeners)listener(user);return user;},
  async signOut(){await request('logout',{});for(const listener of listeners)listener(null);},
  beginRegistration:async()=>{throw new Error('Registration is outside this test');},
  completeRegistration:async()=>{throw new Error('Registration is outside this test');},
  cancelRegistration(){},
  readSave:id=>request('read'),
  writeSave:(id,payload,expectedVersion)=>request('write',{payload,expectedVersion})
};}
`;

async function open(cloud,{cached=true,sessionGate=null,seed=null,mobile=false}={}){
  let user=cached?USER:null;
  const context=await browser.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1}:{viewport:{width:1366,height:900}});
  await context.route('**/cloudbase-config.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:true,envId:'main-regression',region:'ap-shanghai',publishableKey:'test-public-config'})}));
  await context.route(/\/src\/cloud\/cloudbase\.ts(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:backendModule}));
  await context.route('**/__main_cloud/**',async route=>{
    const action=new URL(route.request().url()).pathname.split('/').at(-1);
    const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
    if(action==='session'){await sessionGate?.promise;return reply(user);}
    if(action==='login'){user=USER;return reply(user);}
    if(action==='logout'){user=null;return reply({});}
    if(action==='read'){cloud.reads++;await cloud.readGate?.promise;if(cloud.failReads)return reply({error:'Network unavailable'},503);return reply(cloud.record);}
    if(action==='write'){
      const {payload,expectedVersion}=route.request().postDataJSON();
      if((cloud.record?.version||0)!==expectedVersion)return reply({latest:cloud.record},409);
      cloud.writes++;cloud.record={payload,version:expectedVersion+1,updatedAt:new Date().toISOString()};return reply(cloud.record);
    }
    return reply({error:'Unknown test route'},404);
  });
  // An accidental real SDK request must fail the test, not touch production.
  await context.route(/^https:\/\//,async route=>{unexpectedNetwork.push(new URL(route.request().url()).origin);await route.abort();});
  if(seed)await context.addInitScript(({profile,state,metadata})=>{
    if(location.protocol!=='http:'||location.origin==='null')return;
    window.__seedSave=new Promise((resolve,reject)=>{
      const request=indexedDB.open('shiqu-garden-course-v1',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('saves');request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{const db=request.result,tx=db.transaction('saves','readwrite');tx.objectStore('saves').put(state,'main:'+profile);if(metadata)tx.objectStore('saves').put(metadata,'sync:'+profile);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};
    });
  },{profile:PROFILE,state:seed.state,metadata:seed.metadata});
  const page=await context.newPage();page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});
  await page.locator('[data-play-action]').first().waitFor();
  if(seed)await page.evaluate(()=>window.__seedSave);
  return{context,page};
}
async function accountSave(page){return page.evaluate(async profile=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const save=await new Promise(resolve=>{const r=db.transaction('saves').objectStore('saves').get('main:'+profile);r.onsuccess=()=>resolve(r.result);});db.close();return save;
},PROFILE);}
async function tryBlockedPlay(page,label){
  const play=page.locator('[data-play-action]').first();await expect(play).toBeDisabled();
  // dispatchEvent exercises guardPlay as well as the native disabled attribute.
  await play.dispatchEvent('click');assert.equal(await page.getByRole('textbox',{name:'昵称'}).count(),0,label);
}
async function backFromAccount(page){const back=page.getByRole('button',{name:'返回小园',exact:true});if(await back.count())await back.click();}

try{
  const cloud=cloudState(),sessionGate=deferred(),readGate=deferred();cloud.readGate=readGate;
  const desktop=await open(cloud,{sessionGate});
  await tryBlockedPlay(desktop.page,'cached-session check must not enter a guest handover');
  results.push('真实首页在缓存会话检查完成前阻止开始，不能静默落入游客档');
  sessionGate.release();await expect.poll(()=>cloud.reads).toBeGreaterThan(0);
  await tryBlockedPlay(desktop.page,'cloud load must not enter a new game');assert.equal(cloud.writes,0);
  readGate.release();cloud.readGate=null;
  await expect(desktop.page.getByRole('button',{name:'继续小园',exact:true})).toBeEnabled();
  assert.equal((await accountSave(desktop.page)).player.nickname,'云端旧园');
  assert.deepEqual((await accountSave(desktop.page)).cleanedZones,['clean_a','clean_b']);
  assert.equal(await desktop.page.evaluate(()=>1+1),2);results.push('真实main完成首次云档下载并出现继续小园，页面不发生订阅无限循环');
  await desktop.page.getByRole('button',{name:'继续小园',exact:true}).click();await desktop.page.locator('#garden-viewport canvas').waitFor();
  await expect(desktop.page.locator('#sidebar')).toContainText('云端旧园');
  if(!await desktop.page.locator('#sidebar').isVisible())await desktop.page.locator('#hud-objective').click();
  await desktop.page.getByRole('button',{name:'去看看',exact:true}).click();await desktop.page.locator('#modal-overlay').getByRole('button',{name:/小径碎屑/}).click();
  await expect.poll(()=>cloud.record.payload.cleanedZones.length,{timeout:10000}).toBe(3);assert(cloud.writes>0);
  results.push('云档恢复后的真实场景可操作，清扫成果自动上传，不仅是独立同步器测试');

  // A second download while main is already subscribed used to trigger the
  // Set.forEach unsubscribe/re-subscribe loop even after initial restore.
  cloud.record={version:cloud.record.version+1,payload:reduce(cloud.record.payload,{type:'explore',eventId:'EX02'}),updatedAt:new Date().toISOString()};
  await desktop.page.locator('[data-account-open]').first().click();await desktop.page.getByRole('button',{name:'立即同步',exact:true}).click();
  await expect.poll(async()=>!!(await accountSave(desktop.page)).explorationDone.includes('EX02')).toBe(true);
  await backFromAccount(desktop.page);await expect(desktop.page.getByRole('button',{name:'继续小园',exact:true})).toBeEnabled();
  assert.equal(await desktop.page.evaluate(()=>document.title),'拾趣小园');results.push('已有main订阅时再次下载刷新，云端通知不重入且首页仍可操作');

  const beforePhoneWrites=cloud.writes,phoneRead=deferred();cloud.readGate=phoneRead;
  const phone=await open(cloud,{cached:false,mobile:true});
  await expect(phone.page.getByRole('button',{name:'开始游戏',exact:true})).toBeEnabled();
  await phone.page.getByRole('button',{name:'登录与云存档',exact:true}).click();await phone.page.getByLabel('邮箱',{exact:true}).fill(USER.email);await phone.page.getByLabel('密码',{exact:true}).fill('Synthetic-Test8');
  const priorReads=cloud.reads;await phone.page.getByRole('button',{name:'登录并读取云存档'}).click();await expect.poll(()=>cloud.reads).toBeGreaterThan(priorReads);
  await tryBlockedPlay(phone.page,'manual login must wait for cloud state');
  phoneRead.release();cloud.readGate=null;await expect(phone.page.locator('.account-heading')).toBeVisible();await backFromAccount(phone.page);
  await expect(phone.page.getByRole('button',{name:'继续小园',exact:true})).toBeEnabled();
  assert.equal((await accountSave(phone.page)).player.nickname,'云端旧园');assert.deepEqual((await accountSave(phone.page)).cleanedZones,['clean_a','clean_b','clean_c']);assert.equal(cloud.writes,beforePhoneWrites);
  await phone.page.getByRole('button',{name:'继续小园',exact:true}).tap();await phone.page.locator('#garden-viewport canvas').waitFor();await expect(phone.page.locator('#sidebar')).toContainText('云端旧园');
  assert.equal(await phone.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await phone.page.setViewportSize({width:844,height:390});await phone.page.waitForTimeout(100);
  assert.equal(await phone.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  results.push('第二个隔离手机存储登录同一模拟账号，恢复电脑进度且不上传空白新档');
  await phone.context.close();await desktop.context.close();

  const emptyCloud=cloudState(null),fresh=await open(emptyCloud);
  await expect(fresh.page.getByRole('button',{name:'开始游戏',exact:true})).toBeEnabled();assert.equal(emptyCloud.writes,0);
  await fresh.page.getByRole('button',{name:'开始游戏',exact:true}).click();await fresh.page.getByRole('textbox',{name:'昵称'}).fill('新账号');await fresh.page.getByRole('button',{name:'与周伯见面'}).click();await fresh.page.getByRole('button',{name:'下一句',exact:true}).click();await fresh.page.getByRole('button',{name:'下一句',exact:true}).click();await fresh.page.getByRole('button',{name:'接下小园',exact:true}).click();
  await expect.poll(()=>emptyCloud.record?.payload.player.nickname,{timeout:7000}).toBe('新账号');assert.equal(emptyCloud.record.version,1);
  results.push('确认账号云端确实无档后才允许新建，并在真实交接后创建第一版云档');await fresh.context.close();

  const failedCloud=cloudState();failedCloud.failReads=true;const failed=await open(failedCloud);
  await expect.poll(()=>failedCloud.reads).toBeGreaterThan(0);await expect(failed.page.locator('[data-account-status]').first()).toContainText(/离线|无法|未同步|失败/);
  await tryBlockedPlay(failed.page,'failed first read must not allow empty-account overwrite');assert.equal(failedCloud.writes,0);assert.equal(failedCloud.record.payload.player.nickname,'云端旧园');
  results.push('首次云读取失败时空白账号不能新建，也不会把失败误判成云端无档');
  failedCloud.failReads=false;await failed.page.locator('[data-account-open]').first().click();await failed.page.getByRole('button',{name:'立即同步',exact:true}).click();await backFromAccount(failed.page);
  await expect(failed.page.getByRole('button',{name:'继续小园',exact:true})).toBeEnabled();assert.equal((await accountSave(failed.page)).player.nickname,'云端旧园');
  results.push('首次读取失败后手动重试能下载原云档并回到可继续状态');await failed.context.close();

  const local=garden('本机旧园',['clean_a']),remote=reduce(local,{type:'clean',zone:'clean_b'}),offlineCloud=cloudState(remote,2);offlineCloud.failReads=true;
  const offlineGate=deferred(),offline=await open(offlineCloud,{sessionGate:offlineGate,seed:{state:local,metadata:{version:1,hash:await saveChecksum(local),updatedAt:'2026-11-26T00:00:00.000Z'}}});offlineGate.release();
  await expect(offline.page.getByRole('button',{name:'继续小园',exact:true})).toBeEnabled();
  const kept=await accountSave(offline.page);assert.equal(kept.player.nickname,'本机旧园');assert.deepEqual(kept.cleanedZones,['clean_a']);assert.equal(offlineCloud.writes,0);results.push('云读取失败仍保留已有账号本机档，可离线继续且不擅自覆盖云端');

  const count=await offline.page.evaluate(async()=>{
    const {Store}=await import('/src/storage.ts'),{createSave}=await import('/src/domain.ts');const store=await Store.open('notification-regression');let calls=0,unsubscribe;
    const bind=()=>{unsubscribe?.();unsubscribe=store.subscribe(()=>{calls++;if(calls<4)bind();});};bind();await store.replace(createSave());unsubscribe();await store.close();return calls;
  });assert.equal(count,1);results.push('真实IndexedDB Store通知采用本轮监听快照，回调重绑不会被重复访问');await offline.context.close();
  assert.deepEqual(errors,[]);assert.deepEqual(unexpectedNetwork,[]);
  await writeFile('docs/main-cloud-checks.json',JSON.stringify({date:new Date().toISOString(),scope:'Real main.ts + AccountUI + CloudSync + IndexedDB, synthetic backend boundary only; no real user or CloudBase writes',results,errors,unexpectedNetwork},null,2));
  console.log(JSON.stringify({passed:results.length,results,errors,unexpectedNetwork},null,2));
}catch(error){
  // Do not ask a hung renderer for a full DOM snapshot: the original bug could
  // loop indefinitely. Browser closure still terminates the isolated renderer.
  console.error('Main cloud integration failed:',error.message);throw error;
}finally{await browser.close();}
