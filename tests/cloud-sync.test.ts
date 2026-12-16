import test from 'node:test';
import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSave,reduce,validateSave} from '../src/domain';
import {saveChecksum} from '../src/storage';
import type {SaveSyncMetadata,StoreChange} from '../src/storage';
import type {Command,GameSave} from '../src/types';
import {CloudSync} from '../src/cloud/sync';
import type {CloudSyncOptions,CloudSyncStatus,CloudSyncStore} from '../src/cloud/sync';
import {CloudConflictError} from '../src/cloud/types';
import type {CloudSaveBackend,CloudSaveRecord} from '../src/cloud/types';

// Controller/contract tests only. This is not a real CloudBase environment,
// browser IndexedDB test, identity check, or server-side authorization test.
class MemoryStore implements CloudSyncStore {
  state:GameSave;
  syncMetadata:SaveSyncMetadata|null;
  backups:GameSave[]=[];
  conditionalReplacements=0;
  beforeConditionalReplace:(()=>Promise<void>)|undefined;
  private listeners=new Set<(change:StoreChange)=>void>();
  private tail:Promise<unknown>=Promise.resolve();
  constructor(state=createSave(),metadata:SaveSyncMetadata|null=null){this.state=structuredClone(state);this.syncMetadata=metadata?{...metadata}:null;}
  private queue<T>(task:()=>Promise<T>){const p=this.tail.then(task);this.tail=p.catch(()=>{});return p;}
  private notify(previous:GameSave,command:Command|null){for(const listener of this.listeners)listener({state:this.state,previous,command});}
  subscribe(listener:(change:StoreChange)=>void){this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  async snapshot(){await this.tail;return structuredClone(this.state);}
  change(command:Command){return this.queue(async()=>{const previous=this.state;this.state=reduce(previous,command);this.notify(previous,command);});}
  replace(payload:unknown,metadata?:SaveSyncMetadata|null){return this.queue(async()=>{const previous=this.state;this.backups.push(structuredClone(previous));this.state=structuredClone(validateSave(payload));if(metadata!==undefined)this.syncMetadata=metadata?{...metadata}:null;this.notify(previous,null);});}
  async replaceIfUnchanged(payload:unknown,metadata:SaveSyncMetadata,expectedHash:string){
    await this.beforeConditionalReplace?.();
    return this.queue(async()=>{
      this.conditionalReplacements++;
      if(await saveChecksum(this.state)!==expectedHash)return false;
      const previous=this.state;this.backups.push(structuredClone(previous));this.state=structuredClone(validateSave(payload));this.syncMetadata={...metadata};this.notify(previous,null);return true;
    });
  }
  setSyncMetadata(metadata:SaveSyncMetadata|null){return this.queue(async()=>{this.syncMetadata=metadata?{...metadata}:null;});}
}
class MemoryBackend implements CloudSaveBackend {
  readonly providerId='memory-controller-test';
  records=new Map<string,CloudSaveRecord>();
  reads:string[]=[];
  writes:{userId:string;payload:GameSave;expectedVersion:number}[]=[];
  beforeRead:(()=>Promise<void>)|undefined;
  beforeWrite:(()=>Promise<void>)|undefined;
  readError:Error|undefined;
  writeError:Error|undefined;
  invalidReply=false;
  private ticks=0;
  async readSave(userId:string){this.reads.push(userId);await this.beforeRead?.();if(this.readError)throw this.readError;return structuredClone(this.records.get(userId)??null);}
  async writeSave(userId:string,payload:GameSave,expectedVersion:number){
    this.writes.push({userId,payload:structuredClone(payload),expectedVersion});
    await this.beforeWrite?.();
    if(this.writeError)throw this.writeError;
    const current=this.records.get(userId);
    if((current?.version??0)!==expectedVersion)throw new CloudConflictError(structuredClone(current??null));
    const next={version:expectedVersion+1,payload:structuredClone(payload),updatedAt:new Date(Date.UTC(2026,10,26,0,0,this.ticks++)).toISOString()};
    this.records.set(userId,next);
    if(this.invalidReply)return{...next,payload:createSave()};
    return structuredClone(next);
  }
  external(userId:string,payload:GameSave){const next={version:(this.records.get(userId)?.version??0)+1,payload:structuredClone(payload),updatedAt:new Date(Date.UTC(2026,10,26,1,0,this.ticks++)).toISOString()};this.records.set(userId,next);return next;}
}
function progress(name='本机主理人'){return reduce(createSave(),{type:'handover',nickname:name,appearance:'girl'});}
function setup(t:TestContext,store=new MemoryStore(),backend=new MemoryBackend(),userId='alice',options:CloudSyncOptions={}){
  const statuses:CloudSyncStatus[]=[];
  const sync=new CloudSync(store,backend,userId,state=>statuses.push(state),{autoSync:false,pollIntervalMs:0,...options});
  t.after(()=>sync.stop());return{sync,store,backend,statuses};
}
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(yes=>{resolve=yes;});return{promise,resolve};}
async function until(predicate:()=>boolean,message='condition',timeout=1_000){const start=Date.now();while(!predicate()){if(Date.now()-start>timeout)throw new Error(`Timed out: ${message}`);await new Promise(yes=>setTimeout(yes,2));}}
async function metadata(payload:GameSave,version=1):Promise<SaveSyncMetadata>{return{version,hash:await saveChecksum(payload),updatedAt:'2026-11-26T00:00:00.000Z'};}

