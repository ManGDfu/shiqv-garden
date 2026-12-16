import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import { chromium } from '@playwright/test';

// Run against a local Vite server: SHIQU_TEST_URL=http://127.0.0.1:5173 node tests/crafting.browser.mjs
const origin=process.env.SHIQU_TEST_URL??'http://localhost:5181';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const errors=[];
async function testPage(mobile=false){
  const context=await browser.newContext(mobile?{viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true}:{viewport:{width:1100,height:850}});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route(/\/@vite\/client(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:'export function updateStyle(id,css){let el=document.getElementById("test-style-"+id);if(!el){el=document.createElement("style");el.id="test-style-"+id;document.head.append(el);}el.textContent=css;} export function removeStyle(id){document.getElementById("test-style-"+id)?.remove();} export function createHotContext(){return {accept(){},prune(){},dispose(){},on(){},off(){},send(){},invalidate(){},data:{}};}'}));
  // Isolate these components from the root game's async startup without adding a shipping test route.
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
  await page.goto(origin);await page.setContent('<!doctype html><html lang="zh"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:16px;background:#f7f2e7;font:16px sans-serif"><div id="component" style="max-width:880px;margin:auto"></div></body></html>');
  return {page,context};
}
async function mountCraft(page,{kind='ceramic',method='wheel',pattern='plain',technique='dab',assist=false}={}){
  await page.evaluate(async({kind,assist})=>{
    window.__dispose?.();window.__result=null;
    const {mountCraft}=await import('/src/crafting.ts');const {createSave}=await import('/src/domain.ts');const {OPTIONS}=await import('/src/config.ts');
    const save=createSave();save.settings.assist=assist;save.unlockedOptions=OPTIONS.map(o=>o.id);save.restoredBuildings=['CERAMIC','PRINT','STAGE'];
    window.__dispose=mountCraft(document.getElementById('component'),{kind,save,onFinish:(recipe,appearance)=>{window.__result={recipe,appearance};},onCancel:()=>{window.__cancelled=true;}});
  },{kind,assist});
  if(kind==='ceramic'){
    await page.locator('[data-cf-group="method"]').click();
    await page.locator(`[data-cf-option="method:${method}"]`).click();
    await page.locator('[data-cf-group="pattern"]').click();
    await page.locator(`[data-cf-option="pattern:${pattern}"]`).click();
  }else {await page.locator('[data-cf-group="technique"]').click();await page.locator(`[data-cf-option="technique:${technique}"]`).click();}
  await next(page);
}
async function pos(page,x,y){const box=await page.locator('.cf-canvas').boundingBox();assert(box);return{x:box.x+x/480*box.width,y:box.y+y/320*box.height};}
async function tap(page,x,y,mobile=false){const point=await pos(page,x,y);if(mobile)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);}
async function drag(page,x1,y1,x2,y2){const from=await pos(page,x1,y1),to=await pos(page,x2,y2);await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:8});await page.mouse.up();}
async function hold(page,x,y,ms=2150){const point=await pos(page,x,y);await page.mouse.move(point.x,point.y);await page.mouse.down();await page.waitForTimeout(ms);await page.mouse.up();}
async function next(page){await page.locator('[data-cf-next]').click();}
async function step(page,phase){await page.waitForFunction(phase=>document.querySelector('.cf-root')?.dataset.cfPhase===String(phase),phase);}
async function glaze(page,mobile=false){
  await page.waitForFunction(()=>!document.querySelector('.cf-workhint')?.textContent?.includes('正在铺好')&&document.querySelector('.cf-error')?.textContent==='');
  if(mobile){for(let y=55;y<=280;y+=30){for(let x=110;x<=375;x+=30){if(await page.locator('.cf-root').getAttribute('data-cf-state')==='success')break;await tap(page,x,y,true);}if(await page.locator('.cf-root').getAttribute('data-cf-state')==='success')break;}}
  else {const first=await pos(page,105,55);await page.mouse.move(first.x,first.y);await page.mouse.down();let right=true;for(let y=55;y<=280;y+=22){const point=await pos(page,right?380:100,y);await page.mouse.move(point.x,point.y,{steps:10});right=!right;}await page.mouse.up();}
  assert.equal(await page.locator('[data-cf-next]').isEnabled(),true,`Coverage incomplete: ${await page.locator('.cf-meter-label').textContent()}`);
  const percent=Number((await page.locator('.cf-meter-label').textContent()).split('%')[0]);assert(percent>=90);
}
async function finishCeramic(page,{method='wheel',pattern='plain',assist=false,mobile=false}={}){
  await mountCraft(page,{method,pattern,assist});
  if(method==='wheel'){
    if(assist){await tap(page,240,77,mobile);await tap(page,330,108,mobile);}else {await drag(page,240,228,240,77);await drag(page,250,108,330,108);}
  }else if(method==='slab')await hold(page,240,165);
  else if(method==='pinch')for(const [x,y] of [[168,151],[205,106],[270,107],[310,155],[239,236]])await tap(page,x,y,mobile);
  else {await hold(page,240,165);await drag(page,141,177,185,177);await drag(page,338,177,294,177);}
  assert.equal(await page.locator('.cf-root').getAttribute('data-cf-state'),'success',`${method} did not finish`);await step(page,2);
  await tap(page,205,95,mobile);await tap(page,282,237,mobile);await step(page,3);
  if(pattern!=='plain'){if(assist)await tap(page,240,160,mobile);else await drag(page,65,150,240,160);}
  await step(page,4);await glaze(page,mobile);if(method==='wheel'){await mkdir('test-results',{recursive:true});await page.screenshot({path:`test-results/crafting-${mobile?'mobile':'desktop'}.png`,fullPage:true});}await page.waitForFunction(()=>Boolean(window.__result));
  const result=await page.evaluate(()=>window.__result);assert.equal(result.recipe.method,method);assert.equal(result.recipe.pattern,pattern);
  console.log(`PASS ceramic ${method}/${pattern}${mobile?' mobile':''}`);
}
async function finishPrint(page,{technique='dab',assist=false,mobile=false}={}){
  await mountCraft(page,{kind:'print',technique,assist});
  if(assist)await tap(page,240,165,mobile);else await drag(page,65,150,240,165);await step(page,2);
  await tap(page,220,150,mobile);await tap(page,270,185,mobile);await step(page,3);
  await page.waitForFunction(()=>!document.querySelector('.cf-workhint')?.textContent?.includes('正在铺好')&&document.querySelector('.cf-error')?.textContent==='');
  if(technique==='rub'&&!mobile){const start=await pos(page,92,52);await page.mouse.move(start.x,start.y);await page.mouse.down();let right=true;for(let y=52;y<=287;y+=20){const point=await pos(page,right?390:90,y);await page.mouse.move(point.x,point.y,{steps:12});right=!right;}await page.mouse.up();}
  else for(let y=55;y<=285;y+=30){for(let x=95;x<=390;x+=30){if(await page.locator('.cf-root').getAttribute('data-cf-state')==='success')break;await tap(page,x,y,mobile);}if(await page.locator('.cf-root').getAttribute('data-cf-state')==='success')break;}
  assert.equal(await page.locator('[data-cf-next]').isEnabled(),true,`Print coverage incomplete: ${await page.locator('.cf-meter-label').textContent()}`);
  assert(Number((await page.locator('.cf-meter-label').textContent()).split('%')[0])>=85);
  await step(page,4);if(assist)await tap(page,365,266,mobile);else await drag(page,365,266,230,130);await page.waitForFunction(()=>Boolean(window.__result));
  const result=await page.evaluate(()=>window.__result);assert.equal(result.recipe.technique,technique);if(technique==='cicada')assert.equal(result.appearance.inkDepth,.32);
  console.log(`PASS print ${technique}${mobile?' mobile':''}`);
}
async function testCancel(page){
  await mountCraft(page,{method:'pinch'});const p=await pos(page,168,151);await page.mouse.move(p.x,p.y);await page.mouse.down();await page.locator('.cf-canvas').dispatchEvent('pointercancel',{pointerId:1});await page.mouse.up();
  assert.match(await page.locator('.cf-workhint').textContent(),/0\/5/);
  await mountCraft(page,{method:'slab'});const point=await pos(page,240,165);await page.mouse.move(point.x,point.y);await page.mouse.down();await page.waitForTimeout(600);await page.locator('.cf-canvas').dispatchEvent('pointercancel',{pointerId:1});await page.mouse.up();await page.waitForTimeout(1550);assert.equal(await page.locator('[data-cf-next]').isEnabled(),false);
  console.log('PASS pointercancel does not confirm taps or holds');
}
async function testGrid(page){
  const result=await page.evaluate(async()=>{
    const {CoverageGrid}=await import('/src/crafting.ts');const mask=document.createElement('canvas');mask.width=480;mask.height=320;const context=mask.getContext('2d');context.fillRect(100,100,50,50);const grid=new CoverageGrid(mask);const count=grid.validCount;grid.brush(20,20,10);const outside=grid.coveredCount;grid.brush(125,125,100);const covered=grid.coveredCount;grid.brush(125,125,100);return {count,outside,covered,repeated:grid.coveredCount,reached:grid.reached(.9)};
  });assert.equal(result.count,100);assert.equal(result.outside,0);assert.equal(result.covered,100);assert.equal(result.repeated,100);assert.equal(result.reached,true);console.log('PASS shared mask coverage, out-of-mask exclusion and idempotence');
}
async function testPractice(page,hits,{mobile=false,pause=false}={}){
  await page.clock.install({time:new Date('2026-11-25T01:00:00Z')});
  await page.evaluate(async()=>{
    window.__dispose?.();window.__practiceResult=null;const {mountPractice}=await import('/src/practice.ts');
    window.__dispose=mountPractice(document.getElementById('component'),{performanceId:'huangmei',assist:false,onFinish:(stars,hits)=>window.__practiceResult={stars,hits},onCancel:()=>{}});
  });
  assert.equal(await page.locator('.pr-paused').isVisible(),false);
  await page.locator('[data-pr-start]').click();let playingTarget=(await page.evaluate(()=>performance.now()))+4000;await page.clock.runFor(4100);
  if(pause){await page.locator('[data-pr-pause]').click();const beforePause=await page.evaluate(()=>performance.now());await page.clock.runFor(4000);assert.equal(await page.locator('.pr-miss').count(),0);await page.locator('[data-pr-pause]').click();playingTarget+=(await page.evaluate(()=>performance.now()))-beforePause;}
  const inputs=['tap','tap','tap','tap','left','right','up','down'];
  for(let i=0;i<8;i++){const now=await page.evaluate(()=>performance.now());await page.clock.runFor(Math.max(0,playingTarget+(i+1)*1000-now));if(i<hits){if(mobile)await page.locator(`[data-pr-input="${inputs[i]}"]`).tap();else await page.locator(`[data-pr-input="${inputs[i]}"]`).click();}}
  await page.clock.runFor(1000);if(mobile){await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/practice-mobile.png',fullPage:true});}await page.locator('[data-pr-save]').click();
  const result=await page.evaluate(()=>window.__practiceResult);assert.equal(result.hits,hits);assert.equal(result.stars,hits===8?3:hits>=6?2:hits>=4?1:0);console.log(`PASS practice ${hits}/8${mobile?' mobile':''}${pause?' with pause':''}`);
  await page.clock.resume();
}

try{
  if(!process.env.SHIQU_PRACTICE_ONLY){
    const {page,context}=await testPage();await testGrid(page);await testCancel(page);
    for(const method of ['wheel','slab','pinch','mold'])await finishCeramic(page,{method,pattern:method==='pinch'?'branch':'plain'});
    for(const technique of ['dab','rub','cicada'])await finishPrint(page,{technique});
    await context.close();
    const {page:mobile,context:mobileContext}=await testPage(true);await finishCeramic(mobile,{assist:true,mobile:true});await finishPrint(mobile,{assist:true,mobile:true});await mobileContext.close();
  }
  if(!process.env.SHIQU_WORKSHOP_ONLY)for(const hits of [3,4,6,8]){const {page:p,context:c}=await testPage(hits===8);await testPractice(p,hits,{mobile:hits===8,pause:hits===6});await c.close();}
  assert.deepEqual(errors,[]);
  if(process.env.SHIQU_WORKSHOP_ONLY){await writeFile('docs/art-workshop-input-checks.json',JSON.stringify({date:'2026-11-28',scope:'Workshop-only existing real input regression; no cloud requests or player saves',workflows:['ceramic wheel/plain','ceramic slab/plain','ceramic pinch/branch','ceramic mold/plain','print dab','print rub','print cicada','touch ceramic wheel/plain assist','touch print dab assist'],coverageChecks:['shared alpha mask, outside exclusion, idempotence','pointer cancellation does not complete taps or holds'],errors},null,2));console.log('All9workshop workflows and2coverage/input checks passed.');}
  else console.log('All isolated workshop and rehearsal browser checks passed.');
}finally{await browser.close();}
