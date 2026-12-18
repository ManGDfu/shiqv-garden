import {furniture,installed,decorIncome,incidents,outing,hash} from './seasons';
import type {ActivityRun, BuildingId, Command, GameSave, PerformanceId, Recipe, RunResult, ThemeId, WorkKind} from './types';
import {ACTIVITY_DURATION_MS, LEGACY_ACTIVITY_DURATION_MS, ACTIVITY_TIMELINE, legacyToActivityTime} from './activity';
import {APPROVED_KNOWLEDGE_IDS, BUILDINGS, KNOWLEDGE_IDS, OPTIONS, OPTION_BY_ID, SLOTS, THEMES, VISITORS, optionName} from './config';

const CLEAN_ZONES=['clean_a','clean_b','clean_c'];
const EVENTS=['EX01','EX02','EX03','EX04'];
const MESSAGE_IDS=['PH_PRINT_3','PH_STAGE_5'];
const PERFORMANCE_IDS=['huangmei','nuo'];
const CLUES=['CL_CERAMIC','CL_PRINT','CL_STAGE'];
const BUILDING_IDS=BUILDINGS.map(b=>b.id);
const SLOT_IDS=SLOTS.map(s=>s.id);
const VISITOR_IDS=VISITORS.map(v=>v.id);
const CERAMIC_GROUPS=['shape','method','palette','pattern'] as const;
const PRINT_GROUPS=['plate','ink','technique'] as const;
const END_MS=ACTIVITY_DURATION_MS;
const T=ACTIVITY_TIMELINE;
const MAX_COLLECTION=10_000;

function assert(condition:unknown,message:string):asserts condition {if(!condition)throw new Error(message);}
const unique=(a:string[])=>new Set(a).size===a.length;
const has=(s:GameSave,key:string)=>s.claimedRewardKeys.includes(key);
const restored=(s:GameSave,id:BuildingId)=>s.restoredBuildings.includes(id);
const allClean=(s:GameSave)=>CLEAN_ZONES.every(z=>s.cleanedZones.includes(z));
const id=()=>globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const append=(arr:string[],value:string)=>{if(!arr.includes(value))arr.push(value);};
const integer=(value:unknown,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value)&&Number(value)>=min&&Number(value)<=max;
function text(value:unknown,max:number,allowEmpty=false):string {
  assert(typeof value==='string','请输入文字。');
  const clean=value.replace(/[\p{Cc}]/gu,'').trim();
  const chars=Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(clean));
  assert((allowEmpty||chars.length>0)&&chars.length<=max,`文字长度须为${allowEmpty?'0':'1'}—${max}个字。`);
  return clean;
}
function reward(s:GameSave,key:string,coins=0) {if(!has(s,key)){s.claimedRewardKeys.push(key);s.coins+=coins;}}
function refresh(s:GameSave){
  if(uniqueVisitorCount(s)>=3)append(s.messages,'PH_PRINT_3');
  if(uniqueVisitorCount(s)>=5&&has(s,'first_print'))append(s.messages,'PH_STAGE_5');
  if(s.explorationDone.includes('EX03')&&restored(s,'PRINT'))append(s.unlockedOptions,'plate:leaf');
}
function unlockInitial(s:GameSave,kind:WorkKind){for(const o of OPTIONS)if(o.kind===kind&&o.initial)append(s.unlockedOptions,o.id);}
function available(s:GameSave){
  assert(s.handoverDone,'请先完成小园交接。');
  assert(!s.activeRun,'开门期间请先等待结算，或提前结束本场。');
  assert(!s.lastRunResult||s.lastRunResult.acknowledged,'请先确认上一场结算。');
}
function freePreparation(s:GameSave){available(s);assert(!s.pendingCraft,'请先收藏或放弃当前制作结果。');}
function checkRecipe(s:GameSave,kind:WorkKind,recipe:Recipe,requireUnlocked=true){
  assert(kind==='ceramic'||kind==='print','未知作品类型。');
  assert(recipe&&typeof recipe==='object'&&!Array.isArray(recipe),'作品配方不正确。');
  const groups=kind==='ceramic'?CERAMIC_GROUPS:PRINT_GROUPS;
  assert(Object.keys(recipe).length===groups.length&&Object.keys(recipe).every(k=>(groups as readonly string[]).includes(k)),'作品配方字段不完整。');
  for(const group of groups){const value=recipe[group];assert(typeof value==='string'&&OPTION_BY_ID.has(`${group}:${value}`),'作品配方包含未知选项。');if(requireUnlocked)assert(s.unlockedOptions.includes(`${group}:${value}`),'该制作选项尚未开放。');}
}
function appearanceParams(value:unknown):Record<string,number>{
  const data=value??{};assert(typeof data==='object'&&!Array.isArray(data),'外观参数不正确。');
  assert(Object.keys(data).length<=12,'外观参数过多。');
  for(const [key,n] of Object.entries(data)){assert(/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/.test(key)&&typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=10_000,'外观参数不正确。');}
  return data as Record<string,number>;
}
export function createSave():GameSave {
  return {schemaVersion:2,revision:0,deliveryScope:'core',player:{appearance:'boy',nickname:'小园主理人'},coins:0,handoverDone:false,cleanedZones:[],explorationDone:[],clues:[],restoredBuildings:[],unlockedOptions:[],works:{},displaySlots:Object.fromEntries(SLOTS.map(s=>[s.id,null])),bestStars:{huangmei:0,nuo:0},claimedRewardKeys:[],completedSessions:0,visitors:Object.fromEntries(VISITORS.map(v=>[v.id,{firstSeen:false,visitCount:0}])),knownKnowledgeIds:[],messages:[],readMessages:[],saleQuota:{ceramic:2,print:2},decorations:[],activeRun:null,pendingCraft:null,lastRunResult:null,journal:[],settings:{music:0.35,effects:0.5,assist:false},completedTransactionIds:[]};
}
export const uniqueVisitorCount=(s:GameSave)=>Object.values(s.visitors).filter(v=>v.firstSeen).length;
export const capacity=(s:GameSave)=>restored(s,'PRINT')?4:2;

