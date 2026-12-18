import './style.css';
import './spring.css';
import {furniture,installed,incidents,outing} from './seasons';
import {createFullscreenButton,initDisplayControls,updateDisplayControls} from './display';
import {ACTIVITY_DURATION_MS,ACTIVITY_TIMELINE} from './activity';
import {AccountUI} from './cloud/account';
import {decorateCompactModal} from './compact-cards';
import {Store} from './storage';
import {createSave,uniqueVisitorCount,canStart,nextObjective} from './domain';
import {OPTIONS,VISITORS,THEMES,SLOTS,BUILDINGS} from './config';
import {A,workImage,patternImage,variantImage,shapeMask,getActor} from './assets';
import type {mountGarden} from './garden';
import {mountCraft} from './crafting';
import {mountPractice} from './practice';
import {tone,setVolume,setMusic} from './audio';
import {KNOWLEDGE} from './knowledge';
import content from './content.json';
import type {GameSave,Command,BuildingId,Work,WorkKind,Recipe,PerformanceId,ThemeId} from './types';
import {sceneModal,paperModal,settlementLayout} from './art-ui';
import {version as GAME_VERSION} from '../package.json';
import './collections.css';
import './selected-buttons.css';
import {VISITOR_WELCOMES} from './visitor-welcome';
import {patternOffsetPercent} from './work-appearance';

