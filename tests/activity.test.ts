import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ACTIVITY_DURATION_MS,ACTIVITY_TIMELINE,LEGACY_ACTIVITY_DURATION_MS,legacyToActivityTime,toLegacyActivityTime} from '../src/activity';
import {createSave,reduce,uniqueVisitorCount,validateSave} from '../src/domain';

// These files were generated with the committed 0.1.1 domain implementation,
// not by changing the current save's schema number or inventing old records.
function legacy(name:'history'|'active'|'aborted'|'late'|'ended') {
  return JSON.parse(readFileSync(new URL(`./fixtures/activity-v1-${name}.json`,import.meta.url),'utf8'));
}
function ready() {
  return reduce(validateSave(legacy('history')),{type:'ackResult'});
}

test('new saves use schema 2 and every new activity is exactly 20 seconds',()=>{
  assert.equal(createSave().schemaVersion,2);
  const s=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  assert.equal(s.activeRun!.durationMs,20_000);
  assert.equal(ACTIVITY_DURATION_MS,20_000);
  assert(s.activeRun!.visitorPlan.every(v=>v.arrivalMs<=2_000&&v.jobStartMs>=6_000&&v.jobEndMs<=16_000));
  assert(s.activeRun!.visitorPlan.every(v=>v.jobEndMs-v.jobStartMs===1_500));
});

test('19,999ms cannot complete; 20,000ms grants all completed visitor and theme income once',()=>{
  let s=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  const runId=s.activeRun!.runId,before=s.coins;
  s=reduce(s,{type:'advanceRun',elapsedMs:19_999});
  assert.throws(()=>reduce(s,{type:'settle',runId,kind:'completed'}),/完整/);
  s=reduce(s,{type:'advanceRun',elapsedMs:20_000});
  assert.throws(()=>reduce(s,{type:'advanceRun',elapsedMs:20_001}),/时间/);
  s=reduce(s,{type:'settle',runId,kind:'completed'});
  assert.equal(s.lastRunResult!.durationMs,20_000);
  assert.equal(s.lastRunResult!.elapsedMs,20_000);
  assert.equal(s.lastRunResult!.income.total,41);
  assert.equal(s.coins,before+41);
  assert.equal(s.completedSessions,2);
  assert.equal(reduce(s,{type:'settle',runId,kind:'completed'}),s);
  assert.equal(reduce(s,{type:'settle',runId,kind:'aborted'}),s);
});

test('the experience event boundary scales to 7.5 seconds without granting future income',()=>{
  const start=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  assert(start.activeRun!.visitorPlan.every(v=>v.jobEndMs===7_500));
  const before=reduce(start,{type:'advanceRun',elapsedMs:7_499});
  const early=reduce(before,{type:'settle',runId:before.activeRun!.runId,kind:'aborted'});
  assert.equal(early.lastRunResult!.income.total,0);
  const after=reduce(start,{type:'advanceRun',elapsedMs:7_500});
  const earned=reduce(after,{type:'settle',runId:after.activeRun!.runId,kind:'aborted'});
  assert.equal(earned.lastRunResult!.income.total,6);
  assert.equal(earned.completedSessions,start.completedSessions);
  assert.equal(uniqueVisitorCount(earned),uniqueVisitorCount(start));
});

