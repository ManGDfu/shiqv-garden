import type {PerformanceId} from './types';
import {A,getActor} from './assets';
import {PRACTICE_ART as ART} from './practice-art';
import './practice.css';

type Input='tap'|'left'|'right'|'up'|'down';
export interface PracticeOptions {performanceId:PerformanceId;assist:boolean;onFinish:(stars:number,hits:number)=>void|Promise<void>;onCancel:()=>void;onSound?:()=>void;}
const INPUTS:Input[]=['tap','tap','tap','tap','left','right','up','down'];
const SYMBOL:Record<Input,string>={tap:'轻点',left:'左',right:'右',up:'上',down:'下'};
const PICTURE:Record<Input,string>={tap:'●',left:'←',right:'→',up:'↑',down:'↓'};

/** A pausable performance clock, independent from animations and wall time. */
export function mountPractice(host:HTMLElement,opts:PracticeOptions):()=>void {
  const dialog=host.closest<HTMLElement>('.modal-dialog');if(dialog){host.classList.add('practice-body');dialog.classList.add('practice-dialog');}
  const lifetime=new AbortController();let viewEvents=new AbortController();
  const interval=opts.assist?1500:1000,windowMs=opts.assist?400:250;
  let phase:'ready'|'demo'|'playing'|'result'='ready',elapsed=0,lastTime=0,frame=0,disposed=false,paused=false;
  let results:Array<boolean|null>=Array.from({length:8},()=>null),lastBeat=-1,submitted=false,drawnBeat=-1,musicianFrame=-1,feedback='';
  let touch:{id:number;x:number;y:number}|null=null;
  const title=opts.performanceId==='huangmei'?'黄梅戏':'傩舞';
  const sheet=(A as unknown as {actorSheets?:Record<string,string>}).actorSheets?.[opts.performanceId];
  const actorUrl=sheet??getActor(opts.performanceId);
  function sound(){opts.onSound?.();}
  function feedbackText(text:string){feedback=text;const el=host.querySelector('[data-pr-feedback]');if(el)el.textContent=text;}
  function onPause(){paused=!paused;lastTime=performance.now();updatePause();}
  function updatePause(){
    const overlay=host.querySelector<HTMLElement>('.pr-paused');if(overlay)overlay.hidden=!paused;
    const button=host.querySelector<HTMLElement>('[data-pr-pause]');if(button)button.textContent=paused?'继续排练':'暂停';
    host.querySelector('.pr-root')?.classList.toggle('pr-is-paused',paused);
    host.querySelectorAll<HTMLButtonElement>('[data-pr-input]').forEach(b=>b.disabled=paused||phase!=='playing');
  }
  function render(){
    viewEvents.abort();viewEvents=new AbortController();drawnBeat=-1;musicianFrame=-1;
    host.innerHTML=`<section class="pr-root pr-${phase}" aria-label="${title}排练戏台"><div class="pr-stage" aria-label="戏台操作区"><img class="pr-light" src="${ART.spotlight}" alt="" draggable="false"><img class="pr-floor-shadow" src="${ART.shadow}" alt="" draggable="false"><div class="pr-actor" role="img" aria-label="${title}动作示意"></div><div class="pr-musician" role="img" aria-label="侧幕乐师"></div><div class="pr-stage-prompt" data-pr-prompt>${phase==='ready'?'准备开场':phase==='result'?'谢幕':'听节拍'}</div><div class="pr-paused" hidden><strong>排练已暂停</strong><span>点右上角“继续排练”接着练习</span></div></div><header class="pr-header"><div class="pr-heading pr-paper"><h2>${title} · 八拍排练</h2><p class="pr-caption">${phase==='ready'?'先看示范，再跟着八拍练习':phase==='demo'?'先看四拍示范，暂时不用操作':phase==='playing'?'跟上亮起的鼓点，完成八拍动作':'本次排练完成'}${opts.assist?' · 辅助节奏':''}</p></div><div class="pr-header-actions">${phase==='demo'||phase==='playing'?'<button class="pr-small-button" data-pr-pause>暂停</button>':''}<button class="pr-small-button" data-pr-exit>返回小园</button></div></header><div class="pr-content" data-pr-content></div><p class="pr-error" role="alert"></p></section>`;
    const stage=host.querySelector<HTMLElement>('.pr-stage')!;stage.style.backgroundImage=`url("${A.stageRoom}")`;
    const actor=host.querySelector<HTMLElement>('.pr-actor')!;actor.style.backgroundImage=`url("${actorUrl}")`;actor.style.backgroundSize=sheet?'400% 100%':'contain';actor.style.backgroundPosition=sheet?'0% 0%':'center bottom';
    host.querySelector<HTMLElement>('.pr-musician')!.style.backgroundImage=`url("${ART.musician}")`;
    host.querySelector('[data-pr-exit]')!.addEventListener('click',opts.onCancel,{signal:viewEvents.signal});
    host.querySelector('[data-pr-pause]')?.addEventListener('click',onPause,{signal:viewEvents.signal});
    if(phase==='ready')renderReady();else if(phase==='result')renderResult();else renderPlaying();
    updatePause();
  }
  function renderReady(){
    host.querySelector('[data-pr-content]')!.innerHTML=`<div class="pr-ready-card pr-paper"><h3>排练准备</h3><div class="pr-intro"><p>先看四拍示范，再完成八拍练习。</p><div class="pr-move-preview" aria-label="前四拍轻点，后四拍左、右、上、下"><span>轻点 × 4</span><span>左</span><span>右</span><span>上</span><span>下</span></div><p>可点按钮，也可在舞台滑动。电脑可用空格和方向键。</p><p>命中4／6／8拍，获得1／2／3星。${opts.assist?'辅助模式每拍1.5秒。':'每拍1秒，提示亮起时操作。'}</p></div><div class="pr-actions"><button class="pr-primary" data-pr-start>开始四拍示范</button><span class="pr-help">动作与提示音为游戏示意</span></div></div>`;
    host.querySelector('[data-pr-start]')!.addEventListener('click',()=>{phase='demo';elapsed=0;lastTime=performance.now();lastBeat=-1;results=Array.from({length:8},()=>null);paused=false;sound();render();},{signal:viewEvents.signal});
  }
  function renderPlaying(){
    const demo=phase==='demo';
    host.querySelector('[data-pr-content]')!.innerHTML=`<div class="pr-beat-panel pr-paper"><h3>${demo?'看四拍示范':'跟上鼓点'}</h3><div class="pr-beats" aria-label="八拍动作">${INPUTS.map((input,index)=>`<span class="pr-beat" data-pr-beat="${index}"><img src="${ART.beat}" alt="" draggable="false"><span>${PICTURE[input]}</span><small>第${index+1}拍</small></span>`).join('')}</div><div class="pr-timing" aria-hidden="true"><span class="pr-timing-window"></span><span class="pr-timing-cursor"></span></div><div class="pr-input-row"><p class="pr-feedback" data-pr-feedback aria-live="polite">${demo?'先看示范，暂时不用操作。':'准备好，跟着亮起的拍点轻点。'}</p><div class="pr-controls" aria-label="排练输入"><button class="pr-control" data-pr-input="tap">轻点</button><button class="pr-control" data-pr-input="left" aria-label="向左">←</button><button class="pr-control" data-pr-input="right" aria-label="向右">→</button><button class="pr-control" data-pr-input="up" aria-label="向上">↑</button><button class="pr-control" data-pr-input="down" aria-label="向下">↓</button></div></div></div>`;
    const timingWindow=host.querySelector<HTMLElement>('.pr-timing-window');if(timingWindow){timingWindow.style.left=`${50-windowMs/interval*100}%`;timingWindow.style.width=`${windowMs/interval*200}%`;}
    host.querySelectorAll<HTMLButtonElement>('[data-pr-input]').forEach(button=>button.addEventListener('pointerdown',event=>{event.preventDefault();input(button.dataset.prInput as Input);},{signal:viewEvents.signal}));
    const stage=host.querySelector<HTMLElement>('.pr-stage')!;
    stage.addEventListener('pointerdown',event=>{if(phase!=='playing'||paused||touch)return;event.preventDefault();touch={id:event.pointerId,x:event.clientX,y:event.clientY};stage.setPointerCapture(event.pointerId);},{signal:viewEvents.signal});
    stage.addEventListener('pointerup',event=>{
      if(!touch||touch.id!==event.pointerId)return;event.preventDefault();const dx=event.clientX-touch.x,dy=event.clientY-touch.y;touch=null;
      const threshold=24*stage.getBoundingClientRect().width/480;
      if(Math.max(Math.abs(dx),Math.abs(dy))<threshold){input('tap');return;}
      if(Math.abs(dx)>Math.abs(dy)*1.5)input(dx<0?'left':'right');
      else if(Math.abs(dy)>Math.abs(dx)*1.5)input(dy<0?'up':'down');
      else feedbackText('沿一个方向清楚地滑动，再试下一拍。');
    },{signal:viewEvents.signal});
    stage.addEventListener('pointercancel',()=>{touch=null;},{signal:viewEvents.signal});
  }
  function renderResult(){
    const hits=results.filter(Boolean).length,stars=hits===8?3:hits>=6?2:hits>=4?1:0;
    const name=['再练一遍','整齐','有模有样','满堂彩'][stars];
    host.querySelector('[data-pr-content]')!.innerHTML=`<div class="pr-result pr-paper"><h3>本次排练 · ${name}</h3><div class="pr-stars" aria-label="${stars}星">${'★'.repeat(stars)+'☆'.repeat(3-stars)}</div><dl class="pr-score"><div><dt>剧种</dt><dd>${title}</dd></div><div><dt>命中鼓点</dt><dd>${hits} / 8 拍</dd></div></dl><p>${stars?'最好成绩只会提高，首次达到1星可得5园币。':'至少命中4拍可获得1星，并开放相应听戏主题。'}</p><div class="pr-actions"><button class="pr-small-button" data-pr-retry>再练一次</button><button class="pr-primary" data-pr-save>${stars?'保存排练成绩':'结束本次排练'}</button></div></div>`;
    host.querySelector('[data-pr-retry]')!.addEventListener('click',()=>{phase='ready';elapsed=0;paused=false;submitted=false;render();},{signal:viewEvents.signal});
    host.querySelector('[data-pr-save]')!.addEventListener('click',async()=>{if(submitted)return;submitted=true;const button=host.querySelector<HTMLButtonElement>('[data-pr-save]');if(button)button.disabled=true;try{await opts.onFinish(stars,hits);if(!disposed){submitted=false;if(button)button.disabled=false;}}catch(error){if(!disposed){submitted=false;if(button)button.disabled=false;host.querySelector('.pr-error')!.textContent=error instanceof Error?error.message:'保存失败，请重试';}}},{signal:viewEvents.signal});
  }
  function input(type:Input){
    if(phase!=='playing'||paused)return;
    let nearest=-1,distance=Infinity;
    for(let i=0;i<8;i++){if(results[i]!==null)continue;const delta=Math.abs(elapsed-(i+1)*interval);if(delta<distance){distance=delta;nearest=i;}}
    if(nearest===-1)return;
    if(distance>windowMs){feedbackText(elapsed<(nearest+1)*interval?'稍等提示亮起，再做动作。':'这拍过去了，跟上下一拍。');return;}
    const hit=INPUTS[nearest]===type;results[nearest]=hit;sound();feedbackText(hit?'接住这一拍了！':`这一拍要${SYMBOL[INPUTS[nearest]]}，下一拍继续。`);updateBeats();
  }
  function updateBeats(){
    const now=phase==='demo'?Math.min(3,Math.floor(elapsed/interval)):Math.max(0,Math.min(7,Math.round(elapsed/interval)-1));
    host.querySelectorAll<HTMLElement>('[data-pr-beat]').forEach((el,i)=>{el.classList.toggle('pr-current',i===now&&results[i]===null);el.classList.toggle('pr-hit',results[i]===true);el.classList.toggle('pr-miss',results[i]===false);const state=results[i]===true?'hit':results[i]===false?'miss':'beat';if(el.dataset.prArt!==state){el.querySelector('img')!.src=ART[state];el.dataset.prArt=state;}});
    const cursor=host.querySelector<HTMLElement>('.pr-timing-cursor');if(cursor){const relative=((elapsed/interval+.5)%1)*100;cursor.style.left=`${relative}%`;}
    if(now!==drawnBeat){drawnBeat=now;const actor=host.querySelector<HTMLElement>('.pr-actor');if(actor){if(sheet)actor.style.backgroundPosition=`${[0,1,2,1,0,1,3,2][now]/3*100}% 0`;actor.style.filter=now%2?'brightness(1.08)':'none';}}
    const nextMusicianFrame=Math.floor(elapsed/200)%4;if(musicianFrame!==nextMusicianFrame){musicianFrame=nextMusicianFrame;const musician=host.querySelector<HTMLElement>('.pr-musician');if(musician)musician.style.backgroundPosition=`${musicianFrame/3*100}% 0`;}
    const prompt=host.querySelector('[data-pr-prompt]');if(prompt)prompt.textContent=phase==='demo'?`示范 · ${SYMBOL[INPUTS[Math.min(3,Math.floor(elapsed/interval))]]}`:elapsed<interval-windowMs?'准备':SYMBOL[INPUTS[now]];
  }
  function tick(time:number){
    if(disposed)return;
    const delta=lastTime?Math.max(0,Math.min(100,time-lastTime)):0;lastTime=time;
    if(!paused&&!document.hidden&&(phase==='demo'||phase==='playing')){
      elapsed+=delta;
      const beat=phase==='demo'?Math.floor(elapsed/interval):Math.floor(elapsed/interval)-1;
      if(beat>=0&&beat!==lastBeat&&beat<(phase==='demo'?4:8)){lastBeat=beat;sound();}
      if(phase==='demo'&&elapsed>=4*interval){phase='playing';elapsed=0;lastBeat=-1;render();feedbackText('轮到你了，听节拍，先轻点四次。');}
      else if(phase==='playing'){
        for(let i=0;i<8;i++)if(results[i]===null&&elapsed>(i+1)*interval+windowMs){results[i]=false;feedbackText('没关系，跟上下一拍。');}
        if(elapsed>=8*interval+windowMs+400){phase='result';paused=false;render();}
      }
      if(phase!=='result')updateBeats();
    }
    frame=requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&(phase==='demo'||phase==='playing')){paused=true;touch=null;updatePause();}lastTime=performance.now();},{signal:lifetime.signal});
  window.addEventListener('keydown',event=>{if(event.repeat)return;const target=event.target instanceof HTMLElement?event.target.closest('button'):null;if(target&&!target.hasAttribute('data-pr-input'))return;const map:Record<string,Input>={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',' ':'tap',Enter:'tap'};if(map[event.key]&&phase==='playing'&&!paused){event.preventDefault();input(target&&(event.key===' '||event.key==='Enter')?target.dataset.prInput as Input:map[event.key]);}},{signal:lifetime.signal});
  render();lastTime=performance.now();frame=requestAnimationFrame(tick);
  return ()=>{disposed=true;cancelAnimationFrame(frame);lifetime.abort();viewEvents.abort();host.classList.remove('practice-body');dialog?.classList.remove('practice-dialog');touch=null;host.replaceChildren();};
}
