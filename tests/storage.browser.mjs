import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
try{
 const page=await browser.newPage();await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await page.goto(process.env.SHIQU_TEST_URL||'http://127.0.0.1:5173',{waitUntil:'networkidle'});
 const result=await page.evaluate(async()=>{
  const {Store}=await import('/src/storage.ts');const store=await Store.open();await store.dispatch({type:'handover',nickname:'存档测试',appearance:'boy'});await store.dispatch({type:'clean',zone:'clean_a'});
  const exported=await store.export();await store.dispatch({type:'clean',zone:'clean_b'});await store.import(exported);const roundTrip=store.state.cleanedZones.join(',')==='clean_a'&&store.state.coins===100;
  const snapshot=JSON.stringify(store.state),bad=JSON.parse(exported);bad.payload.coins+=100;let rejected=false;try{await store.import(JSON.stringify(bad));}catch{rejected=true;}const badRetained=rejected&&JSON.stringify(store.state)===snapshot;
  // The real main page may refresh its subscriptions after a cloud restore.
  // Rebinding must not redeliver the same persisted change or freeze the page.
  let notifications=0,unsubscribe=()=>{};
  const listen=()=>{unsubscribe();unsubscribe=store.subscribe(()=>{notifications++;if(notifications<4)listen();});};
  listen();await store.replace(store.state);unsubscribe();const replacementNotifiedOnce=notifications===1;
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const edit=(fn)=>new Promise((resolve,reject)=>{const tx=db.transaction('saves','readwrite');fn(tx.objectStore('saves'));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
  await edit(os=>os.delete('main'));const recovered=await Store.open();const missingRecovered=recovered.state.handoverDone&&recovered.state.coins===100&&recovered.warning.includes('缺失');
  await edit(os=>os.put({schemaVersion:1,coins:-1},'main'));const damaged=await Store.open();const damagedRecovered=damaged.state.handoverDone&&damaged.warning.includes('异常');
  await edit(os=>{os.put({broken:'main'},'main');os.put({broken:'backup'},'backup');});let bothRejected=false;try{await Store.open();}catch{bothRejected=true;}
  const remaining=await new Promise(resolve=>{const r=db.transaction('saves').objectStore('saves').get('main');r.onsuccess=()=>resolve(r.result);});db.close();
  return {roundTrip,badRetained,replacementNotifiedOnce,missingRecovered,damagedRecovered,bothRejected,invalidOriginalRetained:remaining.broken==='main'};
 });
 assert(Object.values(result).every(Boolean));console.log(JSON.stringify(result,null,2));await writeFile('docs/storage-checks.json',JSON.stringify({date:new Date().toISOString(),browser:'Chrome headless',checks:result},null,2));
}finally{await browser.close();}