const app=document.querySelector<HTMLDivElement>('#app')!;
document.documentElement.dataset.gameVersion=GAME_VERSION;
const E=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const TEXT=new Map(content.map(c=>[c.id,c.text]));
const t=(id:string,fallback:string)=>TEXT.get(id)||fallback;
const icons:Record<string,string>={leaf:'M12 20V10M12 14C2 15 2 3 12 7c10-7 12 7 0 7',bag:'M5 8h14l1 13H4zM8 8V5h8v3',book:'M12 6C8 3 3 4 3 4v15s5-1 9 2c4-3 9-2 9-2V4s-5-1-9 2zm0 0v15',map:'M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zm6-2v15m6-12v15',sun:'M12 4V1m0 22v-3M4 12H1m22 0h-3M5 5L3 3m18 18-2-2M5 19l-2 2M21 3l-2 2M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',gear:'M9 3h6l1 3 3 1 2 5-2 2-1 4-4 1-2 2-4-2-3-1-1-4-2-2 2-5 3-1zm6 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0',coin:'M17 4H7L3 8v9l4 4h10l4-4V8zM9 9h6v6H9z',pot:'M6 5h12M8 5l-1 5c-6 7 0 12 5 12s11-5 5-12l-1-5M6 12h12',print:'M5 2h11l4 4v16H5zm3 5h7m-7 4h9m-9 4h9m-9 4h6',stage:'M2 4h20v4H2zm3 4v12m14-12v12M2 21h20M8 8l4 5 4-5',close:'M5 5l14 14M19 5L5 19',check:'M4 12l5 5L20 6',pause:'M8 4v16m8-16v16',play:'M7 3l14 9-14 9z',shop:'M3 9h18l-2-6H5zm2 0v12h14V9m-9 12v-8h5v8',home:'M2 11L12 2l10 9M5 9v13h14V9m-10 13v-8h6v8'};
const icon=(name:string)=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="${icons[name]||icons.leaf}"/></svg>`;
function node<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',html=''):HTMLElementTagNameMap[K]{const n=document.createElement(tag);n.className=cls;n.innerHTML=html;return n;}
function button(label:string,fn:()=>unknown,cls='button'){const b=node('button',cls,label);b.type='button';b.addEventListener('click',()=>{tone();void fn();});return b;}
function textInput(value='',placeholder=''){const i=node('input','text-input');i.value=value;i.placeholder=placeholder;i.autocomplete='off';i.maxLength=40;return i;}
function art(w:Pick<Work,'kind'|'recipe'|'variant'|'appearance'>){const pat=w.kind==='ceramic'?patternImage(w.recipe):null;const variant=w.kind==='ceramic'?variantImage(w.variant):null;const mask=w.kind==='ceramic'?`mask-image:url('${E(shapeMask(w.recipe.shape))}');-webkit-mask-image:url('${E(shapeMask(w.recipe.shape))}');`:'';return `<div class="work-art"><img src="${E(workImage(w.kind,w.recipe))}" alt="${E(recipeName(w.kind,w.recipe))}" draggable="false">${pat?`<div class="work-layer" style="${mask}"><img src="${E(pat)}" style="transform:translateX(${patternOffsetPercent(w.appearance)}%)" alt="" draggable="false"></div>`:''}${variant?`<div class="work-layer" style="${mask}"><img src="${E(variant)}" alt="" draggable="false"></div>`:''}</div>`;}
function optionName(group:string,value:string|undefined){return OPTIONS.find(o=>o.group===group&&o.id===`${group}:${value}`)?.name??value??'';}
function recipeName(kind:WorkKind,r:Recipe){return kind==='ceramic'?`${optionName('palette',r.palette)}${optionName('shape',r.shape)}`:`${optionName('plate',r.plate)}拓片`;}
function visitorName(id:string){return VISITORS.find(v=>v.id===id)?.name??id;}
function img(url:string|undefined,alt='',cls=''){return url?`<img class="${cls}" src="${E(url)}" alt="${E(alt)}" draggable="false">`:'';}
function empty(host:HTMLElement,message:string){host.append(node('p','empty-state',message));}

let store:Store;let garden:ReturnType<typeof mountGarden>|undefined;let inGame=false;let view:'garden'|'street'='garden';let runtimeElapsed=0,lastClockSave=0,renderTick=0,settling=false;const pauseReasons=new Set<string>();
let modalCleanup:(()=>void)|undefined;let modalGuard:(()=>boolean)|undefined;let modalPause=false;let cleaningTimer:ReturnType<typeof setTimeout>|undefined;let cleaningZone='';let toastTimer:ReturnType<typeof setTimeout>|undefined;
let unsubscribeStore:(()=>void)|undefined;
let hudPanel:'objective'|'workshops'|'visitors'|null=null;
let welcomeQueue:string[]=[];let welcomeElapsed=0;let welcomeRunId='';
function clearWelcome(){welcomeQueue=[];welcomeElapsed=0;welcomeRunId='';pauseReasons.delete('welcome');document.querySelector('#visitor-welcome')?.remove();}
function drawWelcome(){
  document.querySelector('#visitor-welcome')?.remove();const id=welcomeQueue[0];if(!id)return;
  const banner=node('aside','visitor-welcome art-paper',`${img(A.portraits[id],visitorName(id))}<div><strong>新街坊要来啦 · ${E(visitorName(id))}</strong><p>${E(VISITOR_WELCOMES[id]||'沿着小路来园里坐坐，看看今天的新作品。')}</p></div>`);
  banner.id='visitor-welcome';banner.setAttribute('role','status');banner.setAttribute('aria-live','polite');document.querySelector('.game-shell')?.append(banner);
}
function beginWelcome(){clearWelcome();const run=store.state.activeRun;if(!run)return;welcomeRunId=run.runId;welcomeQueue=run.provisionalIntroIds.filter(id=>run.visitorPlan.some(v=>v.visitorId===id&&v.arrivalMs>runtimeElapsed));if(!welcomeQueue.length)return;pauseReasons.add('welcome');drawWelcome();}
function tickWelcome(delta:number){
  if(!welcomeQueue.length)return;
  if(!inGame||store.state.activeRun?.runId!==welcomeRunId){clearWelcome();return;}
  if(document.hidden||[...pauseReasons].some(reason=>reason!=='welcome')||document.querySelector('#modal-overlay'))return;
  welcomeElapsed+=delta;if(welcomeElapsed<2200)return;welcomeElapsed=0;welcomeQueue.shift();
  if(welcomeQueue.length)drawWelcome();else clearWelcome();
}
const accounts=new AccountUI({getStore:()=>store,useStore:useAccountStore,modal:(title,render,options)=>{
  if(store?.state.activeRun){pauseReasons.add('restored');void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)});}
  modal(title,body=>{render(body);modalCleanup=()=>accounts.clearRegistration();},options);
},returnToGame:()=>store.state.activeRun?showPause():closeModal(true),notify:message=>toast(message)});
function subscribeStore(){unsubscribeStore?.();unsubscribeStore=store.subscribe(change=>{
  if(change.command?.type==='advanceRun'){updateClockDisplay();return;}
  if(change.command===null){
    const wasInGame=inGame;
    void useAccountStore(store);
    if(wasInGame)toast('存档已更新，回到首页后可继续小园。');
    return;
  }
  renderHUD();
  if(!inGame&&document.querySelector('.title-screen')&&!document.querySelector('#modal-overlay'))renderTitle();
});}
async function useAccountStore(next:Store){
  closeModal(true);clearWelcome();cancelCleaning();inGame=false;garden?.destroy();garden=undefined;
  if(store!==next){unsubscribeStore?.();if(store)await store.close();store=next;subscribeStore();}
  runtimeElapsed=store.state.activeRun?.elapsedMs??0;lastClockSave=runtimeElapsed;pauseReasons.clear();renderTitle();
}
function toast(message:string,success=false){let box=document.querySelector<HTMLElement>('#toast');if(!box){box=node('div','toast');box.id='toast';box.setAttribute('role','status');document.body.append(box);}box.textContent=message;box.classList.toggle('success',success);box.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>box!.classList.remove('visible'),4500);}
async function act(command:Command){try{await store.dispatch(command);return true;}catch(err){toast(err instanceof Error?err.message:'操作未完成，请重试');return false;}}
function closeModal(force=false){if(!force&&modalGuard&&!modalGuard())return;modalCleanup?.();modalCleanup=undefined;modalGuard=undefined;document.querySelector('#modal-overlay')?.remove();updateDisplayControls();if(garden?.scene.input)garden.scene.input.enabled=true;if(modalPause){pauseReasons.delete('modal');modalPause=false;}}
function modal(title:string,render:(body:HTMLElement)=>void,options:{pause?:boolean;close?:boolean;guard?:()=>boolean}={}){
  closeModal(true);clearTimeout(toastTimer);document.querySelector('#toast')?.classList.remove('visible');const overlay=node('div','modal-overlay');overlay.id='modal-overlay';const dialog=node('section','modal-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',title);const header=node('header','modal-header',`<h2>${E(title)}</h2>`);if(options.close!==false){const close=button(icon('close'),()=>closeModal(),'icon-button close-button');close.setAttribute('aria-label','关闭');header.append(close);};const body=node('div','modal-body');dialog.append(header,body);overlay.append(dialog);document.body.append(overlay);updateDisplayControls();modalGuard=options.guard;if(garden?.scene.input)garden.scene.input.enabled=false;
  if(options.pause){pauseReasons.add('modal');modalPause=true;}render(body);
  const componentCleanup=modalCleanup,compactCleanup=decorateCompactModal(dialog,body);
  modalCleanup=()=>{componentCleanup?.();compactCleanup();};
  setTimeout(()=>{if(dialog.isConnected)dialog.querySelector<HTMLElement>('button,input,select')?.focus({preventScroll:true});},20);
  overlay.addEventListener('click',e=>{if(e.target===overlay&&options.close!==false)closeModal();});
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'&&options.close!==false)closeModal();if(e.key==='Tab'){const items=[...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,a[href],[tabindex="0"]')];const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});
}

function renderTitle(){priorCoins=undefined;setMusic(store.state.settings.music);
  closeModal(true);clearWelcome();inGame=false;garden?.destroy();garden=undefined;
  app.innerHTML=`<main class="title-screen art-title" style="--title-image:url('${E(new URL(A.title,document.baseURI).href)}')"><div class="title-shade"></div><div class="title-content"><h1>${img(A.titleLogo,'拾趣小园')}</h1><div class="title-menu" id="title-menu"></div></div></main>`;
  document.querySelector('.title-screen')!.append(createFullscreenButton('icon-button title-fullscreen'));
  const menu=document.querySelector<HTMLElement>('#title-menu')!;
  if(store.state.handoverDone){menu.append(button('继续小园',()=>{if(!accounts.guardPlay())return;accounts.noteGuestChoice();enterGarden();},'button primary title-button'));menu.append(button('重新开始',()=>{if(!accounts.guardPlay())return;if(confirm('重新开始会重置当前进度；登录账号后也会同步到云端。建议先导出备份。确认重新开始？'))void store.reset().then(()=>showHandover());},'button title-button'));}
  else menu.append(button('开始游戏',()=>{if(!accounts.guardPlay())return;accounts.noteGuestChoice();showHandover();},'button primary title-button'));
  menu.querySelectorAll<HTMLButtonElement>('.title-button').forEach(b=>{b.dataset.playAction='';b.disabled=accounts.playPending;});
  menu.append(button('设置与存档',showSettings,'button title-button'));menu.append(button('关于小园',showAbout,'quiet-button'));
  accounts.mountTitle(menu);
  if(store.warning){toast(store.warning);store.warning='';}
}

function showHandover(){
  let appearance:'boy'|'girl'='girl';let page=0;let nickname='';
  function draw(){modal(page===0?'选择主理人':'周伯的嘱托',body=>{
    sceneModal(body,A.handover,page===0?'roles':'handover');
    if(page===0){const paper=node('section','art-role-panel art-paper');paper.append(node('p','intro-copy','选一个喜欢的模样，写下你在小园里的名字。'));const choices=node('div','role-choices');for(const [id,label]of [['boy','男生'],['girl','女生']]as const){const b=button(`${img(A.halfPortraits?.[id]||A.portraits[id],label)}<span>${label}</span>`,()=>{appearance=id;choices.querySelectorAll('button').forEach(n=>{n.classList.toggle('selected',n===b);n.setAttribute('aria-pressed',String(n===b));});},`role-card ${appearance===id?'selected':''}`);b.setAttribute('aria-pressed',String(appearance===id));choices.append(b);}const input=textInput(nickname,'你的名字（1—8个字）');input.setAttribute('aria-label','昵称');const footer=node('div','art-role-footer');footer.append(input,button('与周伯见面',()=>{nickname=input.value.trim();if(!nickname||[...nickname].length>8){toast('写下1—8个字的昵称吧');return;}page=1;draw();},'button primary'));paper.append(choices,footer);body.append(paper);}
    else{body.append(node('div','art-dialogue-portraits',`${img(A.halfPortraits?.zhou||A.portraits.zhou,'周伯')}${img(A.halfPortraits?.[appearance]||A.portraits[appearance],nickname)}`));const paper=node('section','art-dialogue art-paper');paper.append(node('h3','','周伯'),node('p','prose',E(t(`DL_ZHOU_0${page}`,['','来得正好。这座小园，就交给你了。','这串钥匙，交给你。','先把院里清扫干净，再慢慢修好工坊。'][page]))));const footer=node('div','art-dialogue-footer');footer.append(node('span','soft-note',page===3?'接过钥匙与100园币':`${page} / 3`));footer.append(page<3?button('下一句',()=>{page++;draw();},'button primary'):button('接下小园',async()=>{if(await act({type:'handover',nickname,appearance})){tone('success');closeModal(true);enterGarden();}},'button primary'));paper.append(footer);body.append(paper);}
  },{close:page===0});}draw();
}

async function enterGarden(){
  closeModal(true);inGame=true;view='garden';if(window.innerWidth<900)hudPanel=null;const s=store.state;runtimeElapsed=s.activeRun?.elapsedMs??0;lastClockSave=runtimeElapsed;if(s.activeRun)pauseReasons.add('restored');
  app.innerHTML=`<main class="game-shell art-game"><div class="game-layout"><section class="garden-stage" aria-label="小园场景"><div class="garden-viewport" id="garden-viewport"></div><div class="scene-heading"><span class="place-tag" id="place-tag">云溪镇 · 拾趣小园</span><span class="weather">${icon('sun')} 晴 · 宜拾趣</span></div><div class="camera-controls"><button id="camera-center" aria-label="镜头回到中心">${icon('home')}</button><button id="camera-minus" aria-label="缩小镜头">−</button><button id="camera-plus" aria-label="放大镜头">＋</button></div><div class="scene-hint" id="scene-hint"></div><div class="activity-strip" id="activity-strip" hidden></div></section></div><header class="topbar"><button class="brand" id="brand" aria-label="小园首页">${icon('home')}<span>拾趣小园</span></button><div class="topbar-center" id="phase-label"></div><div class="topbar-tools"><span class="coin-counter" id="coin-counter"></span><button class="button hud-toggle" id="hud-objective">日程</button><button class="button hud-toggle" id="hud-workshops">工坊</button><button class="icon-button" id="settings" aria-label="设置与存档">${icon('gear')}</button></div></header><section class="garden-hud-panel art-paper" id="sidebar" aria-label="园中日程"></section><nav class="bottom-nav" aria-label="小园菜单" id="bottom-nav"></nav></main>`;
  document.querySelector('#brand')!.addEventListener('click',()=>{if(store.state.activeRun){pauseReasons.add('title');void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)}).then(()=>renderTitle());}else renderTitle();});
  document.querySelector('#settings')!.addEventListener('click',showSettings);
  document.querySelector('#hud-objective')!.addEventListener('click',()=>{hudPanel=hudPanel==='objective'?null:'objective';renderHUD();});
  document.querySelector('#hud-workshops')!.addEventListener('click',()=>{hudPanel=hudPanel==='workshops'?null:'workshops';renderHUD();});
  document.querySelector('.topbar-tools')!.insertBefore(createFullscreenButton(),document.querySelector('#settings'));
  accounts.mountToolbar(document.querySelector('.topbar-tools')!);
  const gardenModule=await import('./garden');
  if(!inGame)return;
  garden=gardenModule.mountGarden(document.querySelector<HTMLElement>('#garden-viewport')!,{getState:()=>store.state,getElapsed:()=>runtimeElapsed,onAction:action=>{if(!document.querySelector('#modal-overlay')||document.querySelector('.art-follow-dialog'))route(action);},onFrame:clock});
  document.querySelector('#camera-center')!.addEventListener('click',()=>garden?.scene.center());document.querySelector('#camera-plus')!.addEventListener('click',()=>garden?.scene.zoom(.15));document.querySelector('#camera-minus')!.addEventListener('click',()=>garden?.scene.zoom(-.15));
  const nav=document.querySelector('#bottom-nav')!;for(const [key,name,ic]of [['garden','小园','home'],['street','街区','map'],['bag','背包','bag'],['journal','手帐','book'],['open','举办活动','sun']])nav.append(button(`${icon(ic)}<span>${name}</span>`,()=>route(key),`nav-button ${key==='open'?'nav-open':''}`));
  pauseReasons.delete('title');renderHUD();
  if(s.pendingCraft)showCraftResult();else if(s.lastRunResult&&!s.lastRunResult.acknowledged)showResult();else if(s.activeRun){beginWelcome();showPause();}
}

let priorCoins:number|undefined;
function renderHUD(){
  setMusic(store.state.settings.music);setVolume(store.state.settings.effects);if(!inGame)return;
  const s=store.state,n=uniqueVisitorCount(s),phase=!s.restoredBuildings.includes('PRINT')?'陶作初启':!s.restoredBuildings.includes('STAGE')?'纸墨相逢':'小园有戏';
  document.querySelector('#phase-label')!.textContent=phase;document.querySelector('#coin-counter')!.innerHTML=`${icon('coin')}<strong>${s.coins}</strong><span>园币</span>`;
  if(priorCoins!==undefined&&s.coins>priorCoins){const tag=node('b','coin-gain','＋'+(s.coins-priorCoins));document.body.append(tag);setTimeout(()=>tag.remove(),1550);}priorCoins=s.coins;
  const side=document.querySelector<HTMLElement>('#sidebar')!;side.replaceChildren();side.hidden=hudPanel===null||view==='street';
  const heading=node('div','hud-panel-heading',`<strong>${s.activeRun?'本场活动':hudPanel==='workshops'?'园中工坊':'当前日程'}</strong>`);const hide=button(icon('close'),()=>{hudPanel=null;renderHUD();},'icon-button');hide.setAttribute('aria-label','收起日程');heading.append(hide);side.append(heading);
  if(s.activeRun){side.append(node('section','objective-card',`<h2>${E(THEMES.find(x=>x.id===s.activeRun!.snapshot.themeId)?.name??'小园活动')}</h2><div class="activity-clock" id="activity-clock"></div><p>点击园中街坊，查看体验安排。</p>`));side.append(button(`${icon('pause')} 暂停活动`,showPause,'button wide'));const list=node('div','visitor-list');for(const v of s.activeRun.visitorPlan)list.append(button(`${img(A.portraits[v.visitorId],visitorName(v.visitorId))}<span>${E(visitorName(v.visitorId))}</span><span class="visitor-status" data-visitor="${v.visitorId}"></span>`,()=>showVisitor(v.visitorId),'visitor-row'));side.append(list);}
  else if(hudPanel==='workshops'){const section=node('section','workshop-list');for(const b of BUILDINGS){const restored=s.restoredBuildings.includes(b.id);section.append(button(`<span class="workshop-icon">${icon(b.id==='CERAMIC'?'pot':b.id==='PRINT'?'print':'stage')}</span><span><strong>${E(b.name)}</strong><small>${restored?'进入工坊':'查看修缮'}</small></span>`,()=>showBuilding(b.id),'workshop-row'));}side.append(section);side.append(button(`${icon('shop')} 街口杂货铺`,showShop,'button shop-link wide'));}
  else{const next=nextObjective(s);const card=node('section','objective-card',`<h2>${E(view==='street'?'出门看看':next.title)}</h2><p>${E(next.detail)}</p>`);card.append(button('去看看',()=>route(next.action),'button primary'));side.append(card);const walk=outing(s);if(walk)side.append(button('街坊见闻 · '+walk[1],()=>{setView('street');showExplore(walk[0]);},'button wide'));if(s.cleanedZones.length<3){const strip=node('div','cleaning-note',`清扫进度 <b>${s.cleanedZones.length} / 3</b>`);if(cleaningZone)strip.append(node('div','cleaning-progress'));side.append(strip);}}
  side.append(node('div','hud-summary',`${E(s.player.nickname)} · 认识${n}位街坊 · 活动${s.completedSessions}场`));
  const strip=document.querySelector<HTMLElement>('#activity-strip')!;strip.hidden=!s.activeRun;if(s.activeRun)strip.innerHTML='<span id="activity-phase">街坊入园</span><div class="run-track"><span id="run-progress"></span></div><span id="run-time">0:00 / 0:20</span>';
  document.querySelector('#scene-hint')!.textContent=s.activeRun?'活动期间可查看街坊；暂停按钮可冻结进度':view==='garden'?'点击工坊进入 · 拖动空地移动镜头':'点击地点探索 · 找到线索后回园修缮';
  garden?.scene.refresh();updateClockDisplay();
}

function clock(delta:number){tickWelcome(delta);if(!inGame||!store?.state.activeRun||pauseReasons.size||settling)return;runtimeElapsed=Math.min(ACTIVITY_DURATION_MS,runtimeElapsed+delta);renderTick+=delta;if(renderTick>100){updateClockDisplay();renderTick=0;}if(runtimeElapsed>=ACTIVITY_DURATION_MS){settling=true;void finishRun('completed').finally(()=>{settling=false;});}else if(runtimeElapsed-lastClockSave>=5000){lastClockSave=runtimeElapsed;void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)});}}
function updateClockDisplay(){const run=store?.state.activeRun;if(!run)return;const sec=Math.floor(runtimeElapsed/1000),phase=runtimeElapsed<ACTIVITY_TIMELINE.showStartMs?'街坊入园':runtimeElapsed<ACTIVITY_TIMELINE.workshopStartMs?(run.snapshot.themeId==='TH_STAGE'?'戏台开场':'参观展品'):runtimeElapsed<ACTIVITY_TIMELINE.exitStartMs?'工坊体验':'挥手告别';const value=document.querySelector('#activity-clock');if(value)value.textContent=`${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;const p=document.querySelector<HTMLElement>('#run-progress');if(p)p.style.width=`${runtimeElapsed/ACTIVITY_DURATION_MS*100}%`;const label=document.querySelector('#activity-phase');if(label)label.textContent=phase;const tm=document.querySelector('#run-time');if(tm)tm.textContent=`${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')} / 0:20`;document.querySelectorAll<HTMLElement>('[data-visitor]').forEach(e=>{const v=run.visitorPlan.find(v=>v.visitorId===e.dataset.visitor);if(v)e.textContent=runtimeElapsed<v.arrivalMs?'待到访':runtimeElapsed<v.jobStartMs?'参观中':runtimeElapsed<v.jobEndMs?'体验中':'已体验';});}
async function finishRun(kind:'completed'|'aborted'){const run=store.state.activeRun;if(!run)return;if(!await act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)}))return;if(await act({type:'settle',runId:run.runId,kind})){clearWelcome();pauseReasons.clear();tone('success');showResult();}}
function setView(next:'garden'|'street'){if(store.state.activeRun&&next==='street'){toast('先完成本场活动，再去街区吧');return;}closeModal(true);cancelCleaning();view=next;garden?.scene.setMode(next);document.querySelector('.game-shell')?.classList.toggle('street-view',next==='street');document.querySelector('#place-tag')!.textContent=next==='garden'?'云溪镇 · 拾趣小园':'云溪镇周边';renderHUD();}
function route(action:string){if(action.startsWith('stroll:')){toast('路过的客人正在自由参观');return;}if(action.startsWith('yard:')){showShop('yard',action.slice(5));return;}if(action.startsWith('clean:')){startCleaning(action.split(':')[1]);return;}if(action.startsWith('building:')){showBuilding(action.split(':')[1] as BuildingId);return;}if(action.startsWith('explore:')){showExplore(action.split(':')[1]);return;}if(action.startsWith('visitor:')){showVisitor(action.split(':')[1]);return;}switch(action){case'garden':case'home':setView('garden');break;case'street':case'explore':setView('street');showStreet();break;case'clean':setView('garden');showCleaning();break;case'ceramic':showBuilding('CERAMIC');break;case'print':showBuilding('PRINT');break;case'stage':showBuilding('STAGE');break;case'bag':case'display':showBag();break;case'open':showOpen();break;case'journal':showJournal();break;case'shop':showShop();break;default:showJournal();}}

