let ctx:AudioContext|undefined;let volume=.5;
export function setVolume(v:number){volume=Math.max(0,Math.min(1,v));}
export function tone(kind:'tap'|'success'|'bell'='tap'){
  if(!volume)return;
  try{
    ctx??=new AudioContext();void ctx.resume();
    const notes=kind==='success'?[523.25,659.25,783.99]:kind==='bell'?[783.99,1046.5]:[620];
    notes.forEach((f,i)=>{const o=ctx!.createOscillator(),g=ctx!.createGain(),t=ctx!.currentTime+i*.105;o.type=kind==='tap'?'triangle':'sine';o.frequency.setValueAtTime(f,t);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(volume*.13,t+.008);g.gain.exponentialRampToValueAtTime(.0001,t+.19);o.connect(g);g.connect(ctx!.destination);o.start(t);o.stop(t+.22);});
  }catch{/* 声音不可用时仍可游玩 */}
}

let music=.35,bus:GainNode|undefined,beat=0,started=false;
export function setMusic(v:number){
  music=Math.max(0,Math.min(1,v));
  if(bus&&ctx)bus.gain.setTargetAtTime(music,ctx.currentTime,.035);
}
const notes=[0,4,7,9,12,0,9,7,4,2,0,-5,0,0,null,null,7,9,14,12,9,7,4,2,4,7,2,0,-5,0,null,null];
function playBeat(){
  if(!ctx||!bus||ctx.state!=='running'||document.hidden||!music)return;
  const ac=ctx,out=bus,i=beat++%notes.length;
  const stage=document.querySelector('.cf-practice,.practice-root')!==null;
  const gain=document.querySelector('.cf-root') ? .6 : 1;
  function pluck(n:number,start:number,level:number){
    const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=293.66*2**(n/12);
    o.type=stage?'triangle':'sine';o.connect(g);g.connect(out);
    g.gain.setValueAtTime(0,start);g.gain.linearRampToValueAtTime(level*gain,start+.022);
    g.gain.exponentialRampToValueAtTime(.0001,start+1.7);o.start(start);o.stop(start+1.72);
  }
  const note=notes[i];if(note!==null){pluck(note,ac.currentTime,.135);pluck(note+12,ac.currentTime+.018,.022);}
  if(i%2===0)pluck([-12,-17,-15,-17,-12,-15,-17,-12][Math.floor(i/4)],ac.currentTime+.18,.09);
}
function startMusic(){
  if(started&&ctx?.state==='running')return;
  try{ctx??=new AudioContext();void ctx.resume();if(started)return;bus=ctx.createGain();bus.connect(ctx.destination);bus.gain.value=music;started=true;window.setInterval(playBeat,455);}catch{}
}
if(typeof window!=='undefined'){window.addEventListener('pointerdown',startMusic);window.addEventListener('keydown',startMusic);}
