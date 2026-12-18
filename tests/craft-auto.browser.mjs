import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const origin=process.env.SHIQU_TEST_URL??'http://127.0.0.1:4180';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const errors=[],requests=[],checks=[];
await mkdir('test-results/craft-auto',{recursive:true});
const context=await browser.newContext({viewport:{width:1200,height:850},hasTouch:true}),page=await context.newPage();
let touchInput=false;
page.on('pageerror',e=>errors.push(e.message));
page.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('data:'))requests.push(r.url());});
await page.route(/\/@vite\/client(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export function updateStyle(id,css){let s=document.getElementById(id);if(!s){s=document.createElement("style");s.id=id;document.head.append(s)}s.textContent=css}export function removeStyle(){}export function createHotContext(){return {accept(){},prune(){},dispose(){},on(){},off(){},send(){},data:{}}}'}));
await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
await page.goto(origin);
await page.setContent('<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;font:16px sans-serif"><div id="component"></div></body></html>');
await page.clock.install({time:new Date('2026-11-28T04:00:00Z')});
await page.clock.pauseAt(new Date('2026-11-28T04:00:00.500Z'));
const root=()=>page.locator('.cf-root');
const phase=()=>root().getAttribute('data-cf-phase');
async function run(ms){await page.clock.runFor(ms);}
async function pos(x,y){const r=await page.locator('canvas').boundingBox();assert(r);return{x:r.x+x*r.width/480,y:r.y+y*r.height/320};}
async function tap(x,y){const p=await pos(x,y);if(touchInput)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);}
async function drag(x,y,u,v){const a=await pos(x,y),b=await pos(u,v);await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:8});await page.mouse.up();}
async function hold(x,y,ms){const a=await pos(x,y);await page.mouse.move(a.x,a.y);await page.mouse.down();await run(ms);await page.mouse.up();}
async function mount({kind='ceramic',method='wheel',pattern='plain',technique='dab',assist=false,fail=false,defer=false}={}){
  await page.evaluate(async({kind,assist,fail,defer})=>{
    window.__dispose?.();window.__calls=0;window.__result=null;window.__cancelled=false;window.__knowledge=0;window.__finishPending=null;window.__confirms=0;window.confirm=()=>{window.__confirms++;return false;};
    const {mountCraft}=await import('/src/crafting.ts'),{createSave}=await import('/src/domain.ts'),{OPTIONS}=await import('/src/config.ts');
    const save=createSave();save.settings.assist=assist;save.unlockedOptions=OPTIONS.map(o=>o.id);
    window.__dispose=mountCraft(document.getElementById('component'),{kind,save,onFinish:async(recipe,appearance)=>{window.__calls++;if(fail&&window.__calls===1)throw new Error('测试提交失败');if(defer)await new Promise((resolve,reject)=>window.__finishPending={resolve,reject});window.__result={recipe,appearance};},onCancel:()=>window.__cancelled=true,onKnowledge:()=>window.__knowledge++});
  },{kind,assist,fail,defer});
  if(kind==='ceramic'){
    await page.locator('[data-cf-group="method"]').click();await page.locator(`[data-cf-option="method:${method}"]`).click();
    assert.equal(await page.locator('[data-cf-group=pattern],[data-cf-group=palette]').count(),0);
  }else{await page.locator('[data-cf-group="technique"]').click();await page.locator(`[data-cf-option="technique:${technique}"]`).click();}
  await run(3000);assert.equal(await phase(),'0','selection must wait for explicit Start');
  const bg=await root().evaluate(e=>getComputedStyle(e).backgroundImage);
  assert(bg.includes(`${origin}/assets/`),`room URL must be absolute, got ${bg}`);
  await page.locator('[data-cf-next]').click();assert.equal(await phase(),'1');
}
async function inputRequired(expected){await run(2300);assert.equal(await phase(),String(expected));assert.equal(await root().getAttribute('data-cf-state'),'input');assert(await page.locator('[data-cf-next]').isHidden());}
async function advance(expected,ms=800){assert(await page.locator('[data-cf-next]').isHidden());await run(ms);assert.equal(await phase(),String(expected));}
async function cover(kind,technique='rub',assist=false,deep=false){
  await page.waitForFunction(()=>!document.querySelector('.cf-workhint')?.textContent.includes('正在铺好'));
  assert.equal(await page.locator('.cf-error').textContent(),'');
  const paintPhase=kind==='ceramic'?'4':'3';
  if(!assist&&(kind==='ceramic'||technique==='rub')){
    const a=await pos(85,48);await page.mouse.move(a.x,a.y);await page.mouse.down();let right=true;
    for(let y=48;y<=290;y+=18){const b=await pos(right?395:85,y);await page.mouse.move(b.x,b.y,{steps:15});right=!right;}
    await page.mouse.up();
  }else{
    // Stamp techniques must receive distinct presses; painting a drag cannot skip them.
    for(let y=48;y<=290;y+=24){for(let x=90;x<=390;x+=24){if(await root().getAttribute('data-cf-state')==='success')break;if(deep)await hold(x,y,350);else await tap(x,y);}if(await root().getAttribute('data-cf-state')==='success')break;}
  }
  assert.equal(await phase(),paintPhase);assert.equal(await root().getAttribute('data-cf-state'),'success');
  const pct=Number((await page.locator('.cf-meter-label').textContent()).split('%')[0]);assert(pct>=(kind==='ceramic'?90:85));
  if(assist)assert.match(await page.locator('.cf-workspace-label').textContent(),/轻点辅助/);
}
async function makeCeramic(method,assist){
  const pattern=method==='pinch'?'branch':'plain';await mount({method,pattern,assist});await inputRequired(1);
  if(method==='wheel'){if(assist){await tap(240,77);await tap(330,108);}else{await drag(240,228,240,77);await drag(250,108,330,108);}}
  else if(method==='slab')await hold(240,165,2100);
  else if(method==='pinch')for(const p of [[168,151],[205,106],[270,107],[310,155],[239,236]])await tap(...p);
  else {await hold(240,165,2100);assert.equal(await root().getAttribute('data-cf-state'),'input','pressing mold must still require both edge strokes');await drag(141,177,185,177);await drag(338,177,294,177);}
  assert.equal(await root().getAttribute('data-cf-state'),'success');await run(250);assert.equal(await phase(),'1','success feedback must remain visible');await advance(2,550);await inputRequired(2);
  await tap(205,95);
  if(method==='wheel'&&!assist){const before=await page.locator('canvas').evaluate(c=>c.toDataURL());await run(90);const after=await page.locator('canvas').evaluate(c=>c.toDataURL());assert.notEqual(after,before,'trim knife/local clay must move between visible frames');await page.screenshot({path:'test-results/craft-auto/trim-motion.png'});}
  await tap(282,237);await advance(3);await page.locator('[data-cf-option="pattern:'+pattern+'"]').click();await page.locator('[data-cf-next]').click();if(pattern==='plain')await advance(4);else{await inputRequired(3);if(assist)await tap(240,160);else await drag(65,150,240,160);await advance(4,1250);}
  await page.locator('[data-cf-option="palette:rice"]').click();await page.locator('[data-cf-next]').click();await inputRequired(4);await cover('ceramic','rub',assist);await run(800);
  const result=await page.evaluate(()=>window.__result);assert.equal(result.recipe.method,method);assert.equal(result.recipe.pattern,pattern);await page.locator('[data-cf-next]').evaluate(b=>{b.click();b.click();});await run(3000);assert.equal(await page.evaluate(()=>window.__calls),1);
  checks.push(`ceramic ${method}/${pattern} ${assist?'assist':'manual'} auto progression, real inputs and exactly-once completion`);
}
async function assertSubmissionLocked(){
  const before=await page.evaluate(()=>({calls:window.__calls,knowledge:window.__knowledge,confirms:window.__confirms}));
  for(const selector of ['[data-cf-exit]','[data-cf-knowledge]','[data-cf-retry]'])assert(await page.locator(selector).isDisabled(),`${selector} must be disabled while submitting or handed off`);
  await page.evaluate(()=>{for(const selector of ['[data-cf-exit]','[data-cf-knowledge]','[data-cf-retry]','[data-cf-next]'])for(let i=0;i<2;i++)document.querySelector(selector).dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  await run(2500);
  assert.equal(await phase(),'4');assert.equal(await page.evaluate(()=>window.__cancelled),false);assert.deepEqual(await page.evaluate(()=>({calls:window.__calls,knowledge:window.__knowledge,confirms:window.__confirms})),before,'guards must block even dispatched events that bypass native disabled controls');
}
async function makePrint(technique,assist,{fail=false,deep=false,defer=false,rejectPending=false}={}){
  await mount({kind:'print',technique,assist,fail,defer});await inputRequired(1);
  if(assist)await tap(240,165);else await drag(65,150,240,165);await advance(2);await inputRequired(2);
  await tap(220,150);await tap(270,185);await advance(3);await inputRequired(3);
  if(technique==='cicada'){await hold(240,165,350);assert.equal(await page.evaluate(()=>window.__result),null);}
  await cover('print',technique,assist,deep);await advance(4);await inputRequired(4);
  const before=await page.locator('canvas').evaluate(c=>c.toDataURL());
  if(assist)await tap(365,266);else await drag(365,266,230,130);
  assert.equal(await root().getAttribute('data-cf-state'),'peeling');assert.equal(await page.evaluate(()=>window.__calls),0);
  await run(250);const first=Number(await root().getAttribute('data-cf-peel'));const partial=await page.locator('canvas').evaluate(c=>c.toDataURL());assert(first>0&&first<1);assert.notEqual(partial,before);
  if(technique==='dab'&&!assist)await page.screenshot({path:'test-results/craft-auto/peel-diagonal.png'});
  await run(250);assert(Number(await root().getAttribute('data-cf-peel'))>first);assert.equal(await page.evaluate(()=>window.__calls),0,'peeling must finish before handing result to naming dialog');
  await run(1700);
  if(defer){
    assert.equal(await root().getAttribute('data-cf-state'),'submitting');assert.equal(await page.evaluate(()=>window.__result),null);await assertSubmissionLocked();
    if(rejectPending){
      await page.evaluate(()=>window.__finishPending.reject(new Error('测试延迟提交失败')));
      await page.waitForFunction(()=>!document.querySelector('[data-cf-next]').hidden);
      assert.match(await page.locator('.cf-error').textContent(),/测试延迟提交失败/);
      for(const selector of ['[data-cf-exit]','[data-cf-knowledge]','[data-cf-retry]'])assert(await page.locator(selector).isEnabled(),`${selector} must recover after rejected submission`);
      await page.locator('[data-cf-knowledge]').click();assert.equal(await page.evaluate(()=>window.__knowledge),1);
      await page.locator('[data-cf-exit]').click();assert.equal(await page.evaluate(()=>window.__confirms),1);assert.equal(await page.evaluate(()=>window.__cancelled),false);
      await run(3000);assert.equal(await page.evaluate(()=>window.__calls),1,'rejected deferred submission waits for explicit retry');
      await page.locator('[data-cf-next]').click();await assertSubmissionLocked();
    }
    await page.evaluate(()=>window.__finishPending.resolve());await page.waitForFunction(()=>Boolean(window.__result));await assertSubmissionLocked();assert.equal(await root().getAttribute('data-cf-state'),'finished');
  }
  if(fail){assert(await page.locator('[data-cf-next]').isVisible());assert.match(await page.locator('.cf-error').textContent(),/测试提交失败/);await run(2500);assert.equal(await page.evaluate(()=>window.__calls),1,'failure may not auto retry');await page.locator('[data-cf-next]').click();}
  const result=await page.evaluate(()=>window.__result);assert.equal(result.recipe.technique,technique);assert.equal(result.appearance.inkDepth,technique==='cicada'?(deep?.74:.32):.45);await page.locator('[data-cf-next]').evaluate(b=>{b.click();b.click();});await run(3000);assert.equal(await page.evaluate(()=>window.__calls),fail||rejectPending?2:1);
  checks.push(`print ${technique}${deep?' deep long-press ink':''} ${assist?'assist':'manual'} diagonal reveal, auto progression and ${defer?`deferred submission guards/${rejectPending?'failure recovery and explicit retry':'successful handoff'}`:fail?'explicit failure retry':'exactly-once completion'}`);
}
try{
  const grid=await page.evaluate(async()=>{const {CoverageGrid}=await import('/src/crafting.ts');const mask=document.createElement('canvas');mask.width=480;mask.height=320;mask.getContext('2d').fillRect(100,100,50,50);const g=new CoverageGrid(mask);g.brush(20,20,10);const outside=g.coveredCount;g.brush(125,125,100);g.brush(125,125,100);return {valid:g.validCount,covered:g.coveredCount,outside,reached:g.reached(.9)};});assert.deepEqual(grid,{valid:100,covered:100,outside:0,reached:true});
  for(const assist of [false,true]){
    touchInput=assist;
    await page.setViewportSize(assist?{width:844,height:390}:{width:1200,height:850});
    for(const method of ['wheel','slab','pinch','mold']){await makeCeramic(method,assist);console.log(`PASS ${checks.at(-1)}`);}
    for(const technique of ['dab','rub','cicada']){await makePrint(technique,assist);console.log(`PASS ${checks.at(-1)}`);}
  }
  touchInput=false;await makePrint('dab',false,{fail:true});await makePrint('cicada',false,{deep:true});
  await makePrint('dab',false,{defer:true});await makePrint('dab',false,{defer:true,rejectPending:true});
  await mount({method:'slab'});const at=await pos(240,165);await page.mouse.move(at.x,at.y);await page.mouse.down();await run(900);await page.locator('canvas').dispatchEvent('pointercancel',{pointerId:1});await page.mouse.up();await inputRequired(1);
  // Simulate a hidden tab deterministically without another tab stealing test focus.
  await page.mouse.move(at.x,at.y);await page.mouse.down();await run(500);await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await run(5000);await page.mouse.up();await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));});await inputRequired(1);
  await hold(240,165,2100);assert.equal(await root().getAttribute('data-cf-state'),'success');await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await run(5000);assert.equal(await phase(),'1','feedback auto progression pauses when hidden');await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));});await advance(2);
  await tap(205,95);await tap(282,237);await page.evaluate(()=>window.__dispose());await run(5000);assert.equal(await root().count(),0);assert.equal(await page.evaluate(()=>window.__calls),0,'disposing pending auto advance must not complete a work');
  checks.push('mask outside exclusion/idempotence, cancellation, hidden-tab pause and dispose during pending auto advance');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[],'isolated crafting tests must not call cloud endpoints');
  await writeFile('docs/craft-auto-checks.json',JSON.stringify({date:'2026-11-28',scope:'Isolated local component; no player accounts, cloud writes or publication',checks,errors,externalRequests:requests},null,2));
  console.log(`PASS ${checks.length} crafting workflow/lifecycle groups; no browser errors/cloud requests`);
}finally{await context.close();await browser.close();}