function cancelCleaning(){clearTimeout(cleaningTimer);cleaningTimer=undefined;cleaningZone='';document.querySelectorAll('.scene-clean.is-working').forEach(button=>button.classList.remove('is-working'));}
function startCleaning(zone:string){if(store.state.activeRun){toast('活动结束后再清扫吧');return;}if(cleaningZone||store.state.cleanedZones.includes(zone))return;cleaningZone=zone;closeModal(true);if(window.innerWidth<900)hudPanel=null;renderHUD();document.querySelector(`[data-scene-action="clean:${zone}"]`)?.classList.add('is-working');toast('沙沙——把这里清扫干净……');cleaningTimer=setTimeout(async()=>{if(cleaningZone===zone){if(await act({type:'clean',zone})){tone('success');toast('这一片清爽多了',true);}cancelCleaning();renderHUD();}},3000);}
function showCleaning(){modal('把小园收拾干净',body=>{body.append(node('p','intro-copy','点选一片区域，花一点时间清扫。三处都干净后，就去街口看看周伯留下的线索。'));for(const [id,name]of [['clean_a','门口落叶'],['clean_b','院内杂草'],['clean_c','小径碎屑']]){const b=button(`${icon('leaf')} ${name} <span>${store.state.cleanedZones.includes(id)?'已清扫':'清扫3秒'}</span>`,()=>startCleaning(id),'button wide line-button');b.disabled=store.state.cleanedZones.includes(id);body.append(b);}});}

