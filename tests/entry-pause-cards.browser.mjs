import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import ts from 'typescript';
import {chromium,devices} from '@playwright/test';

// Run the existing application render functions, preserving their form/click handlers.
const source=await readFile('src/main.ts','utf8'),ast=ts.createSourceFile('main.ts',source,ts.ScriptTarget.Latest,true);
const functions=new Set(['node','button','textInput','img','showHandover','showPause']),constants=new Set(['E','icons','icon','t']);
const extracted=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&functions.has(s.name?.text)||ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>constants.has(d.name.getText(ast)))).map(s=>s.getText(ast)).join('\n');
const fixture=ts.transpileModule(`
import '/src/style.css';import {decorateCompactModal} from '/src/compact-cards.ts';
import {createSave} from '/src/domain.ts';import {A} from '/src/assets.ts';import content from '/src/content.json';
const TEXT=new Map(content.map(c=>[c.id,c.text]));let store={state:createSave()},cleanup;const pauseReasons=new Set(),runtimeElapsed=5000,ACTIVITY_DURATION_MS=20000;
const tone=()=>{},act=async command=>{window.commands.push(command);return false;};
const closeModal=()=>window.calls.push('close'),showSettings=()=>window.calls.push('settings'),finishRun=kind=>window.calls.push({finishRun:kind}),enterGarden=()=>{};
function modal(title,render,options={}){cleanup?.();document.body.innerHTML='<div class="modal-overlay"><section class="modal-dialog" role="dialog"><header class="modal-header"><h2></h2></header><div class="modal-body"></div></section></div>';const dialog=document.querySelector('.modal-dialog'),header=document.querySelector('.modal-header');dialog.setAttribute('aria-label',title);header.querySelector('h2').textContent=title;if(options.close!==false){const close=button('×',closeModal,'icon-button close-button');close.setAttribute('aria-label','关闭');header.append(close);}const body=document.querySelector('.modal-body');render(body);cleanup=decorateCompactModal(dialog,body);}
${extracted}
window.mountCard=kind=>{window.commands=[];window.calls=[];pauseReasons.clear();store.state=createSave();if(kind==='pause'){store.state.activeRun={};showPause();}else showHandover();};
window.cleanupCard=()=>cleanup?.();window.hasPauseReason=()=>pauseReasons.has('restored');
`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180',results=[],events=[],errors=[];
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
async function fit(page,label){
 await page.evaluate(async()=>{await Promise.all([...document.images].map(img=>img.decode().catch(()=>{})));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
 const result=await page.evaluate(()=>{const body=document.querySelector('.modal-body'),bounds=body.getBoundingClientRect(),dialog=body.closest('.modal-dialog').getBoundingClientRect();const visible=[...body.querySelectorAll('*')].filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
  const issues=visible.map(el=>{const r=el.getBoundingClientRect();return{tag:el.tagName,class:el.className,x:r.x,y:r.y,w:r.width,h:r.height,extraX:el.scrollWidth-el.clientWidth,extraY:el.scrollHeight-el.clientHeight};}).filter(r=>r.x<bounds.x-1||r.y<bounds.y-1||r.x+r.w>bounds.right+1||r.y+r.h>bounds.bottom+1||r.extraX>4||r.extraY>4);
  const smallControls=visible.filter(el=>el.matches('button,input')).map(el=>({text:el.textContent||el.getAttribute('aria-label'),height:el.getBoundingClientRect().height})).filter(el=>el.height<40);
  const outsideViewport=visible.filter(el=>{const r=el.getBoundingClientRect();return r.x< -1||r.y< -1||r.right>innerWidth+1||r.bottom>innerHeight+1;}).map(el=>el.className||el.tagName);
  return{viewport:[innerWidth,innerHeight],dialogBottom:dialog.bottom,bodyBottom:bounds.bottom,bodyExtra:body.scrollHeight-body.clientHeight,issues,outsideViewport,smallControls};});
 results.push({label,...result});assert.equal(result.bodyExtra<=4&&result.issues.length===0&&result.outsideViewport.length===0&&result.dialogBottom<=result.viewport[1]+1&&result.smallControls.length===0,true,`${label}: ${JSON.stringify(result)}`);
 if(label==='667x375 handover filled'||label==='667x375 handover dialogue'||label==='667x375 pause')await page.screenshot({path:`test-results/entry-pause-${label.replaceAll(' ','-')}.png`});
}
async function mount(page,kind){await page.evaluate(kind=>window.mountCard(kind),kind);await page.waitForTimeout(120);}
try{
 for(const[w,h]of[[1366,900],[844,390],[667,375],[390,844]]){
  const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:w,height:h},deviceScaleFactor:1}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
  await page.route('**/__entry_pause_fixture.js',r=>r.fulfill({status:200,contentType:'application/javascript',body:fixture}));
  await page.goto(base,{waitUntil:'domcontentloaded'});await page.addScriptTag({type:'module',url:base+'/__entry_pause_fixture.js'});await page.waitForFunction(()=>!!window.mountCard);await page.evaluate(()=>document.fonts.load('16px "Fusion Pixel"'));await page.addStyleTag({content:'.modal-overlay{animation:none!important}'});
  await mount(page,'handover');await fit(page,`${w}x${h} handover initial`);
  for(const name of ['女生','男生']){await page.locator('.role-card').filter({hasText:name}).click();assert.match(await page.locator('.role-card.selected').innerText(),new RegExp(name));}
  await fit(page,`${w}x${h} handover boy`);await page.getByRole('textbox',{name:'昵称'}).fill('新主理人');await fit(page,`${w}x${h} handover filled`);
  // Removing the decorator restores the same field/card nodes and their handlers.
  await page.evaluate(()=>window.cleanupCard());assert.equal(await page.locator('.role-card').count(),2);assert.equal(await page.getByRole('textbox',{name:'昵称'}).inputValue(),'新主理人');
  await page.getByRole('button',{name:'与周伯见面'}).click();await fit(page,`${w}x${h} handover dialogue`);
  await page.getByRole('button',{name:'接下小园',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.commands.at(-1)),{type:'handover',nickname:'新主理人',appearance:'boy'});events.push(`${w}x${h} appearance/nickname/cleanup preserve the original handover event`);
  await mount(page,'pause');await fit(page,`${w}x${h} pause`);assert.equal(await page.evaluate(()=>window.hasPauseReason()),true);
  await page.getByRole('button',{name:'继续本场活动'}).click();assert.equal(await page.evaluate(()=>window.hasPauseReason()),false);assert.equal(await page.evaluate(()=>window.calls.at(-1)),'close');
  await mount(page,'pause');await page.getByRole('button',{name:'设置与存档',exact:true}).click();assert.equal(await page.evaluate(()=>window.calls.at(-1)),'settings');
  await mount(page,'pause');await page.getByRole('button',{name:'提前结束本场'}).click();assert.deepEqual(await page.evaluate(()=>window.calls.at(-1)),{finishRun:'aborted'});events.push(`${w}x${h} resume/settings/early-end buttons preserve the original events`);
  await context.close();
 }
 assert.deepEqual(errors,[]);await writeFile('docs/entry-pause-cards-checks.json',JSON.stringify({date:new Date().toISOString(),results,events,errors,note:'Actual main.ts handover/pause functions and original handlers; four viewports, every visible descendant within the card and controls >=40px; no clipping or modal scrolling.'},null,2));console.log(JSON.stringify({checks:results.length,eventGroups:events.length,errors}));
}finally{await browser.close();}