class BrowserEvents extends EventTarget {
  private active=new Map<string,Set<EventListenerOrEventListenerObject>>();
  addEventListener(...args:Parameters<EventTarget['addEventListener']>){
    super.addEventListener(...args);
    const [name,listener]=args;if(!listener)return;
    if(!this.active.has(name))this.active.set(name,new Set());this.active.get(name)!.add(listener);
  }
  removeEventListener(...args:Parameters<EventTarget['removeEventListener']>){
    super.removeEventListener(...args);
    const [name,listener]=args;if(listener)this.active.get(name)?.delete(listener);
  }
  listenerCount(name:string){return this.active.get(name)?.size??0;}
}
function lifecycle(t:TestContext){
  const oldWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  const browser=new BrowserEvents(),document=Object.assign(new BrowserEvents(),{hidden:false});
  Object.defineProperty(globalThis,'window',{configurable:true,value:browser});
  Object.defineProperty(globalThis,'document',{configurable:true,value:document});
  t.after(()=>{
    if(oldWindow)Object.defineProperty(globalThis,'window',oldWindow);else Reflect.deleteProperty(globalThis,'window');
    if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else Reflect.deleteProperty(globalThis,'document');
  });
  return{browser,document};
}

test('empty account initializes a version-0 baseline without uploading an empty game',async t=>{
  const {sync,store,backend}=setup(t);await sync.start();
  assert.equal(backend.writes.length,0);assert.equal(backend.records.size,0);
  assert.equal(store.syncMetadata!.version,0);assert.equal(store.syncMetadata!.hash,await saveChecksum(createSave()));
  assert.equal(sync.status.phase,'synced');assert.equal(sync.status.remoteExists,false);assert.equal(sync.status.localDirty,false);
});

test('first local progress uploads with expectedVersion 0, then persists the server version baseline',async t=>{
  const {sync,store,backend}=setup(t,new MemoryStore(progress()));await sync.start();
  assert.equal(backend.writes.length,1);assert.equal(backend.writes[0].expectedVersion,0);
  assert.deepEqual(backend.records.get('alice')!.payload,store.state);
  assert.equal(store.syncMetadata!.version,1);assert.equal(sync.status.version,1);
  assert.equal(sync.status.phase,'synced');assert.equal(sync.status.lastAction,'uploaded');assert(!sync.status.localDirty);
});