const EVENT_INFO:Record<string,{title:string,text:string,need:string}>= {EX02:{title:'日用百货 · 周伯的纸条',text:'阿陶留下一张纸条：陶舍的门轴需要修一修。',need:'清扫完小园的三片区域'},EX03:{title:'河边老树 · 一片叶子',text:'看看叶片上纵横的纹路，记下自然的形状。你得到一盆绿植；拓墨轩修复后，也能试试植物叶脉拓印。',need:'清扫完小园的三片区域'},EX01:{title:'街角纸铺 · 纸墨消息',text:'纸铺里留着拓版与工具。带回传拓线索，花150园币修好拓墨轩，就能把纹路留在纸上。',need:'完整活动结算后，认识至少3位不同街坊'},EX04:{title:'旧戏台遗址 · 再响一次',text:'旧戏台还留着演出的痕迹。带回戏台线索，再花200园币修缮；排练至少1星后，就能邀请街坊来看动作示意。',need:'认识至少5位不同街坊，并保存首张拓片'}};
function eventAvailable(id:string){const s=store.state;if(id==='EX02'||id==='EX03')return s.cleanedZones.length===3;if(id==='EX01')return s.cleanedZones.length===3&&uniqueVisitorCount(s)>=3;return uniqueVisitorCount(s)>=5&&s.claimedRewardKeys.includes('first_print');}
function showStreet(){if(view!=='street')return;toast('点击建筑上方的！寻找线索；纸签可查看解锁条件。');}
function showExplore(id:string){if(store.state.activeRun){toast('活动结束后再去街区吧');return;}const info=EVENT_INFO[id];if(!info)return;const walk=outing(store.state),session=store.state.completedSessions;modal(info.title,body=>{sceneModal(body,A.explorationScenes?.[id]||A.street,'explore');const panel=node('section','art-inspect-panel art-paper');const done=store.state.explorationDone.includes(id),available=eventAvailable(id);panel.append(node('h3','',E(info.title.split(' · ')[0])),node('div','',img(A.explorationObjects[id],'找到的观察物件','art-clue-object')),node('p','prose',E(available?info.text:info.need)));if(available&&!done)panel.append(button('记录线索',async()=>{if(await act({type:'explore',eventId:id})){tone('success');showClueRecorded(id);}},'button primary wide'));else if(done){if(walk?.[0]===id){panel.append(node('p','prose','街坊见闻 · '+walk[2]),button('收下谢礼 ＋12园币',async()=>{if(await act({type:'outing',session,place:id})){closeModal(true);toast('见闻已收好，下一场营业后再来。',true);}},'button primary wide'));}else panel.append(node('p','soft-note','线索已经记入手帐，再次查看不会重复领取。'));panel.append(button('回到街区',()=>closeModal(true),'button wide'));}else panel.append(button('先去打理小园',()=>{setView('garden');hudPanel='objective';renderHUD();},'button wide'));body.append(panel);});}
function showClueRecorded(id:string){modal('线索已记录',body=>{sceneModal(body,A.explorationScenes[id]||A.street,'clue-recorded');const panel=node('section','art-feedback art-paper');panel.append(node('h3','','线索已记入手帐'),node('div','',img(A.explorationObjects[id],'线索物件','art-clue-object')),node('p','',id==='EX03'?'叶脉观察已记下，并获得一盆绿植。':'带回小园，查看工坊修缮要求。'));const actions=node('div','art-feedback-actions');actions.append(button('回到小园',()=>{setView('garden');hudPanel='objective';renderHUD();},'button primary'),button('继续逛街区',()=>closeModal(true),'button'));panel.append(actions);body.append(panel);});}

function showBuilding(id:BuildingId){const s=store.state,b=BUILDINGS.find(b=>b.id===id)!;if(s.activeRun){modal(b.name+' · 观察',body=>{body.append(node('div','room-image',img(id==='CERAMIC'?A.ceramicRoom:id==='PRINT'?A.printRoom:A.stageRoom,b.name)));body.append(node('p','prose',s.restoredBuildings.includes(id)?'街坊们按活动计划体验工艺。活动结束后，你也可以再做一件自己的作品。':'这里还没有修好，街坊不会进入。'));});return;}
  if(s.restoredBuildings.includes(id)){if(id==='STAGE')showStage();else beginCraft(id==='CERAMIC'?'ceramic':'print');return;}
  const eventId=id==='CERAMIC'?'EX02':id==='PRINT'?'EX01':'EX04';modal('修缮'+b.name,body=>{sceneModal(body,id==='CERAMIC'?A.ceramicRoom:id==='PRINT'?A.printRoom:A.stageRoom,'repair');const paper=node('section','art-inspect-panel art-paper');paper.append(node('h3','',E(b.name+'修缮')),node('div','',img(A.explorationObjects[eventId],'修缮线索','art-clue-object')),node('p','prose',`找到街区线索，准备${b.cost}园币，让${E(b.name)}重新热闹起来。`),node('ul','requirements',`<li class="${s.explorationDone.includes(eventId)?'met':''}">${s.explorationDone.includes(eventId)?'✓':'○'} ${E(EVENT_INFO[eventId].title)}</li><li class="${s.coins>=b.cost?'met':''}">${s.coins>=b.cost?'✓':'○'} ${b.cost}园币（现有${s.coins}）${s.coins<b.cost?`还差${b.cost-s.coins}，可开园或出售作品赚取。`:""}</li>`));if(!s.explorationDone.includes(eventId))paper.append(button('去街区找线索',()=>{setView('street');showStreet();},'button wide'));const repair=button(`${icon('coin')} 花${b.cost}园币修缮`,async()=>{if(await act({type:'repair',building:id})){tone('success');closeModal(true);toast(`${b.name}修好了`,true);}},'button primary wide');repair.disabled=!s.explorationDone.includes(eventId)||s.coins<b.cost;paper.append(repair);body.append(paper);});}

function beginCraft(kind:WorkKind){
  if(store.state.activeRun)return;if(store.state.pendingCraft){showCraftResult();return;}
  const owner=store;let submitting=false;
  modal(kind==='ceramic'?'昌南陶舍 · 做一件陶作':'拓墨轩 · 留一纸纹样',body=>{
    const origin=body.closest('.modal-dialog');
    modalCleanup=mountCraft(body,{kind,save:owner.state,onFinish:async(recipe,appearance)=>{
      if(store!==owner||!origin?.isConnected)return;submitting=true;
      try{
        await owner.dispatch({type:'prepareCraft',kind,recipe,appearance});
        // A cloud replacement or account switch may retire this dialog while
        // IndexedDB commits. Leave the pending work saved without stealing focus.
        if(store!==owner||!inGame||!origin.isConnected)return;
        closeModal(true);if(kind==='ceramic')showFiring();else showCraftResult();
      }finally{submitting=false;}
    },onCancel:()=>{if(!submitting)closeModal(true);},onKnowledge:()=>{if(!submitting)showKnowledgeTip(kind);},onSound:()=>tone()});
  },{guard:()=>!submitting&&confirm('离开会放弃本件尚未烧成／揭纸的工序，确认离开？')});
}
function showKnowledgeTip(kind:WorkKind){const k=KNOWLEDGE.find(k=>k.category===(kind==='ceramic'?'陶作':'传拓'))!;toast(k.gameNote);}
function showFiring(){modal('昌南陶舍 · 装匣入窑',body=>{sceneModal(body,A.ceramicRoom,'firing');body.append(node('div','art-firing-kiln',img(A.tools['现代电窑_烧成'],'现代电窑烧成中')));const panel=node('section','art-inspect-panel art-paper');panel.append(node('h3','','本次制作'),node('ul','art-step-list','<li>✓ 器形与做法</li><li>✓ 成型与利坯</li><li>✓ 画坯与施釉</li><li class="current">● 装匣入窑</li><li>○ 起名与收藏</li>'),node('p','prose','窑火正暖，等一件新作品出窑。'),node('div','firing-progress'));body.append(panel,node('div','art-work-instruction art-paper','现代电窑烧成 · 本段为游戏时间示意'));const timer=setTimeout(()=>{if(store.state.pendingCraft)showCraftResult();},3000);modalCleanup=()=>clearTimeout(timer);},{close:false});}
function showCraftResult(){const p=store.state.pendingCraft;if(!p)return;modal(p.kind==='ceramic'?'陶作完成':'拓片完成',body=>{sceneModal(body,p.kind==='ceramic'?A.ceramicRoom:A.printRoom,'craft-result');body.append(node('div','art-result-table',`${p.kind==='ceramic'?img(A.tools['木作操作台'],'','art-result-bench'):''}<div class="art-finished-work">${art(p)}</div>`));const paper=node('section','art-inspect-panel art-paper');paper.append(node('h3','','起名与收藏'),node('p','result-caption',p.variant?'窑火留下一点意外的颜色，仍是独一件的作品。':'给它起个名字，收好今天的小小心意。'));const input=textInput(recipeName(p.kind,p.recipe),'作品名字（可留空，最多12字）');input.setAttribute('aria-label','作品名字');paper.append(input,button('收藏进背包',async()=>{const first=!store.state.claimedRewardKeys.includes(p.kind==='ceramic'?'first_ceramic':'first_print');if(await act({type:'saveCraft',name:input.value})){tone('success');closeModal(true);toast(first?'首件作品完成！获得20园币并解锁新选项。':'作品已经放进背包',true);showBag();}},'button primary wide'),button('放弃这件作品',async()=>{if(confirm('确认放弃这件尚未收藏的作品？')&&await act({type:'discardCraft'}))closeModal(true);},'quiet-button wide'));body.append(paper,node('div','art-work-instruction art-paper','作品可以陈列在院内展位，也可放入工坊样品位迎接街坊。'));},{close:false});}

