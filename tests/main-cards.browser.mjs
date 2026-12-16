import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import ts from 'typescript';
import {chromium,devices} from '@playwright/test';

// Render the actual main.ts card functions in an isolated modal; no production test hook.
const source=await readFile('src/main.ts','utf8'),ast=ts.createSourceFile('main.ts',source,ts.ScriptTarget.Latest,true);
const functions=new Set(['node','button','textInput','art','optionName','recipeName','visitorName','img','showBuilding','showCraftResult','showShop','showStage','showOpen','showResult','showWatch','messageText']);
const constants=new Set(['E','icons','icon','EVENT_INFO']);
const extracted=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&functions.has(s.name?.text)||ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>constants.has(d.name.getText(ast)))).map(s=>s.getText(ast)).join('\n');
const fixture=ts.transpileModule(`
import '/src/style.css';
import {decorateCompactModal} from '/src/compact-cards.ts';
import {createSave,canStart} from '/src/domain.ts';
import {OPTIONS,VISITORS,THEMES,BUILDINGS} from '/src/config.ts';
import {A,workImage,patternImage,variantImage,shapeMask,getActor} from '/src/assets.ts';
import content from '/src/content.json';
let store={state:createSave()},cleanup;const TEXT=new Map(content.map(row=>[row.id,row.text]));const tone=()=>{};const act=async command=>{window.commands.push(command);return false;};
const closeModal=()=>{},toast=()=>{},showBag=()=>{},showPause=()=>{},setView=()=>{},showExplore=()=>{};
const beginCraft=()=>{},beginPractice=id=>{window.commands.push({practice:id});};
function modal(title,render){cleanup?.();document.body.innerHTML='<div class="modal-overlay"><section class="modal-dialog" role="dialog"><header class="modal-header"><h2></h2><button type="button" class="icon-button close-button" aria-label="关闭">×</button></header><div class="modal-body"></div></section></div>';document.querySelector('h2').textContent=title;const body=document.querySelector('.modal-body');render(body);cleanup=decorateCompactModal(document.querySelector('.modal-dialog'),body);}
${extracted}
window.mountCard=(kind,option)=>{window.commands=[];store.state=createSave();store.state.handoverDone=true;store.state.coins=300;
 const s=store.state;s.cleanedZones=['clean_a','clean_b','clean_c'];
 if(kind==='result'){s.pendingCraft={kind:option||'ceramic',recipe:option==='print'?{plate:'stele',ink:'black',technique:'dab'}:{shape:'yuhuchun',method:'wheel',palette:'blue',pattern:'branch'},variant:null,appearance:{}};showCraftResult();}
 if(kind==='repair')showBuilding('CERAMIC');
 if(kind==='observe'){s.activeRun={};s.restoredBuildings=['CERAMIC'];showBuilding('CERAMIC');}
 if(kind==='shop'){s.restoredBuildings=['CERAMIC','PRINT','STAGE'];showShop(option||'shape');}
 if(kind==='program')showStage();
 if(kind==='theme'){if(option==='fresh'){s.handoverDone=false;s.cleanedZones=[];}else{s.restoredBuildings=['CERAMIC','PRINT','STAGE'];s.displaySlots.sample_ceramic='sample';s.displaySlots.sample_print='print';s.claimedRewardKeys=['first_print'];s.bestStars={huangmei:1,nuo:1};}showOpen();}
 if(kind==='settlement'){s.lastRunResult={kind:'completed',sessionNumber:28,themeId:'TH_CERAMIC',income:{base:20,experience:40,theme:20,first:11,total:91},newVisitorIds:['06','07','08','09'],messageIds:['PH_PRINT_3','PH_STAGE_5','街坊留言：纸上留下了自然的纹样，期待下一次来小园看看。'],themeMet:false};showResult();}
 if(kind==='practice'){modal('排练小记',body=>{body.append(node('div','practice-result','<div class="stars">★★☆</div><h3>有模有样</h3><p>这一次命中 6 / 8 拍</p><p class="soft-note">只保留最高星级，每个节目首次达到1星奖励5园币。</p>'));body.append(button('回到戏台',showStage,'button primary wide'));});}
 if(kind==='watch')showWatch('huangmei');
};window.cleanupCard=()=>cleanup?.();
`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4178',results=[],errors=[];
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
async function fit(page,label){
 const result=await page.evaluate(()=>{const body=document.querySelector('.modal-body'),dialog=body.closest('.modal-dialog'),bounds=body.getBoundingClientRect();
  const visible=[...body.querySelectorAll('*')].filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
  const issues=visible.map(el=>{const b=el.getBoundingClientRect();return{tag:el.tagName,class:el.className,text:el.textContent?.slice(0,55),x:b.x,y:b.y,w:b.width,h:b.height,scrollX:el.scrollWidth-el.clientWidth,scrollY:el.scrollHeight-el.clientHeight};}).filter(b=>b.x<bounds.x-1||b.y<bounds.y-1||b.x+b.w>bounds.right+1||b.y+b.h>bounds.bottom+1||b.scrollX>4||b.scrollY>4);
  const smallControls=visible.filter(el=>el.matches('button,input,select')).map(el=>({label:el.textContent||el.getAttribute('aria-label'),height:el.getBoundingClientRect().height})).filter(el=>el.height<40);
  return{viewport:[innerWidth,innerHeight],scroll:body.scrollHeight-body.clientHeight,dialogBottom:dialog.getBoundingClientRect().bottom,issues,smallControls};});
 results.push({label,...result});if(result.issues.length||result.scroll>4||result.smallControls.length)await page.screenshot({path:'test-results/ordinary-failure.png'});
 if(/^(667x375|390x844) (result|repair|program page1|theme fresh 小园听戏 note1|shop palette page1)$/.test(label))await page.screenshot({path:'test-results/ordinary-'+label.replaceAll(' ','-')+'.png'});
 assert.equal(result.scroll<=4&&result.issues.length===0&&result.smallControls.length===0,true,label+': '+JSON.stringify(result));
}
async function mount(page,kind,option){await page.evaluate(([kind,option])=>window.mountCard(kind,option),[kind,option]);await page.waitForTimeout(120);}
try{
 for(const[w,h]of[[1366,900],[844,390],[667,375],[390,844]]){
  const context=await browser.newContext({...devices['Pixel 7'],viewport:{width:w,height:h},deviceScaleFactor:1}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route(/\/@vite\/client(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export function updateStyle(id,css){let el=document.getElementById("test-style-"+id);if(!el){el=document.createElement("style");el.id="test-style-"+id;document.head.append(el);}el.textContent=css;}export function removeStyle(id){document.getElementById("test-style-"+id)?.remove();}export function createHotContext(){return{accept(){},prune(){},dispose(){},on(){},off(){},send(){},invalidate(){},data:{}};}'}));
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
  await page.route('**/__ordinary_fixture.js',r=>r.fulfill({status:200,contentType:'application/javascript',body:fixture}));
  await page.goto(base);await page.addScriptTag({type:'module',url:base+'/__ordinary_fixture.js'});await page.waitForFunction(()=>!!window.mountCard);await page.evaluate(()=>document.fonts.load('16px "Fusion Pixel"'));await page.addStyleTag({content:'.modal-overlay{animation:none!important}'});
  for(const kind of ['result','repair','observe','practice','watch']){await mount(page,kind);await fit(page,`${w}x${h} ${kind}`);if(kind==='result'){await page.getByRole('textbox',{name:'作品名字'}).fill('雨过小园');await page.getByRole('button',{name:'收藏进背包',exact:true}).click();assert.equal(await page.evaluate(()=>window.commands.at(-1).name),'雨过小园');}}
  await mount(page,'result','print');await fit(page,`${w}x${h} result print`);
  await mount(page,'program');await fit(page,`${w}x${h} program page1`);if(await page.locator('.cc-pager').isVisible()){await page.getByRole('button',{name:'下一页',exact:true}).click();await fit(page,`${w}x${h} program page2`);await page.getByRole('button',{name:'开始排练',exact:true}).click();assert.equal(await page.evaluate(()=>window.commands.at(-1).practice),'nuo');}
  for(const group of ['shape','method','palette','pattern','plate','technique','ink']){await mount(page,'shop',group);let n=1;while(true){await fit(page,`${w}x${h} shop ${group} page${n}`);if(await page.locator('.cc-pager').isHidden()||await page.getByRole('button',{name:'下一页',exact:true}).isDisabled())break;await page.getByRole('button',{name:'下一页',exact:true}).click();n++;}assert.equal(await page.locator('.shop-card').count(),group==='palette'?8:group==='pattern'||group==='plate'?6:group==='shape'?5:group==='method'?4:3);await page.locator('.shop-card:visible .button:enabled').first().click();assert.equal(await page.evaluate(()=>window.commands.at(-1).type),'buyOption');}
  for(const option of ['fresh','ready']){await mount(page,'theme',option);for(const name of ['陶作雅集','拓印小展','小园听戏']){await page.locator('.cc-theme-tabs').getByRole('button',{name,exact:true}).click();let n=1;while(true){await fit(page,`${w}x${h} theme ${option} ${name} note${n}`);if(await page.locator('.cc-pager').isHidden()||await page.getByRole('button',{name:'下一页',exact:true}).isDisabled())break;await page.getByRole('button',{name:'下一页',exact:true}).click();n++;}}if(option==='ready'){await page.getByRole('combobox',{name:'演出节目'}).selectOption('nuo');await fit(page,`${w}x${h} theme stage change performance`);await page.getByRole('button',{name:'挂上招牌，开门迎客'}).click();assert.deepEqual(await page.evaluate(()=>window.commands.at(-1)),{type:'startRun',themeId:'TH_STAGE',performanceId:'nuo'});}}
  await mount(page,'settlement');let n=1;while(true){await fit(page,`${w}x${h} settlement page${n}`);if(await page.getByRole('button',{name:'下一页',exact:true}).isDisabled())break;await page.getByRole('button',{name:'下一页',exact:true}).click();n++;}
  await page.screenshot({path:`test-results/ordinary-cards-${w}x${h}.png`});
  // Cleanup restores the exact existing card nodes and all options, without losing listeners.
  await mount(page,'shop','palette');await page.evaluate(()=>window.cleanupCard());assert.equal(await page.locator('.shop-card:visible').count(),8);assert.equal(await page.locator('.cc-pager').count(),0);assert.equal(await page.locator('.compact-card-body').count(),0);
  await context.close();
 }
 assert.deepEqual(errors,[]);await writeFile('docs/ordinary-cards-checks.json',JSON.stringify({date:'2026-11-26',results,errors,note:'Actual main.ts render functions extracted by the TypeScript AST. Existing image assets, event handlers, all shop categories/pages, all three theme conditions and notes, and settlement messages remain reachable. All checked controls at least 40px, no modal scrolling or clipped text.'},null,2));console.log(JSON.stringify({checks:results.length,errors}));
}finally{await browser.close();}