test('legacy completed 180-second history and unacknowledged result keep their real durations and money',()=>{
  const original=legacy('history'),before=JSON.stringify(original),s=validateSave(original);
  assert.equal(JSON.stringify(original),before,'migration must not mutate the source file');
  assert.equal(s.schemaVersion,2);
  assert.equal(s.coins,original.coins);
  assert.deepEqual(s.completedTransactionIds,original.completedTransactionIds);
  assert.deepEqual(s.claimedRewardKeys,original.claimedRewardKeys);
  assert.deepEqual(s.works,original.works);
  assert.deepEqual(s.visitors,original.visitors);
  assert.equal(s.journal[0].elapsedMs,180_000);
  assert.equal(s.journal[0].durationMs,180_000);
  assert.equal(s.lastRunResult!.elapsedMs,180_000);
  assert.equal(s.lastRunResult!.durationMs,180_000);
  assert.equal(s.lastRunResult!.acknowledged,false);
  const restored=validateSave(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(restored,s);
  assert.equal(reduce(restored,{type:'settle',runId:s.lastRunResult!.runId,kind:'completed'}),restored);
});

test('legacy in-progress activity resumes on the short clock with its snapshot, event order and progress intact',()=>{
  const old=legacy('active'),s=validateSave(old);
  assert.equal(s.activeRun!.durationMs,20_000);
  assert.equal(s.activeRun!.elapsedMs,7_200);
  assert.equal(s.activeRun!.runId,old.activeRun.runId);
  assert.equal(s.activeRun!.seed,old.activeRun.seed);
  assert.deepEqual(s.activeRun!.snapshot,old.activeRun.snapshot);
  assert.deepEqual(s.activeRun!.provisionalIntroIds,old.activeRun.provisionalIntroIds);
  assert.deepEqual(s.activeRun!.processedEventIds,old.activeRun.processedEventIds);
  assert.equal(s.coins,old.coins);
  assert.equal(s.completedSessions,old.completedSessions);
  assert(s.activeRun!.visitorPlan.every((v,i)=>v.jobStartMs===old.activeRun.visitorPlan[i].jobStartMs/10));
  assert(s.activeRun!.visitorPlan.every((v,i)=>v.jobEndMs===old.activeRun.visitorPlan[i].jobEndMs/10));
  assert.throws(()=>reduce(s,{type:'advanceRun',elapsedMs:7_199}),/时间/);
  assert.throws(()=>reduce(s,{type:'settle',runId:s.activeRun!.runId,kind:'completed'}),/完整/);
});

test('late legacy farewell maps to 18 seconds and a fully elapsed old run maps to 20 seconds',()=>{
  const late=validateSave(legacy('late')),ended=validateSave(legacy('ended'));
  assert.equal(late.activeRun!.elapsedMs,18_000);
  assert.equal(ended.activeRun!.elapsedMs,20_000);
  assert.equal(late.coins,legacy('late').coins,'migration alone never settles or pays');
  assert.equal(ended.coins,legacy('ended').coins);
  assert.equal(legacyToActivityTime(179_999),19_999);
  assert.equal(legacyToActivityTime(180_000),20_000);
  assert.equal(toLegacyActivityTime(18_000),170_000);
});

test('a migrated stage run completes its visitors, show theme and one settlement at 20 seconds',()=>{
  const migrated=validateSave(legacy('active')),before=migrated.coins;
  let s=reduce(migrated,{type:'advanceRun',elapsedMs:ACTIVITY_DURATION_MS});
  const runId=s.activeRun!.runId;
  s=reduce(s,{type:'settle',runId,kind:'completed'});
  assert.equal(s.lastRunResult!.themeMet,true);
  assert.equal(s.lastRunResult!.income.theme,10);
  assert.equal(s.lastRunResult!.income.first,0);
  assert.equal(s.lastRunResult!.completedVisitorIds.length,4);
  assert.equal(s.coins,before+47);
  assert.equal(s.completedSessions,migrated.completedSessions+1);
  assert.equal(s.journal.at(-1)!.durationMs,20_000);
  assert(s.journal.slice(0,-1).every(r=>r.durationMs===180_000&&r.elapsedMs===180_000));
  s=validateSave(JSON.parse(JSON.stringify(s)));
  assert.equal(reduce(s,{type:'settle',runId,kind:'completed'}),s);
});

test('legacy early-exit summary remains an actual 120-second record without being paid again',()=>{
  const old=legacy('aborted'),s=validateSave(old);
  assert.equal(s.lastRunResult!.kind,'aborted');
  assert.equal(s.lastRunResult!.durationMs,180_000);
  assert.equal(s.lastRunResult!.elapsedMs,120_000);
  assert.equal(s.coins,old.coins);
  assert.equal(s.lastRunResult!.income.total,old.lastRunResult.income.total);
  assert.equal(reduce(s,{type:'settle',runId:s.lastRunResult!.runId,kind:'aborted'}),s);
  assert.equal(validateSave(JSON.parse(JSON.stringify(s))).coins,old.coins);
});

test('invalid old records are rejected before migration can recalculate or hide the defect',()=>{
  const badTime=legacy('active');badTime.activeRun.elapsedMs=190_000;
  assert.throws(()=>validateSave(badTime),/活动记录/);
  const badEvents=legacy('active');badEvents.activeRun.elapsedMs=76_000;
  assert.throws(()=>validateSave(badEvents),/事件/);
  const badHistory=legacy('history');badHistory.journal[0].income.total++;
  assert.throws(()=>validateSave(badHistory),/收入/);
});

test('schema 2 cannot silently accept unsupported active durations or missing history duration fields',()=>{
  const active=reduce(ready(),{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});
  (active.activeRun as unknown as {durationMs:number}).durationMs=180_000;
  assert.throws(()=>validateSave(active),/时长版本/);
  const history=ready();delete (history.journal[0] as Partial<typeof history.journal[0]>).durationMs;
  assert.throws(()=>validateSave(history),/结算时长/);
});

test('clock conversion preserves every event and phase boundary and clamps only animation helpers',()=>{
  for(const [old,now]of [[0,0],[1_000,100],[20_000,2_000],[60_000,6_000],[75_000,7_500],[90_000,9_000],[160_000,16_000],[175_000,19_000],[178_000,19_600],[180_000,20_000]]){
    assert.equal(legacyToActivityTime(old),now);
    assert.equal(toLegacyActivityTime(now),old);
  }
  assert.equal(ACTIVITY_TIMELINE.showEndMs,6_000);
  assert.equal(ACTIVITY_TIMELINE.exitStartMs,16_000);
  assert.equal(toLegacyActivityTime(99_999),LEGACY_ACTIVITY_DURATION_MS);
});