test('a fresh second device downloads the existing cloud save without replacing it with a blank game',async t=>{
  const backend=new MemoryBackend(),cloud=progress('云端主理人');backend.external('alice',cloud);
  const {sync,store}=setup(t,new MemoryStore(),backend);await sync.start();
  assert.deepEqual(store.state,cloud);assert.equal(backend.writes.length,0);
  assert.equal(store.backups.length,1);assert.equal(store.backups[0].handoverDone,false);
  assert.equal(sync.status.lastAction,'downloaded');assert.equal(sync.status.remoteExists,true);
});

test('same payload on both devices adopts a cloud baseline without upload or a false conflict',async t=>{
  const cloud=progress(),backend=new MemoryBackend();backend.external('alice',cloud);
  const {sync,store}=setup(t,new MemoryStore(cloud),backend);await sync.start();
  assert.equal(sync.status.phase,'synced');assert.equal(store.syncMetadata!.version,1);
  assert.equal(backend.writes.length,0);assert.equal(store.backups.length,0);
});

test('first login with different existing local and cloud progress requires an explicit choice',async t=>{
  const local=progress('本机'),cloud=progress('云端'),backend=new MemoryBackend();backend.external('alice',cloud);
  const {sync,store}=setup(t,new MemoryStore(local),backend);await sync.start();
  assert.equal(local.revision,cloud.revision,'game revision cannot decide which save wins');
  assert.equal(sync.status.phase,'conflict');assert.deepEqual(store.state,local);assert.equal(backend.writes.length,0);
  await sync.flush();assert.equal(backend.writes.length,0,'ordinary refresh must not resolve a conflict silently');
  await sync.resolveConflict('cloud');
  assert.deepEqual(store.state,cloud);assert.deepEqual(store.backups.at(-1),local);
  assert.equal(sync.status.phase,'synced');assert.equal(store.syncMetadata!.version,1);
});

test('choosing local resolves a first-login conflict with compare-and-swap, never an unconditional overwrite',async t=>{
  const local=progress('本机'),backend=new MemoryBackend();backend.external('alice',progress('云端'));
  const {sync,store}=setup(t,new MemoryStore(local),backend);await sync.start();await sync.resolveConflict('local');
  assert.equal(backend.writes[0].expectedVersion,1);assert.equal(backend.records.get('alice')!.version,2);
  assert.deepEqual(backend.records.get('alice')!.payload,local);assert.equal(store.syncMetadata!.version,2);assert.equal(sync.status.phase,'synced');
});

test('a second cloud write after the conflict was shown causes a new conflict instead of overwriting unseen progress',async t=>{
  const backend=new MemoryBackend(),local=progress('本机');backend.external('alice',progress('云端甲'));
  const {sync,store}=setup(t,new MemoryStore(local),backend);await sync.start();
  const newer=progress('云端乙');backend.external('alice',newer);
  await sync.resolveConflict('local');
  assert.equal(backend.writes[0].expectedVersion,1);assert.equal(sync.status.phase,'conflict');assert.equal(sync.status.version,2);
  assert.deepEqual(backend.records.get('alice')!.payload,newer);assert.deepEqual(store.state,local);
  await sync.resolveConflict('local');assert.equal(backend.writes[1].expectedVersion,2);assert.equal(sync.status.version,3);
});

test('local-only changes upload against the independent cloud version even when game revision is lower',async t=>{
  const cloud=progress(),backend=new MemoryBackend();for(let i=0;i<8;i++)backend.external('alice',cloud);
  const {sync,store}=setup(t,new MemoryStore(cloud,await metadata(cloud,8)),backend);await sync.start();
  await store.change({type:'settings',settings:{effects:.2}});await sync.flush();
  assert.equal(store.state.revision,2);assert.equal(backend.writes[0].expectedVersion,8);assert.equal(sync.status.version,9);
  assert.equal(sync.status.phase,'synced');assert.equal((backend.records.get('alice')!.payload as GameSave).settings.effects,.2);
});

