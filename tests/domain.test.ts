import test from 'node:test';
import assert from 'node:assert/strict';
import {canStart,capacity,createSave,nextObjective,reduce,uniqueVisitorCount,validateSave} from '../src/domain';
import {APPROVED_KNOWLEDGE_IDS,KNOWLEDGE_IDS,OPTIONS,SLOTS,VISITORS} from '../src/config';
import {KNOWLEDGE} from '../src/knowledge';
import {ACTIVITY_DURATION_MS} from '../src/activity';
import type {GameSave,Recipe,ThemeId,WorkKind} from '../src/types';

const CERAMIC:Recipe={shape:'bowl',method:'wheel',palette:'white',pattern:'plain'};
const PRINT:Recipe={plate:'tile',ink:'black',technique:'dab'};

function garden():GameSave{
  let s=reduce(createSave(),{type:'handover',nickname:'阿陶',appearance:'girl'});
  for(const zone of ['clean_a','clean_b','clean_c'])s=reduce(s,{type:'clean',zone});
  s=reduce(s,{type:'explore',eventId:'EX02'});
  return reduce(s,{type:'repair',building:'CERAMIC'});
}
function make(s:GameSave,kind:WorkKind='ceramic',recipe:Recipe=kind==='ceramic'?CERAMIC:PRINT):[GameSave,string]{
  s=reduce(s,{type:'prepareCraft',kind,recipe});const id=s.pendingCraft!.workId;
  return [reduce(s,{type:'saveCraft',name:''}),id];
}
function ready(yard=false):GameSave{
  let s=garden(),wid:string;[s,wid]=make(s);s=reduce(s,{type:'bind',slotId:'sample_ceramic',workId:wid});
  if(yard)for(const slotId of ['yard_1','yard_2']){[s,wid]=make(s);s=reduce(s,{type:'bind',slotId,workId:wid});}
  return s;
}
function complete(s:GameSave,themeId:ThemeId='TH_CERAMIC',ack=true):GameSave{
  s=reduce(s,{type:'startRun',themeId,performanceId:themeId==='TH_STAGE'?'huangmei':null});
  const runId=s.activeRun!.runId;s=reduce(s,{type:'advanceRun',elapsedMs:ACTIVITY_DURATION_MS});s=reduce(s,{type:'settle',runId,kind:'completed'});
  return ack?reduce(s,{type:'ackResult'}):s;
}
function printGarden():GameSave{
  let s=complete(complete(ready()));
  s=reduce(s,{type:'explore',eventId:'EX01'});s=reduce(s,{type:'repair',building:'PRINT'});
  return s;
}
function stageGarden():GameSave{
  let s=printGarden();[s]=make(s,'print');s=complete(complete(s));
  s=reduce(s,{type:'explore',eventId:'EX04'});for(let i=0;i<4&&s.coins<200;i++)s=complete(s);s=reduce(s,{type:'repair',building:'STAGE'});return s;
}

