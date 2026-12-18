import type {GameSave, Recipe, WorkKind} from './types';
import {OPTIONS} from './config';
import {A, workImage, patternImage, shapeMask} from './assets';
import {CRAFT_ART} from './craft-art';
import './crafting.css';

export interface CraftOptions {
  kind: WorkKind;
  save: GameSave;
  onFinish: (recipe: Recipe, appearance: Record<string,number>) => void | Promise<void>;
  onCancel: () => void;
  onKnowledge?: (id:string) => void;
  onSound?: () => void;
}

type Point = {x:number;y:number};
const W=480,H=320;
const COLORS:Record<string,string>={white:'#e8d7b6',rice:'#d8b18a',qing:'#a8c2b5',blue:'#375f95',red:'#a64f45',tea:'#83804b',celadon:'#82a285',underglaze:'#dcbfac',black:'#3e3934',vermilion:'#a74b40',indigo:'#3f6683'};
const d=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

/** Both workshops use this exact mask-based, idempotent coverage model. */
export class CoverageGrid {
  readonly cell=5;
  readonly columns=Math.ceil(W/this.cell);
  readonly rows=Math.ceil(H/this.cell);
  readonly valid:Uint8Array;
  readonly covered:Uint8Array;
  validCount=0;
  coveredCount=0;
  constructor(mask:HTMLCanvasElement) {
    this.valid=new Uint8Array(this.columns*this.rows);
    this.covered=new Uint8Array(this.valid.length);
    const data=mask.getContext('2d',{willReadFrequently:true})!.getImageData(0,0,W,H).data;
    for(let row=0;row<this.rows;row++)for(let col=0;col<this.columns;col++){
      const x=Math.min(W-1,Math.floor((col+.5)*this.cell));
      const y=Math.min(H-1,Math.floor((row+.5)*this.cell));
      if(data[(y*W+x)*4+3]>64){this.valid[row*this.columns+col]=1;this.validCount++;}
    }
  }
  brush(x:number,y:number,radius:number) {
    const left=Math.max(0,Math.floor((x-radius)/this.cell));
    const right=Math.min(this.columns-1,Math.ceil((x+radius)/this.cell));
    const top=Math.max(0,Math.floor((y-radius)/this.cell));
    const bottom=Math.min(this.rows-1,Math.ceil((y+radius)/this.cell));
    for(let row=top;row<=bottom;row++)for(let col=left;col<=right;col++){
      const i=row*this.columns+col;
      if(this.valid[i]&&!this.covered[i]&&Math.hypot((col+.5)*this.cell-x,(row+.5)*this.cell-y)<=radius){this.covered[i]=1;this.coveredCount++;}
    }
  }
  stroke(from:Point,to:Point,radius:number){const steps=Math.max(1,Math.ceil(d(from,to)/(radius*.35)));for(let i=0;i<=steps;i++)this.brush(from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps,radius);}
  get ratio(){return this.validCount?this.coveredCount/this.validCount:0;}
  reached(threshold:number){return this.validCount>0&&this.coveredCount*100>=Math.round(threshold*100)*this.validCount;}
}