test('remote-only changes automatically pull when the local baseline is unchanged',async t=>{
  const original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend);await sync.start();
  const newer=reduce(original,{type:'settings',settings:{assist:true}});backend.external('alice',newer);await sync.flush();
  assert.deepEqual(store.state,newer);assert.equal(store.syncMetadata!.version,2);assert.equal(backend.writes.length,0);
  assert.deepEqual(store.backups.at(-1),original);assert.equal(sync.status.lastAction,'downloaded');
});

test('local and remote changes after a common baseline require a choice, preserving both saves',async t=>{
  const original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend);await sync.start();
  await store.change({type:'settings',settings:{effects:.1}});
  const cloud=reduce(original,{type:'settings',settings:{music:.8}});backend.external('alice',cloud);await sync.flush();
  assert.equal(sync.status.phase,'conflict');assert.equal(store.state.settings.effects,.1);assert.equal(store.state.settings.music,original.settings.music);
  assert.equal(backend.writes.length,0);await sync.resolveConflict('cloud');
  assert.equal(store.backups.at(-1)!.settings.effects,.1);assert.deepEqual(store.state,cloud);
});

test('offline local changes remain dirty and upload after reconnection without requiring a restart',async t=>{
  let online=false;const {sync,store,backend}=setup(t,new MemoryStore(progress()),new MemoryBackend(),'alice',{isOnline:()=>online});
  await sync.start();assert.equal(sync.status.phase,'offline');assert.equal(sync.status.localDirty,true);assert.equal(backend.reads.length,0);
  await store.change({type:'settings',settings:{assist:true}});online=true;await sync.flush();
  assert.equal(sync.status.phase,'synced');assert.equal((backend.records.get('alice')!.payload as GameSave).settings.assist,true);
});

test('a failed first upload retries even though its version-0 baseline hash already matches the local save',async t=>{
  const backend=new MemoryBackend();backend.writeError=new TypeError('Failed to fetch');
  const {sync,store}=setup(t,new MemoryStore(progress()),backend);await sync.start();
  assert.equal(store.syncMetadata!.version,0);assert.equal(sync.status.phase,'offline');assert.equal(sync.status.localDirty,true);
  backend.writeError=undefined;await sync.flush();
  assert.equal(backend.writes.length,2);assert.equal(backend.writes[1].expectedVersion,0);assert.equal(sync.status.phase,'synced');
});

test('changes made while an upload is in flight stay local and are uploaded in the next version',async t=>{
  const backend=new MemoryBackend(),gate=deferred();backend.beforeWrite=()=>gate.promise;
  const {sync,store}=setup(t,new MemoryStore(progress()),backend);const initial=sync.start();
  await until(()=>backend.writes.length===1,'first upload started');
  await store.change({type:'settings',settings:{effects:.4}});gate.resolve();await initial;
  assert.equal(store.state.settings.effects,.4);assert.equal((backend.records.get('alice')!.payload as GameSave).settings.effects,.5);
  assert.equal(sync.status.localDirty,true);assert.equal(sync.status.phase,'saving');
  backend.beforeWrite=undefined;await sync.flush();
  assert.equal((backend.records.get('alice')!.payload as GameSave).settings.effects,.4);assert.equal(sync.status.version,2);assert(!sync.status.localDirty);
});

test('an edit queued during an automatic pull prevents replacement and becomes a real conflict on the next check',async t=>{
  const original=progress(),backend=new MemoryBackend(),store=new MemoryStore(original,await metadata(original));backend.external('alice',original);
  const {sync}=setup(t,store,backend);await sync.start();
  const cloud=reduce(original,{type:'settings',settings:{music:.9}});backend.external('alice',cloud);
  store.beforeConditionalReplace=async()=>{store.beforeConditionalReplace=undefined;await store.change({type:'settings',settings:{effects:.3}});};
  await sync.flush();assert.equal(store.state.settings.effects,.3);assert.equal(store.state.settings.music,original.settings.music);assert.equal(store.backups.length,0);
  await sync.flush();assert.equal(sync.status.phase,'conflict');assert.equal(backend.writes.length,0);
});