export function canStart(s:GameSave,theme:ThemeId,performance:PerformanceId|null):string[]{
  const missing:string[]=[];
  if(!s.handoverDone)missing.push('先完成小园交接');
  if(!allClean(s))missing.push('清扫三片区域');
  if(!restored(s,'CERAMIC'))missing.push('修复昌南陶舍');
  if(!s.displaySlots.sample_ceramic)missing.push('在陶舍样品位摆一件陶作');
  if(s.pendingCraft)missing.push('先收藏当前制作结果');
  if(s.activeRun)missing.push('当前活动尚未结束');
  if(s.lastRunResult&&!s.lastRunResult.acknowledged)missing.push('先确认上一场结算');
  if(!THEMES.some(t=>t.id===theme))missing.push('请选择有效主题');
  if(theme==='TH_PRINT'){
    if(!restored(s,'PRINT'))missing.push('修复拓墨轩');
    if(!has(s,'first_print'))missing.push('收藏首张拓片');
    if(!s.displaySlots.sample_print)missing.push('在拓墨样品位摆一张拓片');
  }
  if(theme==='TH_STAGE'){
    if(!restored(s,'STAGE'))missing.push('修复小园戏台');
    if(!performance||!PERFORMANCE_IDS.includes(performance))missing.push('选择要演出的节目');
    else if(s.bestStars[performance]<1)missing.push('所选节目排练至少获得一星');
  }
  return missing;
}

function seededRandom(seed:string){let x=2166136261;for(const ch of seed)x=Math.imul(x^ch.charCodeAt(0),16777619);return()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return(x>>>0)/4294967296;};}
function eligibleVisitors(s:GameSave):string[]{
  const pool=['06','07','15'];
  if(restored(s,'PRINT')&&has(s,'first_print'))pool.push('08','11');
  if(restored(s,'STAGE')){
    pool.push('14','09');
    if(installed(s,'plant'))pool.push('12');
    if(installed(s,'bench')&&installed(s,'flowers'))pool.push('13A','13B');
    if(s.journal.some(j=>j.kind==='completed'&&j.themeId==='TH_PRINT'))pool.push('10');
  }
  return pool;
}
function planRun(s:GameSave,themeId:ThemeId,performanceId:PerformanceId|null):ActivityRun{
  const runId=id(),seed=id(),random=seededRandom(seed),cap=capacity(s),eligible=eligibleVisitors(s);
  const ids:string[]=[];
  if(s.completedSessions===0)ids.push('06','07');
  else {
    const newcomer=['15','08','11','14','10','09','12','13A','13B'].find(v=>eligible.includes(v)&&!s.visitors[v].firstSeen);
    if(newcomer)ids.push(newcomer);
    const old=eligible.filter(v=>s.visitors[v].firstSeen&&!ids.includes(v));
    while(ids.length<cap&&old.length){
      const weights=old.map(v=>1+(VISITORS.find(x=>x.id===v)!.likes.includes(themeId)?2:0));
      let pick=random()*weights.reduce((a,b)=>a+b,0),i=0;while(i<weights.length-1&&pick>=weights[i]){pick-=weights[i];i++;}
      ids.push(old.splice(i,1)[0]);
    }
  }
  const activeWorkshops:WorkKind[]=['ceramic'];if(restored(s,'PRINT')&&s.displaySlots.sample_print)activeWorkshops.push('print');
  const points:Record<WorkKind,number[]>={ceramic:[T.workshopStartMs,T.workshopStartMs],print:[T.workshopStartMs,T.workshopStartMs]};
  const visitorPlan=ids.map((visitorId,i)=>{
    let target:WorkKind='ceramic';
    if(activeWorkshops.includes('print'))target=themeId==='TH_PRINT'&&i<2?'print':themeId==='TH_CERAMIC'&&i<2?'ceramic':i%2===0?'ceramic':'print';
    const point=points[target][0]<=points[target][1]?0:1,jobStartMs=points[target][point],jobEndMs=jobStartMs+T.experienceDurationMs;points[target][point]=jobEndMs;
    return {visitorId,arrivalMs:T.arrivalStartMs+i*T.arrivalGapMs,target,jobStartMs,jobEndMs,watchedShow:themeId==='TH_STAGE'};
  });
  return {durationMs:ACTIVITY_DURATION_MS,runId,createdRevision:s.revision+1,elapsedMs:0,seed,snapshot:{season:1,themeId,performanceId:themeId==='TH_STAGE'?performanceId:null,stars:themeId==='TH_STAGE'&&performanceId?s.bestStars[performanceId]:0,capacity:cap,displayedWorkIds:SLOTS.filter(slot=>slot.id.startsWith('yard_')).map(slot=>s.displaySlots[slot.id]).filter((x):x is string=>x!==null),activeWorkshops},visitorPlan,provisionalIntroIds:ids.filter(v=>!s.visitors[v].firstSeen),processedEventIds:[]};
}
function eventIds(run:ActivityRun,legacy=false){const events:{id:string;time:number}[]=[];for(const v of run.visitorPlan){events.push({id:`${v.visitorId}:arrival`,time:v.arrivalMs},{id:`${v.visitorId}:experience`,time:v.jobEndMs});if(v.watchedShow)events.push({id:`${v.visitorId}:show`,time:legacy?60_000:T.showEndMs});}return events.sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id));}
function evaluate(s:GameSave,run:ActivityRun){
  const completed=run.visitorPlan.filter(v=>v.jobEndMs<=run.elapsedMs);
  const yard=run.snapshot.displayedWorkIds.map(w=>s.works[w]);
  let themeMet=false;
  if(run.snapshot.themeId==='TH_CERAMIC')themeMet=yard.filter(w=>w.kind==='ceramic').length>=2&&completed.filter(v=>v.target==='ceramic').length>=2;
  if(run.snapshot.themeId==='TH_PRINT')themeMet=yard.filter(w=>w.kind==='print').length>=2&&completed.filter(v=>v.target==='print').length>=2;
  if(run.snapshot.themeId==='TH_STAGE')themeMet=run.elapsedMs>=T.showEndMs&&run.visitorPlan.filter(v=>v.watchedShow&&v.arrivalMs<=T.showStartMs).length>=2;
  return {completed,themeMet};
}