export function mountCraft(host:HTMLElement, opts:CraftOptions):()=>void {
  const dialog=host.closest<HTMLElement>('.modal-dialog');
  if(dialog){host.classList.add('craft-body');dialog.classList.add('craft-dialog');}
  const ceramic=opts.kind==='ceramic';
  const steps=ceramic?['器形与做法','成型','利坯','画坯','施釉','装匣入窑','起名收藏']:['选版与用墨','覆纸','湿润','上墨','揭取','起名收藏'];
  let groups:(keyof Recipe)[]=ceramic?['shape','method']:['plate','ink','technique'];
  const labels:Record<string,string>={shape:'器形',method:'成型工法',palette:'釉色',pattern:'纹样',plate:'拓版',ink:'墨色',technique:'拓法'};
  const recipe:Recipe=ceramic?{shape:'bowl',method:'wheel',palette:'white',pattern:'plain'}:{plate:'tile',ink:'black',technique:'dab'};
  const appearance:Record<string,number>={patternOffset:0,inkDepth:.45};
  const images=new Map<string,HTMLImageElement>();
  const decorationCanvas=document.createElement('canvas');decorationCanvas.width=W;decorationCanvas.height=H;
  const lifetime=new AbortController();
  let stepEvents=new AbortController();
  let disposed=false,phase=0,progress=0,patternPlaced=false,holdStart=0,holdPointer:number|null=null;
  let activePointer:number|null=null,down:Point|null=null,current:Point|null=null,dragging=false,done=false,busy=false;
  let grid:CoverageGrid|null=null,maskCanvas:HTMLCanvasElement|null=null,paintCanvas:HTMLCanvasElement|null=null;
  let canvas:HTMLCanvasElement|null=null,ctx:CanvasRenderingContext2D|null=null,frame=0,lastDraw=0,maskToken=0;
  // Progress uses visible frame time: switching tabs cannot finish a hold or skip feedback.
  let lastFrame=0,advanceRemaining:number|null=null,finishDelivered=false,finishFailed=false;
  let motion:{point:Point;elapsed:number;duration:number}|null=null;
  let peel=0,peeling=false;
  const points:Point[]=[{x:168,y:151},{x:205,y:106},{x:270,y:107},{x:310,y:155},{x:239,y:236}];
  let status='';
  let selectedGroup:keyof Recipe=groups[0];

  function image(url:string|undefined){
    if(!url)return null;
    if(images.has(url))return images.get(url)!;
    const img=new Image();img.src=url;img.onload=()=>{if(!disposed)draw();};images.set(url,img);return img;
  }
  function ready(img:HTMLImageElement|null):img is HTMLImageElement{return !!img&&img.complete&&img.naturalWidth>0;}
  function optionName(group:keyof Recipe,value:string|undefined){return OPTIONS.find(o=>o.group===group&&o.id===`${group}:${value}`)?.name??value??'';}
  function sound(){opts.onSound?.();}
  function setStatus(value:string){status=value;const el=host.querySelector('.cf-workhint');if(el)el.textContent=value;}
  function resetInput(){activePointer=null;holdStart=0;holdPointer=null;down=null;current=null;dragging=false;}
  function getPoint(e:PointerEvent):Point {const rect=canvas!.getBoundingClientRect();return{x:(e.clientX-rect.left)*W/rect.width,y:(e.clientY-rect.top)*H/rect.height};}
  function pulse(point:Point,duration=500){motion={point:{...point},elapsed:0,duration};}
  function complete(message='这一步完成了，准备下一步……',delay=650){
    if(done)return;
    done=true;advanceRemaining=delay;setStatus(message);updateAction();draw();
  }
  function targetDone(total:number){progress=Math.min(total,progress+1);sound();if(progress===total)complete();else setStatus(instruction());updateAction();draw();}
  function instruction(){
    if(ceramic){
      if(phase===1){
        if(recipe.method==='wheel')return progress===0?'按住泥坯上的圆点，向上拖到标记处。':'把口沿圆点向右拖至标记，调整口沿。';
        if(recipe.method==='slab')return '按住接缝处2秒，让泥板慢慢贴合。';
        if(recipe.method==='pinch')return `依次轻点亮起的泥坯位置（${progress}/5）。`;
        if(recipe.method==='mold')return progress===0?'按住陶模2秒，压出器形。':`划过两侧亮起的毛边（${progress-1}/2）。`;
      }
      if(phase===2)return `轻点器身两处修整标记（${progress}/2）。`;
      if(phase===3)return recipe.pattern==='plain'?'素面保留器物本色，准备施釉……':patternPlaced?'纹样已贴合，准备施釉……':'将左侧纹样小片拖入器身中央。';
      if(phase===4)return opts.save.settings.assist?'轻点器身给局部刷色，也可以拖动；覆盖90%即可入窑。':'按住并拖动釉刷，覆盖器身90%以上即可入窑。';
    }else{
      if(phase===1)return '将左侧宣纸拖到拓版中央，让纸与拓版贴合。';
      if(phase===2)return `轻点纸面两次，均匀湿润（${progress}/2）。`;
      if(phase===3){if(recipe.technique==='rub')return '按住并擦过纸面，覆盖85%以上即可揭纸。';if(recipe.technique==='cicada')return '轻拍纸面上墨；按住超过0.25秒颜色会加深。';return '逐次轻点纸面扑墨，覆盖85%以上即可揭纸。';}
      if(phase===4)return '按住纸张右下角，向左上方揭起拓片。';
    }
    return '';
  }
  let choosing=false;
  function canContinue(){return choosing||phase===0||(done&&!peeling);}
  function nextLabel(){if(choosing)return phase===3?"确认纹样":"开始施釉";if(phase===0)return ceramic?'开始制陶':'开始传拓';return finishFailed?'重试提交':'完成后自动继续';}
  function updateAction(){
    const next=host.querySelector<HTMLButtonElement>('[data-cf-next]');if(next){next.hidden=!choosing&&phase>0&&!finishFailed;next.disabled=!canContinue()||busy;next.textContent=nextLabel();}
    const root=host.querySelector<HTMLElement>('.cf-root');if(root){root.dataset.cfPhase=String(phase);root.dataset.cfState=peeling?'peeling':finishDelivered?'finished':busy?'submitting':done?'success':'input';}
    const feedback=host.querySelector<HTMLElement>('[data-cf-feedback]');if(feedback){feedback.hidden=finishFailed;feedback.textContent=busy?'正在完成作品……':peeling?'纸张正沿着一角缓缓揭开……':done?'完成 · 即将自动继续':'完成操作后自动继续';}
    const retry=host.querySelector<HTMLButtonElement>('[data-cf-retry]');if(retry)retry.disabled=busy||finishDelivered;
    host.querySelectorAll<HTMLButtonElement>('[data-cf-exit],[data-cf-knowledge]').forEach(button=>button.disabled=busy||finishDelivered);
    const meter=host.querySelector<HTMLElement>('.cf-meter-fill');const meterLabel=host.querySelector<HTMLElement>('.cf-meter-label');
    if(grid&&meter&&meterLabel){const pct=Math.floor(grid.ratio*100);meter.style.width=`${pct}%`;meterLabel.textContent=`${pct}% / ${ceramic?'90':'85'}%`;}
    const operation=host.querySelector<HTMLElement>('[data-cf-operation-fill]');
    if(operation){let ratio=done?1:phase===0?1:ceramic&&phase===1?progress/(recipe.method==='pinch'?5:recipe.method==='mold'?3:recipe.method==='slab'?1:2):phase===2?progress/2:0;operation.style.width=`${Math.round(ratio*100)}%`;}
  }
  function render(){
    stepEvents.abort();stepEvents=new AbortController();resetInput();maskToken++;motion=null;advanceRemaining=null;peel=0;peeling=false;finishFailed=false;
    const title=ceramic?'昌南陶舍':'拓墨轩';
    // CSS variables containing relative URLs resolve against the built stylesheet's URL.
    const room=new URL(ceramic?A.ceramicRoom:A.printRoom,document.baseURI).href;
    host.innerHTML=`<section class="cf-root cf-scene ${ceramic?'cf-ceramic':'cf-print'} ${phase===0||choosing?'cf-selecting':'cf-making'}" style="--cf-room:url('${esc(room)}')"><header class="cf-head"><div><h2>${title}</h2><p>${ceramic?'一抔泥土，一件心意':'一纸清影，留住纹理'}</p></div><button class="cf-back" data-cf-exit>回到小园</button></header><div class="cf-progress" aria-label="制作进度">${steps.map((s,i)=>`<span class="cf-step ${i===phase?'cf-current':i<phase?'cf-done':''}"${i===phase?' aria-current="step"':''}><i aria-hidden="true">${i<phase?'✓':i===phase?'◆':'○'}</i>${s}</span>`).join('')}</div><div data-cf-content></div><p class="cf-error" role="alert"></p><footer class="cf-actions"><span class="cf-mini">${phase===0?'制作免费 · 新选项可在杂货铺解锁':'作品在完成后确认收藏'}</span>${opts.onKnowledge?'<button class="cf-knowledge" data-cf-knowledge>工艺小记</button>':''}<button class="cf-primary" data-cf-next>${nextLabel()}</button></footer></section>`;
    host.querySelector('[data-cf-exit]')!.addEventListener('click',()=>{if(busy||finishDelivered)return;if(phase===0||window.confirm('离开会放弃这件尚未完成的作品，确定返回吗？'))opts.onCancel();},{signal:stepEvents.signal});
    host.querySelector('[data-cf-next]')!.addEventListener('click',next,{signal:stepEvents.signal});
    host.querySelector('[data-cf-knowledge]')?.addEventListener('click',()=>{if(busy||finishDelivered)return;const shapeIds:Record<string,string>={bowl:'BOWL',meiping:'MEIPING',jar:'JAR',yuhuchun:'YUHU',cupstand:'ZHANTUO'};opts.onKnowledge?.(ceramic?`KN_SHAPE_${shapeIds[recipe.shape??'bowl']}`:`KN_PLATE_${(recipe.plate??'tile').toUpperCase()}`);},{signal:stepEvents.signal});
    if(phase===0||choosing)renderSelection();else renderWorkspace();updateAction();
  }
  function optionIllustration(group:keyof Recipe,value:string){
    let url='';
    if(group==='shape')url=A.ceramicSteps[value]?.form;
    else if(group==='method')url=A.tools[({wheel:'拉坯转盘',slab:'泥板与擀棒',pinch:'捏塑手势',mold:'模印陶模'} as Record<string,string>)[value]];
    else if(group==='palette')url=CRAFT_ART[`palette_${value}` as keyof typeof CRAFT_ART];
    else if(group==='pattern')url=value==='plain'?workImage('ceramic',{shape:'bowl',palette:'white'}):patternImage({pattern:value})??'';
    else if(group==='plate')url=A.printPlates[value];
    else if(group==='ink')url=workImage('print',{plate:'leaf',ink:value,technique:'dab'});
    else if(group==='technique')url=CRAFT_ART[value==='rub'?'rub':'dab'];
    return url?`<img class="cf-option-art" src="${url}" alt="" draggable="false">`:'';
  }
  function renderSelection(){
    const container=host.querySelector('[data-cf-content]')!;
    container.innerHTML=`<section class="cf-selection-panel"><h3 class="cf-panel-title">${ceramic?(choosing?(phase===3?'画坯 · 选一道纹样':'施釉 · 选一种釉色'):'先选器形与成型工法'):'选一块拓版'}</h3><div class="cf-selection cf-selection-paged"><nav class="cf-group-tabs" role="tablist" aria-label="配方类别">${groups.map(group=>`<button class="cf-group-tab" role="tab" id="cf-tab-${group}" aria-controls="cf-panel-${group}" aria-selected="${selectedGroup===group}" data-cf-group="${group}"><strong>${labels[group]}</strong><small data-cf-chosen="${group}"></small></button>`).join('')}</nav><div class="cf-group-panels">${groups.map(group=>`<fieldset class="cf-field" role="tabpanel" id="cf-panel-${group}" aria-labelledby="cf-tab-${group}" data-cf-panel="${group}" ${selectedGroup===group?'':'hidden'}><legend>${labels[group]}</legend><div class="cf-options">${OPTIONS.filter(o=>o.kind===opts.kind&&o.group===group).map(o=>{const enabled=opts.save.unlockedOptions.includes(o.id);return `<button class="cf-option" data-cf-option="${esc(o.id)}" aria-pressed="${recipe[group]===o.id.split(':')[1]}" ${enabled?'':'disabled title="在杂货铺或探索中解锁"'}>${optionIllustration(group,o.id.split(':')[1])}<span>${esc(o.name)}</span>${enabled?'':'<small>未解锁</small>'}</button>`;}).join('')}</div><p class="cf-description" data-cf-description="${group}"></p></fieldset>`).join('')}</div><aside class="cf-preview"><img alt="所选配方预览" data-cf-preview><strong data-cf-recipe-name></strong><small>${ceramic&&!phase?'利坯后再选纹样和釉色':'选择喜欢的搭配'}</small></aside></div></section>`;
    const panel=container.querySelector('.cf-selection-panel')!;panel.append(host.querySelector('.cf-actions')!);
    const selectGroup=(group:keyof Recipe)=>{
      selectedGroup=group;
      container.querySelectorAll<HTMLElement>('[data-cf-panel]').forEach(panel=>panel.hidden=panel.dataset.cfPanel!==group);
      container.querySelectorAll<HTMLButtonElement>('[data-cf-group]').forEach(tab=>{const selected=tab.dataset.cfGroup===group;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;});
    };
    container.querySelectorAll<HTMLButtonElement>('[data-cf-group]').forEach(tab=>{
      tab.addEventListener('click',()=>selectGroup(tab.dataset.cfGroup as keyof Recipe),{signal:stepEvents.signal});
      tab.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;event.preventDefault();let index=groups.indexOf(selectedGroup);if(event.key==='Home')index=0;else if(event.key==='End')index=groups.length-1;else index=(index+(['ArrowRight','ArrowDown'].includes(event.key)?1:-1)+groups.length)%groups.length;selectGroup(groups[index]);container.querySelector<HTMLButtonElement>(`[data-cf-group="${groups[index]}"]`)?.focus();},{signal:stepEvents.signal});
    });
    container.querySelectorAll<HTMLButtonElement>('[data-cf-option]').forEach(button=>button.addEventListener('click',()=>{
      const [group,value]=button.dataset.cfOption!.split(':');recipe[group as keyof Recipe]=value;sound();
      container.querySelectorAll<HTMLButtonElement>(`[data-cf-option^="${group}:"]`).forEach(b=>b.setAttribute('aria-pressed',String(b===button)));updateSelection();
    },{signal:stepEvents.signal}));selectGroup(selectedGroup);updateSelection();
  }
  function updateSelection(){
    for(const group of groups){const description=host.querySelector(`[data-cf-description="${group}"]`);if(description)description.textContent=OPTIONS.find(o=>o.id===`${group}:${recipe[group]}`)?.description??'';const chosen=host.querySelector(`[data-cf-chosen="${group}"]`);if(chosen)chosen.textContent=optionName(group,recipe[group]);}
    const preview=host.querySelector<HTMLImageElement>('[data-cf-preview]');if(preview)preview.src=workImage(opts.kind,recipe);
    const name=host.querySelector('[data-cf-recipe-name]');if(name)name.textContent=ceramic?`${phase===4?optionName('palette',recipe.palette):''}${optionName('shape',recipe.shape)}`:`${optionName('ink',recipe.ink)}色 · ${optionName('plate',recipe.plate)}`;
  }
  function renderWorkspace(){
    const painting=(ceramic&&phase===4)||(!ceramic&&phase===3);
    const headings=ceramic?['','让泥坯成型','修整器身','为器物添一笔','慢慢施釉']:['','把纸覆上拓版','让宣纸微微湿润','给拓片上墨','揭起这一刻'];
    const descriptions=ceramic?['','预设轮廓让初次尝试也能做出器形。','将口沿与底部稍作修整。','纹样会裁切在器物范围内。','拖动覆盖器身，指尖也能当釉刷。']:['','宣纸对准后会自动吸附。','湿润两次就好，不需要反复加水。','只计算拓版有效区域内的覆盖。','作品的名字留到收藏时再取。'];
    host.querySelector('[data-cf-content]')!.innerHTML=`<div class="cf-work-layout"><div class="cf-workspace"><span class="cf-workspace-label">${ceramic?optionName('method',recipe.method):optionName('technique',recipe.technique)}${opts.save.settings.assist?' · 轻点辅助':''}</span><div class="cf-canvas-box"><canvas class="cf-canvas" width="480" height="320" tabindex="0" role="application" aria-label="${headings[phase]}制作操作区"></canvas></div><div class="cf-instruction-panel"><strong>操作提示</strong><p class="cf-workhint" aria-live="polite"></p></div></div><aside class="cf-work-guide"><h3 class="cf-panel-title">本次制作</h3><div data-cf-checklist></div><div class="cf-instruction"><div><strong>${headings[phase]}</strong><p>${descriptions[phase]}</p></div></div><div class="cf-recipe-summary">${ceramic?`${optionName('shape',recipe.shape)} · ${optionName('palette',recipe.palette)}<br>纹样 ${optionName('pattern',recipe.pattern)}`:`${optionName('plate',recipe.plate)}<br>墨色 ${optionName('ink',recipe.ink)} · 拓法 ${optionName('technique',recipe.technique)}`}</div>${painting?'<div class="cf-meter"><div class="cf-meter-track"><div class="cf-meter-fill"></div></div><span class="cf-meter-label">0%</span></div>':'<div class="cf-operation-meter"><span data-cf-operation-fill></span></div>'}${ceramic&&phase===3&&recipe.pattern!=='plain'?'<label class="cf-slider">纹样位置<input type="range" min="-15" max="15" value="0" aria-label="纹样左右位置"><span data-cf-offset>居中</span></label>':''}<div data-cf-controls></div></aside></div>`;
    host.querySelector('[data-cf-checklist]')!.append(host.querySelector('.cf-progress')!);
    const actions=host.querySelector<HTMLElement>('.cf-actions')!;
    const knowledge=actions.querySelector('[data-cf-knowledge]');if(knowledge)host.querySelector('.cf-head')!.insertBefore(knowledge,host.querySelector('[data-cf-exit]'));
    host.querySelector('[data-cf-controls]')!.append(actions);
    const retry=document.createElement('button');retry.className='cf-secondary';retry.textContent='重试本步';retry.setAttribute('data-cf-retry','');
    retry.addEventListener('click',()=>{if(busy||finishDelivered)return;progress=0;done=false;grid=null;maskCanvas=null;paintCanvas=null;patternPlaced=false;render();},{signal:stepEvents.signal});
    actions.insertBefore(retry,actions.querySelector('[data-cf-next]'));
    canvas=host.querySelector('canvas');ctx=canvas!.getContext('2d');
    canvas!.addEventListener('pointerdown',pointerDown,{signal:stepEvents.signal});
    canvas!.addEventListener('pointermove',pointerMove,{signal:stepEvents.signal});
    canvas!.addEventListener('pointerup',pointerUp,{signal:stepEvents.signal});
    canvas!.addEventListener('pointercancel',()=>{resetInput();setStatus(instruction());draw();},{signal:stepEvents.signal});
    canvas!.addEventListener('lostpointercapture',()=>{if(activePointer!==null){resetInput();setStatus(instruction());}},{signal:stepEvents.signal});
    const feedback=document.createElement('span');feedback.className='cf-auto-feedback';feedback.dataset.cfFeedback='';feedback.setAttribute('role','status');actions.append(feedback);
    const slider=host.querySelector<HTMLInputElement>('input[type=range]');slider?.addEventListener('input',()=>{appearance.patternOffset=Number(slider.value)/100;host.querySelector('[data-cf-offset]')!.textContent=Number(slider.value)===0?'居中':Number(slider.value)<0?'偏左':'偏右';if(done)advanceRemaining=1100;draw();},{signal:stepEvents.signal});
    setStatus(instruction());
    if(ceramic&&phase===3&&recipe.pattern==='plain')complete(instruction());
    if(painting)void prepareGrid();
    draw();
  }
  function maskUrl(){return ceramic?shapeMask(recipe.shape??'bowl'):A.printMasks[recipe.plate??'tile'];}
  async function prepareGrid(){
    const token=maskToken;setStatus('正在铺好工作台……');const url=maskUrl();const img=image(url);
    try{
      if(!img)throw new Error('未找到器形遮罩');
      if(!img.complete||!img.naturalWidth)await new Promise<void>((resolve,reject)=>{img.addEventListener('load',()=>resolve(),{once:true});img.addEventListener('error',()=>reject(new Error('图片加载失败，请检查网络后重试')),{once:true});});
      if(disposed||token!==maskToken)return;
      maskCanvas=document.createElement('canvas');maskCanvas.width=W;maskCanvas.height=H;
      const m=maskCanvas.getContext('2d')!;m.imageSmoothingEnabled=false;
      const box=objectBox();m.drawImage(img,box.x,box.y,box.w,box.h);
      grid=new CoverageGrid(maskCanvas);paintCanvas=document.createElement('canvas');paintCanvas.width=W;paintCanvas.height=H;
      if(grid.validCount===0)throw new Error('遮罩暂未准备好，请返回后重试');
      setStatus(instruction());draw();updateAction();
    }catch(error){if(!disposed&&token===maskToken){host.querySelector('.cf-error')!.textContent=error instanceof Error?error.message:'工作台加载失败';setStatus('工作台尚未准备好，返回小园后可以重新尝试。');}}
  }
  function objectBox(){return ceramic?{x:112,y:49,w:256,h:228}:{x:90,y:48,w:300,h:238};}
  function paint(at:Point,from?:Point,holdMs=0){
    if(!grid||done)return;
    const radius=opts.save.settings.assist?35:ceramic?25:recipe.technique==='rub'?23:29;
    if(from)grid.stroke(from,at,radius);else grid.brush(at.x,at.y,radius);
    if(!ceramic&&recipe.technique==='cicada')appearance.inkDepth=holdMs<=250?.32:.74;
    pulse(at,160);
    if(grid.reached(ceramic?.9:.85))complete(ceramic?'釉色已经铺匀，准备装匣入窑……':'墨色已覆盖拓版，准备揭纸……');else setStatus(instruction());updateAction();draw();
  }
  function pointerDown(e:PointerEvent){
    if(activePointer!==null||busy||done||peeling||finishDelivered)return;e.preventDefault();activePointer=e.pointerId;canvas!.setPointerCapture(e.pointerId);down=getPoint(e);current=down;dragging=false;
    if((ceramic&&phase===4)||(!ceramic&&phase===3)){
      if(!ceramic&&recipe.technique==='cicada'){holdStart=performance.now();holdPointer=e.pointerId;}else{paint(down);sound();}return;
    }
    if(done)return;
    if(ceramic){
      if(phase===1){
        if((recipe.method==='slab'||recipe.method==='mold')&&progress===0&&d(down,{x:240,y:165})<83){holdStart=performance.now();holdPointer=e.pointerId;setStatus('保持按住，泥坯正在贴合……');}
      }
    }
    draw();
  }
  function pointerMove(e:PointerEvent){
    if(e.pointerId!==activePointer||!down||!current)return;e.preventDefault();const point=getPoint(e);dragging=dragging||d(point,down)>8;
    if(!done&&((ceramic&&phase===4)||(!ceramic&&phase===3&&recipe.technique==='rub')))paint(point,current);
    if(!ceramic&&phase===4&&!peeling&&d(down,{x:365,y:266})<52)peel=clamp((down.x-point.x+down.y-point.y)/600,0,.55);
    current=point;draw();
  }
  function pointerUp(e:PointerEvent){
    if(e.pointerId!==activePointer||!down)return;const point=getPoint(e);
    if(!done&&ceramic){
      if(phase===1&&recipe.method==='wheel'&&((!opts.save.settings.assist&&d(down,wheelHandle())<48&&d(point,wheelTarget())<43&&dragging)||(opts.save.settings.assist&&d(point,wheelTarget())<38&&!dragging))){pulse(point);targetDone(2);}
      else if(phase===1&&recipe.method==='pinch'&&!dragging&&d(point,points[progress])<37){pulse(point);targetDone(5);}
      else if(phase===1&&recipe.method==='mold'&&progress>0&&d(down,moldTarget())<48&&d(down,point)>32){pulse(down);targetDone(3);}
      else if(phase===2&&!dragging&&d(point,trimTarget())<38){pulse(trimTarget(),560);targetDone(2);}
      else if(phase===3&&recipe.pattern!=='plain'&&((d(down,{x:65,y:150})<52&&d(point,{x:240,y:160})<96&&dragging)||(opts.save.settings.assist&&!dragging&&d(point,{x:240,y:160})<95))){patternPlaced=true;sound();complete(instruction(),1100);}
    }else if(!done&&!ceramic){
      if(phase===1&&((d(down,{x:65,y:150})<55&&d(point,{x:240,y:165})<100&&dragging)||(opts.save.settings.assist&&!dragging&&d(point,{x:240,y:165})<105)))targetDone(1);
      else if(phase===2&&!dragging&&point.x>105&&point.x<375&&point.y>55&&point.y<280)targetDone(2);
      else if(phase===4&&((d(down,{x:365,y:266})<52&&point.x<265&&point.y<175&&dragging)||(opts.save.settings.assist&&!dragging&&d(point,{x:365,y:266})<49))){peeling=true;sound();setStatus('从纸角缓缓揭起，拓片正在显现……');updateAction();}
    }
    if(!ceramic&&phase===3&&recipe.technique==='cicada'&&holdPointer===e.pointerId){paint(point,undefined,performance.now()-holdStart);sound();}
    if(holdStart&&!done&&((ceramic&&phase===1)))setStatus('再试一次：在亮起的位置持续按住2秒。');
    if(!ceramic&&phase===4&&!peeling)peel=0;
    resetInput();draw();
  }
  function wheelHandle():Point{return progress===0?{x:240,y:228}:{x:250,y:108};}
  function wheelTarget():Point{return progress===0?{x:240,y:77}:{x:330,y:108};}
  function trimTarget():Point{return progress===0?{x:205,y:95}:{x:282,y:237};}
  function moldTarget():Point{return progress===1?{x:141,y:177}:{x:338,y:177};}
  function drawAsset(url:string|undefined,x:number,y:number,w:number,h:number){const asset=image(url);if(!ctx||!ready(asset))return;const ratio=Math.min(w/asset.naturalWidth,h/asset.naturalHeight);const width=asset.naturalWidth*ratio,height=asset.naturalHeight*ratio;ctx.drawImage(asset,x+(w-width)/2,y+(h-height)/2,width,height);}
  function motionPoint(){return motion?.point??(activePointer!==null?current:null);}
  function motionAmount(){return motion?Math.sin(motion.elapsed/80)*(1-motion.elapsed/motion.duration):activePointer!==null?Math.sin(performance.now()/95):0;}
  function drawClay(base:HTMLImageElement,box:{x:number;y:number;w:number;h:number}){
    if(!ctx)return;
    const c=ctx,at=motionPoint(),wave=motionAmount();
    let lift=phase===1&&recipe.method==='wheel'&&progress===0?60:0;
    if(lift&&down&&current&&activePointer!==null)lift*=1-clamp((down.y-current.y)/151,0,1);
    const height=box.h-lift;
    // Narrow horizontal bands deform only the patch touched by the hand or knife.
    for(let y=0;y<base.naturalHeight;y+=4){
      const band=Math.min(4,base.naturalHeight-y),screenY=box.y+lift+y/base.naturalHeight*height;
      const local=at&&(phase===1||phase===2)?Math.exp(-(((screenY-at.y)/32)**2)):0;
      const inset=local*wave*(phase===2?3:7);
      c.drawImage(base,0,y,base.naturalWidth,band,box.x+inset,screenY,box.w-inset*2,band/base.naturalHeight*height+.35);
    }
    if(phase===2&&motion){
      const t=motion.elapsed/motion.duration;
      c.save();c.globalAlpha=1-t;c.strokeStyle='#f3c293';c.lineWidth=2;c.beginPath();c.arc(motion.point.x,motion.point.y+Math.sin(t*Math.PI*4)*6,24,.1,Math.PI*.9);c.stroke();
      c.fillStyle='#b77c54';for(let i=0;i<6;i++){const x=motion.point.x+(i-2.5)*9*(.5+t),y=motion.point.y+12+t*t*48+Math.sin(i)*7;c.fillRect(x,y,4,3);}c.restore();
    }
  }
  function drawPeel(box:{x:number;y:number;w:number;h:number}){
    if(!ctx)return;
    const c=ctx,result=image(workImage('print',recipe));
    if(peel>0&&ready(result)){
      // Clip the revealed work by a diagonal line travelling from bottom-right to top-left.
      const edge=2-2*peel,points:Point[]=[];
      const square=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
      for(let i=0;i<4;i++){const a=square[i],b=square[(i+1)%4],insideA=a.x+a.y>=edge,insideB=b.x+b.y>=edge;if(insideA)points.push(a);if(insideA!==insideB){const t=(edge-a.x-a.y)/(b.x+b.y-a.x-a.y);points.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});}}
      c.save();c.beginPath();points.forEach((p,i)=>i?c.lineTo(box.x+p.x*box.w,box.y+p.y*box.h):c.moveTo(box.x+p.x*box.w,box.y+p.y*box.h));c.closePath();c.clip();c.drawImage(result,box.x,box.y,box.w,box.h);c.restore();
      if(peel<.98){
        const a={x:box.x+clamp(edge-1,0,1)*box.w,y:box.y+clamp(edge,0,1)*box.h};
        const b={x:box.x+clamp(edge,0,1)*box.w,y:box.y+clamp(edge-1,0,1)*box.h};
        const curl=18*Math.sin(Math.PI*peel)+5;
        c.save();c.shadowColor='#31251e80';c.shadowBlur=9;c.shadowOffsetX=3;c.shadowOffsetY=4;c.fillStyle='#fff5d9';c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.quadraticCurveTo((a.x+b.x)/2-curl,(a.y+b.y)/2-curl,a.x-curl,a.y-curl);c.closePath();c.fill();c.shadowColor='transparent';c.strokeStyle='#b69c73';c.lineWidth=1.4;c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke();c.restore();
      }
    }
    if(!peeling&&!done){drawAsset(CRAFT_ART.corner,326,224,60,62);ring({x:365,y:266},false,'揭');line({x:350,y:250},{x:185,y:110});}
    const root=host.querySelector<HTMLElement>('.cf-root');if(root)root.dataset.cfPeel=peel.toFixed(2);
  }
  function draw(){
    if(!ctx||!canvas||choosing||phase===0||disposed)return;
    const c=ctx;c.clearRect(0,0,W,H);c.imageSmoothingEnabled=false;
    c.fillStyle='#745a3620';c.beginPath();c.ellipse(240,283,139,15,0,0,Math.PI*2);c.fill();
    const box=objectBox();
    if(ceramic){
      drawAsset(A.tools['木作操作台'],-10,226,500,132);
      drawAsset(A.tools[phase===1&&recipe.method==='slab'?'泥板与擀棒':'拉坯转盘'],177,236,126,100);
      const step=phase===1?'form':phase===2?'trim':'trim';
      const base=image(phase<4?A.ceramicSteps[recipe.shape??'bowl']?.[step]:workImage('ceramic',{...recipe,palette:'white',pattern:'plain'}));
      if(ready(base)){
        drawClay(base,box);
      }
      if((phase===3||phase===4)&&recipe.pattern!=='plain'){
        const pattern=image(patternImage(recipe)??undefined);
        if((patternPlaced||phase===4)&&ready(pattern)){const mask=image(shapeMask(recipe.shape??'bowl'));if(ready(mask)){const p=decorationCanvas.getContext('2d')!;p.clearRect(0,0,W,H);p.imageSmoothingEnabled=false;p.globalCompositeOperation='source-over';p.drawImage(pattern,box.x+appearance.patternOffset*box.w,box.y,box.w,box.h);p.globalCompositeOperation='destination-in';p.drawImage(mask,box.x,box.y,box.w,box.h);p.globalCompositeOperation='source-over';c.save();c.globalAlpha=.85;c.drawImage(decorationCanvas,0,0);c.restore();}}
        if(!patternPlaced&&phase===3){c.fillStyle='#fff4d7';c.fillRect(30,115,70,70);c.strokeStyle='#aa8b55';c.strokeRect(30,115,70,70);if(ready(pattern))c.drawImage(pattern,31,116,68,68);ring({x:65,y:150},false,'拖');ring({x:240,y:160},false,'放');if(activePointer!==null&&current&&down&&d(down,{x:65,y:150})<52&&ready(pattern)){c.globalAlpha=.7;c.drawImage(pattern,current.x-35,current.y-35,70,70);c.globalAlpha=1;}}
      }
    }else{
      drawAsset(CRAFT_ART.table,0,170,480,130);
      const paper=image(phase===2?CRAFT_ART.wetPaper:CRAFT_ART.paper);if(ready(paper))c.drawImage(paper,box.x,box.y,box.w,box.h);
      else{c.fillStyle='#f6eed7';c.fillRect(box.x,box.y,box.w,box.h);}
      const plate=image(A.printMasks[recipe.plate??'tile']);if(ready(plate)){c.save();c.globalAlpha=phase===1?.23:.1;c.fillStyle='#716750';c.drawImage(plate,box.x,box.y,box.w,box.h);c.restore();}
      drawAsset(CRAFT_ART.clamp,178,25,125,40);
      if(phase===1&&!done){c.fillStyle='#fff9e9';c.fillRect(30,110,70,82);c.strokeStyle='#c7b892';c.strokeRect(30,110,70,82);ring({x:65,y:150},false,'拖');ring({x:240,y:165},false,'放');if(activePointer!==null&&current&&down&&d(down,{x:65,y:150})<55){c.globalAlpha=.7;c.fillStyle='#fff9e9';c.fillRect(current.x-90,current.y-70,180,140);c.globalAlpha=1;}}
      if(phase===2){for(let i=0;i<progress;i++){c.fillStyle='#86b6bf66';c.beginPath();c.ellipse(190+i*90,155+i*35,37,28,0,0,Math.PI*2);c.fill();}if(!done)ring({x:240,y:160},false,'水');}
      if(phase===4)drawPeel(box);
    }
    if(grid&&maskCanvas&&paintCanvas&&((ceramic&&phase===4)||(!ceramic&&phase===3))){
      const p=paintCanvas.getContext('2d')!;p.clearRect(0,0,W,H);p.globalCompositeOperation='source-over';p.fillStyle=COLORS[ceramic?recipe.palette??'white':recipe.ink??'black'];
      p.globalAlpha=ceramic?.92:clamp(appearance.inkDepth+.35,.45,1);
      for(let i=0;i<grid.covered.length;i++)if(grid.covered[i])p.fillRect((i%grid.columns)*grid.cell,Math.floor(i/grid.columns)*grid.cell,grid.cell,grid.cell);
      p.globalAlpha=1;p.globalCompositeOperation='destination-in';p.drawImage(maskCanvas,0,0);p.globalCompositeOperation='source-over';c.save();c.globalCompositeOperation='multiply';c.drawImage(paintCanvas,0,0);c.restore();
    }
    if(ceramic){
      if(phase===1&&motionPoint()){
        const at=motionPoint()!,wave=motionAmount();
        drawAsset(A.tools[recipe.method==='pinch'?'捏塑手势':recipe.method==='mold'?'模印陶模':recipe.method==='slab'?'泥板与擀棒':'捏塑手势'],at.x-12,at.y-31+wave*7,95,78);
      }
      if(phase===2){const at=motionPoint();if(at){drawAsset(A.tools['利坯修刀'],at.x-18,at.y-25+motionAmount()*12,92,78);if(motion)ring({x:at.x,y:at.y+motionAmount()*8},true,'修');}else drawAsset(A.tools['利坯修刀'],308,166,95,83);}
      if(phase===3)drawAsset(A.tools['画坯笔'],316,112,104,93);
      if(phase===4){drawAsset(A.tools['施釉刷'],310,130,102,88);drawAsset(A.tools['釉碗'],370,225,78,68);}
    }else{
      if(phase===1)drawAsset(CRAFT_ART.paperStack,20,216,74,68);
      if(phase===2){drawAsset(CRAFT_ART.water,347,85,98,106);drawAsset(CRAFT_ART.drops,225,110,45,60);}
      if(phase===3){drawAsset(CRAFT_ART.ink,362,232,82,64);drawAsset(CRAFT_ART[recipe.technique==='rub'?'rub':'dab'],322,140,88,94);}
    }
    if(ceramic&&phase===1&&!done){
      if(recipe.method==='wheel'){ring(wheelHandle(),false,'按');ring(wheelTarget(),true,opts.save.settings.assist?'点':'到');line(wheelHandle(),wheelTarget());}
      else if(recipe.method==='pinch'){points.forEach((point,i)=>ring(point,i!==progress,i<progress?'✓':String(i+1)));}
      else if(recipe.method==='slab'||progress===0){ring({x:240,y:165},false,'按');if(holdStart){const ratio=clamp((performance.now()-holdStart)/2000,0,1);c.strokeStyle='#4c7450';c.lineWidth=6;c.beginPath();c.arc(240,165,39,-Math.PI/2,-Math.PI/2+Math.PI*2*ratio);c.stroke();}}
      else ring(moldTarget(),false,'划');
    }
    if(ceramic&&phase===2&&!done)ring(trimTarget(),false,'修');
    if(done){c.fillStyle='#42673f';c.font='bold 16px sans-serif';c.textAlign='center';c.fillText('这一步完成了',240,304);}
  }
  function ring(point:Point,quiet:boolean,label:string){if(!ctx)return;ctx.save();ctx.fillStyle=quiet?'#fff9e2aa':'#fff6dce8';ctx.strokeStyle=quiet?'#a39d7c':'#5e7d4d';ctx.lineWidth=quiet?1:3;ctx.beginPath();ctx.arc(point.x,point.y,quiet?18:24,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle=quiet?'#8b8267':'#45643d';ctx.font='bold 14px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,point.x,point.y);ctx.restore();}
  function line(from:Point,to:Point){if(!ctx)return;ctx.save();ctx.setLineDash([4,6]);ctx.strokeStyle='#6b805a';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();ctx.restore();}
  async function next(){
    if(!canContinue()||busy||disposed||finishDelivered)return;advanceRemaining=null;sound();
    if(choosing){choosing=false;render();return;}
    if(phase===4){
      busy=true;finishFailed=false;host.querySelector('.cf-error')!.textContent='';updateAction();
      try{await opts.onFinish({...recipe},{...appearance});finishDelivered=true;if(!disposed){busy=false;setStatus('制作完成，接下来为作品起名收藏。');updateAction();}}catch(error){if(!disposed){busy=false;finishFailed=true;host.querySelector('.cf-error')!.textContent=error instanceof Error?error.message:'暂时未能保存，请重试';setStatus('作品已完成，请重试提交后继续收藏。');updateAction();}}
      return;
    }
    phase++;if(ceramic&&(phase===3||phase===4)){choosing=true;selectedGroup=phase===3?'pattern':'palette';groups=[selectedGroup];}progress=0;done=false;grid=null;maskCanvas=null;paintCanvas=null;patternPlaced=false;render();
  }
  function animate(time:number){
    if(disposed)return;
    if(document.hidden){lastFrame=0;frame=requestAnimationFrame(animate);return;}
    const elapsed=lastFrame?Math.min(64,Math.max(0,time-lastFrame)):0;lastFrame=time;
    if(motion){motion.elapsed+=elapsed;if(motion.elapsed>=motion.duration)motion=null;}
    if(holdStart&&holdPointer!==null&&ceramic&&phase===1&&!done&&(recipe.method==='slab'||recipe.method==='mold'&&progress===0)&&time-holdStart>=2000){holdStart=0;holdPointer=null;pulse({x:240,y:165});if(recipe.method==='mold'){progress=1;setStatus(instruction());sound();}else targetDone(1);updateAction();}
    if(peeling){peel=Math.min(1,peel+elapsed/950);if(peel===1){peeling=false;progress=1;complete('拓片揭取完成，准备起名收藏……',700);}}
    if(advanceRemaining!==null&&activePointer===null&&!peeling){advanceRemaining-=elapsed;if(advanceRemaining<=0){advanceRemaining=null;void next();}}
    if(time-lastDraw>40){draw();lastDraw=time;}frame=requestAnimationFrame(animate);
  }
  document.addEventListener('visibilitychange',()=>{lastFrame=0;if(document.hidden){resetInput();if(!done&&!peeling){peel=0;setStatus(instruction());}}},{signal:lifetime.signal});
  render();frame=requestAnimationFrame(animate);
  return ()=>{disposed=true;maskToken++;lifetime.abort();stepEvents.abort();host.classList.remove('craft-body');dialog?.classList.remove('craft-dialog');cancelAnimationFrame(frame);resetInput();host.replaceChildren();};
}