test('stopped account A discards late reads and cannot apply them to account B',async t=>{
  const backend=new MemoryBackend(),gate=deferred();backend.external('alice',progress('甲'));backend.external('bob',progress('乙'));
  backend.beforeRead=()=>gate.promise;
  const a=setup(t,new MemoryStore(),backend,'alice'),pending=a.sync.start();await until(()=>backend.reads.length===1);
  a.sync.stop();backend.beforeRead=undefined;
  const b=setup(t,new MemoryStore(),backend,'bob');await b.sync.start();const aStatusCount=a.statuses.length;
  gate.resolve();await pending;
  assert.equal(a.store.state.handoverDone,false);assert.equal(a.store.syncMetadata,null);assert.equal(a.statuses.length,aStatusCount);
  assert.equal(b.store.state.player.nickname,'乙');assert.deepEqual(backend.writes,[]);
});

test('stopping during a write prevents late metadata or UI updates after account switching',async t=>{
  const backend=new MemoryBackend(),gate=deferred();backend.beforeWrite=()=>gate.promise;
  const a=setup(t,new MemoryStore(progress('甲')),backend,'alice'),pending=a.sync.start();await until(()=>backend.writes.length===1);
  a.sync.stop();const metadataBefore=structuredClone(a.store.syncMetadata),statusesBefore=a.statuses.length;gate.resolve();await pending;
  assert.deepEqual(a.store.syncMetadata,metadataBefore);assert.equal(a.statuses.length,statusesBefore);
  assert(backend.writes.every(w=>w.userId==='alice'));
});

test('cloud deletion and rollback never silently reset or recreate a previously synced save',async t=>{
  const original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend);await sync.start();backend.records.delete('alice');await sync.flush();
  assert.equal(sync.status.phase,'conflict');assert.deepEqual(store.state,original);assert.equal(backend.writes.length,0);
  await sync.resolveConflict('cloud');assert.equal(store.state.handoverDone,false);assert.deepEqual(store.backups.at(-1),original);assert.equal(store.syncMetadata!.version,0);
  const rollback=setup(t,new MemoryStore(original,await metadata(original,4)),backend);backend.external('alice',reduce(original,{type:'settings',settings:{assist:true}}));
  await rollback.sync.start();assert.equal(rollback.sync.status.phase,'conflict');assert.deepEqual(rollback.store.state,original);
});

test('invalid cloud payloads and misleading write receipts never replace or mark a local save as synced',async t=>{
  const backend=new MemoryBackend(),local=progress();backend.records.set('alice',{version:1,updatedAt:'2026-11-26T00:00:00Z',payload:{schemaVersion:2,coins:-1}});
  const {sync,store}=setup(t,new MemoryStore(local),backend);await sync.start();assert.equal(sync.status.phase,'error');assert.deepEqual(store.state,local);assert.equal(store.syncMetadata,null);
  assert.equal(sync.status.remoteExists,true,'an invalid remote record still exists and must not be treated as an empty account');
  backend.records.clear();backend.invalidReply=true;await sync.flush();assert.equal(sync.status.phase,'error');assert.equal(store.syncMetadata!.version,0);assert.deepEqual(store.state,local);
});

test('a schema-1 remote save migrates on download and does not invent a payment or duplicate upload',async t=>{
  const old=JSON.parse(readFileSync(new URL('./fixtures/activity-v1-active.json',import.meta.url),'utf8'));
  const backend=new MemoryBackend();backend.records.set('alice',{version:3,updatedAt:'2026-11-26T00:00:00Z',payload:old});
  const {sync,store}=setup(t,new MemoryStore(),backend);await sync.start();
  assert.equal(store.state.schemaVersion,2);assert.equal(store.state.activeRun!.elapsedMs,7_200);assert.equal(store.state.coins,old.coins);
  assert.equal(store.syncMetadata!.version,3);await sync.flush();assert.equal(backend.writes.length,0);assert.equal(sync.status.phase,'synced');
});