export function reduce(save:GameSave,command:Command):GameSave{
  // 先检查稳定业务键，允许在activeRun/pendingCraft已清除后重试。
  if(command.type==='settle'&&save.completedTransactionIds.includes(`settle:${command.runId}`))return save;
  if(command.type==='saveCraft'&&!save.pendingCraft)return save;
  if(command.type==='discardCraft'&&!save.pendingCraft)return save;
  const s=structuredClone(save);
  switch(command.type){
    case 'handover':{
      if(s.handoverDone)return save;
      s.player={nickname:text(command.nickname,8),appearance:command.appearance};assert(['boy','girl'].includes(command.appearance),'请选择有效外观。');
      s.handoverDone=true;reward(s,'hand_over',100);break;
    }
    case 'clean':{
      freePreparation(s);assert(CLEAN_ZONES.includes(command.zone),'未知清扫区域。');if(s.cleanedZones.includes(command.zone))return save;append(s.cleanedZones,command.zone);break;
    }
    case 'explore':{
      freePreparation(s);assert(EVENTS.includes(command.eventId),'该探索尚未提供。');if(s.explorationDone.includes(command.eventId))return save;assert(allClean(s),'请先清扫三片区域。');
      if(command.eventId==='EX01')assert(uniqueVisitorCount(s)>=3,'认识三位不同游客后，纸铺才会带来消息。');
      if(command.eventId==='EX04')assert(uniqueVisitorCount(s)>=5&&has(s,'first_print'),'认识五位不同游客并收藏首张拓片后，再去遗址看看。');
      append(s.explorationDone,command.eventId);reward(s,`explore:${command.eventId}`);
      const clue=({EX01:'CL_PRINT',EX02:'CL_CERAMIC',EX04:'CL_STAGE'} as Record<string,string>)[command.eventId];if(clue)append(s.clues,clue);
      if(command.eventId==='EX03')s.decorations.push({instanceId:id(),kind:'plant',location:'bag'});break;
    }
    case 'outing':{
      freePreparation(s);const walk=outing(s);
      assert(walk&&command.session===s.completedSessions&&walk[0]===command.place,'这次见闻已收好，下一场结束再来。');
      s.lastOuting=s.completedSessions;s.coins+=12;break;
    }
    case 'furnish':{
      freePreparation(s);const item=furniture.find(d=>d.key===command.key);
      assert(item&&restored(s,'CERAMIC'),'先修好陶舍。');if(installed(s,item.key))return save;
      assert(item.key!=='plant'||s.explorationDone.includes('EX03'),'先去河边老树领取绿植。');
      assert(s.coins>=item.cost,'园币不足。');s.coins-=item.cost;reward(s,'yard:'+item.key);break;
    }
    case 'repair':{
      freePreparation(s);assert(BUILDING_IDS.includes(command.building),'未知建筑。');if(restored(s,command.building))return save;assert(allClean(s),'先完成三片清扫。');
      const event=({CERAMIC:'EX02',PRINT:'EX01',STAGE:'EX04'} as const)[command.building];assert(s.explorationDone.includes(event),'先去街区取得修缮线索。');
      if(command.building==='PRINT')assert(uniqueVisitorCount(s)>=3,'需要先认识三位不同游客。');
      if(command.building==='STAGE')assert(uniqueVisitorCount(s)>=5&&has(s,'first_print'),'需要先认识五位不同游客并收藏首张拓片。');
      const cost=BUILDINGS.find(b=>b.id===command.building)!.cost;assert(s.coins>=cost,`还差${cost-s.coins}园币，开园或出售作品可以赚取园币。`);s.coins-=cost;s.restoredBuildings.push(command.building);if(command.building!=='STAGE')unlockInitial(s,command.building==='CERAMIC'?'ceramic':'print');break;
    }
    case 'prepareCraft':{
      freePreparation(s);assert(restored(s,command.kind==='ceramic'?'CERAMIC':'PRINT'),'先修复对应工坊。');checkRecipe(s,command.kind,command.recipe);
      s.pendingCraft={workId:id(),kind:command.kind,recipe:structuredClone(command.recipe),authors:[s.player.nickname],variant:command.kind==='ceramic'&&Math.random()<0.05?['crackle','flow','shift'][Math.floor(Math.random()*3)]:null,appearance:appearanceParams(command.appearance)};break;
    }
    case 'saveCraft':{
      available(s);assert(s.pendingCraft,'没有待收藏的作品。');const p=s.pendingCraft;if(s.works[p.workId])return save;
      const requested=text(command.name,12,true),defaultName=optionName(p.kind==='ceramic'?'shape':'plate',p.kind==='ceramic'?p.recipe.shape:p.recipe.plate);
      s.works[p.workId]={instanceId:p.workId,kind:p.kind,recipe:p.recipe,name:requested||defaultName,authors:p.authors,variant:p.variant,appearance:p.appearance,createdAtSequence:s.revision+1,location:'bag',consumedBy:null};
      const first=p.kind==='ceramic'?'first_ceramic':'first_print';
      if(!has(s,first)){reward(s,first,20);for(const key of p.kind==='ceramic'?['shape:meiping','pattern:branch']:['technique:rub'])append(s.unlockedOptions,key);}
      s.pendingCraft=null;break;
    }
    case 'discardCraft':available(s);s.pendingCraft=null;break;
    case 'bind':{
      freePreparation(s);const slot=SLOTS.find(x=>x.id===command.slotId);assert(slot,'未知展位。');const previous=s.displaySlots[slot.id];if(previous===command.workId)return save;
      if(command.workId){const w=Object.hasOwn(s.works,command.workId)?s.works[command.workId]:undefined;assert(w&&!w.consumedBy,'作品不存在或已被使用。');assert(!slot.kind||w.kind===slot.kind,'此样品位需要对应类别的作品。');for(const key of SLOT_IDS)if(s.displaySlots[key]===w.instanceId)s.displaySlots[key]=null;w.location='slot';}
      if(previous&&s.works[previous])s.works[previous].location='bag';s.displaySlots[slot.id]=command.workId;break;
    }
    case 'rename':{
      freePreparation(s);const w=Object.hasOwn(s.works,command.workId)?s.works[command.workId]:undefined;assert(w&&!w.consumedBy,'作品不存在或已被使用。');w.name=text(command.name,12,true)||optionName(w.kind==='ceramic'?'shape':'plate',w.kind==='ceramic'?w.recipe.shape:w.recipe.plate);break;
    }
    case 'sell':{
      freePreparation(s);const w=Object.hasOwn(s.works,command.workId)?s.works[command.workId]:undefined;assert(w&&!w.consumedBy,'作品不存在或已出售。');assert(w.location==='bag','请先将作品从展位收回背包。');assert(s.saleQuota[w.kind]>0,'本轮出售额度用完，下次完整开门结算后恢复。');s.saleQuota[w.kind]--;s.coins+=w.kind==='ceramic'?15:10;w.consumedBy='sale';break;
    }
    case 'buyOption':{
      freePreparation(s);const o=OPTION_BY_ID.get(command.optionId);assert(o,'未知制作选项。');if(s.unlockedOptions.includes(o.id))return save;assert(restored(s,o.kind==='ceramic'?'CERAMIC':'PRINT'),'请先修复对应工坊。');assert(o.price>0,'此选项通过首作或探索开放。');assert(s.coins>=o.price,`园币不足，需要${o.price}园币。`);s.coins-=o.price;append(s.unlockedOptions,o.id);break;
    }
    case 'startRun':{
      const missing=canStart(s,command.themeId,command.performanceId);assert(!missing.length,missing.join('；'));s.activeRun=planRun(s,command.themeId,command.performanceId);break;
    }
    case 'advanceRun':{
      assert(s.activeRun,'当前没有进行中的活动。');assert(integer(command.elapsedMs,s.activeRun.elapsedMs,END_MS),'活动时间不正确。');if(command.elapsedMs===s.activeRun.elapsedMs)return save;s.activeRun.elapsedMs=command.elapsedMs;s.activeRun.processedEventIds=eventIds(s.activeRun).filter(e=>e.time<=command.elapsedMs).map(e=>e.id);break;
    }
    case 'settle':{
      const run=s.activeRun;assert(run&&run.runId===command.runId,'当前没有这场活动。');assert(command.kind==='completed'||command.kind==='aborted','未知结算类型。');assert(command.kind==='completed'?run.elapsedMs===END_MS:run.elapsedMs<END_MS,'活动尚未完整结束，或已经到达完整结算时间。');
      const {completed,themeMet}=evaluate(s,run),full=command.kind==='completed',beforeMessages=new Set(s.messages);
      const roll=hash(run.seed),incident=run.snapshot.season&&full&&s.completedSessions>=2&&roll%100<35?Math.floor(roll/100)%incidents.length:undefined;
      const decor=full?decorIncome(s):0,bonus=incident===undefined?0:incidents[incident][2];
      const income={...(decor?{decor}:{}),...(bonus?{bonus}:{}),base:full?25:0,experience:completed.length*3,theme:full&&themeMet?10:0,first:full&&!has(s,'first_open')?50:0,total:0};income.total=income.base+income.experience+income.theme+income.first+bonus+decor;
      if(full){s.completedSessions++;reward(s,'first_open');for(const v of run.visitorPlan){s.visitors[v.visitorId].firstSeen=true;s.visitors[v.visitorId].visitCount++;}s.saleQuota={ceramic:2,print:2};refresh(s);}
      s.coins+=income.total;
      const result:RunResult={durationMs:ACTIVITY_DURATION_MS,runId:run.runId,kind:command.kind,elapsedMs:run.elapsedMs,sessionNumber:full?s.completedSessions:null,themeId:run.snapshot.themeId,visitorIds:run.visitorPlan.map(v=>v.visitorId),newVisitorIds:full?run.provisionalIntroIds:[],completedVisitorIds:completed.map(v=>v.visitorId),themeMet:full&&themeMet,income,...(incident===undefined?{}:{incident}),messageIds:s.messages.filter(m=>!beforeMessages.has(m)),acknowledged:false};
      s.lastRunResult=result;if(full)s.journal.push(structuredClone(result));append(s.completedTransactionIds,`settle:${run.runId}`);s.activeRun=null;break;
    }
    case 'ackResult':if(!s.lastRunResult||s.lastRunResult.acknowledged)return save;else{s.lastRunResult.acknowledged=true;break;}
    case 'practice':{
      freePreparation(s);assert(restored(s,'STAGE')&&s.explorationDone.includes('EX04'),'先修复戏台并备戏。');assert(PERFORMANCE_IDS.includes(command.performanceId)&&integer(command.stars,0,3),'节目或星级不正确。');if(command.stars<=s.bestStars[command.performanceId])return save;s.bestStars[command.performanceId]=command.stars;if(command.stars>=1)reward(s,`first_practice:${command.performanceId}`,5);break;
    }
    case 'readKnowledge':assert(APPROVED_KNOWLEDGE_IDS.includes(command.id),'这条知识资料还在整理中。');if(s.knownKnowledgeIds.includes(command.id))return save;append(s.knownKnowledgeIds,command.id);break;
    case 'readMessage':assert(s.messages.includes(command.id),'消息不存在。');if(s.readMessages.includes(command.id))return save;append(s.readMessages,command.id);break;
    case 'settings':{
      const settings=command.settings;assert(settings&&typeof settings==='object'&&Object.keys(settings).every(k=>['music','effects','assist'].includes(k)),'设置项目不正确。');
      if(settings.music!==undefined)assert(Number.isFinite(settings.music)&&settings.music>=0&&settings.music<=1,'音量应在0—1之间。');
      if(settings.effects!==undefined)assert(Number.isFinite(settings.effects)&&settings.effects>=0&&settings.effects<=1,'音量应在0—1之间。');
      if(settings.assist!==undefined)assert(typeof settings.assist==='boolean','辅助设置不正确。');s.settings={...s.settings,...settings};break;
    }
    default:throw new Error('该操作尚未提供。');
  }
  refresh(s);s.revision=save.revision+1;return validateSave(s);
}

