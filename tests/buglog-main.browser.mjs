import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {tsImport} from 'tsx/esm/api';
import {chromium,expect} from '@playwright/test';

const {createSave,reduce,validateSave}=await tsImport('../src/domain.ts',import.meta.url);
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const results=[],errors=[];await mkdir('docs/screenshots',{recursive:true});
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
function fixture(clean=true,ready=false){
  let s=reduce(createSave(),{type:'handover',nickname:'问题验收',appearance:'girl'});const apply=c=>s=reduce(s,c);
  if(clean)for(const zone of ['clean_a','clean_b','clean_c'])apply({type:'clean',zone});
  if(ready){apply({type:'explore',eventId:'EX02'});apply({type:'repair',building:'CERAMIC'});apply({type:'prepareCraft',kind:'ceramic',recipe:{shape:'bowl',method:'wheel',palette:'white',pattern:'plain'}});const workId=s.pendingCraft.workId;apply({type:'saveCraft',name:'样品'});apply({type:'bind',slotId:'sample_ceramic',workId});}
  return validateSave(s);
}
async function open(size,state){
  const context=await browser.newContext({viewport:{width:size[0],height:size[1]},hasTouch:true});
  await context.route('**/cloudbase-config.json',r=>r.fulfill({contentType:'application/json',body:'{"enabled":false}'}));
  await context.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===new URL(base).origin?r.fallback():r.abort());
  if(state)await context.addInitScript(state=>{if(location.origin==='null'||sessionStorage.seed)return;sessionStorage.seed='1';window.seedReady=new Promise(resolve=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('saves');r.onsuccess=()=>{const db=r.result,tx=db.transaction('saves','readwrite');tx.objectStore('saves').put(state,'main');tx.oncomplete=()=>{db.close();resolve();};};});},state);
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.stack||e.message));await page.goto(base);if(state)await page.evaluate(()=>window.seedReady);await page.locator('[data-play-action]').first().waitFor();await expect(page.locator('[data-play-action]').first()).toBeEnabled();return{context,page};
}
async function clickScene(page,action){
  const target=page.locator(`[data-scene-action="${action}"]`);
  for(let i=0;i<5;i++){
    await page.waitForTimeout(80);const box=await target.boundingBox(),viewport=page.viewportSize();
    if(box&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height)break;
    const p=await target.evaluate(el=>({x:parseFloat(el.style.left),y:parseFloat(el.style.top)})),size=page.viewportSize();
    const dx=Math.max(-size.width*.4,Math.min(size.width*.4,size.width/2-p.x)),dy=Math.max(-size.height*.25,Math.min(size.height*.25,size.height/2-p.y));
    await page.mouse.move(size.width/2,size.height*.56);await page.mouse.down();await page.mouse.move(size.width/2+dx,size.height*.56+dy,{steps:12});await page.mouse.up();await page.waitForTimeout(120);
  }
  await target.tap();
}
async function enter(page){await page.getByRole('button',{name:'继续小园',exact:true}).click();await page.locator('.scene-hotspots').waitFor();if(await page.locator('#landscape-hint').isVisible())await page.locator('[data-landscape-dismiss]').click();}
async function save(page){return page.evaluate(()=>new Promise(resolve=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('saves').objectStore('saves').get('main');q.onsuccess=()=>{db.close();resolve(q.result);};};}));}
async function header(page,selector){
  const check=await page.locator(selector).evaluate(panel=>{const title=panel.querySelector('h3,.hud-panel-heading'),p=panel.getBoundingClientRect(),t=title.getBoundingClientRect();return{panel:[p.x,p.y,p.width,p.height],title:[t.x,t.y,t.width,t.height],top:t.top-p.top,bottom:t.bottom-p.top};});
  assert(check.top>=6&&check.bottom<=54,`title in artwork header: ${JSON.stringify(check)}`);return check;
}
try{
  for(const size of [[1366,768],[844,390],[667,375],[390,844]]){
    const {page,context}=await open(size,fixture());const label=size.join('x');try{
      await enter(page);await page.evaluate(()=>window.originalCanvas=document.querySelector('#garden-viewport canvas'));
      const before=await save(page);if(!await page.locator('#sidebar').isVisible())await page.locator('#hud-objective').click();
      const hud=await header(page,'#sidebar');await page.getByRole('button',{name:'收起日程',exact:true}).click();
      let documents=0;page.on('request',r=>{if(r.isNavigationRequest())documents++;});
      await page.getByRole('button',{name:'街区',exact:true}).click();await page.locator('[data-scene-action="explore:EX02"]').click();
      assert(!await page.locator('.art-inspect-panel').innerText().then(s=>s.includes('再回小园花20')));
      await page.getByRole('button',{name:'记录线索',exact:true}).click();const clue=await header(page,'.art-feedback');
      const spacing=await page.locator('.art-feedback-actions').evaluate(el=>{const[a,b]=[...el.querySelectorAll('button')].map(b=>b.getBoundingClientRect());return b.y>a.y+2?b.top-a.bottom:b.left-a.right;});assert(spacing>=12);
      await page.screenshot({path:`docs/screenshots/buglog-${label}-clue.png`});await page.getByRole('button',{name:'回到小园',exact:true}).click();
      if(await page.locator('#sidebar').isVisible())await page.getByRole('button',{name:'收起日程',exact:true}).click();await clickScene(page,'shop');await expect(page.locator('.coll-shop')).toBeVisible();await page.getByRole('button',{name:'关闭',exact:true}).click();
      for(let i=0;i<3;i++){await page.getByRole('button',{name:'背包',exact:true}).click();await page.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'手帐',exact:true}).click();await page.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'小园',exact:true}).click();}
      assert.equal(documents,0);assert(await page.evaluate(()=>window.originalCanvas===document.querySelector('#garden-viewport canvas')));
      const after=await save(page);assert.deepEqual(after.visitors,before.visitors);assert.equal(after.coins,before.coins);assert.equal(after.completedSessions,before.completedSessions);
      results.push({label,hud,clue,spacing,documents,preservedCanvas:true,idleDoesNotReward:true,shopRoute:true});
    }finally{await context.close();}
    const entry=await open(size);try{
      await entry.page.getByRole('button',{name:'开始游戏',exact:true}).click();await entry.page.getByRole('textbox',{name:'昵称',exact:true}).fill('小禾');await entry.page.getByRole('button',{name:'与周伯见面',exact:true}).click();
      const dialogue=await header(entry.page,'.art-dialogue');await entry.page.screenshot({path:`docs/screenshots/buglog-${label}-dialogue.png`});results.push({label,dialogue});
    }finally{await entry.context.close();}
  }
  const cleaning=await open([1366,768],fixture(false));try{
    const page=cleaning.page;await enter(page);await page.locator('[data-scene-action="clean:clean_a"]').click();await page.locator('[data-scene-action="clean:clean_b"]').click();
    assert.equal(await page.locator('.scene-clean.is-working').count(),1);await expect(page.locator('[data-scene-action="clean:clean_a"]')).toHaveClass(/is-working/);
    await page.getByRole('button',{name:'街区',exact:true}).click();await page.getByRole('button',{name:'小园',exact:true}).click();assert.equal(await page.locator('.scene-clean.is-working').count(),0);await page.waitForTimeout(3200);assert.deepEqual((await save(page)).cleanedZones,[]);
    await page.locator('[data-scene-action="clean:clean_a"]').click();await expect.poll(async()=>(await save(page)).cleanedZones.includes('clean_a')).toBe(true);assert.equal(await page.locator('.scene-clean.is-working').count(),0);
    results.push({singleCleaningAnimation:true,cancelStopsTimerAndAnimation:true,completeRemovesAnimation:true});
  }finally{await cleaning.context.close();}
  const {page,context}=await open([1366,768],fixture(true,true));try{
    await enter(page);await page.getByRole('button',{name:'举办活动',exact:true}).click();await page.getByRole('button',{name:'挂上招牌，举办活动',exact:true}).click();await expect(page.locator('#visitor-welcome')).toBeVisible();
    const first=await page.locator('#visitor-welcome').innerText();assert(first.includes('女大学生'));await page.waitForTimeout(600);assert.equal((await save(page)).activeRun.elapsedMs,0);
    await page.getByRole('button',{name:'暂停活动',exact:true}).click();await page.waitForTimeout(2400);assert.equal((await save(page)).activeRun.elapsedMs,0);assert.equal(await page.locator('#visitor-welcome').innerText(),first);
    await page.getByRole('button',{name:'继续本场活动',exact:true}).click();await expect(page.locator('#visitor-welcome')).toContainText('男大学生',{timeout:6000});const second=await page.locator('#visitor-welcome').innerText();assert.notEqual(first,second);
    await expect(page.locator('#visitor-welcome')).toHaveCount(0,{timeout:6000});await page.getByRole('button',{name:'回到小园',exact:true}).waitFor({timeout:30000});const finished=await save(page);assert.equal(finished.completedSessions,1);assert.equal(Object.values(finished.visitors).filter(v=>v.firstSeen).length,2);
    results.push({welcomeBeforeArrival:true,personalized:[first,second],pauseWelcome:true,completedSessions:1,confirmedVisitors:2});
  }finally{await context.close();}
}finally{await browser.close();await writeFile('docs/buglog-main-checks.json',JSON.stringify({date:new Date().toISOString(),base,scope:'Actual main + Store + Phaser, fresh isolated guests, CloudBase disabled. Header geometry, no navigations/canvas recreation, shop, unchanged idle rewards, personalized pre-arrival introduction and paused 20s settlement.',results,errors},null,2));}
assert.deepEqual(errors,[]);console.log(JSON.stringify({groups:results.length,errors}));