test('automatic upload is throttled during continued edits, and another device refresh pulls the result',async t=>{
  const backend=new MemoryBackend(),store=new MemoryStore();
  const a=setup(t,store,backend,'alice',{autoSync:true,debounceMs:8,pollIntervalMs:0,retryIntervalMs:0});await a.sync.start();
  await store.change({type:'handover',nickname:'同步测试',appearance:'boy'});
  await store.change({type:'settings',settings:{assist:true}});
  await until(()=>backend.records.has('alice')&&a.sync.status.phase==='synced','automatic upload');
  const b=setup(t,new MemoryStore(),backend,'alice');await b.sync.start();assert.equal(b.store.state.settings.assist,true);
  await store.change({type:'settings',settings:{effects:.2}});await a.sync.flush();await b.sync.flush();assert.equal(b.store.state.settings.effects,.2);
  assert(backend.writes.every(w=>w.expectedVersion>=0));
});

test('temporary server unavailability retries automatically without losing offline progress',async t=>{
  const backend=new MemoryBackend();backend.readError=new Error('云端服务暂时不可用，请稍后重试。');
  const {sync,store}=setup(t,new MemoryStore(progress()),backend,'alice',{autoSync:true,retryIntervalMs:5,pollIntervalMs:0});
  await sync.start();assert.equal(sync.status.phase,'offline');assert.equal(sync.status.localDirty,true);
  await store.change({type:'settings',settings:{assist:true}});backend.readError=undefined;
  await until(()=>sync.status.phase==='synced','automatic network retry');
  assert.equal((backend.records.get('alice')!.payload as GameSave).settings.assist,true);
  assert.equal(backend.writes.length,1);assert(backend.reads.length>=2);
});

test('foreground polling downloads changes from a second device without a manual refresh',async t=>{
  const original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend,'alice',{autoSync:true,pollIntervalMs:8});
  await sync.start();const cloud=reduce(original,{type:'settings',settings:{effects:.6}});backend.external('alice',cloud);
  await until(()=>store.state.settings.effects===.6&&sync.status.phase==='synced','automatic second-device pull');
  assert.deepEqual(store.state,cloud);assert.equal(store.syncMetadata!.version,2);assert.equal(backend.writes.length,0);
});

test('the browser online event retries immediately and stop removes the event listener',async t=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'window'),browser=new EventTarget();
  Object.defineProperty(globalThis,'window',{configurable:true,value:browser});
  t.after(()=>{if(descriptor)Object.defineProperty(globalThis,'window',descriptor);else Reflect.deleteProperty(globalThis,'window');});
  let online=false;
  const {sync,backend}=setup(t,new MemoryStore(progress()),new MemoryBackend(),'alice',{isOnline:()=>online});
  await sync.start();assert.equal(sync.status.phase,'offline');online=true;browser.dispatchEvent(new Event('online'));
  await until(()=>sync.status.phase==='synced','online event upload');assert.equal(backend.writes.length,1);
  sync.stop();const reads=backend.reads.length;browser.dispatchEvent(new Event('online'));
  await new Promise(yes=>setTimeout(yes,10));assert.equal(backend.reads.length,reads);
});

test('a local edit is pending cloud upload immediately, not reported as already synced during debounce',async t=>{
  const original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend,'alice',{autoSync:true,debounceMs:60_000});
  await sync.start();assert.equal(sync.status.phase,'synced');
  await store.change({type:'clean',zone:'clean_a'});
  assert.equal(sync.status.phase,'saving');assert.equal(sync.status.localDirty,true);
  assert.equal(sync.status.message,'进度已保存在本机，等待同步到云端。');
  assert.equal(backend.writes.length,0,'the cloud has not received the new local save yet');
  assert.equal((backend.records.get('alice')!.payload as GameSave).cleanedZones.length,0);
  await sync.flush();assert.equal(sync.status.phase,'synced');assert.equal(sync.status.localDirty,false);
  assert.deepEqual((backend.records.get('alice')!.payload as GameSave).cleanedZones,['clean_a']);
});