function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function stringArray(value:unknown,allowed?:readonly string[]):value is string[]{return Array.isArray(value)&&value.length<=MAX_COLLECTION&&value.every(x=>typeof x==='string'&&(!allowed||allowed.includes(x)))&&unique(value);}
const workIdValid=(value:unknown)=>typeof value==='string'&&value.length>0&&value.length<=100&&!['__proto__','constructor','prototype'].includes(value)&&/^[a-zA-Z0-9_-]+$/.test(value);

export function validateSave(value:unknown):GameSave{
  assert(record(value),'存档不是有效对象。');
  const legacy=value.schemaVersion===1;
  assert((legacy||value.schemaVersion===2)&&value.deliveryScope==='core','不支持该存档版本或交付范围。');
  const s=value as unknown as GameSave;
  assert(integer(s.revision)&&integer(s.coins)&&integer(s.completedSessions),'存档的版本序号、园币或场次不正确。');
  assert(record(s.player)&&['boy','girl'].includes(s.player.appearance)&&text(s.player.nickname,8)===s.player.nickname,'存档主理人信息不正确。');
  assert(typeof s.handoverDone==='boolean','存档交接状态不正确。');
  assert(stringArray(s.cleanedZones,CLEAN_ZONES)&&stringArray(s.explorationDone,EVENTS)&&stringArray(s.clues,CLUES)&&stringArray(s.restoredBuildings,BUILDING_IDS),'存档的清扫、探索或修缮记录不正确。');
  assert(stringArray(s.unlockedOptions,OPTIONS.map(o=>o.id))&&stringArray(s.claimedRewardKeys)&&stringArray(s.completedTransactionIds),'存档含有未知选项或重复操作记录。');
  assert(!installed(s,'plant')||s.explorationDone.includes('EX03'),'布置绿植需要老树见闻。');
  assert(s.lastOuting===undefined||integer(s.lastOuting,1,s.completedSessions),'见闻场次无效');
  const allowedRewards=[...furniture.map(d=>'yard:'+d.key),'hand_over','first_ceramic','first_print','first_open','first_practice:huangmei','first_practice:nuo',...EVENTS.map(e=>`explore:${e}`)];
  assert(s.claimedRewardKeys.every(x=>allowedRewards.includes(x))&&s.completedTransactionIds.every(x=>/^settle:[a-zA-Z0-9_-]+$/.test(x)),'存档含有未知奖励或交易记录。');
  assert(has(s,'hand_over')===s.handoverDone,'存档的交接奖励状态不一致。');
  assert(has(s,'first_open')===(s.completedSessions>0),'存档的首次开门奖励状态不一致。');
  for(const event of EVENTS)assert(has(s,`explore:${event}`)===s.explorationDone.includes(event),'探索记录与已领取标记不一致。');
  for(const [event,clue] of [['EX01','CL_PRINT'],['EX02','CL_CERAMIC'],['EX04','CL_STAGE']])assert(s.explorationDone.includes(event)===s.clues.includes(clue),'探索记录与线索不一致。');
  assert(record(s.visitors)&&Object.keys(s.visitors).length===VISITOR_IDS.length&&Object.keys(s.visitors).every(k=>VISITOR_IDS.includes(k)),'存档包含未知或缺失游客。');
  for(const v of Object.values(s.visitors)){assert(record(v)&&typeof v.firstSeen==='boolean'&&integer(v.visitCount)&&v.firstSeen===(v.visitCount>0),'存档的游客来访记录不正确。');assert(v.visitCount<=s.completedSessions,'游客来访数不能超过完整场次。');}
  assert(stringArray(s.messages,MESSAGE_IDS)&&stringArray(s.readMessages,MESSAGE_IDS)&&s.readMessages.every(m=>s.messages.includes(m)),'存档消息记录不正确。');
  assert(stringArray(s.knownKnowledgeIds,KNOWLEDGE_IDS),'存档包含未知知识。');
  assert(record(s.bestStars)&&PERFORMANCE_IDS.every(p=>integer(s.bestStars[p as PerformanceId],0,3)),'存档排练成绩不正确。');
  for(const performance of PERFORMANCE_IDS)assert(has(s,`first_practice:${performance}`)===(s.bestStars[performance as PerformanceId]>0),'排练成绩与首次奖励标记不一致。');
  if(Math.max(s.bestStars.huangmei,s.bestStars.nuo)>0)assert(restored(s,'STAGE'),'排练成绩缺少戏台修复记录。');
  assert(record(s.saleQuota)&&integer(s.saleQuota.ceramic,0,2)&&integer(s.saleQuota.print,0,2),'存档出售额度不正确。');
  assert(record(s.settings)&&typeof s.settings.assist==='boolean'&&[s.settings.music,s.settings.effects].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1),'存档设置不正确。');
  for(const b of s.restoredBuildings){assert(allClean(s)&&s.handoverDone,'未清扫不能修缮。');const clue=({CERAMIC:'CL_CERAMIC',PRINT:'CL_PRINT',STAGE:'CL_STAGE'} as const)[b],event=({CERAMIC:'EX02',PRINT:'EX01',STAGE:'EX04'} as const)[b];assert(s.clues.includes(clue)&&s.explorationDone.includes(event),'修缮记录缺少探索线索。');}
  assert(!s.explorationDone.length||allClean(s),'探索记录缺少三片清扫。');
  if(s.explorationDone.includes('EX01')||restored(s,'PRINT'))assert(uniqueVisitorCount(s)>=3,'传拓资格缺少三位不同游客。');
  if(s.explorationDone.includes('EX04')||restored(s,'STAGE'))assert(uniqueVisitorCount(s)>=5&&has(s,'first_print'),'戏台资格缺少五位不同游客或首张拓片。');
  for(const o of OPTIONS.filter(o=>s.unlockedOptions.includes(o.id)))assert(restored(s,o.kind==='ceramic'?'CERAMIC':'PRINT'),'开放选项缺少对应工坊。');
  for(const o of OPTIONS.filter(o=>o.initial))assert(s.unlockedOptions.includes(o.id)===restored(s,o.kind==='ceramic'?'CERAMIC':'PRINT'),'工坊初始选项与修复状态不一致。');
  for(const optionId of ['shape:meiping','pattern:branch'])assert(s.unlockedOptions.includes(optionId)===has(s,'first_ceramic'),'陶作首作开放记录不一致。');
  assert(s.unlockedOptions.includes('technique:rub')===has(s,'first_print'),'传拓首作开放记录不一致。');
  assert(s.unlockedOptions.includes('plate:leaf')===(s.explorationDone.includes('EX03')&&restored(s,'PRINT')),'叶脉拓版与探索或修复记录不一致。');
  assert(s.messages.includes('PH_PRINT_3')===(uniqueVisitorCount(s)>=3),'纸铺消息与不同游客人数不一致。');
  assert(s.messages.includes('PH_STAGE_5')===(uniqueVisitorCount(s)>=5&&has(s,'first_print')),'戏台消息与阶段资格不一致。');
  assert(record(s.works)&&Object.keys(s.works).length<=MAX_COLLECTION&&record(s.displaySlots)&&Object.keys(s.displaySlots).length===SLOT_IDS.length&&Object.keys(s.displaySlots).every(k=>SLOT_IDS.includes(k)),'存档物品或展位记录不正确。');
  const bound=new Set<string>();
  for(const slot of SLOTS){const wid=s.displaySlots[slot.id];assert(wid===null||typeof wid==='string','展位引用不正确。');if(wid!==null){const w=Object.hasOwn(s.works,wid)?s.works[wid]:undefined;assert(w&&!w.consumedBy&&w.location==='slot'&&(!slot.kind||w.kind===slot.kind),'展位引用不存在、已消费或类别不符。');assert(!bound.has(wid),'同一作品不能占用两个展位。');bound.add(wid);}}
  for(const [wid,w] of Object.entries(s.works)){
    assert(record(w)&&workIdValid(wid)&&w.instanceId===wid,'作品实例编号不正确。');checkRecipe(s,w.kind,w.recipe);assert(restored(s,w.kind==='ceramic'?'CERAMIC':'PRINT'),'作品缺少对应工坊。');
    assert(typeof w.name==='string'&&text(w.name,12)===w.name&&Array.isArray(w.authors)&&w.authors.length===1&&typeof w.authors[0]==='string'&&text(w.authors[0],8)===w.authors[0],'作品名称或署名不正确。');
    assert(integer(w.createdAtSequence,1,s.revision)&&['bag','slot'].includes(w.location)&&[null,'sale'].includes(w.consumedBy),'作品位置或消费状态不正确。');assert((w.location==='slot')===bound.has(wid),'作品位置与展位不一致。');assert(w.consumedBy===null||w.location==='bag','已消费作品不能仍在展位。');
    assert(w.variant===null||(w.kind==='ceramic'&&['crackle','flow','shift'].includes(w.variant)),'作品窑变结果不正确。');appearanceParams(w.appearance);
  }
  for(const kind of ['ceramic','print'] as const)assert(has(s,`first_${kind}`)===Object.values(s.works).some(w=>w.kind===kind),'作品实例与首作奖励标记不一致。');
  assert(Array.isArray(s.decorations)&&s.decorations.length<=1&&s.decorations.every(d=>record(d)&&workIdValid(d.instanceId)&&d.kind==='plant'&&d.location==='bag'),'装饰记录不正确。');
  assert(s.decorations.length===(s.explorationDone.includes('EX03')?1:0),'探索赠送的绿植记录不一致。');
  if(s.pendingCraft!==null){const p=s.pendingCraft;assert(record(p)&&workIdValid(p.workId)&&!s.works[p.workId],'待收藏作品编号不正确。');checkRecipe(s,p.kind,p.recipe);assert(restored(s,p.kind==='ceramic'?'CERAMIC':'PRINT'),'待收藏作品缺少工坊。');assert(Array.isArray(p.authors)&&p.authors.length===1&&typeof p.authors[0]==='string'&&text(p.authors[0],8)===p.authors[0],'待收藏署名不正确。');assert(p.variant===null||(p.kind==='ceramic'&&['crackle','flow','shift'].includes(p.variant)),'待收藏外观不正确。');appearanceParams(p.appearance);}
  assert(Array.isArray(s.journal)&&s.journal.length<=MAX_COLLECTION,'活动大事记不正确。');
  for(const result of s.journal)validateResult(s,result,true,legacy);
  assert(s.journal.length===s.completedSessions&&unique(s.journal.map(j=>j.runId)),'活动大事记与完整场次不一致。');
  const visits=Object.fromEntries(VISITOR_IDS.map(v=>[v,0]));
  for(const [index,result] of s.journal.entries()){
    assert(result.sessionNumber===index+1,'活动场次序号不连续。');
    const expectedNew=result.visitorIds.filter(v=>visits[v]===0);
    assert(sameMembers(expectedNew,result.newVisitorIds),'活动初见记录与历史来访不一致。');
    if(index===0)assert(sameMembers(result.visitorIds,['06','07']),'首场历史来客必须为06和07。');
    else assert(expectedNew.length<=1,'课程版每场至多认识一位新游客。');
    for(const vid of result.visitorIds)visits[vid]++;
  }
  for(const vid of VISITOR_IDS)assert(s.visitors[vid].visitCount===visits[vid],'游客来访次数与活动历史不一致。');
  if(s.lastRunResult!==null)validateResult(s,s.lastRunResult,false,legacy);
  if(s.lastRunResult?.kind==='completed'){
    const latest=s.journal.at(-1);
    assert(latest&&latest.runId===s.lastRunResult.runId&&s.lastRunResult.sessionNumber===s.completedSessions,'当前结算页不对应最近一场完整活动。');
    const {acknowledged:_latestAck,...latestData}=latest,{acknowledged:_resultAck,...resultData}=s.lastRunResult;
    assert(canonical(latestData)===canonical(resultData),'当前结算摘要与活动大事记不一致。');
  }
  if(s.activeRun!==null)validateRun(s,s.activeRun,legacy);
  const occupied=Number(s.pendingCraft!==null)+Number(s.activeRun!==null)+Number(s.lastRunResult!==null&&!s.lastRunResult.acknowledged);assert(occupied<=1,'存档同时存在相互冲突的制作或结算状态。');
  if(!s.handoverDone)assert(s.coins===0&&!s.cleanedZones.length&&!s.explorationDone.length&&!s.restoredBuildings.length&&!Object.keys(s.works).length&&!s.completedSessions&&!s.pendingCraft&&!s.activeRun&&!s.lastRunResult,'未交接存档含有异常进度。');
  return legacy?migrateLegacySave(s):s;
}