test('配置ID唯一，包含所有制作选项、11个游客和六展位',()=>{
  assert.equal(new Set(OPTIONS.map(o=>o.id)).size,OPTIONS.length);
  assert.equal(OPTIONS.filter(o=>o.group==='method').length,4);
  assert.equal(OPTIONS.filter(o=>o.group==='shape').length,5);
  assert.equal(OPTIONS.filter(o=>o.group==='palette').length,8);
  assert.equal(OPTIONS.filter(o=>o.group==='plate').length,6);
  assert.equal(VISITORS.length,11);assert.equal(SLOTS.length,6);
});
test('新游戏为零币，交接只发一次且不修改原状态',()=>{
  const original=createSave(),s=reduce(original,{type:'handover',nickname:'小陶',appearance:'boy'});
  assert.equal(original.coins,0);assert.equal(s.coins,100);assert.equal(s.revision,1);
  assert.equal(reduce(s,{type:'handover',nickname:'新名',appearance:'girl'}),s);
  assert.equal(s.player.nickname,'小陶');assert.equal(validateSave(JSON.parse(JSON.stringify(s))).coins,100);
});
test('昵称按Unicode可见字符计数，去首尾空格和控制字符',()=>{
  const s=reduce(createSave(),{type:'handover',nickname:'  陶\u0001陶🌱  ',appearance:'girl'});
  assert.equal(s.player.nickname,'陶陶🌱');
  assert.throws(()=>reduce(createSave(),{type:'handover',nickname:'一二三四五六七八九',appearance:'boy'}),/长度/);
});
test('未交接不能清扫，清扫与修复均防重复',()=>{
  assert.throws(()=>reduce(createSave(),{type:'clean',zone:'clean_a'}),/交接/);
  const s=garden();assert.deepEqual(s.cleanedZones,['clean_a','clean_b','clean_c']);assert.equal(s.coins,50);
  assert.equal(reduce(s,{type:'clean',zone:'clean_b'}),s);assert.equal(reduce(s,{type:'repair',building:'CERAMIC'}),s);
});
test('未清扫和无探索线索时直接调用命令仍被拒绝',()=>{
  const s=reduce(createSave(),{type:'handover',nickname:'陶陶',appearance:'boy'});
  assert.throws(()=>reduce(s,{type:'explore',eventId:'EX02'}),/清扫/);
  assert.throws(()=>reduce(s,{type:'repair',building:'CERAMIC'}),/清扫/);
});
test('EX03重复确认只赠一盆绿植，课程版可合法收藏装饰',()=>{
  const s=reduce(garden(),{type:'explore',eventId:'EX03'});
  assert.equal(s.decorations.length,1);assert.equal(s.decorations[0].location,'bag');
  assert.equal(reduce(s,{type:'explore',eventId:'EX03'}),s);
  assert.equal(validateSave(JSON.parse(JSON.stringify(s))).decorations.length,1);
  assert(!s.unlockedOptions.includes('plate:leaf'));
});
test('待收藏结果可序列化恢复，唯一实例与首作奖励不重复',()=>{
  let s=garden();s=reduce(s,{type:'prepareCraft',kind:'ceramic',recipe:CERAMIC});
  const wid=s.pendingCraft!.workId,variant=s.pendingCraft!.variant;
  s=validateSave(JSON.parse(JSON.stringify(s)));assert.equal(s.pendingCraft!.workId,wid);assert.equal(s.pendingCraft!.variant,variant);
  s=reduce(s,{type:'saveCraft',name:'我的碗'});assert.equal(s.works[wid].name,'我的碗');assert.equal(s.coins,70);
  assert(s.unlockedOptions.includes('shape:meiping'));assert(s.unlockedOptions.includes('pattern:branch'));
  assert.equal(reduce(s,{type:'saveCraft',name:'重复保存'}),s);
  const [next]=make(s);assert.equal(next.coins,70);assert.equal(Object.keys(next.works).length,2);
});
test('未修复或未开放的配方不能直接制造，失败不改旧状态',()=>{
  const s=garden(),before=JSON.stringify(s);
  assert.throws(()=>reduce(s,{type:'prepareCraft',kind:'ceramic',recipe:{...CERAMIC,method:'mold'}}),/尚未开放/);
  assert.throws(()=>reduce(s,{type:'prepareCraft',kind:'print',recipe:PRINT}),/修复/);
  assert.throws(()=>reduce(s,{type:'prepareCraft',kind:'ceramic',recipe:{...CERAMIC,shape:'unknown'}}),/未知/);
  assert.equal(JSON.stringify(s),before);
});
test('基础商店按工坊、价钱及一次解锁校验，不提前售卖传拓',()=>{
  const s=garden(),next=reduce(s,{type:'buyOption',optionId:'method:slab'});
  assert.equal(next.coins,s.coins-30);assert(next.unlockedOptions.includes('method:slab'));
  assert.equal(reduce(next,{type:'buyOption',optionId:'method:slab'}),next);
  assert.throws(()=>reduce(s,{type:'buyOption',optionId:'plate:cloth'}),/修复/);
  assert.throws(()=>reduce(s,{type:'buyOption',optionId:'shape:meiping'}),/首作/);
});
test('移动同一作品只占一个展位，替换作品回背包',()=>{
  let s=garden(),a:string,b:string;[s,a]=make(s);[s,b]=make(s);
  s=reduce(s,{type:'bind',slotId:'yard_1',workId:a});s=reduce(s,{type:'bind',slotId:'yard_2',workId:a});
  assert.equal(s.displaySlots.yard_1,null);assert.equal(s.displaySlots.yard_2,a);
  s=reduce(s,{type:'bind',slotId:'yard_2',workId:b});assert.equal(s.works[a].location,'bag');assert.equal(s.works[b].location,'slot');
});
test('出售只接受背包未消费实例，同类初始额度2且不能卖两次',()=>{
  let s=garden(),a:string,b:string,c:string;[s,a]=make(s);[s,b]=make(s);[s,c]=make(s);
  s=reduce(s,{type:'bind',slotId:'yard_1',workId:a});assert.throws(()=>reduce(s,{type:'sell',workId:a}),/收回/);
  s=reduce(s,{type:'bind',slotId:'yard_1',workId:null});s=reduce(s,{type:'sell',workId:a});assert.equal(s.coins,85);
  assert.throws(()=>reduce(s,{type:'sell',workId:a}),/出售/);assert.throws(()=>reduce(s,{type:'bind',slotId:'yard_1',workId:a}),/使用/);
  s=reduce(s,{type:'sell',workId:b});assert.throws(()=>reduce(s,{type:'sell',workId:c}),/额度/);assert.equal(s.saleQuota.ceramic,0);
});
test('只修陶舍和一个陶作样品即可首场，院内空位只影响主题奖',()=>{
  const s=ready();assert.deepEqual(canStart(s,'TH_CERAMIC',null),[]);assert(canStart(s,'TH_PRINT',null).length>0);
  const done=complete(s);assert.equal(done.lastRunResult!.income.total,81);assert.equal(done.lastRunResult!.themeMet,false);
});
test('两件院内陶作的首场收益为91，余额191，首访仅06/07',()=>{
  let s=ready(true);assert.equal(s.coins,70);s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  assert.deepEqual(s.activeRun!.visitorPlan.map(v=>v.visitorId),['06','07']);
  assert.equal(uniqueVisitorCount(s),0);assert(!s.restoredBuildings.includes('PRINT'));
  s=reduce(s,{type:'advanceRun',elapsedMs:ACTIVITY_DURATION_MS});s=reduce(s,{type:'settle',runId:s.activeRun!.runId,kind:'completed'});
  assert.equal(s.lastRunResult!.income.total,91);assert.equal(s.coins,161);assert.equal(uniqueVisitorCount(s),2);assert.equal(s.completedSessions,1);
});
test('20秒前不能完整结算；保存活动、关闭重开不增加逻辑时间',()=>{
  let s=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});s=reduce(s,{type:'advanceRun',elapsedMs:7_200});
  const restored=validateSave(JSON.parse(JSON.stringify(s)));assert.equal(restored.activeRun!.elapsedMs,7_200);
  assert.throws(()=>reduce(restored,{type:'settle',runId:restored.activeRun!.runId,kind:'completed'}),/完整/);
  assert.throws(()=>reduce(restored,{type:'advanceRun',elapsedMs:7_199}),/时间/);
});
test('提前结束不计未来体验，不确认来访、人数、首场或额度重置',()=>{
  let s=ready();s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});s=reduce(s,{type:'advanceRun',elapsedMs:7_499});
  const oldCoins=s.coins;s=reduce(s,{type:'settle',runId:s.activeRun!.runId,kind:'aborted'});
  assert.equal(s.coins,oldCoins);assert.equal(uniqueVisitorCount(s),0);assert.equal(s.completedSessions,0);assert.equal(s.lastRunResult!.income.total,0);assert.equal(s.journal.length,0);
  s=reduce(s,{type:'ackResult'});s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});s=reduce(s,{type:'advanceRun',elapsedMs:7_500});s=reduce(s,{type:'settle',runId:s.activeRun!.runId,kind:'aborted'});
  assert.equal(s.lastRunResult!.income.total,6);assert.equal(s.completedSessions,0);assert(!s.claimedRewardKeys.includes('first_open'));assert.deepEqual(s.lastRunResult!.newVisitorIds,[]);
});
test('重复结算在activeRun清空后安全返回，确认结果只负责关闭',()=>{
  let s=complete(ready(), 'TH_CERAMIC',false),runId=s.lastRunResult!.runId,coins=s.coins;
  assert.equal(reduce(s,{type:'settle',runId,kind:'completed'}),s);
  s=validateSave(JSON.parse(JSON.stringify(s)));assert.equal(s.lastRunResult!.acknowledged,false);
  assert.throws(()=>reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null}),/确认/);
  s=reduce(s,{type:'ackResult'});assert.equal(s.coins,coins);assert.equal(s.completedSessions,1);assert(s.lastRunResult!.acknowledged);
  assert.equal(reduce(s,{type:'settle',runId,kind:'aborted'}),s);
});
test('活动期间修复、交易、布置、制作命令均拒绝，消息和设置仍可操作',()=>{
  const s=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  assert.throws(()=>reduce(s,{type:'buyOption',optionId:'method:slab'}),/开门/);
  assert.throws(()=>reduce(s,{type:'prepareCraft',kind:'ceramic',recipe:CERAMIC}),/开门/);
  assert.throws(()=>reduce(s,{type:'bind',slotId:'sample_ceramic',workId:null}),/开门/);
  assert.equal(reduce(s,{type:'settings',settings:{effects:0}}).settings.effects,0);
});
test('第三位只在第二场完整结算确认，开放消息但不自动修好拓墨轩',()=>{
  let s=complete(ready());assert.equal(uniqueVisitorCount(s),2);
  assert.throws(()=>reduce(s,{type:'explore',eventId:'EX01'}),/三位/);
  s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});assert(s.activeRun!.visitorPlan.some(v=>v.visitorId==='15'));assert.equal(uniqueVisitorCount(s),2);
  s=reduce(s,{type:'advanceRun',elapsedMs:ACTIVITY_DURATION_MS});s=reduce(s,{type:'settle',runId:s.activeRun!.runId,kind:'completed'});
  assert.equal(uniqueVisitorCount(s),3);assert.deepEqual(s.messages,['PH_PRINT_3']);assert(!s.restoredBuildings.includes('PRINT'));assert(!s.explorationDone.includes('EX01'));
});
test('第三位提前结束不开放阶段，重开仍安排同一新客',()=>{
  let s=complete(ready());s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  s=reduce(s,{type:'advanceRun',elapsedMs:12_000});s=reduce(s,{type:'settle',runId:s.activeRun!.runId,kind:'aborted'});s=reduce(s,{type:'ackResult'});
  assert.equal(uniqueVisitorCount(s),2);assert(!s.messages.includes('PH_PRINT_3'));
  s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});assert(s.activeRun!.provisionalIntroIds.includes('15'));
});
test('修好传拓但未摆样品时，陶作可继续开门且游客不进入拓墨轩',()=>{
  let s=printGarden();assert.equal(capacity(s),4);
  s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});assert.deepEqual(s.activeRun!.snapshot.activeWorkshops,['ceramic']);assert(s.activeRun!.visitorPlan.every(v=>v.target==='ceramic'));
});
test('首张拓片开擦拓、首作20币；EX03与修复共同开放叶脉',()=>{
  let s=printGarden();assert(!s.unlockedOptions.includes('plate:leaf'));s=reduce(s,{type:'explore',eventId:'EX03'});assert(s.unlockedOptions.includes('plate:leaf'));
  const before=s.coins;[s]=make(s,'print');assert.equal(s.coins,before+20);assert(s.unlockedOptions.includes('technique:rub'));
  const [next]=make(s,'print');assert.equal(next.coins,s.coins);
});
test('首张拓片后08与11逐场引入，5位加首作才开放戏台探索',()=>{
  let s=printGarden();[s]=make(s,'print');s=complete(s);assert.equal(uniqueVisitorCount(s),4);assert(s.visitors['08'].firstSeen);assert(!s.visitors['11'].firstSeen);
  assert.throws(()=>reduce(s,{type:'explore',eventId:'EX04'}),/五位/);
  s=complete(s);assert.equal(uniqueVisitorCount(s),5);assert(s.visitors['11'].firstSeen);assert(s.messages.includes('PH_STAGE_5'));assert(!s.restoredBuildings.includes('STAGE'));
});
test('传拓主题要求样品，院内两拓片+两人完成体验才给主题奖',()=>{
  let s=printGarden(),wid:string;[s,wid]=make(s,'print');assert(canStart(s,'TH_PRINT',null).some(x=>x.includes('样品')));s=reduce(s,{type:'bind',slotId:'sample_print',workId:wid});
  for(const slotId of ['yard_1','yard_2']){[s,wid]=make(s,'print');s=reduce(s,{type:'bind',slotId,workId:wid});}
  s=complete(s,'TH_PRINT');assert.equal(s.lastRunResult!.income.theme,10);assert(s.lastRunResult!.themeMet);
});
test('戏台排练只存最高星，首次≥1星发5币，听戏需选择合格节目',()=>{
  let s=stageGarden(),before=s.coins;assert(canStart(s,'TH_STAGE','huangmei').length>0);
  s=reduce(s,{type:'practice',performanceId:'huangmei',stars:1});assert.equal(s.coins,before+5);assert.deepEqual(canStart(s,'TH_STAGE','huangmei'),[]);
  s=reduce(s,{type:'practice',performanceId:'huangmei',stars:3});assert.equal(s.coins,before+5);assert.equal(s.bestStars.huangmei,3);
  assert.equal(reduce(s,{type:'practice',performanceId:'huangmei',stars:1}),s);assert(canStart(s,'TH_STAGE','nuo').length>0);
  s=complete(s,'TH_STAGE');assert.equal(s.lastRunResult!.income.theme,10);assert.equal(s.lastRunResult!.income.first,0);
});
test('主线全通后仍能制作、购买和反复经营，新访客不复制旧ID',()=>{
  let s=stageGarden();s=reduce(s,{type:'practice',performanceId:'huangmei',stars:1});s=complete(s,'TH_STAGE');assert(s.visitors['14'].firstSeen);
  [s]=make(s);s=complete(s);assert.equal(new Set(s.lastRunResult!.visitorIds).size,s.lastRunResult!.visitorIds.length);assert.equal(nextObjective(s).action,'shop');
});
test('导入拒绝未知格式、负币、重复占位、缺失线索和错误结果收入',()=>{
  const s=ready();
  for(const mutate of [
    (x:GameSave)=>{(x as unknown as {schemaVersion:number}).schemaVersion=8;},
    (x:GameSave)=>{x.coins=-1;},
    (x:GameSave)=>{x.displaySlots.yard_1=x.displaySlots.sample_ceramic;},
    (x:GameSave)=>{x.clues=[];},
    (x:GameSave)=>{x.visitors['alien']={firstSeen:true,visitCount:1};},
    (x:GameSave)=>{x.unlockedOptions.push('shape:unknown');},
  ]){const candidate=structuredClone(s);mutate(candidate);assert.throws(()=>validateSave(candidate));}
  const result=complete(s);result.lastRunResult!.income.total+=1;assert.throws(()=>validateSave(result),/收入/);
});
test('导入拒绝锁定工坊的计划、事件与时间不一致和伪造作品引用',()=>{
  const active=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  const a=structuredClone(active);a.activeRun!.visitorPlan[0].target='print';assert.throws(()=>validateSave(a),/服务时间/);
  const b=structuredClone(active);b.activeRun!.elapsedMs=10_000;assert.throws(()=>validateSave(b),/事件/);
  const c=structuredClone(active);c.activeRun!.snapshot.displayedWorkIds=['not-a-work'];assert.throws(()=>validateSave(c),/快照|展品/);
});
test('已核对知识与界面共用六条白名单，已读可保存和去重',()=>{
  assert.deepEqual(APPROVED_KNOWLEDGE_IDS,KNOWLEDGE.map(k=>k.id));
  assert.deepEqual(KNOWLEDGE_IDS,APPROVED_KNOWLEDGE_IDS);assert.equal(KNOWLEDGE_IDS.length,6);
  let s=garden();for(const k of KNOWLEDGE)s=reduce(s,{type:'readKnowledge',id:k.id});
  assert.equal(s.knownKnowledgeIds.length,6);assert.equal(reduce(s,{type:'readKnowledge',id:KNOWLEDGE[0].id}),s);
  assert.deepEqual(validateSave(JSON.parse(JSON.stringify(s))).knownKnowledgeIds,KNOWLEDGE_IDS);
});
test('core不能通过未知命令触发故事或院角；原draft知识仍不计已读',()=>{
  const s=garden();assert.throws(()=>reduce(s,{type:'wish',wishId:'lantern'} as never),/尚未提供/);
  assert.throws(()=>reduce(s,{type:'readKnowledge',id:'KN_SHAPE_BOWL'}),/整理/);assert.deepEqual(s.knownKnowledgeIds,[]);
  const bad=structuredClone(s);bad.knownKnowledgeIds.push('KN_SHAPE_BOWL');assert.throws(()=>validateSave(bad),/未知知识/);
});
test('坏档不能删除首作或排练领奖键后再次领取财物',()=>{
  const s=ready();const bad=structuredClone(s);bad.claimedRewardKeys=bad.claimedRewardKeys.filter(k=>k!=='first_ceramic');bad.unlockedOptions=bad.unlockedOptions.filter(k=>!['shape:meiping','pattern:branch'].includes(k));
  assert.throws(()=>validateSave(bad),/首作奖励/);
  const stage=reduce(stageGarden(),{type:'practice',performanceId:'huangmei',stars:1});stage.claimedRewardKeys=stage.claimedRewardKeys.filter(k=>k!=='first_practice:huangmei');assert.throws(()=>validateSave(stage),/首次奖励/);
});
test('坏档的探索奖励、线索、初始选项与阶段消息必须一致',()=>{
  const s=printGarden();for(const mutate of [
    (x:GameSave)=>{x.clues=x.clues.filter(c=>c!=='CL_PRINT');},
    (x:GameSave)=>{x.claimedRewardKeys=x.claimedRewardKeys.filter(k=>k!=='explore:EX01');},
    (x:GameSave)=>{x.unlockedOptions=x.unlockedOptions.filter(k=>k!=='plate:tile');},
    (x:GameSave)=>{x.messages=[];},
  ]){const bad=structuredClone(s);mutate(bad);assert.throws(()=>validateSave(bad));}
});
test('不能修改游客统计绕过阶段，完整历史必须连续且初见正确',()=>{
  const s=complete(complete(ready()));
  const fakeVisitor=structuredClone(s);fakeVisitor.visitors['08']={firstSeen:true,visitCount:1};assert.throws(()=>validateSave(fakeVisitor));
  const fakeSession=structuredClone(s);fakeSession.journal[1].sessionNumber=1;fakeSession.journal[1].income.first=50;fakeSession.journal[1].income.total+=50;assert.throws(()=>validateSave(fakeSession),/序号/);
  const missedIntro=structuredClone(s);missedIntro.journal[1].newVisitorIds=[];assert.throws(()=>validateSave(missedIntro),/初见/);
});
test('坏档不能让工坊超两工位并行或省略新客计划',()=>{
  let s=printGarden();[s]=make(s,'print');const withPrint=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  assert(withPrint.activeRun!.visitorPlan.length>=3);
  const overlap=structuredClone(withPrint);overlap.activeRun!.visitorPlan[2].jobStartMs=6_000;overlap.activeRun!.visitorPlan[2].jobEndMs=7_500;assert.throws(()=>validateSave(overlap),/两工位/);
  const missed=structuredClone(withPrint);missed.activeRun!.provisionalIntroIds=[];assert.throws(()=>validateSave(missed),/新客/);
});
test('活动快照和当前结算摘要不能与冻结布置或历史记录脱节',()=>{
  let s=ready(true);s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  const missingYard=structuredClone(s);missingYard.activeRun!.snapshot.displayedWorkIds=[];assert.throws(()=>validateSave(missingYard),/冻结/);
  let done=reduce(s,{type:'advanceRun',elapsedMs:ACTIVITY_DURATION_MS});done=reduce(done,{type:'settle',runId:done.activeRun!.runId,kind:'completed'});
  const different=structuredClone(done);different.lastRunResult!.themeMet=false;different.lastRunResult!.income.theme=0;different.lastRunResult!.income.total-=10;assert.throws(()=>validateSave(different),/摘要与/);
});
test('对象继承属性不是玩家所有的作品，不能改名、出售或占展位',()=>{
  const s=garden();for(const workId of ['constructor','__proto__','prototype','toString']){
    assert.throws(()=>reduce(s,{type:'bind',slotId:'yard_1',workId}),/不存在/);
    assert.throws(()=>reduce(s,{type:'rename',workId,name:'虚构作品'}),/不存在/);
    assert.throws(()=>reduce(s,{type:'sell',workId}),/不存在/);
  }
  assert.equal(({} as {location?:unknown}).location,undefined);
  assert.equal(Object.keys(s.works).length,0);assert.equal(s.coins,50);
});