test('local edits retain offline, error and conflict status instead of claiming a new sync succeeded',async t=>{
  for(const phase of ['offline','error','conflict'] as const){
    const original=progress(),backend=new MemoryBackend();backend.external('alice',original);
    const store=new MemoryStore(original,await metadata(original));
    if(phase==='offline')backend.readError=new TypeError('Failed to fetch');
    else if(phase==='error')backend.readError=new Error('Access denied');
    else{backend.external('alice',reduce(original,{type:'settings',settings:{effects:.1}}));await store.change({type:'settings',settings:{effects:.9}});}
    const {sync}=setup(t,store,backend);await sync.start();assert.equal(sync.status.phase,phase);
    const message=sync.status.message;
    await store.change({type:'settings',settings:{assist:true}});
    assert.equal(sync.status.phase,phase);assert.equal(sync.status.message,message);assert.equal(sync.status.localDirty,true);
  }
});

test('hiding the page starts uploading queued local changes before the debounce timer can be frozen',async t=>{
  const {document}=lifecycle(t),original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend,'alice',{autoSync:true,debounceMs:60_000});
  await sync.start();const reads=backend.reads.length;
  const localCommit=store.change({type:'clean',zone:'clean_a'});
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));
  await localCommit;await until(()=>sync.status.phase==='synced'&&backend.writes.length===1,'hidden-page upload before debounce');
  assert(backend.reads.length>reads);assert.deepEqual((backend.records.get('alice')!.payload as GameSave).cleanedZones,['clean_a']);
  sync.stop();
});

test('pagehide attempts an immediate flush and stop removes both lifecycle listeners',async t=>{
  const {browser,document}=lifecycle(t),original=progress(),backend=new MemoryBackend();backend.external('alice',original);
  const {sync,store}=setup(t,new MemoryStore(original,await metadata(original)),backend,'alice',{autoSync:true,debounceMs:60_000});
  await sync.start();
  assert.equal(browser.listenerCount('pagehide'),1);assert.equal(document.listenerCount('visibilitychange'),1);
  await store.change({type:'clean',zone:'clean_b'});
  browser.dispatchEvent(new Event('pagehide'));
  await until(()=>sync.status.phase==='synced'&&backend.writes.length===1,'pagehide upload before debounce');
  assert.deepEqual((backend.records.get('alice')!.payload as GameSave).cleanedZones,['clean_b']);
  sync.stop();assert.equal(browser.listenerCount('pagehide'),0);assert.equal(browser.listenerCount('online'),0);assert.equal(document.listenerCount('visibilitychange'),0);
  const reads=backend.reads.length,writes=backend.writes.length;
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));browser.dispatchEvent(new Event('pagehide'));
  await new Promise(yes=>setTimeout(yes,10));assert.equal(backend.reads.length,reads);assert.equal(backend.writes.length,writes);
});

test('background and pagehide events never resolve a real conflict without the player choosing a save',async t=>{
  const {browser,document}=lifecycle(t),backend=new MemoryBackend();backend.external('alice',progress('云端进度'));
  const {sync,store}=setup(t,new MemoryStore(progress('本机进度')),backend,'alice',{autoSync:true,debounceMs:60_000});
  await sync.start();assert.equal(sync.status.phase,'conflict');const reads=backend.reads.length;
  document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));browser.dispatchEvent(new Event('pagehide'));
  await new Promise(yes=>setTimeout(yes,10));assert.equal(backend.reads.length,reads);assert.equal(backend.writes.length,0);
  assert.equal(sync.status.phase,'conflict');assert.equal(store.state.player.nickname,'本机进度');sync.stop();
});
