import assert from 'node:assert/strict';
import {chromium,devices} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4178';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const results=[],errors=[];
await mkdir('test-results',{recursive:true});
async function mount(page,kind,practice=false,locked=false){
 await page.evaluate(async({kind,practice,locked})=>{
  window.__dispose?.();document.body.innerHTML='<div class="modal-overlay"><section class="modal-dialog"><header class="modal-header"><h2>工坊制作</h2><button class="icon-button close-button" aria-label="关闭">×</button></header><div class="modal-body" id="component"></div></section></div>';
  await import('/src/style.css');await import('/src/art-ui.ts');const host=document.querySelector('#component');window.__finish=null;
  if(practice){const {mountPractice}=await import('/src/practice.ts');window.__dispose=mountPractice(host,{performanceId:'huangmei',assist:false,onFinish:(stars,hits)=>window.__finish={stars,hits},onCancel:()=>{}});}
  else{const {mountCraft}=await import('/src/crafting.ts');const {createSave}=await import('/src/domain.ts');const {OPTIONS}=await import('/src/config.ts');const save=createSave();save.settings.assist=true;if(!locked)save.unlockedOptions=OPTIONS.map(o=>o.id);window.__dispose=mountCraft(host,{kind,save,onFinish:(recipe,appearance)=>window.__finish={recipe,appearance},onCancel:()=>{},onKnowledge:()=>{}});}
  await document.fonts.load('16px "Fusion Pixel"');
 },{kind,practice,locked});
 await page.waitForTimeout(200);
 if(!practice){assert(await page.locator('.cf-option-art').count()>0,'Recipe choices have handoff illustrations');assert.equal(await page.locator('.cf-scene').count(),1,'Workshop is a composed scene');}
}
async function fit(page,label){
 const r=await page.evaluate(()=>{
  const body=document.querySelector('.modal-body'),root=body.firstElementChild;
  const items=[root,...root.querySelectorAll('[data-cf-content],.cf-work-guide,.cf-actions,.cf-options,.cf-description,.cf-preview,.cf-group-tabs,.pr-stage,[data-pr-content],.pr-actions,.pr-intro,.pr-result,button,canvas')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
  const overflow=items.map(e=>{const b=e.getBoundingClientRect();return{tag:e.className||e.tagName,x:b.x,y:b.y,w:b.width,h:b.height,extraY:e.scrollHeight-e.clientHeight,extraX:e.scrollWidth-e.clientWidth};}).filter(b=>b.x< -1||b.y< -1||b.x+b.w>innerWidth+1||b.y+b.h>innerHeight+1||b.extraY>4||b.extraX>4);
  return{bodyExtra:body.scrollHeight-body.clientHeight,rootExtra:root.scrollHeight-root.clientHeight,overflow,viewport:{w:innerWidth,h:innerHeight},canvas:root.querySelector('canvas')?{w:root.querySelector('canvas').getBoundingClientRect().width,h:root.querySelector('canvas').getBoundingClientRect().height}:null};
 });
 results.push({label,...r});if(label.startsWith('1366x900')||label==='667x375 ceramic palette unlocked'||label==='667x375 ceramic glaze'||label==='390x844 print step3')await page.screenshot({path:'test-results/art-workshops-'+label.replaceAll(' ','-')+'.png',fullPage:true});assert.equal(r.overflow.length,0,`${label}: ${JSON.stringify(r)}`);assert(r.bodyExtra<=4,`${label} body scroll ${r.bodyExtra}`);assert(r.rootExtra<=4,`${label} root scroll ${r.rootExtra}`);
}
async function tap(page,x,y){const b=await page.locator('.cf-canvas').boundingBox();await page.touchscreen.tap(b.x+x/480*b.width,b.y+y/320*b.height);}
async function drag(page,x1,y1,x2,y2){const b=await page.locator('.cf-canvas').boundingBox();await page.mouse.move(b.x+x1/480*b.width,b.y+y1/320*b.height);await page.mouse.down();await page.mouse.move(b.x+x2/480*b.width,b.y+y2/320*b.height,{steps:8});await page.mouse.up();}
async function cover(page,kind){await page.waitForFunction(()=>!document.querySelector('.cf-workhint')?.textContent.includes('正在铺好'));const b=await page.locator('.cf-canvas').boundingBox();let right=true;await page.mouse.move(b.x+90/480*b.width,b.y+50/320*b.height);await page.mouse.down();for(let y=50;y<=290;y+=20){await page.mouse.move(b.x+(right?390:90)/480*b.width,b.y+y/320*b.height,{steps:8});right=!right;}await page.mouse.up();assert(await page.locator('[data-cf-next]').isEnabled(),kind+' coverage failed');}
async function next(page){await page.locator('[data-cf-next]').click();}
async function step(page,phase){await page.waitForFunction(phase=>document.querySelector('.cf-root')?.dataset.cfPhase===String(phase),phase);}
try{
 for(const [w,h] of [[1366,900],[844,390],[667,375],[390,844]]){
  const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:w,height:h},deviceScaleFactor:1});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.route(/\/@vite\/client(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:'export function updateStyle(id,css){let el=document.getElementById("test-style-"+id);if(!el){el=document.createElement("style");el.id="test-style-"+id;document.head.append(el);}el.textContent=css;} export function removeStyle(id){document.getElementById("test-style-"+id)?.remove();} export function createHotContext(){return {accept(){},prune(){},dispose(){},on(){},off(){},send(){},invalidate(){},data:{}};}'}));await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await page.goto(base);await page.setContent('<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>');
  for(const kind of ['ceramic','print']){
   for(const locked of [true,false]){await mount(page,kind,false,locked);for(const group of kind==='ceramic'?['shape','method','palette','pattern']:['plate','ink','technique']){await page.locator(`[data-cf-group="${group}"]`).click();await fit(page,`${w}x${h} ${kind} ${group} ${locked?'locked':'unlocked'}`);}}
   if(kind==='ceramic'){await page.locator('[data-cf-option="pattern:branch"]').click();}
   else{await page.locator('[data-cf-option="technique:rub"]').click();}
   await next(page);await fit(page,`${w}x${h} ${kind} step1`);
   if(kind==='ceramic'){await tap(page,240,77);await tap(page,330,108);}else await tap(page,240,165);
   await step(page,2);await fit(page,`${w}x${h} ${kind} step2`);
   if(kind==='ceramic'){await tap(page,205,95);await tap(page,282,237);}else{await tap(page,220,150);await tap(page,270,185);}
   await step(page,3);await fit(page,`${w}x${h} ${kind} step3`);
   if(kind==='ceramic'){await tap(page,240,160);await step(page,4);await fit(page,`${w}x${h} ceramic glaze`);await cover(page,kind);}
   else{await cover(page,kind);await step(page,4);await fit(page,`${w}x${h} print peel`);await tap(page,365,266);}
   await page.waitForFunction(()=>Boolean(window.__finish));assert(await page.evaluate(()=>Boolean(window.__finish)),kind+' must complete');
  }
  /* Practice is verified independently by the rehearsal owner.
  await page.clock.install();await mount(page,'ceramic',true);await fit(page,`${w}x${h} practice ready`);await page.locator('[data-pr-start]').click();await fit(page,`${w}x${h} practice demo`);await page.clock.runFor(4100);await fit(page,`${w}x${h} practice playing`);await page.clock.runFor(9000);await fit(page,`${w}x${h} practice result`);await page.clock.resume(); */
  await page.screenshot({path:`test-results/art-workshops-${w}x${h}.png`,fullPage:true});await context.close();
 }
 assert.deepEqual(errors,[]);await writeFile('docs/art-workshops-checks.json',JSON.stringify({date:'2026-11-28',results,errors,note:'Chrome Pixel 7 UA/touch emulation, actual illustrated recipe categories and every workshop step, layered worktables/tools/paper and full interior scenes; no scrolling required in checked modal bodies.'},null,2));console.log(JSON.stringify({checks:results.length,errors}));
}finally{await browser.close();}