import {outing,decorIncome,incidents} from '../src/seasons';
test('每场仅领取一次见闻，三件庭院装饰不重购，十一位街坊全部可收录',()=>{
  let s=stageGarden(),wid:string;
  s=reduce(s,{type:'explore',eventId:'EX03'});
  const walk=outing(s)!;
  const claim={type:'outing',place:walk[0],session:s.completedSessions} as const;
  const before=s.coins;s=reduce(s,claim);assert.equal(s.coins,before+12);
  assert.throws(()=>reduce(s,claim));assert.equal(outing(s),undefined);
  [s,wid]=make(s,'print');s=reduce(s,{type:'bind',slotId:'sample_print',workId:wid});
  for(let j=0;j<3;j++)s=complete(s,'TH_PRINT');
  for(const key of ['plant','bench','flowers']){
    s=reduce(s,{type:'furnish',key});
    assert.equal(reduce(s,{type:'furnish',key}),s);
  }
  assert.equal(decorIncome(s),13);
  for(let j=0;j<7;j++){
    const before=s.coins;s=complete(s);const r=s.lastRunResult!;
    assert.equal(r.income.decor,13);assert.equal(s.coins,before+r.income.total);
    assert.equal(r.income.bonus??0,r.incident===undefined?0:incidents[r.incident][2]);
    s=validateSave(JSON.parse(JSON.stringify(s)));
  }
  assert.equal(uniqueVisitorCount(s),11);
  assert.throws(()=>reduce(s,claim));
});
test('修缮资金不足可继续营业，提前结束不会取得装饰和偶遇奖励',()=>{
 let s=printGarden();[s]=make(s,'print');s=complete(complete(s));
 s=reduce(s,{type:'explore',eventId:'EX04'});assert.throws(()=>reduce(s,{type:'repair',building:'STAGE'}),/还差/);
 s=reduce(s,{type:'furnish',key:'bench'});
 s=reduce(s,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
 s=reduce(s,{type:'settle',kind:'aborted',runId:s.activeRun!.runId});
 assert.equal(s.lastRunResult!.income.total,0);
});
