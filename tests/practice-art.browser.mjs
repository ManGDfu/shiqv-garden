import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';

const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const results=[],errors=[];
await mkdir('test-results',{recursive:true});
async function mount(page,id='huangmei'){
 await page.evaluate(async id=>{
  window.__dispose?.();document.body.innerHTML='<div class="modal-overlay"><section class="modal-dialog"><header class="modal-header"><h2>排练</h2></header><div class="modal-body" id="component"></div></section></div>';
  await import('/src/style.css');const {mountPractice}=await import('/src/practice.ts');window.__finish=null;window.__cancelled=false;
  window.__dispose=mountPractice(document.getElementById('component'),{performanceId:id,assist:false,onFinish:(stars,hits)=>window.__finish={stars,hits},onCancel:()=>window.__cancelled=true});
  await document.fonts.load('16px "Fusion Pixel"');
 },id);
 await page.waitForTimeout(150);
}
async function fit(page,label){
 const result=await page.evaluate(()=>{
  const r=document.querySelector('.pr-root'),stage=document.querySelector('.pr-stage'),body=document.querySelector('.practice-body');
  const bounds=e=>{const b=e.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height}};
  const overflow=[r,...r.querySelectorAll('button,.pr-paper,.pr-controls,.pr-feedback,.pr-intro,.pr-beats,.pr-result,.pr-score')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(e=>({tag:e.className,box:bounds(e),extraX:e.scrollWidth-e.clientWidth,extraY:e.scrollHeight-e.clientHeight})).filter(e=>e.box.x< -1||e.box.y< -1||e.box.x+e.box.w>innerWidth+1||e.box.y+e.box.h>innerHeight+1||e.extraX>3||e.extraY>3);
  return{root:bounds(r),stage:bounds(stage),bodyExtra:body.scrollHeight-body.clientHeight,overflow,buttons:[...r.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(e=>({text:e.textContent,...bounds(e)})),background:getComputedStyle(stage).backgroundImage};
 });
 assert(result.stage.w>300&&result.stage.h>150,`${label} full stage`);
 assert.equal(result.overflow.length,0,`${label} overflow ${JSON.stringify(result)}`);
 assert(result.buttons.every(b=>b.h>=43),`${label} touch button too short`);
 results.push({label,...result});
 await page.screenshot({path:`test-results/practice-art-${label.replaceAll(' ','-')}.png`});
}
try{
 for(const [w,h]of [[1366,768],[844,390],[667,375],[390,844]]){
  const context=await browser.newContext({viewport:{width:w,height:h},hasTouch:true,deviceScaleFactor:1});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
  await page.goto(base);await page.clock.install();await mount(page);await fit(page,`${w}x${h} ready`);
  await page.locator('[data-pr-start]').click();await fit(page,`${w}x${h} demo`);await page.clock.runFor(4100);await fit(page,`${w}x${h} playing`);
  await page.locator('[data-pr-pause]').click();await page.clock.runFor(4000);assert.equal(await page.locator('.pr-miss').count(),0);await fit(page,`${w}x${h} paused`);await page.locator('[data-pr-pause]').click();
  await page.clock.runFor(9000);await fit(page,`${w}x${h} result`);await page.locator('[data-pr-save]').click();assert.deepEqual(await page.evaluate(()=>window.__finish),{stars:0,hits:0});
  await page.locator('[data-pr-retry]').click();await page.locator('[data-pr-exit]').click();assert(await page.evaluate(()=>window.__cancelled));
  await mount(page,'nuo');await fit(page,`${w}x${h} nuo-ready`);await context.close();
 }
 for(const [hits,mode]of [[8,'pointer'],[6,'touch'],[4,'keyboard']]){
  const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));await page.goto(base);await page.clock.install();await mount(page);
  await page.locator('[data-pr-start]').click();const playingTarget=await page.evaluate(()=>performance.now()+4000);await page.clock.runFor(4100);
  const inputs=['tap','tap','tap','tap','left','right','up','down'];
  for(let i=0;i<8;i++){
   const now=await page.evaluate(()=>performance.now());await page.clock.runFor(Math.max(0,playingTarget+(i+1)*1000-now));
   if(i<hits){const target=page.locator(`[data-pr-input="${inputs[i]}"]`);if(mode==='touch')await target.tap();else if(mode==='keyboard'){await target.focus();await page.keyboard.press(inputs[i]==='tap'?'Space':`Arrow${inputs[i][0].toUpperCase()}${inputs[i].slice(1)}`);}else await target.click();}
  }
  await page.clock.runFor(1000);await page.locator('[data-pr-save]').click();const actual=await page.evaluate(()=>window.__finish);assert.deepEqual(actual,{hits,stars:hits===8?3:hits>=6?2:1});results.push({label:`${mode} scoring`,...actual});await context.close();
 }
 assert.deepEqual(errors,[]);await writeFile('docs/practice-art-checks.json',JSON.stringify({date:'2026-11-28',results,errors,note:'Real rehearsal components with synthetic callbacks; no player accounts or cloud writes. Full stage art, musician, touch controls and each rehearsal phase at four viewport sizes.'},null,2));
 console.log(JSON.stringify({checks:results.length,errors}));
}finally{await browser.close();}