function migrateLegacySave(legacy:GameSave):GameSave{
  const s=structuredClone(legacy);
  s.schemaVersion=2;
  for(const result of s.journal)result.durationMs=LEGACY_ACTIVITY_DURATION_MS;
  if(s.lastRunResult)s.lastRunResult.durationMs=LEGACY_ACTIVITY_DURATION_MS;
  if(s.activeRun){
    const run=s.activeRun;
    run.durationMs=ACTIVITY_DURATION_MS;
    run.elapsedMs=legacyToActivityTime(run.elapsedMs);
    for(const visitor of run.visitorPlan){
      visitor.arrivalMs=legacyToActivityTime(visitor.arrivalMs);
      visitor.jobStartMs=legacyToActivityTime(visitor.jobStartMs);
      visitor.jobEndMs=legacyToActivityTime(visitor.jobEndMs);
    }
    run.processedEventIds=eventIds(run).filter(event=>event.time<=run.elapsedMs).map(event=>event.id);
  }
  return validateSave(s);
}

function validateResult(s:GameSave,r:RunResult,journal:boolean,legacy=false){
  const duration=legacy?LEGACY_ACTIVITY_DURATION_MS:r?.durationMs;
  assert(duration===ACTIVITY_DURATION_MS||duration===LEGACY_ACTIVITY_DURATION_MS,'结算时长版本不正确。');
  assert(record(r)&&workIdValid(r.runId)&&['completed','aborted'].includes(r.kind)&&integer(r.elapsedMs,0,duration)&&typeof r.acknowledged==='boolean','结算摘要格式不正确。');
  assert(THEMES.some(t=>t.id===r.themeId)&&stringArray(r.visitorIds,VISITOR_IDS)&&stringArray(r.newVisitorIds,VISITOR_IDS)&&stringArray(r.completedVisitorIds,VISITOR_IDS),'结算游客或主题不正确。');
  assert(r.visitorIds.length>=1&&r.visitorIds.length<=4&&r.newVisitorIds.every(v=>r.visitorIds.includes(v))&&r.completedVisitorIds.every(v=>r.visitorIds.includes(v)),'结算游客引用不正确。');
  assert((r.incident===undefined||integer(r.incident,0,incidents.length-1))&&(r.income?.bonus??0)===(r.incident===undefined?0:incidents[r.incident][2])&&[0,3,5,8,10,13].includes(r.income?.decor??0)&&(r.kind==='completed'||(!r.income?.bonus&&!r.income?.decor)),'活动额外收入不正确。');
  assert(record(r.income)&&Object.values(r.income).every(v=>integer(v))&&r.income.experience===r.completedVisitorIds.length*3&&r.income.total===r.income.base+r.income.experience+r.income.theme+r.income.first+(r.income.decor??0)+(r.income.bonus??0)&&typeof r.themeMet==='boolean','结算收入不正确。');
  assert(stringArray(r.messageIds,MESSAGE_IDS)&&s.completedTransactionIds.includes(`settle:${r.runId}`),'结算摘要缺少已提交标记。');
  if(r.kind==='completed')assert(r.elapsedMs===duration&&integer(r.sessionNumber,1,s.completedSessions)&&r.income.base===25&&r.income.theme===(r.themeMet?10:0)&&r.income.first===(r.sessionNumber===1?50:0)&&sameMembers(r.completedVisitorIds,r.visitorIds),'完整结算摘要不正确。');
  else assert(!journal&&r.elapsedMs<duration&&r.sessionNumber===null&&r.newVisitorIds.length===0&&r.messageIds.length===0&&!r.themeMet&&r.income.base===0&&r.income.theme===0&&r.income.first===0,'提前结束摘要不正确。');
}
function sameMembers(a:string[],b:string[]){return a.length===b.length&&a.every(x=>b.includes(x));}
function canonical(value:unknown):string{
  if(value===null||typeof value!=='object')return JSON.stringify(value);
  if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
  return '{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
}
function validateRun(s:GameSave,run:ActivityRun,legacy=false){
  const duration=legacy?LEGACY_ACTIVITY_DURATION_MS:ACTIVITY_DURATION_MS,scale=legacy?10:1;
  assert(legacy||run?.durationMs===ACTIVITY_DURATION_MS,'活动时长版本不正确。');
  assert(record(run)&&workIdValid(run.runId)&&typeof run.seed==='string'&&run.seed.length<=100&&integer(run.elapsedMs,0,duration)&&integer(run.createdRevision,1,s.revision),'活动记录格式不正确。');
  assert(record(run.snapshot)&&THEMES.some(t=>t.id===run.snapshot.themeId)&&integer(run.snapshot.capacity,2,4)&&run.snapshot.capacity===capacity(s),'活动快照不正确。');
  assert(stringArray(run.snapshot.activeWorkshops,['ceramic','print'])&&run.snapshot.activeWorkshops.includes('ceramic')&&stringArray(run.snapshot.displayedWorkIds)&&run.snapshot.displayedWorkIds.length<=4,'活动工坊或展品不正确。');
  const workshops=['ceramic',...(restored(s,'PRINT')&&s.displaySlots.sample_print?['print']:[])];
  const yardIds=SLOTS.filter(slot=>slot.id.startsWith('yard_')).map(slot=>s.displaySlots[slot.id]).filter((wid):wid is string=>wid!==null);
  assert(sameMembers(run.snapshot.activeWorkshops,workshops)&&sameMembers(run.snapshot.displayedWorkIds,yardIds),'活动快照与冻结的样品和布置不一致。');
  assert(run.snapshot.displayedWorkIds.every(wid=>Object.hasOwn(s.works,wid)&&!s.works[wid].consumedBy&&s.works[wid].location==='slot'&&Object.entries(s.displaySlots).some(([slot,id])=>slot.startsWith('yard_')&&id===wid)),'活动院内展品不正确。');
  assert(restored(s,'CERAMIC')&&allClean(s)&&s.displaySlots.sample_ceramic,'活动缺少陶作开门条件。');
  if(run.snapshot.activeWorkshops.includes('print'))assert(restored(s,'PRINT')&&s.displaySlots.sample_print,'活动工坊缺少传拓样品。');
  if(run.snapshot.themeId==='TH_PRINT')assert(restored(s,'PRINT')&&has(s,'first_print')&&s.displaySlots.sample_print,'活动缺少拓片主题条件。');
  if(run.snapshot.themeId==='TH_STAGE')assert(restored(s,'STAGE')&&PERFORMANCE_IDS.includes(run.snapshot.performanceId??'')&&run.snapshot.stars>=1&&run.snapshot.stars<=3,'活动缺少听戏条件。');
  if(run.snapshot.themeId==='TH_STAGE')assert(run.snapshot.stars===s.bestStars[run.snapshot.performanceId!],'活动排练星级与准备状态不一致。');
  else assert(run.snapshot.performanceId===null&&run.snapshot.stars===0,'非听戏活动不应有演出快照。');
  assert(Array.isArray(run.visitorPlan)&&run.visitorPlan.length>=1&&run.visitorPlan.length<=run.snapshot.capacity,'活动来客计划不正确。');
  assert(run.snapshot.season===undefined||run.snapshot.season===1,'未知活动版本。');
  const elig=eligibleVisitors(s);
  for(const v of run.visitorPlan)assert(record(v)&&VISITOR_IDS.includes(v.visitorId)&&elig.includes(v.visitorId)&&integer(v.arrivalMs,0,T.showStartMs*scale)&&integer(v.jobStartMs,T.workshopStartMs*scale,14_500*scale)&&v.jobEndMs===v.jobStartMs+T.experienceDurationMs*scale&&run.snapshot.activeWorkshops.includes(v.target)&&typeof v.watchedShow==='boolean','活动来客条件或服务时间不正确。');
  assert(unique(run.visitorPlan.map(v=>v.visitorId))&&stringArray(run.provisionalIntroIds,VISITOR_IDS)&&run.provisionalIntroIds.every(v=>run.visitorPlan.some(p=>p.visitorId===v)&&!s.visitors[v].firstSeen),'活动新客记录不正确。');
  assert(run.provisionalIntroIds.length===(s.completedSessions===0?2:Math.min(1,run.provisionalIntroIds.length)),'每场仅保留一位新游客。');
  const actualNew=run.visitorPlan.filter(v=>!s.visitors[v.visitorId].firstSeen).map(v=>v.visitorId);
  assert(sameMembers(actualNew,run.provisionalIntroIds),'活动新客计划存在缺漏。');
  if(s.completedSessions>0){const required=(run.snapshot.season?['15','08','11','14','10','09','12','13A','13B']:['15','08','11','14','10']).find(v=>elig.includes(v)&&!s.visitors[v].firstSeen);assert(required?actualNew.length===1&&actualNew[0]===required:actualNew.length===0,'活动未保留正确的新游客名额。');}
  if(s.completedSessions===0)assert(run.visitorPlan.length===2&&run.visitorPlan[0].visitorId==='06'&&run.visitorPlan[1].visitorId==='07','首场必须为06和07。');
  const points:Record<WorkKind,number[]>={ceramic:[T.workshopStartMs*scale,T.workshopStartMs*scale],print:[T.workshopStartMs*scale,T.workshopStartMs*scale]};
  for(const v of run.visitorPlan){const slots=points[v.target],point=slots[0]<=slots[1]?0:1;assert(v.jobStartMs===slots[point],'工坊服务时间不符合两工位队列。');slots[point]=v.jobEndMs;assert(v.watchedShow===(run.snapshot.themeId==='TH_STAGE'),'游客观看计划与主题不一致。');}
  assert(stringArray(run.processedEventIds)&&JSON.stringify(run.processedEventIds)===JSON.stringify(eventIds(run,legacy).filter(e=>e.time<=run.elapsedMs).map(e=>e.id)),'活动事件与逻辑时间不一致。');
  assert(!s.completedTransactionIds.includes(`settle:${run.runId}`),'已结算活动不能仍然进行。');
}

