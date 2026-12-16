import {ACTIVITY_TIMELINE as T} from './activity';
import type {VisitorPlan} from './types';

export type WalkPoint={x:number;y:number};
export type VisitorMotion=WalkPoint&{visible:boolean;moving:boolean;direction:number;state:string;bubble:string};
const gate:WalkPoint[]=[{x:800,y:758},{x:800,y:720},{x:800,y:650},{x:790,y:580}];
const court={x:790,y:580};
const station=(v:VisitorPlan)=>({x:v.target==='ceramic'?650:930,y:383});

/** Walk the drawn paths by distance, so corners never cause a position jump. */
export function sampleWalk(points:readonly WalkPoint[],fraction:number):WalkPoint&{direction:number}{
  if(points.length<2)return {...(points[0]??court),direction:0};
  const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y));
  let distance=Math.max(0,Math.min(1,fraction))*lengths.reduce((a,b)=>a+b,0);
  for(let i=0;i<lengths.length;i++){
    if(distance<=lengths[i]||i===lengths.length-1){
      const a=points[i],b=points[i+1],part=lengths[i]?distance/lengths[i]:1,dx=b.x-a.x,dy=b.y-a.y;
      return {x:a.x+dx*part,y:a.y+dy*part,direction:Math.abs(dx)>Math.abs(dy)?dx<0?1:2:dy<0?3:0};
    }
    distance-=lengths[i];
  }
  return {...points.at(-1)!,direction:0};
}

const tour=(p:WalkPoint):WalkPoint[]=>[p,{x:p.x,y:395},{x:790,y:395},{x:950,y:395},{x:950,y:493},{x:790,y:493},{x:650,y:493},{x:650,y:580},court];
const entrance=(id:string):WalkPoint[]=>[{x:Number.parseInt(id,10)%2?990:600,y:758},...gate];
const exit:WalkPoint[]=[court,...gate.slice(0,-1).reverse(),{x:1030,y:758}];

/** Visual timing is independent from the immutable activity reward schedule. */
export function activityVisitorMotion(v:VisitorPlan,t:number):VisitorMotion{
  const p=station(v),entryEnd=Math.min(v.arrivalMs+2500,v.jobStartMs-2200),audience={x:650,y:580};
  let route:WalkPoint[],fraction:number,state='行走',bubble='来小园逛逛';
  if(t<v.arrivalMs)return {...entrance(v.visitorId)[0],visible:false,moving:false,direction:0,state:'站立',bubble:''};
  if(t<entryEnd){route=[...entrance(v.visitorId),...(v.watchedShow?[audience]:[])];fraction=(t-v.arrivalMs)/(entryEnd-v.arrivalMs);bubble='今天很热闹！';}
  else if(v.watchedShow&&t<v.jobStartMs-2200)return {...audience,visible:true,moving:false,direction:1,state:'看戏',bubble:'这段唱腔真好听'};
  else if(t<v.jobStartMs){
    route=v.watchedShow?[audience,{x:650,y:493},{x:650,y:395},{x:p.x,y:395},p]:[court,{x:790,y:493},{x:790,y:395},{x:p.x,y:395},p];
    const approachStart=v.watchedShow?Math.max(entryEnd,v.jobStartMs-2200):entryEnd;fraction=(t-approachStart)/(v.jobStartMs-approachStart);
    bubble=v.watchedShow&&t<T.showEndMs?'听见戏台的声音了':v.target==='ceramic'?'去试试陶作':'去看看纸上纹理';
  }else if(t<v.jobEndMs){return {...p,visible:true,moving:false,direction:3,state:v.target==='ceramic'?'陶作体验':'传拓体验',bubble:v.target==='ceramic'?'慢慢修出好器形':'纹理拓出来了！'};}
  else if(t<T.exitStartMs){route=tour(p);fraction=(t-v.jobEndMs)/(T.exitStartMs-v.jobEndMs);bubble=t%5000<2600?'再看看院里的作品':'这里真舒服';}
  else{route=exit;fraction=(t-T.exitStartMs)/(T.hideAtMs-T.exitStartMs);bubble='下次再来！';}
  return {...sampleWalk(route,fraction),visible:t<T.hideAtMs,moving:true,state,bubble};
}

/** Familiar visitors wander without changing saves, discovery, income or unlocks. */
export function idleVisitorMotion(id:string,elapsed:number,index:number,festive=false):VisitorMotion{
  const speed=festive?1.5:1,time=((elapsed*speed+index*22500)%58000+58000)%58000;
  const outside:WalkPoint[]=[{x:402,y:514},{x:402,y:758},...gate];
  let route:WalkPoint[],fraction:number,bubble='好久没这样散步了';
  if(time<11000){route=outside;fraction=time/11000;bubble='到园里歇一歇';}
  else if(time<45000){route=tour(court);fraction=(time-11000)/34000;bubble=['这件作品真有意思','慢慢逛，不着急','院子里真清静'][Math.floor(time/6000)%3];}
  else{route=exit;fraction=(time-45000)/11000;bubble='改天再来坐坐';}
  return {...sampleWalk(route,fraction),visible:time<56000,moving:true,state:'行走',bubble};
}
