import {ACTIVITY_TIMELINE as T} from './activity';
import type {VisitorPlan} from './types';

export type WalkPoint={x:number;y:number};
export type VisitorMotion=WalkPoint&{visible:boolean;moving:boolean;direction:number;state:string;bubble:string};
const gate:WalkPoint[]=[{x:800,y:758},{x:800,y:720},{x:800,y:650},{x:790,y:580}];
const court={x:790,y:580};
const laneOf=(v:VisitorPlan)=>Math.max(0,Math.min(3,Math.round((v.arrivalMs-T.arrivalStartMs)/T.arrivalGapMs)));
const station=(v:VisitorPlan)=>({x:(v.target==='ceramic'?635:930)+laneOf(v)*35,y:384});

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
  const lane=laneOf(v),p=station(v),aisle=762+lane*15,entryEnd=Math.min(v.arrivalMs+2500,v.jobStartMs-2200),audience={x:640+lane%2*26,y:569+Math.floor(lane/2)*28};
  const leave=T.exitStartMs+lane*410;
  const finish={x:747+lane*34,y:592};
  const via={x:aisle,y:580};
  const arrive=[entrance(v.visitorId)[0],{x:finish.x,y:758},{x:finish.x,y:650},{x:finish.x,y:592},via];
  let route:WalkPoint[],fraction:number,state='行走',bubble='来小园逛逛';
  if(t<v.arrivalMs)return {...entrance(v.visitorId)[0],visible:false,moving:false,direction:0,state:'站立',bubble:''};
  if(t<entryEnd){route=[...arrive,...(v.watchedShow?[audience]:[])];fraction=(t-v.arrivalMs)/(entryEnd-v.arrivalMs);bubble='今天很热闹！';}
  else if(v.watchedShow&&t<v.jobStartMs-2200)return {...audience,visible:true,moving:false,direction:1,state:'看戏',bubble:'这段唱腔真好听'};
  else if(t<v.jobStartMs){
    route=v.watchedShow?[audience,{x:650,y:493},{x:650,y:395},{x:p.x,y:395},p]:[via,{x:aisle,y:493},{x:aisle,y:395},{x:p.x,y:395},p];
    const approachStart=v.watchedShow?Math.max(entryEnd,v.jobStartMs-2200):entryEnd;fraction=(t-approachStart)/(v.jobStartMs-approachStart);
    bubble=v.watchedShow&&t<T.showEndMs?'听见戏台的声音了':v.target==='ceramic'?'去试试陶作':'去看看纸上纹理';
  }else if(t<v.jobEndMs){return {...p,visible:true,moving:false,direction:3,state:v.target==='ceramic'?'陶作体验':'传拓体验',bubble:v.target==='ceramic'?'慢慢修出好器形':'纹理拓出来了！'};}
  else if(t<leave){
    const side=v.target==='ceramic'?640:947,mid=482+lane*7;
    route=[p,{x:p.x,y:401},{x:side,y:401},{x:side,y:mid},{x:aisle,y:mid},{x:aisle,y:592},finish];
    const part=(t-v.jobEndMs)/(leave-v.jobEndMs);
    fraction=part<.36 ? part*1.4 : part<.55 ? .504 : .504+(part-.55)*.496/.45;
    if(part>=.36&&part<.55)state='参观';bubble=t%5000<2600?'再看看院里的作品':'这里真舒服';}
  else{route=[finish,{x:finish.x,y:758},{x:lane%2?990:615,y:758}];fraction=(t-leave)/(T.hideAtMs-leave);bubble='下次再来！';}
  return {...sampleWalk(route,fraction),visible:t<T.hideAtMs,moving:state==='行走',state,bubble};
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

// Distinct stopping bays keep the audience, display aisles and shop entrance clear.
const bays=[
 [646,457,650,400,'参观','慢慢看一看'],
 [972,560,1003,570,'休息','歇一会儿'],
 [930,468,943,412,'参观','这件真好看'],
 [733,398,820,398,'参观','好细的花纹'],
 [1000,520,1052,523,'站立','来看看杂货铺'],
 [671,582,710,575,'休息','坐一坐吧']
] as const;
export function stroll(index:number,t:number,seed:number):VisitorMotion{
 const [x,y,bx,by,pose,text]=bays[index],delay=(seed%800)+index*350;
 const home=16600+index*180;
 const elapsed=Math.max(0,Math.min(t,home)-delay),period=4800+(seed>>>(index*3))%2000;
 const u=(elapsed%period)/period,stop=u>.32&&u<.75;
 const k=u<.32?u/.32:u<.75?1:(1-u)/.25;
 const from={x:x+(bx-x)*k,y:y+(by-y)*k};

 const wait=index===4&&stop&&t<8000;
 if(t>home){
   const line=y<420?400:y<490?490:585,side=x<800?650:949;
   const route=[from,{x:from.x,y:line},{x:side,y:line},{x:side,y:585},{x:751+index*19,y:585},{x:751+index*19,y:758}];
   return {...sampleWalk(route,(t-home)/2400),visible:t<home+2400,moving:true,state:'行走',bubble:'下次见'};
 }
 return {...from,visible:t>=delay,moving:!stop,direction:stop?0:Math.abs(bx-x)>Math.abs(by-y)?(u<.32?2:1):(u<.32?3:0),state:stop?pose:'行走',bubble:wait?'还没轮到我':text};
}

// A pair can pass freely. Fade in a small, stable offset as a third person approaches.
function walkable(x:number,y:number){
  if(y>640&&y<740)return x>=735&&x<=856;
  if(y<555&&(x<629||x>1060))return false;
  if((y>419&&y<475||y>513&&y<568)&&(x>674&&x<762||x>812&&x<900))return false;
  return y>=376&&y<=778;
}

export function spaceVisitors(people:VisitorMotion[],offsets:WalkPoint[],delta:number){
  return people.map((p,i)=>{
    if(!p.visible){offsets[i]={x:0,y:0};return p;}
    let nearest=Infinity,second=Infinity;
    for(const q of people){
      if(q===p||!q.visible)continue;
      const d=Math.hypot((q.x-p.x)/38,(q.y-p.y)/32);
      if(d<nearest){second=nearest;nearest=d;}
      else if(d<second)second=d;
    }
    const k=Math.max(0,1-second);
    // Keep a consistent side even when people exchange places in the crowd.
    const angle=i*Math.PI*(3-Math.sqrt(5)),radius=17*k*k*(3-2*k);
    const prev=offsets[i]??{x:0,y:0},blend=1-Math.exp(-delta/105);
    const dx=prev.x+(radius*Math.cos(angle)-prev.x)*blend;
    const dy=prev.y+(radius*Math.sin(angle)-prev.y)*blend;
    // Clip the offset along the segment so a detour cannot cross a display or wall.
    const steps=Math.ceil(Math.hypot(dx,dy));
    let x=0,y=0;
    for(let n=1;n<=steps;n++){
      if(!walkable(p.x+dx*n/steps,p.y+dy*n/steps))break;
      x=dx*n/steps;y=dy*n/steps;
    }
    offsets[i]={x,y};
    return x||y?{...p,x:p.x+x,y:p.y+y}:p;
  });
}
