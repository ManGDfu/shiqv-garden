import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {tsImport} from 'tsx/esm/api';
import {chromium,expect} from '@playwright/test';

// This suite runs the real, unmodified main entrypoint and its actual Store,
// scene, modal and component event handlers. Reducer-generated guest fixtures
// are written only to a fresh test browser context's IndexedDB. CloudBase
// configuration is disabled and external HTTP requests are blocked, so this
// test cannot authenticate as a real player or alter a real cloud save.
const {createSave,reduce,validateSave}=await tsImport('../src/domain.ts',import.meta.url);
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4192';
const mode=process.env.SHIQU_UI_CASE||'all';
const reportPath=process.env.SHIQU_UI_REPORT||'docs/ui-redesign-checks.json';
const screenshotPrefix=process.env.SHIQU_UI_SCREENSHOT_PREFIX||(/published/i.test(reportPath)?'ui-published':'ui');
const expectedVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
const sizes=[[1366,768],[844,390],[667,375],[390,844]];
const results=[],layoutChecks=[],errors=[],unexpectedNetwork=[],failures=[],entryEvidence=[];
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
await mkdir('docs/screenshots',{recursive:true});

function fixture(kind='advanced'){
  let save=reduce(createSave(),{type:'handover',nickname:'界面验收小园',appearance:'girl'});
  const apply=command=>save=reduce(save,command);
  apply({type:'settings',settings:{assist:true}});
  for(const zone of ['clean_a','clean_b','clean_c'])apply({type:'clean',zone});
  apply({type:'explore',eventId:'EX02'});apply({type:'repair',building:'CERAMIC'});
  if(kind==='repaired')return validateSave(save);
  const recipes={ceramic:{shape:'bowl',method:'wheel',palette:'white',pattern:'plain'},print:{plate:'tile',ink:'black',technique:'dab'}};
  const make=(kind,slot)=>{apply({type:'prepareCraft',kind,recipe:recipes[kind]});const workId=save.pendingCraft.workId;apply({type:'saveCraft',name:kind==='ceramic'?'小园素碗':'云溪拓片'});if(slot)apply({type:'bind',slotId:slot,workId});};
  const complete=(ack=true)=>{apply({type:'startRun',themeId:'TH_CERAMIC',performanceId:null});apply({type:'advanceRun',elapsedMs:20000});apply({type:'settle',runId:save.activeRun.runId,kind:'completed'});if(ack)apply({type:'ackResult'});};
  make('ceramic','sample_ceramic');make('ceramic','yard_1');make('ceramic','yard_2');complete();complete();
  apply({type:'explore',eventId:'EX01'});apply({type:'repair',building:'PRINT'});apply({type:'explore',eventId:'EX03'});
  make('print','sample_print');make('print','yard_3');make('print','yard_4');complete();complete();
  apply({type:'explore',eventId:'EX04'});apply({type:'repair',building:'STAGE'});
  apply({type:'practice',performanceId:'huangmei',stars:1});apply({type:'practice',performanceId:'nuo',stars:1});
  if(kind==='pending-ceramic'||kind==='pending-print'){const workKind=kind==='pending-print'?'print':'ceramic';apply({type:'prepareCraft',kind:workKind,recipe:recipes[workKind]});}
  if(kind==='settlement')complete(false);
  if(kind==='running'){apply({type:'startRun',themeId:'TH_STAGE',performanceId:'huangmei'});apply({type:'advanceRun',elapsedMs:6500});}
  return validateSave(save);
}
async function open(size,state){
  const [width,height]=size,context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:width<900,deviceScaleFactor:1});
  await context.route('**/cloudbase-config.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({enabled:false})}));
  await context.route(/^https?:\/\//,async route=>{if(new URL(route.request().url()).origin===new URL(base).origin)return route.fallback();unexpectedNetwork.push(route.request().url().split('?')[0]);await route.abort();});
  if(state)await context.addInitScript(state=>{
    if(location.origin==='null'||sessionStorage.getItem('ui-seeded'))return;sessionStorage.setItem('ui-seeded','true');
    window.__uiFixtureReady=new Promise((resolve,reject)=>{const opening=indexedDB.open('shiqu-garden-course-v1',1);opening.onupgradeneeded=()=>opening.result.createObjectStore('saves');opening.onerror=()=>reject(opening.error);opening.onsuccess=()=>{const db=opening.result,tx=db.transaction('saves','readwrite');tx.objectStore('saves').put(state,'main');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};});
  },state);
  const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push({size,message:error.message,stack:error.stack}));page.on('dialog',dialog=>dialog.accept());
  const entry=await page.goto(base,{waitUntil:'networkidle'});if(state)await page.evaluate(()=>window.__uiFixtureReady);
  const gameVersion=await page.locator('html').getAttribute('data-game-version');assert.equal(gameVersion,expectedVersion,'served actual main version matches the tested source');
  entryEvidence.push({size,url:entry.url(),status:entry.status(),gameVersion,scripts:await page.locator('script[src]').evaluateAll(scripts=>scripts.map(script=>script.src))});
  await expect(page.locator('[data-play-action]').first()).toBeEnabled();
  return {context,page};
}
async function saved(page){return page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('shiqu-garden-course-v1',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const result=await new Promise((resolve,reject)=>{const r=db.transaction('saves').objectStore('saves').get('main');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return result;
});}
async function decode(page){await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(image=>image.decode().catch(()=>{})));});}
async function fit(page,label,{root,stage=false,pins=false,snapshot=true}={}){
  await decode(page);await page.waitForTimeout(250);
  const check=await page.evaluate(({root,stage,pins})=>{
    const scope=root?document.querySelector(root):document.querySelector('#modal-overlay')||document.querySelector('.game-shell')||document.querySelector('.title-screen');
    if(!scope)return{missingRoot:true};
    const visible=element=>{const style=getComputedStyle(element);return element.getClientRects().length&&style.visibility!=='hidden'&&style.display!=='none'&&!element.closest('[hidden]');};
    const controlIssues=[],allowedOcclusions=[];
    for(const element of scope.querySelectorAll('button,input:not([type=hidden]),select')){
      if(!visible(element))continue;
      const r=element.getBoundingClientRect(),name=(element.getAttribute('aria-label')||element.textContent||element.getAttribute('placeholder')||'').trim().slice(0,65),minimum=element.matches('.scene-pin')?44:40;
      if(r.x<-.5||r.y<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)controlIssues.push({name,kind:'outside viewport',box:{x:r.x,y:r.y,w:r.width,h:r.height}});
      if(r.width+0.2<minimum||r.height+0.2<minimum)controlIssues.push({name,kind:`target below ${minimum}px`,box:{w:r.width,h:r.height}});
      if(element.disabled||element.closest('.garden-hud-panel[hidden]'))continue;
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(hit&&hit!==element&&!element.contains(hit)){
        const menu=document.querySelector('#sidebar'),buildingName={CERAMIC:'昌南陶舍',PRINT:'拓墨轩',STAGE:'小园戏台'}[element.dataset.sceneAction?.split(':')[1]];
        const sameActionInMenu=element.matches('.scene-door')&&menu?.contains(hit)&&menu.querySelector('.hud-panel-heading strong')?.textContent==='园中工坊'&&(element.dataset.sceneAction==='shop'?Boolean(menu.querySelector('.shop-link')):[...menu.querySelectorAll('.workshop-row')].some(row=>row.textContent.includes(buildingName)));
        const record={name,kind:'center occluded',by:hit.className||hit.tagName};if(sameActionInMenu)allowedOcclusions.push({...record,reason:'Explicitly expanded workshop menu offers the same building action'});else controlIssues.push(record);
      }
    }
    const overflow={x:document.documentElement.scrollWidth-innerWidth,y:document.documentElement.scrollHeight-innerHeight};
    let scene=null;if(stage){const r=document.querySelector('#garden-viewport').getBoundingClientRect();scene={x:r.x,y:r.y,w:r.width,h:r.height};}
    const pinCount=pins?scope.querySelectorAll('.scene-pin').length:null;
    const pane=scope.querySelector('.modal-body');return{viewport:[innerWidth,innerHeight],controlIssues,allowedOcclusions,overflow,scene,pinCount,modalScroll:pane?pane.scrollHeight-pane.clientHeight:null};
  },{root,stage,pins});
  layoutChecks.push({label,...check});
  const issue=check.missingRoot||check.controlIssues?.length||check.overflow?.x>1||check.overflow?.y>1||(stage&&(Math.abs(check.scene.x)>1||Math.abs(check.scene.y)>1||Math.abs(check.scene.w-(await page.viewportSize()).width)>1||Math.abs(check.scene.h-(await page.viewportSize()).height)>1))||(pins&&check.pinCount!==5);
  if(snapshot||issue)await page.screenshot({path:`docs/screenshots/${screenshotPrefix}-${label.replace(/[^\p{L}\p{N}_-]/gu,'-')}.png`});
  if(issue)failures.push({label,layout:check});return check;
}
async function dismissOrientationHint(page){const hint=page.locator('#landscape-hint');if(await hint.isVisible()&&await page.locator('#modal-overlay').count()===0){await fit(page,(await page.viewportSize()).width+'-portrait-onboarding',{root:'#landscape-hint'});await page.locator('[data-landscape-dismiss]').tap();}}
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
async function enter(page){await page.getByRole('button',{name:'继续小园',exact:true}).click();await page.locator('#garden-viewport canvas').waitFor();await page.locator('.scene-hotspots').waitFor();await dismissOrientationHint(page);}
async function close(page){const button=page.getByRole('button',{name:'关闭',exact:true});if(await button.count())await button.click();}
async function tapCanvas(page,x,y){const r=await page.locator('.cf-canvas').boundingBox();await page.mouse.click(r.x+x/480*r.width,r.y+y/320*r.height);}
async function paintCanvas(page){
  const r=await page.locator('.cf-canvas').boundingBox();
  for(let y=45;y<=287;y+=19){await page.mouse.move(r.x+90/480*r.width,r.y+y/320*r.height);await page.mouse.down();await page.mouse.move(r.x+385/480*r.width,r.y+y/320*r.height,{steps:17});await page.mouse.up();}
}
async function finishPottery(page,label){
  await fit(page,label+'-pottery-choices');await page.locator('[data-cf-next]').tap();await fit(page,label+'-pottery-forming');
  await tapCanvas(page,240,77);await tapCanvas(page,330,108);
  await expect(page.locator('.cf-root')).toHaveAttribute('data-cf-phase','2');
  await tapCanvas(page,205,95);await tapCanvas(page,282,237);
  await expect(page.locator('.cf-root')).toHaveAttribute('data-cf-phase','4');
  await paintCanvas(page);
  await expect(page.locator('.art-page-firing')).toBeVisible();await fit(page,label+'-firing');
  await page.getByRole('button',{name:'收藏进背包',exact:true}).waitFor();await fit(page,label+'-pottery-result');
}
async function firingFlow(size){
  const label=size.join('x'),{context,page}=await open(size,fixture('repaired'));
  try{await enter(page);await page.locator('[data-scene-action="building:CERAMIC"]').tap();await finishPottery(page,label);const before=(await saved(page)).coins;await page.getByRole('button',{name:'收藏进背包',exact:true}).tap();await expect.poll(async()=>(await saved(page)).coins).toBe(before+20);results.push(label+': actual pottery gestures, 3s firing, result and first-work save using actual main+Phaser+Store');}finally{await context.close();}
}
async function newGame(page,label){
  await fit(page,label+'-title');await page.getByRole('button',{name:'开始游戏',exact:true}).click();await fit(page,label+'-roles');
  await page.getByRole('textbox',{name:'昵称',exact:true}).fill('云溪小禾');await page.locator('.role-card').filter({hasText:'男生'}).click();await page.getByRole('button',{name:'与周伯见面',exact:true}).click();
  const dialogue=[];for(let i=1;i<=3;i++){dialogue.push(await page.locator('.art-dialogue .prose').innerText());await fit(page,label+'-handover-'+i);if(i<3)await page.getByRole('button',{name:'下一句',exact:true}).click();}
  assert.equal(new Set(dialogue).size,3,'all three Zhou dialogue pages are distinct');
  await page.getByRole('button',{name:'接下小园',exact:true}).click();await page.locator('.scene-hotspots').waitFor();
  await dismissOrientationHint(page);
  const s=await saved(page);assert.equal(s.coins,100);assert.equal(s.player.nickname,'云溪小禾');assert.equal(s.player.appearance,'boy');
  await fit(page,label+'-new-garden',{stage:true});results.push(label+': real title, role selection, three Zhou pages, handover 100 coins, full stage');
}
async function fullFlow(page,label){
  for(const zone of ['clean_a','clean_b','clean_c']){await page.locator(`[data-scene-action="clean:${zone}"]`).tap();await expect.poll(async()=>(await saved(page)).cleanedZones.includes(zone),{timeout:6000}).toBe(true);}
  await page.getByRole('button',{name:'街区',exact:true}).tap();await expect(page.locator('#modal-overlay')).toHaveCount(0);await fit(page,label+'-street',{pins:true});
  await page.locator('[data-scene-action="explore:EX01"]').tap();await expect(page.getByRole('button',{name:'记录线索',exact:true})).toHaveCount(0);await fit(page,label+'-locked-paper');await close(page);
  await page.locator('[data-scene-action="explore:EX02"]').tap();await fit(page,label+'-clue-inspect');await page.getByRole('button',{name:'记录线索',exact:true}).tap();
  assert((await saved(page)).explorationDone.includes('EX02'));await fit(page,label+'-clue-recorded');await page.getByRole('button',{name:'回到小园',exact:true}).tap();
  await page.locator('[data-scene-action="building:CERAMIC"]').tap();await fit(page,label+'-repair');await page.getByRole('button',{name:/花20园币修缮/}).tap();assert.equal((await saved(page)).coins,80);
  await page.locator('#settings').tap();await page.locator('input[type=checkbox]').check();await page.getByRole('button',{name:'保存并返回',exact:true}).tap();
  await page.locator('[data-scene-action="building:CERAMIC"]').tap();await finishPottery(page,label);await page.getByRole('textbox',{name:'作品名字',exact:true}).fill('云溪第一碗');await page.getByRole('button',{name:'收藏进背包',exact:true}).tap();
  assert.equal((await saved(page)).coins,100);results.push(label+': actual three 3s cleanups, direct ! clue, locked condition, record→repair20, pottery gestures→firing→save first work and20 reward');
  await page.locator('.slot-button').filter({hasText:/陶.*样品/}).tap();await expect.poll(async()=>Boolean((await saved(page)).displaySlots.sample_ceramic)).toBe(true);await close(page);await page.getByRole('button',{name:'举办活动',exact:true}).tap();await fit(page,label+'-first-open');
  await expect(page.getByRole('button',{name:'挂上招牌，举办活动',exact:true})).toBeEnabled();await page.getByRole('button',{name:'挂上招牌，举办活动',exact:true}).tap();
  await expect(page.locator('#visitor-welcome')).toBeVisible();await expect(page.locator('#visitor-welcome')).toHaveCount(0,{timeout:10000});await page.getByRole('button',{name:'暂停活动',exact:true}).tap();const time=(await saved(page)).activeRun.elapsedMs;await page.waitForTimeout(400);assert.equal((await saved(page)).activeRun.elapsedMs,time);await page.getByRole('button',{name:'继续本场活动',exact:true}).tap();
  await page.getByRole('button',{name:'回到小园',exact:true}).waitFor({timeout:30000});await fit(page,label+'-first-settlement');const before=(await saved(page)).coins;await page.getByRole('button',{name:'回到小园',exact:true}).tap();assert.equal((await saved(page)).coins,before);
  results.push(label+': sample display, first real20s activity, pause freezes logic, actual settlement and acknowledge does not duplicate coins');
}
async function layoutFlow(size){
  const label=size.join('x'),{context,page}=await open(size,fixture());
  try{
    await enter(page);await fit(page,label+'-advanced-garden',{stage:true});
    await page.locator('#hud-workshops').tap();await fit(page,label+'-workshop-hud');await page.getByRole('button',{name:'收起日程',exact:true}).tap();
    await page.getByRole('button',{name:'街区',exact:true}).tap();await fit(page,label+'-recorded-map',{pins:true});await page.locator('[data-scene-action="explore:EX04"]').tap();await fit(page,label+'-recorded-ruins');await close(page);await page.locator('[data-scene-action="garden"]').tap();
    await page.getByRole('button',{name:'举办活动',exact:true}).tap();for(const theme of ['陶作雅集','拓印小展','小园听戏']){await page.locator('.theme-card').filter({hasText:theme}).tap();await fit(page,label+'-open-'+theme);}
    await close(page);await clickScene(page,'building:STAGE');await fit(page,label+'-programs');await page.getByRole('button',{name:'自由观看动作',exact:true}).first().tap();await fit(page,label+'-watch');await page.getByRole('button',{name:'回到戏台',exact:true}).tap();
    await page.getByRole('button',{name:'开始排练',exact:true}).first().tap();await fit(page,label+'-practice-ready');await page.getByRole('button',{name:'开始四拍示范',exact:true}).tap();await fit(page,label+'-practice-playing');
    await page.locator('[data-pr-exit]').tap();await close(page);
    await page.getByRole('button',{name:'背包',exact:true}).tap();await fit(page,label+'-bag-slots');await page.getByRole('button',{name:'作品管理',exact:true}).tap();await fit(page,label+'-bag-management');
    const workId=(await saved(page)).displaySlots.sample_ceramic;await page.getByRole('button',{name:'修改名字',exact:true}).tap();await page.locator('.modal-body input').fill('云溪藏品');await page.getByRole('button',{name:'保存名字',exact:true}).tap();assert.equal((await saved(page)).works[workId].name,'云溪藏品');await close(page);
    await page.locator('#hud-workshops').tap();await page.getByRole('button',{name:'街口杂货铺',exact:true}).tap();
    for(const group of ['器形','工法','釉色','纹样','拓版','拓法','墨色']){await page.locator('.coll-category-tabs').getByRole('button',{name:group,exact:true}).tap();await fit(page,label+'-shop-'+group);}
    await page.locator('.coll-category-tabs').getByRole('button',{name:'器形',exact:true}).tap();await page.locator('[data-option-id="shape:jar"]').tap();const coins=(await saved(page)).coins;await page.locator('[data-coll-purchase]').tap();assert((await saved(page)).unlockedOptions.includes('shape:jar'));assert.equal((await saved(page)).coins,coins-30);await close(page);
    await page.getByRole('button',{name:'手帐',exact:true}).tap();for(const tab of ['消息','街坊','工艺札记','作品','大事记']){await page.locator('.coll-book-tabs').getByRole('button',{name:tab,exact:true}).tap();await fit(page,label+'-journal-'+tab);if(tab==='工艺札记'){const next=page.locator('.coll-book-footer').getByRole('button',{name:'后一段',exact:true});while(await next.count()&&await next.isEnabled())await next.tap();await fit(page,label+'-journal-source');await expect(page.locator('.source-note a')).toBeVisible();}}
    await close(page);
    results.push(label+': actual advanced HUD, map→recorded clue→home, all three theme checks, two programs, viewing and practice stages');
    results.push(label+': actual six-slot bag, management/rename, all seven shop categories and30-coin purchase, all five journal tabs and source pagination');
  }finally{await context.close();}
  for(const variant of ['pending-ceramic','pending-print','settlement']){
    const next=await open(size,fixture(variant));try{
      await enter(next.page);await expect(next.page.locator('#landscape-hint')).toBeHidden();await fit(next.page,label+'-'+variant);
      if(variant!=='settlement'){await expect(next.page.getByRole('button',{name:'收藏进背包',exact:true})).toBeVisible();await next.page.getByRole('button',{name:'收藏进背包',exact:true}).tap();await expect(next.page.locator('.coll-bag')).toBeVisible();await expect(next.page.locator('#landscape-hint')).toBeHidden();await close(next.page);}
      else{await expect(next.page.getByRole('button',{name:'回到小园',exact:true})).toBeVisible();await next.page.getByRole('button',{name:'回到小园',exact:true}).tap();}
      if(size[0]<size[1]){await expect(next.page.locator('#landscape-hint')).toBeVisible();await dismissOrientationHint(next.page);}
      results.push(label+': actual main auto-restores '+variant+', orientation hint hides with modal and resumes after close in portrait');
    }finally{await next.context.close();}
  }
}
try{
  if(mode==='all'||mode==='entry'||mode==='flow')for(const size of sizes){const label=size.join('x'),session=await open(size);try{await newGame(session.page,label);if((mode==='all'||mode==='flow')&&size[0]===1366)await fullFlow(session.page,label);}catch(error){failures.push({label:label+'-entry-flow',message:error.message});await session.page.screenshot({path:`docs/screenshots/${screenshotPrefix}-${label}-failure.png`});}finally{await session.context.close();}}
  if(mode==='all'||mode==='layouts')for(const size of sizes){try{await layoutFlow(size);}catch(error){failures.push({label:size.join('x')+'-layouts',message:error.message});}}
  if(mode==='all'||mode==='firing')for(const size of mode==='all'?sizes.slice(1):sizes){try{await firingFlow(size);}catch(error){failures.push({label:size.join('x')+'-firing',message:error.message});}}
}finally{
  await browser.close();
  const report={date:'2026-11-28',mode,base,expectedVersion,entryEvidence,scope:'Real main.ts entry and UI handlers, actual Phaser/IndexedDB/reducer; isolated guest contexts; config disabled; zero live authentication or cloud writes. Portrait orientation onboarding is tested, then explicitly dismissed before gameplay checks; explicitly expanded workshop menus may cover a scene door only if the menu offers the same action.',results,layoutChecks,errors,unexpectedNetwork,failures};
  await writeFile(reportPath,JSON.stringify(report,null,2));
  console.log(JSON.stringify({mode,passedGroups:results.length,layoutChecks:layoutChecks.length,errors,unexpectedNetwork,failures:failures.map(f=>({label:f.label,message:f.message,issues:f.layout?.controlIssues,modalScroll:f.layout?.modalScroll}))},null,2));
}
assert.equal(errors.length,0,'no JS errors');assert.equal(unexpectedNetwork.length,0,'no unexpected external requests');assert.equal(failures.length,0,'actual UI checks: '+failures.map(f=>f.label).join(', '));