function showBag(selected?:string,page=0){
  if(store.state.activeRun){toast('活动期间作品只供参观，活动结束后再整理背包');return;}
  modal('背包与小展位',body=>{
    paperModal(body,'bag');const works=Object.values(store.state.works).filter(w=>!w.consumedBy);const chosen=works.find(w=>w.instanceId===selected)||works[0];
    const count=6,pages=Math.max(1,Math.ceil(works.length/count));page=chosen?Math.floor(works.indexOf(chosen)/count):Math.min(page,pages-1);
    const root=node('section','coll-root coll-bag'),layout=node('div','coll-two-pane'),collection=node('section','coll-collection'),grid=node('div','coll-item-grid bag-grid'),detail=node('section','coll-detail bag-detail');
    root.append(node('p','coll-caption','陶舍、拓墨各有一个样品位，院内另有四个展位。选中作品，再选择摆放位置。'),layout);layout.append(collection,detail);collection.append(node('h3','coll-section-title',`我的作品 <small>${works.length} 件</small>`),grid);body.append(root);
    for(const w of works.slice(page*count,(page+1)*count)){const pos=Object.entries(store.state.displaySlots).find(([,id])=>id===w.instanceId)?.[0];const b=button(`${art(w)}<strong>${E(w.name)}</strong><small>${pos?E(SLOTS.find(s=>s.id===pos)?.name??'已摆放'):'在背包'}</small>`,()=>showBag(w.instanceId,page),`work-card coll-item ${chosen?.instanceId===w.instanceId?'selected':''}`);b.dataset.workId=w.instanceId;grid.append(b);}
    if(!works.length){empty(grid,'背包还是空的，先做一件作品吧。');detail.append(button('去陶舍',()=>{closeModal(true);showBuilding('CERAMIC');},'button primary'));return;}
    const pager=node('nav','coll-pager');const prev=button('上一页',()=>showBag(works[(page-1)*count]?.instanceId,page-1),'button'),next=button('下一页',()=>showBag(works[(page+1)*count]?.instanceId,page+1),'button');prev.disabled=page===0;next.disabled=page===pages-1;pager.append(prev,node('span','',`${page+1} / ${pages}`),next);collection.append(pager);
    detail.append(node('div','coll-selected-work',`${art(chosen)}<div><h3>${E(chosen.name)}</h3><p>${E(recipeName(chosen.kind,chosen.recipe))}</p><small>作者：${E(chosen.authors.join('、'))}</small></div>`));
    const controls=node('nav','coll-detail-tabs'),panel=node('div','coll-bag-controls');detail.append(controls,panel);
    const draw=(mode:'slots'|'manage')=>{panel.replaceChildren();controls.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.panel===mode));if(mode==='slots'){
      const slots=node('div','coll-slots');for(const slot of SLOTS){const occupant=store.state.displaySlots[slot.id],same=occupant===chosen.instanceId;const b=button(`<strong>${E(slot.name)}</strong><small>${same?'当前作品在这里':occupant?E(store.state.works[occupant]?.name??'已有作品'):'空位 · 放入作品'}</small>`,async()=>{if(await act({type:'bind',slotId:slot.id,workId:same?null:chosen.instanceId})){showBag(chosen.instanceId,page);tone('success');}},`slot-button ${same?'occupied':''}`);b.disabled=!!slot.kind&&slot.kind!==chosen.kind;slots.append(b);}panel.append(slots);
    }else{
      panel.append(button('修改名字',()=>showRename(chosen),'button wide'));const sell=button(`出售 · ${chosen.kind==='ceramic'?15:10}园币`,async()=>{if(confirm(`出售“${chosen.name}”？作品实物会离开背包，收藏记录仍保留。`)&&await act({type:'sell',workId:chosen.instanceId})){showBag();tone('success');}},'button wide');sell.disabled=chosen.location==='slot'||store.state.saleQuota[chosen.kind]===0;panel.append(sell,node('p','soft-note',`本轮可出售：陶作${store.state.saleQuota.ceramic}件，拓片${store.state.saleQuota.print}张。完整活动后重置。${chosen.location==='slot'?'请先从展位取回，再出售。':''}`));
      if(store.state.decorations.length)panel.append(node('p','soft-note','老树赠送的绿植可在杂货铺的庭院页布置。'));
    }};
    for(const [mode,label]of [['slots','陈列位置'],['manage','作品管理']]as const){const b=button(label,()=>draw(mode),'button');b.dataset.panel=mode;controls.append(b);}draw('slots');
  });
}
function showRename(w:Work){modal('修改作品名字',body=>{const input=textInput(w.name,'最多12字');body.append(input,button('保存名字',async()=>{if(await act({type:'rename',workId:w.instanceId,name:input.value}))showBag(w.instanceId);},'button primary wide'));});}

function showShop(group='shape',selected?:string){
  if(store.state.activeRun){toast('活动期间杂货铺暂停交易');return;}
  modal('街口杂货铺',body=>{
    paperModal(body,'shop');const root=node('section','coll-root coll-shop'),tabs=node('nav','filter-tabs coll-category-tabs');
    for(const [id,name]of [['shape','器形'],['method','工法'],['palette','釉色'],['pattern','纹样'],['plate','拓版'],['technique','拓法'],['ink','墨色'],['yard','庭院']])tabs.append(button(name,()=>showShop(id),`tab-button ${id===group?'active':''}`));
    const items=OPTIONS.filter(o=>o.group===group),chosen=items.find(o=>o.id===selected)||items[0],layout=node('div','coll-two-pane'),grid=node('section','coll-item-grid coll-shop-grid shop-grid'),detail=node('section','coll-detail coll-shop-detail');
    root.append(tabs,layout);layout.append(grid,detail);body.append(root);
    if(group==='yard'){
      const s=store.state,item=furniture.find(d=>d.key===selected)??furniture[0];
      grid.classList.add('yard-grid');
      for(const d of furniture){
        const picture=img(d.key==='plant'?'assets/coll-plant.webp':'moods/'+d.key+'.svg','');
        grid.append(button(picture+'<strong>'+d.name+'</strong><small>'+(installed(s,d.key)?'已布置':d.cost?d.cost+'园币':'河边领取')+'</small>',()=>showShop('yard',d.key),'yard-item'+(item===d?' selected':'')));
      }
      detail.append(node('h3','',item.name),node('p','prose',({plant:'布置在院角。戏台修好后，爱喝茶的街坊会来歇脚。',bench:'与迎客花箱一起布置，戏台修好后会迎来亲子客人。',flowers:'配上休息长椅，让带孩子的家长也有地方落脚。'} as Record<string,string>)[item.key]),node('p','prose',`完整营业每场 ＋${item.bonus} 园币 · 现有 ${s.coins} 园币`));
      if(installed(s,item.key)){const hint=node('p','soft-note','已布置在院内');detail.append(button(item.verb,()=>{hint.textContent=item.reply;tone('bell');},'button primary'),hint);}
      else if(!s.restoredBuildings.includes('CERAMIC'))detail.append(node('p','prose','先修好昌南陶舍。'));
      else if(!item.cost&&!s.explorationDone.includes('EX03'))detail.append(button('去河边老树',()=>{setView('street');showExplore('EX03');},'button'));
      else detail.append(button(item.cost?'购买并布置 · '+item.cost:'布置绿植',async()=>{if(await act({type:'furnish',key:item.key})){showShop('yard',item.key);tone('success');}},'button primary'));
      return;
    }
    const recipe=(o:typeof chosen):Recipe=>o.kind==='ceramic'?{shape:'bowl',palette:'white',method:'wheel',pattern:'plain',[o.group]:o.id.split(':')[1]}:{plate:'tile',ink:'black',technique:'dab',[o.group]:o.id.split(':')[1]};
    const picture=(o:typeof chosen)=>o.group==='method'?img(A.tools[({wheel:'拉坯转盘',slab:'泥板与擀棒',pinch:'捏塑手势',mold:'模印陶模'}as Record<string,string>)[o.id.split(':')[1]]],o.name,'coll-option-tool'):art({kind:o.kind,recipe:recipe(o),variant:null,appearance:{}});
    for(const o of items){const unlocked=store.state.unlockedOptions.includes(o.id);const card=button(`${picture(o)}<strong>${E(o.name)}</strong><small>${unlocked?'已开放':o.price?`${o.price} 园币`:'随进度开放'}</small>`,()=>showShop(group,o.id),`shop-card coll-item ${chosen.id===o.id?'selected':''}`);card.dataset.optionId=o.id;card.setAttribute('aria-pressed',String(chosen.id===o.id));grid.append(card);}
    const unlocked=store.state.unlockedOptions.includes(chosen.id),restored=store.state.restoredBuildings.includes(chosen.kind==='ceramic'?'CERAMIC':'PRINT');
    detail.append(node('h3','coll-section-title',E(chosen.name)),node('div','coll-shop-art',picture(chosen)),node('p','coll-item-description',E(chosen.description)),node('div','coll-price',`${icon('coin')} <strong>${chosen.price}</strong><span>园币</span>`));
    const purchase=button(unlocked?'已永久开放':!restored?'先修好对应工坊':chosen.price===0?'随主线进度开放':store.state.coins<chosen.price?'园币不足':'购买并开放',async()=>{if(await act({type:'buyOption',optionId:chosen.id})){tone('success');showShop(group,chosen.id);}},'button primary wide');purchase.disabled=unlocked||chosen.price===0||store.state.coins<chosen.price||!restored;purchase.dataset.collPurchase='';
    detail.append(purchase,node('p','coll-caption',`余额 ${store.state.coins} 园币。选项只需购买一次，之后制作不再收费。`));
  });
}

