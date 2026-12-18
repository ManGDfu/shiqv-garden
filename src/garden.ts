import {drawFaces} from './eyes';
import {installed,outing,hash} from './seasons';
import Phaser from 'phaser';
import {A,displayPositions,gardenSpots,explorationSpots} from './assets';
import type {GameSave} from './types';
import {ACTIVITY_TIMELINE as TIMELINE} from './activity';
import {spaceVisitors,stroll,activityVisitorMotion,idleVisitorMotion,type VisitorMotion} from './visitor-motion';
import {workAppearanceKey,renderWorkAppearance} from './work-appearance';
import './scene-hotspots.css';

export interface GardenOptions {getState:()=>GameSave;getElapsed:()=>number;onAction:(action:string)=>void;onFrame:(delta:number)=>void}
type Mode='garden'|'street';
type MapPoint={x:number;y:number};
type MapTarget={button:HTMLButtonElement;point:MapPoint};
type SceneLayer={signature:string;objects:Phaser.GameObjects.GameObject[]};
export class GardenScene extends Phaser.Scene {
  private opts:GardenOptions;private layers=new Map<string,SceneLayer>();private collecting?:SceneLayer;private background?:Phaser.GameObjects.Image;private people=new Map<string,Phaser.GameObjects.Sprite>();private performer?:Phaser.GameObjects.Sprite;private mode:Mode='garden';private dragging=false;private moved=0;private prev={x:0,y:0};private zoomBase=1;
  private hotspotLayer?:HTMLDivElement;private targets:MapTarget[]=[];private cameraKey='';private following:string|null=null;
  private targetSignature='';private sceneMode:Mode|null=null;private offsets:MapPoint[]=[];private idleIds:string[]=[];private bubbles=new Map<string,HTMLDivElement>();private ambientElapsed=0;private ready=false;
  private ambient:Array<{sprite:Phaser.GameObjects.Sprite;id:string;x:number;y:number;offset:number}>=[];
  constructor(opts:GardenOptions,private host?:HTMLElement){super('garden');this.opts=opts;}
  preload(){
    this.load.image('plant','assets/coll-plant.webp');
    for(const key of ['bench','flowers'])this.load.svg(key,'moods/'+key+'.svg');
    this.load.image('garden',A.garden);this.load.image('street',A.street);
    for(const [key,a] of Object.entries(A.buildingOverlays))this.load.image('building-'+key,a.url);
    for(const a of A.cleaning)this.load.image(a.id,a.url);
    A.corners.forEach((a,i)=>this.load.image('corner-'+i,a.url));
    for(const [id,a]of Object.entries(A.buildingDoors))this.load.image('door-'+id,a.url);
    A.foreground.forEach((a,i)=>this.load.image('front-'+i,a.url));
    for(const [id,url]of Object.entries(A.actorSheets))this.load.spritesheet('show-'+id,url,{frameWidth:384,frameHeight:448});
    for(const [id,s]of Object.entries(A.sprites))this.load.spritesheet('person-'+id,s.url,{frameWidth:s.frameWidth,frameHeight:s.frameHeight});
    this.load.on('loaderror',(file:{key:string})=>console.warn('素材加载失败',file.key));
    const bar=this.add.graphics();this.load.on('progress',(p:number)=>{bar.clear().fillStyle(0x243d2e).fillRect(0,0,this.scale.width,this.scale.height).fillStyle(0xd9bc74).fillRect(40,this.scale.height/2,Math.max(0,this.scale.width-80)*p,4);});
    this.load.once('complete',()=>bar.destroy());
  }
  create(){
    for(const [id,m] of Object.entries(A.sprites)){
      const key='person-'+id;if(!this.textures.exists(key))continue;
      const src=this.textures.get(key).getSourceImage() as HTMLImageElement;
      const sheet=drawFaces(id,src,m.frameWidth,m.frameHeight);
      this.textures.addSpriteSheet('face-'+id,sheet as unknown as HTMLImageElement,{frameWidth:m.frameWidth,frameHeight:m.frameHeight});
    }
    this.ready=true;this.events.once('shutdown',()=>this.ready=false);
    if(this.host){this.hotspotLayer=document.createElement('div');this.hotspotLayer.className='scene-hotspots';this.hotspotLayer.setAttribute('role','group');this.hotspotLayer.setAttribute('aria-label','场景中的互动地点');this.host.append(this.hotspotLayer);this.events.once('shutdown',()=>this.hotspotLayer?.remove());this.events.once('destroy',()=>this.hotspotLayer?.remove());}
    // Only the gate canopy is re-drawn in front of people; the rest of the
    // original map remains one cached image. Walkers can pass under the gate.
    if(!this.textures.exists('gate-canopy')){const gate=this.textures.createCanvas('gate-canopy',230,80);if(gate){gate.context.drawImage(this.textures.get('garden').getSourceImage() as HTMLImageElement,680,580,230,80,0,0,230,80);gate.refresh();}}
    this.cameras.main.setBackgroundColor('#2e4937');this.resize();
    this.scale.on('resize',()=>this.resize());
    this.input.on('pointerdown',(p:Phaser.Input.Pointer)=>{this.dragging=true;this.moved=0;this.prev={x:p.x,y:p.y};});
    this.input.on('pointermove',(p:Phaser.Input.Pointer)=>{if(this.mode==='street'||!this.dragging||!p.isDown)return;const dx=p.x-this.prev.x,dy=p.y-this.prev.y;this.moved+=Math.abs(dx)+Math.abs(dy);if(this.moved>8){this.followVisitor(null);this.cameras.main.scrollX-=dx/this.cameras.main.zoom;this.cameras.main.scrollY-=dy/this.cameras.main.zoom;}this.prev={x:p.x,y:p.y};});
    this.input.on('pointerup',()=>{this.dragging=false;});this.input.on('pointerupoutside',()=>{this.dragging=false;});
    this.refresh();
  }
  private coverZoom(){return Math.max(this.scale.width/1600,this.scale.height/960);}
  resize(){if(!this.cameras?.main)return;this.zoomBase=this.mode==='street'?Math.min(this.scale.width/960,this.scale.height/540):Math.max(this.coverZoom(),Math.min(this.scale.width/1000,this.scale.height/640));this.cameras.main.setZoom(this.zoomBase);this.cameras.main.roundPixels=this.mode!=='street';if(this.mode==='street')this.cameras.main.removeBounds();else this.cameras.main.setBounds(0,0,1600,960);this.center();if(this.sys.isActive())this.refresh();}
  center(){this.followVisitor(null);this.cameras.main.centerOn(this.mode==='garden'?800:480,this.mode==='garden'?530:270);}
  setMode(mode:Mode){if(this.mode===mode)return;this.followVisitor(null);this.mode=mode;this.resize();}
  followVisitor(id:string|null){
    this.cameras?.main?.stopFollow();this.following=null;
    if(!id||this.mode!=='garden')return false;
    const person=this.people.get(id);if(!person)return false;
    this.following=id;this.cameras.main.startFollow(person,true,.08,.08);return true;
  }
  zoom(amount:number){if(this.mode==='street')return;this.cameras.main.setZoom(Phaser.Math.Clamp(this.cameras.main.zoom+amount*this.zoomBase,Math.max(this.coverZoom(),this.zoomBase*.8),this.zoomBase*1.8));}
  private keep<T extends Phaser.GameObjects.GameObject>(o:T):T{this.collecting?.objects.push(o);return o;}
  private layer(name:string,signature:string,build:()=>void){
    const old=this.layers.get(name);if(old?.signature===signature)return;
    old?.objects.forEach(o=>o.destroy());const next={signature,objects:[] as Phaser.GameObjects.GameObject[]};this.layers.set(name,next);
    this.collecting=next;build();this.collecting=undefined;
  }
  private clearLayers(){this.cameras.main.stopFollow();for(const layer of this.layers.values())layer.objects.forEach(o=>o.destroy());this.layers.clear();this.people.clear();this.ambient=[];this.performer=undefined;this.clearBubbles();}
  private clearBubbles(){for(const bubble of this.bubbles.values())bubble.remove();this.bubbles.clear();}
  private addPerson(id:string){
    const source=id.split(':')[0],meta=A.sprites[source],key='face-'+source;if(!meta||!this.textures.exists(key))return;
    const sp=this.keep(this.add.sprite(800,758,key,0).setVisible(false).setOrigin(meta.anchorX/meta.frameWidth,meta.anchorY/meta.frameHeight));
    sp.setInteractive({useHandCursor:true});sp.on('pointerup',()=>{if(this.input.enabled&&this.moved<12)this.opts.onAction(id.includes(':')?'stroll:'+source:'visitor:'+id);});this.people.set(id,sp);
    if(this.hotspotLayer){const bubble=document.createElement('div');bubble.className='scene-visitor-bubble';bubble.dataset.visitorBubble=id;bubble.setAttribute('aria-hidden','true');bubble.hidden=true;this.hotspotLayer.append(bubble);this.bubbles.set(id,bubble);}
  }
  private target(point:MapPoint,action:string,label:string,css:string,html:string){
    if(!this.hotspotLayer)return;
    const button=document.createElement('button');button.type='button';button.className='scene-hotspot '+css;button.innerHTML=html;button.dataset.sceneAction=action;button.setAttribute('aria-label',label);button.title=label;
    button.addEventListener('click',()=>{if(!this.input.enabled)return;this.opts.onAction(action);});
    this.hotspotLayer.append(button);this.targets.push({button,point});
  }
  private streetPin(point:MapPoint,id:string,name:string,available:boolean,done:boolean){
    if(outing(this.opts.getState())?.[0]===id){name+=' · 见闻';done=false;available=true;}
    const state=id==='garden'?'home':done?'recorded':available?'ready':'locked';
    const status=id==='garden'?'回到小园':done?'线索已记录':available?'发现线索':'线索尚未开放，点击查看条件';
    this.target(point,id==='garden'?'garden':'explore:'+id,`${name}，${status}`,'scene-pin scene-pin-'+state,`<img src="assets/scene-${state}.webp" alt=""><span class="scene-pin-label">${name}</span>`);
  }
  private positionTargets(){
    if(!this.hotspotLayer)return;
    const camera=this.cameras.main,key=[camera.scrollX,camera.scrollY,camera.zoom,camera.width,camera.height].join(':');if(key===this.cameraKey)return;this.cameraKey=key;
    this.hotspotLayer.style.setProperty('--scene-unit',String(camera.zoom));
    for(const {button,point}of this.targets){
      // Camera zoom is centered on its viewport; these coordinates match the
      // Phaser world projection even when the street has pillar/letterboxing.
      const x=camera.width/2+(point.x-camera.scrollX-camera.width/2)*camera.zoom;
      const y=camera.height/2+(point.y-camera.scrollY-camera.height/2)*camera.zoom;
      button.style.left=x+'px';button.style.top=y+'px';button.hidden=x<0||y<0||x>camera.width||y>camera.height;
    }
  }
  refresh(){
    if(!this.ready||!this.add||!this.textures?.exists('garden'))return;
    const s=this.opts.getState(),allClean=s.cleanedZones.length===3;
    if(this.sceneMode!==this.mode){
      this.clearLayers();this.sceneMode=this.mode;this.targetSignature='';
      if(this.background)this.background.setTexture(this.mode);else this.background=this.add.image(0,0,this.mode).setOrigin(0).setDepth(-100);
    }
    if(this.mode==='street'){
      const n=Object.values(s.visitors).filter(v=>v.firstSeen).length;
      const signature=JSON.stringify([s.cleanedZones,s.explorationDone,n,s.lastOuting,s.completedSessions]);
      if(this.targetSignature!==signature){
        this.hotspotLayer?.replaceChildren();this.targets=[];this.targetSignature=signature;this.cameraKey='';
        this.streetPin({x:282,y:117},'garden','拾趣小园',true,false);
        this.streetPin(explorationSpots.EX01,'EX01','街角纸铺',allClean&&n>=3,s.explorationDone.includes('EX01'));
        this.streetPin(explorationSpots.EX02,'EX02','日用百货',allClean,s.explorationDone.includes('EX02'));
        this.streetPin(explorationSpots.EX03,'EX03','河边老树',allClean,s.explorationDone.includes('EX03'));
        this.streetPin(explorationSpots.EX04,'EX04','旧戏台遗址',allClean&&n>=5&&s.claimedRewardKeys.includes('first_print'),s.explorationDone.includes('EX04'));
      }
      this.layer('street-people','street',()=>{
        for(const [id,x,y,offset]of [['06',414,276,0],['07',910,367,4000]]as const){const meta=A.sprites[id];if(!meta||!this.textures.exists('person-'+id))continue;const sprite=this.keep(this.add.sprite(x,y,'face-'+id,0).setOrigin(meta.anchorX/meta.frameWidth,meta.anchorY/meta.frameHeight).setScale(.62).setDepth(y));this.ambient.push({sprite,id,x,y,offset});}
      });
      this.positionTargets();return;
    }
    this.layer('buildings',JSON.stringify([s.restoredBuildings,s.activeRun?.snapshot.activeWorkshops]),()=>{
      for(const id of ['CERAMIC','PRINT','STAGE']){
        const key=s.restoredBuildings.includes(id as never)?id+'_restored':id,a=A.buildingOverlays[key];
        if(a&&this.textures.exists('building-'+key))this.keep(this.add.image(a.x,a.y,'building-'+key).setOrigin(0).setDepth(10));
      }
      if(s.activeRun)for(const kind of s.activeRun.snapshot.activeWorkshops){const id=kind==='ceramic'?'CERAMIC':'PRINT',a=A.buildingDoors[id];if(a)this.keep(this.add.image(a.x,a.y,'door-'+id).setOrigin(0).setDepth(11));}
    });
    this.layer('furnishings',s.claimedRewardKeys.join(','),()=>{
      for(const [key,x,y,w,h] of [['plant',637,575,38,42],['bench',1003,590,64,44],['flowers',938,592,48,34]] as const){
        if(installed(s,key))this.keep(this.add.image(x,y,key).setOrigin(.5,1).setDisplaySize(w,h).setDepth(y));
      }
    });
    this.layer('clutter',s.cleanedZones.join(','),()=>{
      // These corner images are also rubbish overlays, not finished scenery.
      // Each belongs to a cleaning zone; leaving all three on covered the
      // clean base map with the same boards and branches forever.
      A.corners.forEach((a,i)=>{if(!s.cleanedZones.includes(['clean_a','clean_b','clean_c'][i]))this.keep(this.add.image(a.x,a.y,'corner-'+i).setOrigin(0).setDepth(15));});
      for(const a of A.cleaning)if(!s.cleanedZones.includes(a.id))this.keep(this.add.image(a.x,a.y,a.id).setOrigin(0).setDepth(20));
    });
    for(const [slot,pos]of Object.entries(displayPositions)){
      const id=s.displaySlots[slot],work=id?s.works[id]:null,key=work?workAppearanceKey(work):'';
      this.layer('slot-'+slot,key,()=>{
        if(!work)return;const layer=this.layers.get('slot-'+slot)!;
        const create=()=>{
          if(!this.sys.isActive()||this.mode!=='garden'||this.layers.get('slot-'+slot)!==layer)return;
          const im=this.add.image(pos.x,pos.y,key).setOrigin(.5,1).setDepth(pos.y);im.setDisplaySize(52,52);layer.objects.push(im);
        };
        if(this.textures.exists(key))create();else void renderWorkAppearance(work).then(canvas=>{
          if(!this.sys.isActive())return;if(!this.textures.exists(key))this.textures.addCanvas(key,canvas);create();
        }).catch(()=>{if(this.sys.isActive())console.warn('陈列作品暂未绘制完成',slot);});
      });
    }
    const targetSignature=JSON.stringify([s.cleanedZones,s.restoredBuildings,Boolean(s.activeRun),s.claimedRewardKeys]);
    if(this.targetSignature!==targetSignature){
      // Preserve live visitor bubbles while reconciling only the map controls.
      for(const target of this.targets)target.button.remove();this.targets=[];this.targetSignature=targetSignature;this.cameraKey='';
      for(const a of A.cleaning)if(!s.cleanedZones.includes(a.id))this.target({x:a.targetX,y:a.targetY},'clean:'+a.id,'清扫'+({clean_a:'门口落叶',clean_b:'院内杂草',clean_c:'小径碎屑'}[a.id]??'院地'),'scene-clean','<img src="assets/scene-broom.webp" alt="">');
      if(allClean&&!s.activeRun){const names={CERAMIC:'昌南陶舍',PRINT:'拓墨轩',STAGE:'小园戏台'};
        for(const id of ['CERAMIC','PRINT','STAGE'] as const){const p=gardenSpots[id],ready=s.restoredBuildings.includes(id);this.target({x:p.x,y:p.y+35},'building:'+id,names[id]+(ready?'，进入工坊':'，查看修缮'),'scene-door'+(ready?' scene-door-ready':''),`<span aria-hidden="true">${ready?'进':'修'}</span>`);}
      }
      if(allClean&&!s.activeRun){
        for(const [key,label,x,y] of [['plant','浇水',637,534],['bench','擦拭',1003,546],['flowers','修剪',938,552]] as const)
          if(installed(s,key))this.target({x,y},'yard:'+key,label,'scene-door scene-door-ready yard-action','<span>✦</span>');
      }
      if(allClean)this.target({x:1063,y:525},'shop','街口杂货铺，进入','scene-door scene-door-ready scene-shop','<span aria-hidden="true">进</span>');
    }
    const known=Object.entries(s.visitors).filter(([,visitor])=>visitor.firstSeen).map(([id])=>id),planned=s.activeRun?.visitorPlan.map(v=>v.visitorId)??[];
    const pool=[...new Set([...known,...planned])],salt=hash(s.activeRun?.seed??'');
    const count=s.activeRun?(s.restoredBuildings.includes('STAGE')?6:s.restoredBuildings.includes('PRINT')?4:3):Math.min(3,known.length);
    const idle=Array.from({length:count},(_,i)=>pool[(i+salt)%pool.length]+':'+i);
    const peopleSignature=JSON.stringify([s.activeRun?.runId??'idle',planned,idle]);
    this.layer('people',peopleSignature,()=>{
      this.cameras.main.stopFollow();this.people.clear();this.clearBubbles();this.offsets=[];this.idleIds=idle;
      for(const id of [...planned,...idle])this.addPerson(id);
      if(this.following&&!this.followVisitor(this.following))this.following=null;
    });
    this.layer('performer',s.activeRun?.snapshot.performanceId??'',()=>{
      this.performer=undefined;const performance=s.activeRun?.snapshot.performanceId;
      if(s.activeRun?.snapshot.themeId==='TH_STAGE'&&performance)this.performer=this.keep(this.add.sprite(526,490,'show-'+performance,0).setOrigin(.5,.98).setScale(.19).setDepth(490));
    });
    this.layer('foreground','garden',()=>{
      A.foreground.forEach((a,i)=>this.keep(this.add.image(a.x,a.y,'front-'+i).setOrigin(0).setDepth(a.y+(a.height??500))));
      if(this.textures.exists('gate-canopy'))this.keep(this.add.image(680,580,'gate-canopy').setOrigin(0).setDepth(720));
    });
    this.positionTargets();
  }
  private movePerson(id:string,p:VisitorMotion,time:number){
    const sp=this.people.get(id);if(!sp)return;sp.setPosition(p.x,p.y).setDepth(p.y).setVisible(p.visible);
    const meta=A.sprites[id.split(':')[0]],anim=meta.animations?.[p.state]??meta.animations?.['行走'];let frame=0;
    if(anim){const durations=anim.帧时长ms;let cursor=time%durations.reduce((a,b)=>a+b,0),index=0;while(index<durations.length-1&&cursor>=durations[index]){cursor-=durations[index];index++;}const cols=Math.round(sp.texture.source[0].width/meta.frameWidth);frame=p.direction*cols+anim.起始列+index;}
    if(sp.texture.has(String(frame)))sp.setFrame(frame);
    const bubble=this.bubbles.get(id);if(!bubble)return;
    const camera=this.cameras.main,screenX=camera.width/2+(p.x-camera.scrollX-camera.width/2)*camera.zoom,screenY=camera.height/2+(p.y-meta.frameHeight-9-camera.scrollY-camera.height/2)*camera.zoom;
    // The canopy also conceals speech while someone passes under it.
    const slot=id.includes(':')?Number(id.split(':')[1])+4:(this.opts.getState().activeRun?.visitorPlan.findIndex(x=>x.visitorId===id)??0);
    const windowMs=(time+slot*1270)%6500;
    bubble.hidden= !p.visible || (p.y>585&&p.y<730&&p.x>684&&p.x<914)||screenX<25||screenY<20||screenX>camera.width-25||screenY>camera.height||(windowMs>1140&&p.bubble!=='还没轮到我');
    if(!bubble.hidden){
      const mood=p.bubble==='还没轮到我'?'不满':p.moving?'平静':'开心';
      const showMood=!p.moving||Math.floor((time+slot*1270)/6500)%2===0;
      bubble.classList.toggle('mood',showMood);
      const token=showMood?mood:p.bubble;
      if(bubble.dataset.token!==token){bubble.dataset.token=token;bubble.style.backgroundImage=showMood?'url("moods/'+mood+'.png")':'';bubble.textContent=showMood?'':p.bubble;}
      bubble.style.transform=`translate(${Math.round(screenX)}px,${Math.round(screenY)}px) translate(-50%,-100%)`;}
  }
  update(_time:number,delta:number){
    this.opts.onFrame(Math.min(delta,250));this.positionTargets();
    if(this.mode==='street'){for(const actor of this.ambient){const time=(_time+actor.offset)%9000,p=time/4500,direction=p<1?1:-1,distance=(p<1?p:2-p)*22;actor.sprite.setPosition(actor.x+distance,actor.y+distance*.24).setDepth(actor.y+distance*.24);const cols=Math.round(actor.sprite.texture.source[0].width/A.sprites[actor.id].frameWidth),frame=(direction===1?2:1)*cols+2+Math.floor(_time/180)%6;if(actor.sprite.texture.has(String(frame)))actor.sprite.setFrame(frame);}return;}
    const run=this.opts.getState().activeRun,t=this.opts.getElapsed();
    if(this.performer)this.performer.setVisible(t>=TIMELINE.showStartMs&&t<TIMELINE.showEndMs).setFrame([0,1,2,1,0,1,3,2][Math.floor(Math.max(0,t-TIMELINE.showStartMs)/500)%8]);
    this.ambientElapsed=run?t:this.ambientElapsed+Math.min(delta,250);
    const people=(run?.visitorPlan??[]).map(v=>({id:v.visitorId,motion:activityVisitorMotion(v,t)}));
    this.idleIds.forEach((id,index)=>people.push({id,motion:run?stroll(index,t,hash(run.seed)):idleVisitorMotion(id,this.ambientElapsed,index,false)}));
    spaceVisitors(people.map(p=>p.motion),this.offsets,delta).forEach((p,i)=>this.movePerson(people[i].id,p,this.ambientElapsed));
  }
}
export function mountGarden(host:HTMLElement,opts:GardenOptions){
  const scene=new GardenScene(opts,host);
  const game=new Phaser.Game({type:Phaser.AUTO,parent:host,backgroundColor:'#304b37',pixelArt:true,roundPixels:true,antialias:false,scale:{mode:Phaser.Scale.RESIZE,width:host.clientWidth,height:host.clientHeight},scene:[scene],input:{activePointers:3},render:{transparent:false},audio:{noAudio:true}});
  // A portrait/landscape layout change also changes the sidebar's share of the
  // viewport. Observe the actual host so the canvas follows the final CSS size.
  let resizeFrame=0;
  const syncSize=()=>{
    cancelAnimationFrame(resizeFrame);
    resizeFrame=requestAnimationFrame(()=>{
      const width=host.clientWidth,height=host.clientHeight;
      if(game.isBooted&&width>0&&height>0&&(game.scale.width!==width||game.scale.height!==height))game.scale.resize(width,height);
    });
  };
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(syncSize):undefined;
  observer?.observe(host);
  if(!observer)window.addEventListener('resize',syncSize);
  game.events.once(Phaser.Core.Events.READY,syncSize);
  return{scene,destroy:()=>{observer?.disconnect();if(!observer)window.removeEventListener('resize',syncSize);cancelAnimationFrame(resizeFrame);game.destroy(true);}};
}
