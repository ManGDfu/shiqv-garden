import test from 'node:test';
import assert from 'node:assert/strict';
import {activityVisitorMotion,idleVisitorMotion,sampleWalk,spaceVisitors,type WalkPoint} from '../src/visitor-motion';
import type {VisitorPlan} from '../src/types';

const blocks=[
  {name:'戏台',x:430,y:375,w:195,h:175},
  {name:'展台一',x:677,y:423,w:81,h:49},{name:'展台二',x:815,y:423,w:82,h:49},
  {name:'展台三',x:677,y:517,w:81,h:48},{name:'展台四',x:815,y:517,w:82,h:48},
  {name:'南墙西侧',x:425,y:646,w:300,h:90},{name:'南墙东侧',x:870,y:646,w:270,h:90},
];
function clearPath(point:{x:number;y:number}){for(const b of blocks)assert(!(point.x>b.x&&point.x<b.x+b.w&&point.y>b.y&&point.y<b.y+b.h),`人物踩进${b.name}: ${point.x},${point.y}`);}
const plans:VisitorPlan[]=[
  {visitorId:'06',arrivalMs:100,jobStartMs:6000,jobEndMs:7500,target:'ceramic',watchedShow:false},
  {visitorId:'07',arrivalMs:400,jobStartMs:6000,jobEndMs:7500,target:'print',watchedShow:true},
  {visitorId:'11',arrivalMs:1000,jobStartMs:7500,jobEndMs:9000,target:'print',watchedShow:false},
];
test('活动访客沿地面经南门进入，不穿过展台或院墙，也没有阶段瞬移',()=>{
  for(const plan of plans){let prior:{x:number;y:number}|null=null,passedSouth=false,passedGate=false,inside=false;
    assert.equal(activityVisitorMotion(plan,plan.arrivalMs-1).visible,false);
    for(let time=plan.arrivalMs;time<19600;time+=10){
      const p=activityVisitorMotion(plan,time);clearPath(p);
      if(p.y>=748)passedSouth=true;
      if(p.y>=650&&p.y<=735){assert(passedSouth);assert(p.x>=730&&p.x<=855);passedGate=true;}
      if(p.y<600){assert(passedGate,'必须先经过主门才能到院内');inside=true;}
      if(prior)assert(Math.hypot(p.x-prior.x,p.y-prior.y)<3,'每10ms步行位移应小于3px');prior=p;
    }
    assert(inside);assert.equal(activityVisitorMotion(plan,19600).visible,false);
  }
});
test('常驻闲逛路线完整循环且活动时速度较快',()=>{
  let prior:ReturnType<typeof idleVisitorMotion>|null=null,inside=false,outside=false;
  for(let t=0;t<58000;t+=20){
    const p=idleVisitorMotion('06',t,0);clearPath(p);if(p.y<600&&p.x>425)inside=true;if(p.y>=748)outside=true;
    if(prior&&p.visible&&prior.visible)assert(Math.hypot(p.x-prior.x,p.y-prior.y)<3);prior=p;
  }
  assert(inside&&outside);assert.deepEqual(idleVisitorMotion('06',58000,0),idleVisitorMotion('06',0,0));
  const start=idleVisitorMotion('06',1000,0),normal=idleVisitorMotion('06',1020,0),fast=idleVisitorMotion('06',1020/1.5+20,0,true);
  assert(Math.hypot(fast.x-normal.x,fast.y-normal.y)>Math.hypot(normal.x-start.x,normal.y-start.y));
});
test('路线拐角按路程等速移动，行走朝向跟随道路',()=>{
  const path=[{x:0,y:0},{x:100,y:0},{x:100,y:50}];
  assert.deepEqual(sampleWalk(path,1/3),{x:50,y:0,direction:2});
  assert.deepEqual(sampleWalk(path,5/6),{x:100,y:25,direction:0});
  assert.deepEqual(sampleWalk(path,-1),{x:0,y:0,direction:2});
  assert.deepEqual(sampleWalk(path,2),{x:100,y:50,direction:0});
});
test('听戏主题来客先在戏台前驻足，再沿通道去工坊',()=>{
  const plan=plans[1],watch=activityVisitorMotion(plan,3300),experience=activityVisitorMotion(plan,6500);
  assert.equal(watch.state,'看戏');assert.equal(watch.moving,false);assert(watch.x<670&&watch.y>550);
  assert.equal(experience.state,'传拓体验');assert.equal(experience.moving,false);assert(experience.x>900&&experience.y<400);
});

test('两人迎面经过可短暂重叠，隐藏访客不触发避让',()=>{
  const base=idleVisitorMotion('06',5000,0),offsets:WalkPoint[]=[];
  for(let x=-40;x<=40;x++){
    const people=[{...base,x:790+x,y:490},{...base,x:790-x,y:490},{...base,x:790,y:490,visible:false}];
    assert.deepEqual(spaceVisitors(people,offsets,16),people);
  }
});

test('人群平滑散开并回到原路线，不能挤进展台或南墙',()=>{
  for(const spot of [{x:790,y:490},{x:674,y:450},{x:736,y:700}]){
    const people=Array.from({length:6},()=>({...idleVisitorMotion('06',5000,0),...spot}));
    const offsets:WalkPoint[]=[];
    let prev=people;
    for(let frame=0;frame<60;frame++){
      const next=spaceVisitors(people,offsets,16);
      next.forEach((p,i)=>{
        clearPath(p);
        assert(Math.hypot(p.x-prev[i].x,p.y-prev[i].y)<3);
        assert(Math.hypot(p.x-spot.x,p.y-spot.y)<=17);
      });
      prev=next;
    }
    if(spot.x===790)assert.equal(new Set(prev.map(p=>p.x)).size,6);
    for(let frame=0;frame<60;frame++)prev=spaceVisitors(people.slice(0,2),offsets,16);
    for(const p of prev)assert(Math.hypot(p.x-spot.x,p.y-spot.y)<.01);
  }
});
