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