function showStage(){modal('今晚演什么',body=>{sceneModal(body,A.stageRoom,'programs');const paper=node('section','art-program-panel art-paper');paper.append(node('p','intro-copy','先看示范，再跟上八拍，准备好今天的开幕节目。'));const grid=node('div','program-grid');for(const [id,name,note]of [['huangmei','黄梅戏','观察身段，跟随节拍'],['nuo','傩舞','观察面具造型与动作节奏']]as const){const card=node('article','program-card',`${img(getActor(id),name,'actor-image')}<h3>${name}</h3><p>${note}</p><div class="stars">${'★'.repeat(store.state.bestStars[id])}${'☆'.repeat(3-store.state.bestStars[id])}</div>`);card.append(button('开始排练',()=>beginPractice(id),'button primary wide'));card.append(button('自由观看动作',()=>showWatch(id),'button wide'));grid.append(card);}paper.append(grid,node('p','soft-note','关键姿势与原创提示音作游戏示意，未使用真实唱段。'));body.append(paper);});}
function beginPractice(performanceId:PerformanceId){modal(performanceId==='huangmei'?'黄梅戏 · 八拍排练':'傩舞 · 八拍排练',body=>{modalCleanup=mountPractice(body,{performanceId,assist:store.state.settings.assist,onFinish:async(stars,hits)=>{if(await act({type:'practice',performanceId,stars})){modal('排练小记',host=>{host.append(node('div','practice-result',`<div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</div><h3>${stars===3?'满堂彩':stars===2?'有模有样':stars===1?'整齐':'再试一次也没关系'}</h3><p>这一次命中 ${hits} / 8 拍</p><p class="soft-note">只保留最高星级，每个节目首次达到1星奖励5园币。</p>`));host.append(button('回到戏台',showStage,'button primary wide'));});}},onCancel:showStage,onSound:()=>tone('bell')});},{guard:()=>confirm('确认结束这次尚未完成的排练？')});}
function showWatch(id:PerformanceId){modal(id==='huangmei'?'黄梅戏 · 动作示意':'傩舞 · 动作示意',body=>{sceneModal(body,A.stageRoom,'watch');body.append(node('div','watch-actor art-watch-actor',` `));body.querySelector<HTMLElement>('.watch-actor')!.style.backgroundImage=`url('${A.actorSheets?.[id]||getActor(id)}')`;const note=node('div','art-work-instruction art-paper','自由观看 · 动作示意，无真实唱段。');note.append(button('回到戏台',showStage,'button'));body.append(note);});}

function showOpen(){if(store.state.activeRun){showPause();return;}let theme:ThemeId='TH_CERAMIC',performance:PerformanceId='huangmei',submitting=false;function draw(){modal('举办活动前检查',body=>{
    paperModal(body,'open');const s=store.state,layout=node('div','art-open-layout'),choose=node('section','art-theme-selection'),cards=node('div','theme-grid');
    choose.append(node('p','intro-copy','挑一个今日主题，让街坊来园里坐坐。'));
    for(const th of THEMES){const reasons=canStart(s,th.id,performance),url=th.id==='TH_CERAMIC'?workImage('ceramic',{shape:'bowl',palette:'rice'}):th.id==='TH_PRINT'?workImage('print',{plate:'leaf',ink:'black',technique:'dab'}):getActor(performance);const b=button(`${img(url,th.name)}<span><strong>${E(th.name)}</strong><small>${E(th.description)}</small><em>${reasons.length?'尚待准备':'可以举办'}</em></span>`,()=>{theme=th.id;draw();},`theme-card ${theme===th.id?'selected':''}`);b.setAttribute('aria-pressed',String(theme===th.id));cards.append(b);}choose.append(cards);
    const details=node('section','art-open-details');details.append(node('h3','','准备好了吗？'));const rows:Array<[string,string,boolean]>=[['院地清扫',`${s.cleanedZones.length} / 3`,s.cleanedZones.length===3],['昌南陶舍',s.restoredBuildings.includes('CERAMIC')?'已修复':'等待修复',s.restoredBuildings.includes('CERAMIC')],['陶作样品',s.displaySlots.sample_ceramic?'已摆放':'尚未摆放',!!s.displaySlots.sample_ceramic]];
    if(theme==='TH_PRINT')rows.push(['拓墨轩',s.restoredBuildings.includes('PRINT')?'已修复':'等待修复',s.restoredBuildings.includes('PRINT')],['传拓首作与样品',s.claimedRewardKeys.includes('first_print')&&s.displaySlots.sample_print?'已备齐':'尚未备齐',!!s.displaySlots.sample_print&&s.claimedRewardKeys.includes('first_print')]);
    if(theme==='TH_STAGE'){rows.push(['小园戏台',s.restoredBuildings.includes('STAGE')?'已修复':'等待修复',s.restoredBuildings.includes('STAGE')]);const select=node('select','text-input');select.setAttribute('aria-label','演出节目');select.innerHTML=`<option value="huangmei">黄梅戏 · ${s.bestStars.huangmei}星</option><option value="nuo">傩舞 · ${s.bestStars.nuo}星</option>`;select.value=performance;select.onchange=()=>{performance=select.value as PerformanceId;draw();};details.append(select);rows.push(['开幕节目',s.bestStars[performance]>=1?'已排练':'需要至少1星',s.bestStars[performance]>=1]);}
    details.append(node('dl','art-checklist',rows.map(([name,status,met])=>`<div class="${met?'met':''}"><dt>${met?'✓':'○'} ${E(name)}</dt><dd>${E(status)}</dd></div>`).join('')));
    const reasons=canStart(s,theme,theme==='TH_STAGE'?performance:null);if(reasons.length)details.append(node('p','art-check-status',E(reasons[0])));else details.append(node('p','art-check-status met','准备齐全，可以迎接街坊了。'));
    choose.append(node('p','theme-note',theme==='TH_CERAMIC'?'主题奖励：院内至少2件陶作、至少2人完成陶作体验。':theme==='TH_PRINT'?'主题奖励：院内至少2张拓片、至少2人完成传拓体验。':'主题奖励：完整播放动作示意，至少2人全程观看。'),node('p','soft-note','每场20秒 · 切到后台或暂停时停止计时'));
    const b=button('挂上招牌，举办活动',async()=>{
      if(submitting)return;submitting=true;const owner=store,origin=body.closest('.modal-dialog'),reason='starting:'+crypto.randomUUID(),previousElapsed=runtimeElapsed;
      origin?.querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLSelectElement>('button,input,select').forEach(control=>control.disabled=true);
      pauseReasons.add(reason);runtimeElapsed=0;
      try{
        await owner.dispatch({type:'startRun',themeId:theme,performanceId:theme==='TH_STAGE'?performance:null});
        if(store!==owner||!inGame||!origin?.isConnected)return;
        closeModal(true);view='garden';document.querySelector('.game-shell')?.classList.remove('street-view');garden?.scene.setMode('garden');runtimeElapsed=0;lastClockSave=0;pauseReasons.clear();if(document.hidden)pauseReasons.add('hidden');hudPanel='objective';beginWelcome();tone('bell');renderHUD();
      }catch(error){
        if(store===owner&&origin?.isConnected){runtimeElapsed=previousElapsed;toast(error instanceof Error?error.message:'暂时未能开始活动，请重试');submitting=false;draw();}
      }finally{pauseReasons.delete(reason);submitting=false;}
    },'button primary wide');b.disabled=!!reasons.length;details.append(b);layout.append(choose,details);body.append(layout);

  },{guard:()=>!submitting});}draw();}