export function nextObjective(s:GameSave):{title:string;detail:string;action:string}{
  if(!s.handoverDone)return{title:'接过小园的钥匙',detail:'选好外观和昵称，听周伯说说这座小园。',action:'handover'};
  if(s.pendingCraft)return{title:'留住这件小作品',detail:'为作品起个名字，再放进背包。',action:s.pendingCraft.kind};
  if(s.activeRun)return{title:'小园正在开门',detail:'看看游客，等待本场完整结算。',action:'open'};
  if(s.lastRunResult&&!s.lastRunResult.acknowledged)return{title:'看看本场收获',detail:'确认结算后，继续打理小园。',action:'open'};
  if(!allClean(s))return{title:'先扫出一片好风景',detail:`清扫小园三片区域，已完成 ${s.cleanedZones.length}/3。`,action:'clean'};
  if(!s.explorationDone.includes('EX02'))return{title:'去百货问问陶舍的事',detail:'在街区找到EX02，带回修缮线索。',action:'street'};
  if(!restored(s,'CERAMIC'))return{title:'让陶舍重新开门',detail:'花50园币修复昌南陶舍。',action:'ceramic'};
  if(!has(s,'first_ceramic'))return{title:'做一件自己的陶作',detail:'完成成型、利坯、纹样和施釉，烧成后收藏。',action:'ceramic'};
  if(!s.displaySlots.sample_ceramic)return{title:'摆好陶舍样品',detail:'在背包中选一件陶作，放到陶舍样品位。',action:'bag'};
  if(uniqueVisitorCount(s)<3)return{title:'邀请街坊来坐坐',detail:`完整举办陶作活动，认识3位不同游客（当前${uniqueVisitorCount(s)}位）。`,action:'open'};
  if(!s.explorationDone.includes('EX01'))return{title:'纸铺有了新消息',detail:'认识3位不同游客后，去街区纸铺找传拓线索。',action:'street'};
  if(!restored(s,'PRINT')&&s.coins<150)return{title:'为拓墨轩攒园币',detail:`还差${150-s.coins}园币。继续营业，也可以出售背包里的作品。`,action:'open'};
  if(!restored(s,'PRINT'))return{title:'修好拓墨轩',detail:'花150园币，让纸与墨的工坊重新开放。',action:'print'};
  if(!has(s,'first_print'))return{title:'留下一张纹理',detail:'完成覆纸、湿润、上墨与揭纸，收藏首张拓片。',action:'print'};
  if(uniqueVisitorCount(s)<5)return{title:'让更多人认识小园',detail:`继续完整开门，认识5位不同游客（当前${uniqueVisitorCount(s)}位）。`,action:'open'};
  if(!s.explorationDone.includes('EX04'))return{title:'去看看旧戏台遗址',detail:'街区遗址已可以探索，带回戏台线索。',action:'street'};
  if(!restored(s,'STAGE')&&s.coins<200)return{title:'为戏台攒园币',detail:`还差${200-s.coins}园币。办一场主题活动，或去街区收集见闻。`,action:'open'};
  if(!restored(s,'STAGE'))return{title:'修好小园戏台',detail:'花200园币修复戏台，再选一段节目排练。',action:'stage'};
  if(Math.max(s.bestStars.huangmei,s.bestStars.nuo)<1)return{title:'排练一段小园节目',detail:'完成八拍练习，达到一星即可举办听戏活动。',action:'stage'};
  if(!s.journal.some(j=>j.themeId==='TH_STAGE'))return{title:'办一场小园听戏',detail:'选择已排练的节目，完整举办听戏主题。',action:'open'};
  return{title:'小园的故事，慢慢继续',detail:'三类文化体验已经贯通。换些作品，尝试新配方，再邀街坊来坐坐。',action:'shop'};
}
