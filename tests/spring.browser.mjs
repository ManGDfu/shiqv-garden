import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:5173';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const errors=[];
await mkdir('test-results/spring',{recursive:true});
async function pageFor(mobile=false){const context=await browser.newContext(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1}:{viewport:{width:1440,height:960}});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(base,{waitUntil:'networkidle'});return{context,page};}
async function save(page){return page.evaluate(async()=>{const db=await new Promise((yes,no)=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);});const value=await new Promise((yes,no)=>{const r=db.transaction('saves').objectStore('saves').get('main');r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);});db.close();return value;});}
async function fixture(page,phase){const mainRoute=/\/src\/main\.ts(?:\?.*)?$/;await page.route(mainRoute,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await page.goto(base,{waitUntil:'networkidle'});await page.evaluate(async phase=>{const {createSave,reduce}=await import('/src/domain.ts');let s=reduce(createSave(),{type:'handover',nickname:'测试小园',appearance:'girl'});for(const zone of ['clean_a','clean_b','clean_c'])s=reduce(s,{type:'clean',zone});s=reduce(s,{type:'explore',eventId:'EX02'});s=reduce(s,{type:'repair',building:'CERAMIC'});const ceramic={shape:'bowl',method:'wheel',palette:'white',pattern:'plain'},print={plate:'tile',ink:'black',technique:'dab'};const make=(kind='ceramic')=>{s=reduce(s,{type:'prepareCraft',kind,recipe:kind==='ceramic'?ceramic:print});const id=s.pendingCraft.workId;s=reduce(s,{type:'saveCraft',name:''});return id;};const complete=()=>{s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});s=reduce(s,{type:'advanceRun',elapsedMs:20000});s=reduce(s,{type:'settle',runId:s.activeRun.runId,kind:'completed'});s=reduce(s,{type:'ackResult'});};if(phase==='pending')s=reduce(s,{type:'prepareCraft',kind:'ceramic',recipe:ceramic});else{const sample=make();s=reduce(s,{type:'bind',slotId:'sample_ceramic',workId:sample});for(const slotId of ['yard_1','yard_2']){const id=make();s=reduce(s,{type:'bind',slotId,workId:id});}if(phase==='market'){complete();s=reduce(s,{type:'explore',eventId:'EX03'});}else if(phase==='stage'){complete();complete();s=reduce(s,{type:'explore',eventId:'EX01'});s=reduce(s,{type:'repair',building:'PRINT'});const samplePrint=make('print');s=reduce(s,{type:'bind',slotId:'sample_print',workId:samplePrint});complete();complete();s=reduce(s,{type:'explore',eventId:'EX04'});for(let j=0;j<5&&s.coins<200;j++)complete();s=reduce(s,{type:'repair',building:'STAGE'});s=reduce(s,{type:'practice',performanceId:'huangmei',stars:1});s=reduce(s,{type:'explore',eventId:'EX03'});for(const key of ['plant','bench','flowers']){if(s.coins<40)complete();s=reduce(s,{type:'furnish',key});}s=reduce(s,{type:'startRun',themeId:'TH_STAGE',performanceId:'huangmei'});}else if(phase==='running'||phase==='near-result'){s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});s=reduce(s,{type:'advanceRun',elapsedMs:phase==='near-result'?19000:6500});}}
const db=await new Promise((yes,no)=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);});await new Promise((yes,no)=>{const tx=db.transaction('saves','readwrite');tx.objectStore('saves').put(s,'main');tx.oncomplete=yes;tx.onerror=()=>no(tx.error);});db.close();},phase);await page.unroute(mainRoute);await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:'继续小园',exact:true}).click();await page.locator('#garden-viewport canvas').waitFor();}

try{
for(const mobile of [false,true]){
 const {page,context}=await pageFor(mobile);
 page.setDefaultTimeout(5500);
 page.on('pageerror',e=>console.log(e.message));
 await fixture(page,'stage');
 await page.waitForTimeout(650);
 const resume=page.getByRole('button',{name:/继续本场活动|继续活动|恢复活动/}).first();
 if(await resume.isVisible())await resume.click();
 if(await page.locator('#sidebar').isHidden())await page.locator('#hud-objective').click();
 await page.waitForTimeout(3200);
 console.log('sprites',await page.locator('[data-visitor-bubble]').count());
 await page.locator('.visitor-row').first().click();
 await page.waitForTimeout(1600);
 await page.screenshot({path:mobile?'test-results/spring/phone.png':'test-results/spring/desktop.png'});
 assert.equal(await page.locator('#modal-overlay').count(),0);
 assert.equal(await page.locator('[data-visitor-bubble]').count(),10);
 await page.getByRole('button',{name:'查看街坊图鉴'}).click();
 await expect(page.locator('.coll-book')).toBeVisible();
 await page.screenshot({path:mobile?'test-results/spring/book-phone.png':'test-results/spring/book.png'});
 await page.locator('.modal-header button').first().click();
 if(!mobile){
   await page.getByRole('button',{name:'关闭街坊详情'}).click();
   await expect(page.locator('.visitor-row').first()).toBeVisible();
   await page.waitForTimeout(3500);
   await page.screenshot({path:'test-results/spring/visits.png'});
   await page.getByRole('button',{name:'回到小园',exact:true}).last().waitFor({timeout:65000});
   await page.screenshot({path:'test-results/spring/settled.png'});
   assert.equal((await save(page)).lastRunResult.income.decor,13);
 }
 await context.close();
}
 const {page}=await pageFor();
 page.setDefaultTimeout(5500);
 await fixture(page,'market');
 await page.locator('[data-scene-action=shop]').click();
 await page.getByRole('button',{name:'庭院',exact:true}).click();
 await page.screenshot({path:'test-results/spring/market.png'});
 await page.getByRole('button',{name:'布置绿植'}).click();
 await page.locator('.coll-detail').getByRole('button',{name:'浇水'}).click();
 await page.getByText('叶尖挂上了小水珠。').waitFor();
 await page.getByRole('button',{name:/休息长椅/}).click();
 await page.getByRole('button',{name:/购买并布置/}).click();
 await page.locator('.coll-detail').getByRole('button',{name:'擦拭'}).waitFor();
 await page.locator('.modal-header button').first().click();
 if(await page.locator('#sidebar').isHidden())await page.locator('#hud-objective').click();
 await page.getByRole('button',{name:/街坊见闻/}).click();
 await page.screenshot({path:'test-results/spring/walk.png'});
 await page.getByRole('button',{name:/收下谢礼/}).click();
 await page.waitForTimeout(500);
 const s=await save(page);assert.equal(s.lastOuting,1);assert.equal(s.coins,138);
 assert.deepEqual(errors,[]);
 console.log('PASS market and walk');
}finally{await browser.close()}