function showPause(){if(!store.state.activeRun)return;pauseReasons.add('restored');void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)});modal('让小园歇一会儿',body=>{body.append(node('div','pause-message',`${icon('pause')}<h3>活动已暂停</h3><p>街坊会等你回来，时间不会悄悄溜走。</p>`));body.append(button('继续本场活动',()=>{closeModal(true);pauseReasons.delete('restored');},'button primary wide'));body.append(button('设置与存档',showSettings,'button wide'));body.append(button('提前结束本场',async()=>{if(confirm('提前结束只结算已完成的体验收入，不增加来访、完整场次或解锁进度。确认结束？')){closeModal(true);await finishRun(runtimeElapsed>=ACTIVITY_DURATION_MS?'completed':'aborted');}},'quiet-button wide'));},{close:false});}
const visitorHints:Record<string,string>={
 '06':'第一次开园','07':'第一次开园','15':'再完整开园一次','08':'收藏首张拓片后开园','11':'拓片入册后继续开园','14':'修好戏台后开园','10':'修好戏台，并办过拓印小展','09':'修好戏台后继续开园','12':'戏台修好后布置绿植','13A':'戏台修好后布置长椅与花箱','13B':'认识亲子家长后继续开园'
};
function showVisitor(id:string){
  const v=VISITORS.find(x=>x.id===id);if(!v)return;
  const s=store.state,job=s.activeRun?.visitorPlan.find(x=>x.visitorId===id);
  const side=document.querySelector<HTMLElement>('#sidebar')!;
  side.hidden=false;
  const header=node('div','hud-panel-heading','<strong>街坊小记</strong>');
  const back=button(icon('close'),()=>{garden?.scene.followVisitor(null);renderHUD();},'icon-button');
  back.setAttribute('aria-label','关闭街坊详情');header.append(back);
  const card=node('section','neighbor-card',`${img(A.portraits[id],v.name)}<h3>${v.name}</h3><p>${v.description}</p><small>完整来访 ${s.visitors[id].visitCount} 次</small>`);
  side.replaceChildren(header,card);
  if(job){
    card.append(node('p','soft-note',`${job.target==='ceramic'?'陶作':'传拓'} · <b data-visitor="${id}"></b> · <span id="activity-clock"></span>`));
    side.append(button('退出跟随',()=>back.click(),'button wide'));garden?.scene.followVisitor(id);updateClockDisplay();
  }
  side.append(button('查看街坊图鉴',()=>showJournal('visitors',VISITORS.indexOf(v),Math.floor(VISITORS.indexOf(v)/(matchMedia('(orientation:landscape) and (max-height:540px)').matches?3:4))),'button wide'));
  if(s.activeRun)side.append(button('暂停活动',showPause,'button wide'));
}
function showResult(){const r=store.state.lastRunResult;if(!r||r.acknowledged)return;modal(r.kind==='completed'?'收好今日的小欢喜':'今天先到这里',body=>{const th=THEMES.find(t=>t.id===r.themeId);body.append(node('div','settlement-heading',`<span class="eyebrow">${r.kind==='completed'?`第${r.sessionNumber}场 · 完整活动`:'提前结束'}</span><h3>${E(th?.name??'小园活动')}</h3><div class="settlement-total">${icon('coin')} ＋${r.income.total}<small>园币</small></div>`));const rows=[['活动基础收入',r.income.base],['完成体验',r.income.experience],['主题达成',r.income.theme]];if(r.income.first)rows.push(['首次活动',r.income.first]);if(r.income.decor)rows.push(['庭院布置',r.income.decor]);if(r.incident!==undefined){const event=incidents[r.incident];rows.push([event[0],event[2]]);body.append(node('p','soft-note',event[1]));}body.append(node('div','income-list',rows.map(([n,v])=>`<div><span>${n}</span><strong>＋${v}</strong></div>`).join('')));if(r.newVisitorIds.length)body.append(node('p','reward-note',`街坊图鉴新收录 · ${r.newVisitorIds.map(visitorName).join('、')}`));body.append(node('p','soft-note',r.kind==='completed'?(r.themeMet?'主题展也办得圆满，街坊们带着好心情离开。':'主题奖励未达成也没关系，下一次再摆好院内作品试试。'):'本场未确认新来访，也不推进解锁条件。已完成体验的收入已经收好。'));for(const id of r.messageIds)body.append(node('div','message-note',E(messageText(id))));body.append(button('回到小园',async()=>{if(await act({type:'ackResult'})){closeModal(true);renderHUD();}},'button primary wide'));settlementLayout(body);},{close:false});}
function messageText(id:string){if(id==='PH_PRINT_3')return'纸铺消息：已经认识3位街坊。去旧纸铺找到传拓线索吧！';if(id==='PH_STAGE_5')return'遗址消息：已经认识5位街坊，首张拓片也完成了。到戏台遗址看看吧！';return TEXT.get(id)??id;}

function showJournal(tab='messages',selection=0,page=0,detailPage=0){
  modal('园中手帐',body=>{
    paperModal(body,'journal');const root=node('section','coll-root coll-journal'),tabs=node('nav','filter-tabs coll-book-tabs');for(const [id,name]of [['messages','消息'],['visitors','街坊图鉴'],['knowledge','工艺札记'],['works','作品'],['history','大事记']])tabs.append(button(name,()=>showJournal(id),`tab-button ${tab===id?'active':''}`));
    const book=node('div','coll-book'),left=node('section','coll-book-page coll-book-left'),right=node('section','coll-book-page coll-book-right');book.append(left,right);root.append(tabs,book);body.append(root);
    type Entry={title:string;meta:string;picture?:string;copy:string[];source?:{label:string;url:string};action?:{label:string;run:()=>unknown}};
    const entries:Entry[]=[];
    if(tab==='messages')for(const id of store.state.messages)entries.push({title:id==='PH_PRINT_3'?'纸铺捎来的消息':'遗址的修台线索',meta:store.state.readMessages.includes(id)?'已经读过':'新消息',picture:id==='PH_PRINT_3'?A.explorationObjects.EX01:A.explorationObjects.EX04,copy:[messageText(id)],action:{label:'去看看',run:async()=>{await act({type:'readMessage',id});closeModal(true);setView('street');showExplore(id==='PH_PRINT_3'?'EX01':'EX04');}}});
    else if(tab==='visitors')for(const v of VISITORS){const seen=store.state.visitors[v.id]?.firstSeen;entries.push({title:seen?v.name:'尚未认识',meta:seen?`完整来访 ${store.state.visitors[v.id].visitCount} 次`:'等待相遇',picture:A.portraits[v.id],copy:seen?[v.description+' 偏爱'+(v.likes.map(id=>THEMES.find(t=>t.id===id)?.name).join('、')||'庭院闲逛')+'。初见时说「'+VISITOR_WELCOMES[v.id]+'」']:[visitorHints[v.id]+'，完整营业后收录。']});}
    else if(tab==='knowledge')for(const k of KNOWLEDGE)entries.push({title:k.title,meta:`${k.category} · ${store.state.knownKnowledgeIds.includes(k.id)?'已读':'可阅读'}`,copy:[k.text,`游戏说明：${k.gameNote}`],source:{label:k.sourceTitle,url:k.source},action:{label:'翻开这一页',run:()=>showKnowledge(k.id)}});
    else if(tab==='works'){const unique=new Map<string,Work>();for(const w of Object.values(store.state.works))unique.set(JSON.stringify(w.recipe),w);for(const w of unique.values())entries.push({title:w.name,meta:recipeName(w.kind,w.recipe),picture:workImage(w.kind,w.recipe),copy:[`作者：${w.authors.join('、')}。配方已收藏${w.variant?'，有窑变。':'。'}`,w.consumedBy?'实物已离开背包，这份制作记录会保留。':'实物仍在园中，可从背包选择陈列位置。']});}
    else for(const r of [...store.state.journal].reverse())entries.push({title:`第${r.sessionNumber}场 · ${THEMES.find(t=>t.id===r.themeId)?.name??'小园活动'}`,meta:`完成体验 ${r.completedVisitorIds.length} 人 · 收入 ${r.income.total} 园币`,copy:[`${r.visitorIds.map(visitorName).join('、')}来园里坐了坐。`,`本场${r.kind==='completed'?'完整结束':'提前结束'}；${r.themeMet?'达成主题。':'尚未达成主题。'}入园收入 ${r.income.base}、体验 ${r.income.experience}、主题 ${r.income.theme}、首场奖励 ${r.income.first}，庭院与偶遇 ${(r.income.decor??0)+(r.income.bonus??0)}，合计 ${r.income.total} 园币。`]});
    const size=matchMedia('(orientation:landscape) and (max-height:540px)').matches?3:4,pages=Math.max(1,Math.ceil(entries.length/size));page=Math.min(page,pages-1);selection=Math.max(0,Math.min(selection,entries.length-1));const selected=entries[selection];
    left.append(node('h3','coll-book-title',tab==='messages'?'小园消息':tab==='visitors'?'街坊图鉴 '+uniqueVisitorCount(store.state)+' / '+VISITORS.length:tab==='knowledge'?'工艺札记':tab==='works'?'作品收藏':'大事记'));const list=node('div','coll-book-list');list.style.gridTemplateRows=`repeat(${size},minmax(0,1fr))`;left.append(list);
    for(const [index,e]of entries.slice(page*size,(page+1)*size).entries()){const i=page*size+index;const b=button(`${e.picture?img(e.picture,'','coll-entry-thumb'):''}<span><strong>${E(e.title)}</strong><small>${E(e.meta)}</small></span>`,()=>showJournal(tab,i,page),`coll-book-entry ${selection===i?'selected':''}`);if(e.title==='尚未认识')b.classList.add('silhouette');b.dataset.journalIndex=String(i);list.append(b);}
    const pager=node('nav','coll-pager'),prev=button('上一页',()=>showJournal(tab,(page-1)*size,page-1),'button'),next=button('下一页',()=>showJournal(tab,(page+1)*size,page+1),'button');prev.disabled=page===0;next.disabled=page===pages-1;pager.append(prev,node('span','',`${page+1} / ${pages}`),next);left.append(pager);
    if(!selected){right.append(node('h3','coll-book-title','留待日后的一页'),node('p','coll-empty-page',tab==='messages'?'重要线索和街坊的消息会留在这里，不怕错过。':tab==='works'?'第一件作品，会从今天开始。':'完整办过一场活动后，这里就会有新的一页。'));return;}
    const chunks=selected.copy.flatMap(paragraph=>{const chars=Array.from(paragraph),parts:string[]=[];for(let n=0;n<chars.length;n+=90)parts.push(chars.slice(n,n+90).join(''));return parts;});if(selected.source)chunks.push('资料来源');detailPage=Math.min(detailPage,chunks.length-1);
    right.append(node('h3','coll-book-title',E(selected.title)));const reading=node('div',`coll-book-reading ${selected.picture?'has-picture':''}`);if(selected.title==='尚未认识')reading.classList.add('silhouette');if(selected.picture&&detailPage===0)reading.append(node('figure','coll-entry-image',img(selected.picture,selected.title)));reading.append(node('p','coll-reading-copy',E(chunks[detailPage])));if(selected.source&&detailPage===chunks.length-1)reading.append(node('p','source-note',`<a href="${E(selected.source.url)}" target="_blank" rel="noopener noreferrer">${E(selected.source.label)}</a>`));right.append(reading);
    const footer=node('div','coll-book-footer');if(chunks.length>1){const back=button('前一段',()=>showJournal(tab,selection,page,detailPage-1),'button'),forward=button('后一段',()=>showJournal(tab,selection,page,detailPage+1),'button');back.disabled=detailPage===0;forward.disabled=detailPage===chunks.length-1;footer.append(back,node('span','',`${detailPage+1} / ${chunks.length}`),forward);}if(selected.action)footer.append(button(selected.action.label,selected.action.run,'button primary coll-book-action'));right.append(footer);
  });
}
function showKnowledge(id:string){const k=KNOWLEDGE.find(k=>k.id===id);if(!k)return;void act({type:'readKnowledge',id});modal(k.title,body=>{body.append(node('span','eyebrow',E(k.category)));body.append(node('p','prose',E(k.text)),node('div','game-note',`<strong>小园里的简化</strong><p>${E(k.gameNote)}</p>`),node('p','source-note',`资料来源：<a href="${E(k.source)}" target="_blank" rel="noopener noreferrer">${E(k.sourceTitle)}</a>`));body.append(button('回到工艺札记',()=>showJournal('knowledge'),'button wide'));});}

