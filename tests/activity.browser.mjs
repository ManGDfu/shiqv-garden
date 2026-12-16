import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180',results=[],errors=[];
try{
  const context=await browser.newContext({viewport:{width:844,height:390}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  const route=/\/src\/main\.ts(?:\?.*)?$/;
  await page.route(route,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.evaluate(async()=>{
    const {Store}=await import('/src/storage.ts'),store=await Store.open();
    await store.dispatch({type:'handover',nickname:'二十秒验收',appearance:'girl'});
    for(const zone of ['clean_a','clean_b','clean_c'])await store.dispatch({type:'clean',zone});
    await store.dispatch({type:'explore',eventId:'EX02'});await store.dispatch({type:'repair',building:'CERAMIC'});
    await store.dispatch({type:'prepareCraft',kind:'ceramic',recipe:{shape:'bowl',method:'wheel',palette:'white',pattern:'plain'}});
    const workId=store.state.pendingCraft.workId;await store.dispatch({type:'saveCraft',name:'验收样品'});await store.dispatch({type:'bind',slotId:'sample_ceramic',workId});await store.close();
  });
  await page.unroute(route);await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('.title-foot').count(),0);results.push('首页两条页脚提示已移除');
  for(const viewport of [{width:1366,height:900},{width:667,height:375},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const last=await page.locator('.account-title-status').boundingBox();assert(last.y+last.height<=viewport.height+1);results.push(`${viewport.width}×${viewport.height}标题菜单及登录状态可见`);
  }
  await page.setViewportSize({width:844,height:390});
  await page.getByRole('button',{name:'继续小园',exact:true}).click();await page.locator('#garden-viewport canvas').waitFor();
  await page.getByRole('button',{name:'开门',exact:true}).click();
  const started=Date.now();await page.getByRole('button',{name:'挂上招牌，开门迎客'}).click();
  await expect(page.locator('#run-time')).toContainText('/ 0:20');
  await page.getByRole('button',{name:'回到小园',exact:true}).waitFor({timeout:35000});
  const wallMs=Date.now()-started;assert(wallMs>=18000&&wallMs<33000,`Wall time was ${wallMs}`);
  const save=await page.evaluate(async()=>{const {Store}=await import('/src/storage.ts');const store=await Store.open();const result=structuredClone(store.state);await store.close();return result;});
  assert.equal(save.lastRunResult.durationMs,20000);assert.equal(save.completedSessions,1);assert.equal(save.lastRunResult.income.total,81);results.push(`真实Phaser活动${Math.round(wallMs/100)/10}秒完成，完整结算一次81园币`);
  await page.getByRole('button',{name:'回到小园',exact:true}).click();
  await context.close();
  const migratedContext=await browser.newContext(),migratedPage=await migratedContext.newPage();
  await migratedPage.route(route,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await migratedPage.goto(base,{waitUntil:'domcontentloaded'});
  const legacy=JSON.parse(await readFile(new URL('./fixtures/activity-v1-active.json',import.meta.url),'utf8'));
  const migrated=await migratedPage.evaluate(async legacy=>{
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('saves');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    await new Promise((resolve,reject)=>{const tx=db.transaction('saves','readwrite');tx.objectStore('saves').put(legacy,'main');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
    const {Store,saveChecksum}=await import('/src/storage.ts'),store=await Store.open();
    const rawBackup=await new Promise(resolve=>{const r=db.transaction('saves').objectStore('saves').get('migration-backup:guest:1');r.onsuccess=()=>resolve(r.result);});
    const exported={format:'shiqu-garden',formatVersion:1,kind:'save',schemaVersion:1,deliveryScope:'core',payload:legacy,sha256:await saveChecksum(legacy)};
    // Check the pre-upgrade schema-1 export before importing its migrated form.
    await store.import(JSON.stringify(exported));
    const result={schema:store.state.schemaVersion,elapsed:store.state.activeRun.elapsedMs,duration:store.state.activeRun.durationMs,coins:store.state.coins,backupUnchanged:JSON.stringify(rawBackup)===JSON.stringify(legacy)};
    await store.close();db.close();return result;
  },legacy);
  assert.equal(migrated.schema,2);assert.equal(migrated.elapsed,7200);assert.equal(migrated.duration,20000);assert.equal(migrated.coins,legacy.coins);assert.equal(migrated.backupUnchanged,true);results.push('真实IndexedDB旧档与旧导出迁移，72秒映射7.2秒，钱币不变且旧档完整保留');
  await migratedContext.close();assert.deepEqual(errors,[]);
  await writeFile('docs/activity-browser-checks.json',JSON.stringify({date:new Date().toISOString(),scope:'Real app clock and IndexedDB, browser desktop/mobile emulation',wallMs,results,errors},null,2));console.log(JSON.stringify({passed:results.length,results,errors},null,2));
}finally{await browser.close();}