function download(name:string,text:string,type='application/json'){const blob=new Blob([text],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function showSettings(){const hadRun=!!store.state.activeRun;if(hadRun){pauseReasons.add('restored');void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)});}modal('设置与存档',body=>{body.append(button('账号与云存档',()=>accounts.show(),'button wide'));const settings=node('section','settings-section','<h3>让操作更舒服一点</h3>');const label=node('label','setting-row','<span>轻点辅助<small>制作可轻点操作，排练节奏更宽松</small></span>');const toggle=node('input');toggle.type='checkbox';toggle.checked=store.state.settings.assist;toggle.onchange=()=>void act({type:'settings',settings:{assist:toggle.checked}});label.append(toggle);settings.append(label);const sound=node('label','setting-row','<span>提示音音量<small>声音由程序生成，无真实戏曲唱段</small></span>');const range=node('input');range.type='range';range.min='0';range.max='1';range.step='.1';range.value=String(store.state.settings.effects);range.setAttribute('aria-label','提示音音量');range.onchange=()=>{void act({type:'settings',settings:{effects:Number(range.value)}}).then(()=>tone('bell'));};sound.append(range);settings.append(sound);
const music=node('label','setting-row','<span>庭院配乐<small>拖至最左侧关闭</small></span>'),level=node('input');
level.type='range';level.min='0';level.max='1';level.step='.05';level.value=String(store.state.settings.music);level.setAttribute('aria-label','庭院配乐');
level.oninput=()=>setMusic(Number(level.value));level.onchange=()=>void act({type:'settings',settings:{music:Number(level.value)}});music.append(level);settings.append(music);body.append(settings);const section=node('section','settings-section','<h3>把小园好好收起来</h3><p>游客进度保存在当前浏览器；登录后可通过云存档在电脑和手机间同步。导出文件可另留备份，清除浏览器数据会移除本地副本。</p>');section.append(button('导出存档',async()=>{download(`拾趣小园_存档_${new Date().toISOString().slice(0,10)}.json`,await store.export());toast('存档已导出',true);},'button'));section.append(button('导入存档',()=>{const file=node('input');file.type='file';file.accept='.json,application/json';file.onchange=async()=>{const f=file.files?.[0];if(!f)return;if(!confirm('导入将替换当前浏览器进度，并保留上一份备份。确认导入？'))return;try{await store.import(await f.text());runtimeElapsed=store.state.activeRun?.elapsedMs??0;lastClockSave=runtimeElapsed;pauseReasons.clear();toast('存档已导入',true);closeModal(true);renderTitle();}catch(err){toast(err instanceof Error?err.message:'导入未成功');}};file.click();},'button'));section.append(button('重新开始',async()=>{if(confirm('将重置本浏览器中的游戏进度。请先导出存档。确认重新开始？')){await store.reset();runtimeElapsed=0;pauseReasons.clear();closeModal(true);renderTitle();}},'quiet-button danger'));body.append(section);body.append(button('关于与使用说明',showAbout,'button wide'));if(hadRun)body.append(button('返回暂停菜单',showPause,'button primary wide'));else body.append(button('保存并返回',()=>closeModal(),'button primary wide'));},{pause:hadRun,close:!hadRun});}
function showAbout(){const pausedRun=!!store.state.activeRun;modal('关于拾趣小园',body=>{body.append(node('div','about-brand',`${icon('leaf')}<h3>拾趣小园</h3>`));body.append(node('p','prose','《中华传统文化导论》小组课程作品。打理一座小园，在陶作、传拓和戏台中拾取一点传统文化的趣味。'));body.append(node('h3','','怎样游玩'),node('p','prose','先清扫三处区域，到街口百货找线索，修好陶舍。做一件陶作摆到“陶作样品位”即可举办活动。认识3位不同街坊后开放传拓任务；认识5位并完成传拓首作后开放戏台任务。活动每场20秒，完整结束才确认新来访。'),node('p','prose','电脑使用鼠标操作；手机直接轻点和拖动，竖屏和横屏均可。若连续操作较难，可在设置中开启轻点辅助。请优先使用系统浏览器打开，便于保存和导出文件。'));body.append(node('h3','','本版内容'),node('p','soft-note','已提供三文化主线、制作与展示、三主题经营、选项商店、街坊图鉴、街坊见闻、庭院装饰和存档。熟客故事、愿望、普通委托与合制属于后续经营版。'));body.append(node('h3','','字体与资料'),node('p','source-note','像素字体：<a href="https://github.com/TakWolf/fusion-pixel-font" target="_blank" rel="noopener noreferrer">TakWolf · Fusion Pixel Font</a>（OFL-1.1，许可随源码提供）。美术与原始文案来自小组v8交接素材；工艺札记使用独立核对的简短内容并附来源，原稿待核验知识未直接公开。'));body.append(node('p','soft-note','游客进度保存在本机；登录后会将游戏进度保存到CloudBase，用于同一账号跨设备同步。链接可在电脑和手机打开；离线时先保存本机，恢复联网后再同步。源码、开发说明和实际验收记录随交付附件提供。'));if(pausedRun)body.append(button('返回暂停菜单',()=>inGame?showPause():closeModal(true),'button primary wide'));},{close:!pausedRun});}

document.addEventListener('visibilitychange',()=>{if(document.hidden){pauseReasons.add('hidden');cancelCleaning();if(store?.state.activeRun)void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)});}else pauseReasons.delete('hidden');});
window.addEventListener('pagehide',()=>{if(store?.state.activeRun)void act({type:'advanceRun',elapsedMs:Math.floor(runtimeElapsed)});});
initDisplayControls(message=>toast(message));
window.addEventListener('unhandledrejection',e=>{console.error(e.reason);toast('操作暂未完成，请重试；已保存的进度会保留。');});

app.innerHTML='<main class="boot-screen"><div class="boot-leaf">'+icon('leaf')+'</div><h1>拾趣小园</h1><p>打开园门，等一阵风……</p><span class="boot-progress"></span></main>';
void(async()=>{try{await document.fonts.load('24px "Fusion Pixel"').catch(()=>{});store=await Store.open();subscribeStore();renderTitle();void accounts.initialize();}catch(err){app.innerHTML=`<main class="boot-screen"><h1>小园暂时没有打开</h1><p>${E(err instanceof Error?err.message:'请检查浏览器后重试')}</p><button class="button primary" onclick="location.reload()">重新打开</button></main>`;}})();
