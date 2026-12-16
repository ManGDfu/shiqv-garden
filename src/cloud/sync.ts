import {createSave,validateSave} from '../domain';
import {saveChecksum} from '../storage';
import type {SaveSyncMetadata,Store,StoreChange} from '../storage';
import type {GameSave} from '../types';
import {CloudConflictError} from './types';
import type {CloudSaveBackend,CloudSaveRecord} from './types';

export type CloudSyncPhase='loading'|'synced'|'saving'|'offline'|'conflict'|'error';
export interface CloudSyncStatus {
  phase:CloudSyncPhase;
  message:string;
  localDirty:boolean;
  remoteExists:boolean;
  remoteUpdatedAt:string|null;
  version:number;
  lastAction:'none'|'downloaded'|'uploaded';
}
export interface CloudSyncOptions {
  debounceMs?:number;
  pollIntervalMs?:number;
  retryIntervalMs?:number;
  isOnline?:()=>boolean;
  autoSync?:boolean;
}
export interface CloudSyncStore {
  readonly state:GameSave;
  readonly syncMetadata:SaveSyncMetadata|null;
  snapshot():Promise<GameSave>;
  replace(value:unknown,metadata?:SaveSyncMetadata|null):Promise<unknown>;
  replaceIfUnchanged(value:unknown,metadata:SaveSyncMetadata,expectedHash:string):Promise<boolean>;
  setSyncMetadata(metadata:SaveSyncMetadata|null):Promise<unknown>;
  subscribe(listener:(change:StoreChange)=>void):()=>void;
}
interface CheckedRecord extends CloudSaveRecord {payload:GameSave;hash:string}
class CloudDataError extends Error {}

/** Local play never waits for this controller. The server must implement CAS. */
export class CloudSync {
  private value:CloudSyncStatus={phase:'loading',message:'正在核对本机与云端进度……',localDirty:false,remoteExists:false,remoteUpdatedAt:null,version:0,lastAction:'none'};
  private started=false;
  private stopped=false;
  private epoch=0;
  private applyingRemote=false;
  private rerun=false;
  private tail:Promise<void>=Promise.resolve();
  private pendingFlush:Promise<void>|null=null;
  private unsubscribe:(()=>void)|undefined;
  private autoTimer:ReturnType<typeof setTimeout>|undefined;
  private pollTimer:ReturnType<typeof setInterval>|undefined;
  private retryTimer:ReturnType<typeof setTimeout>|undefined;
  private conflictRecord:CheckedRecord|null|undefined;
  private readonly debounceMs:number;
  private readonly pollIntervalMs:number;
  private readonly retryIntervalMs:number;
  private readonly autoSync:boolean;
  private readonly isOnline:()=>boolean;

  constructor(
    private readonly store:CloudSyncStore|Store,
    private readonly backend:CloudSaveBackend,
    private readonly userId:string,
    private readonly onStatus:(status:CloudSyncStatus)=>void=()=>{},
    options:CloudSyncOptions={},
  ){
    if(!userId)throw new Error('云存档缺少账号标识。');
    this.debounceMs=Math.max(0,options.debounceMs??1_200);
    this.pollIntervalMs=Math.max(0,options.pollIntervalMs??15_000);
    this.retryIntervalMs=Math.max(0,options.retryIntervalMs??10_000);
    this.autoSync=options.autoSync??true;
    this.isOnline=options.isOnline??(()=>typeof navigator==='undefined'||navigator.onLine!==false);
  }

  get status():CloudSyncStatus{return{...this.value};}

  start():Promise<void>{
    if(this.stopped)return Promise.resolve();
    if(!this.started){
      this.started=true;
      this.unsubscribe=this.store.subscribe(()=>{
        if(this.stopped||this.applyingRemote)return;
        // A successful local write is not yet a successful cloud write. Keep
        // offline/error/conflict details until their underlying cause clears.
        this.publish({localDirty:true,lastAction:'none',...(this.value.phase==='synced'
          ?{phase:'saving',message:'进度已保存在本机，等待同步到云端。'}:{})});
        if(this.value.phase!=='conflict')this.scheduleAuto();
      });
      if(typeof window!=='undefined'){
        window.addEventListener('online',this.online);
        window.addEventListener('pagehide',this.leaving);
      }
      if(typeof document!=='undefined')document.addEventListener('visibilitychange',this.visibility);
      if(this.autoSync&&this.pollIntervalMs>0){
        this.pollTimer=setInterval(()=>{
          if(this.value.phase!=='conflict'&&this.value.phase!=='error'&&(typeof document==='undefined'||!document.hidden))void this.flush();
        },this.pollIntervalMs);
        this.unref(this.pollTimer);
      }
    }
    return this.flush();
  }

  flush():Promise<void>{
    if(this.stopped)return Promise.resolve();
    if(!this.started)return this.start();
    if(this.pendingFlush){this.rerun=true;return this.pendingFlush;}
    const pending=this.enqueue(async epoch=>{
      if(this.value.phase==='conflict')return;
      await this.reconcile(epoch);
    });
    this.pendingFlush=pending.finally(()=>{
      this.pendingFlush=null;
      if(this.rerun&&!this.stopped&&this.value.phase!=='conflict'){
        this.rerun=false;this.scheduleAuto();
      }
    });
    return this.pendingFlush;
  }

  resolveConflict(choice:'local'|'cloud'):Promise<void>{
    return this.enqueue(async epoch=>{
      if(this.value.phase!=='conflict'||this.conflictRecord===undefined)return;
      if(!this.isOnline())throw new TypeError('Network unavailable');
      if(choice==='local'){
        // Use the version displayed in the conflict, never an unconditional write.
        const expectedVersion=this.conflictRecord?.version??0;
        const local=await this.store.snapshot(),hash=await saveChecksum(local);
        if(this.alive(epoch))await this.upload(local,hash,expectedVersion,epoch);
      }else if(choice==='cloud'){
        const raw=await this.backend.readSave(this.userId);
        if(!this.alive(epoch))return;
        this.publish({remoteExists:raw!==null});
        const remote=await this.checked(raw);
        if(!this.alive(epoch))return;
        const payload=remote?.payload??createSave();
        const metadata=remote?this.metadata(remote):{version:0,hash:await saveChecksum(payload),updatedAt:''};
        if(!this.alive(epoch))return;
        this.applyingRemote=true;
        try{await this.store.replace(payload,metadata);}finally{this.applyingRemote=false;}
        if(!this.alive(epoch))return;
        this.conflictRecord=undefined;
        await this.afterSaved(metadata,Boolean(remote),'downloaded',epoch,remote?'已使用云端进度；替换前的本机进度已保留为备份。':'云端暂无存档，已切换为空白进度；原本机进度已保留为备份。');
      }
    });
  }

  stop(){
    if(this.stopped)return;
    this.stopped=true;this.epoch++;
    this.unsubscribe?.();this.unsubscribe=undefined;
    clearTimeout(this.autoTimer);clearTimeout(this.retryTimer);clearInterval(this.pollTimer);
    this.autoTimer=undefined;this.retryTimer=undefined;this.pollTimer=undefined;
    if(typeof window!=='undefined'){
      window.removeEventListener('online',this.online);
      window.removeEventListener('pagehide',this.leaving);
    }
    if(typeof document!=='undefined')document.removeEventListener('visibilitychange',this.visibility);
  }

  private readonly online=()=>{if(!this.stopped&&this.value.phase!=='conflict')void this.flush();};
  private readonly leaving=()=>{
    if(this.stopped||this.value.phase==='conflict')return;
    // Mobile browsers may freeze the debounce timer when hidden. Start the
    // request now; the local copy remains authoritative if unload interrupts it.
    clearTimeout(this.autoTimer);this.autoTimer=undefined;
    void this.flush();
  };
  private readonly visibility=()=>{
    if(typeof document==='undefined')return;
    if(document.hidden)this.leaving();else this.online();
  };
  private alive(epoch:number){return !this.stopped&&epoch===this.epoch;}
  private unref(timer:unknown){(timer as {unref?:()=>void})?.unref?.();}
  private publish(change:Partial<CloudSyncStatus>){
    if(this.stopped)return;
    this.value={...this.value,...change};
    try{this.onStatus(this.status);}catch{/* A rendering callback cannot corrupt sync state. */}
  }
  private scheduleAuto(){
    if(!this.autoSync||this.stopped||this.autoTimer||this.value.phase==='conflict')return;
    // Throttle rather than resetting on every edit: continuous play still saves.
    this.autoTimer=setTimeout(()=>{this.autoTimer=undefined;void this.flush();},this.debounceMs);
    this.unref(this.autoTimer);
  }
  private enqueue(task:(epoch:number)=>Promise<void>):Promise<void>{
    const epoch=this.epoch;
    const operation=this.tail.then(async()=>{
      if(!this.alive(epoch))return;
      try{await task(epoch);}catch(error){if(this.alive(epoch))await this.failure(error,epoch);}
    });
    this.tail=operation.catch(()=>{});
    return operation;
  }
  private async checked(value:CloudSaveRecord|null):Promise<CheckedRecord|null>{
    if(value===null)return null;
    if(!value||!Number.isSafeInteger(value.version)||value.version<1||typeof value.updatedAt!=='string'||!Number.isFinite(Date.parse(value.updatedAt)))throw new CloudDataError('云端存档的版本或保存时间无效。');
    let payload:GameSave;
    try{payload=structuredClone(validateSave(value.payload));}catch{throw new CloudDataError('云端存档未通过完整性检查，本机进度没有被替换。');}
    return{version:value.version,updatedAt:value.updatedAt,payload,hash:await saveChecksum(payload)};
  }
  private metadata(record:CheckedRecord):SaveSyncMetadata{return{version:record.version,hash:record.hash,updatedAt:record.updatedAt};}
  private hasProgress(save:GameSave){return save.handoverDone||save.revision>0;}
  private dirty(save:GameSave,hash:string,metadata:SaveSyncMetadata|null){return !metadata?this.hasProgress(save):hash!==metadata.hash||(metadata.version===0&&this.hasProgress(save));}

  private async reconcile(epoch:number){
    const before=await this.store.snapshot(),beforeHash=await saveChecksum(before);
    if(!this.alive(epoch))return;
    this.publish({localDirty:this.dirty(before,beforeHash,this.store.syncMetadata)});
    if(!this.isOnline())throw new TypeError('Network unavailable');
    const raw=await this.backend.readSave(this.userId);
    if(!this.alive(epoch))return;
    this.publish({remoteExists:raw!==null});
    const remote=await this.checked(raw);
    if(!this.alive(epoch))return;
    // Snapshot after the network read so edits made while reading are included.
    const local=await this.store.snapshot(),localHash=await saveChecksum(local),baseline=this.store.syncMetadata;
    if(!this.alive(epoch))return;
    const dirty=this.dirty(local,localHash,baseline);
    this.publish({localDirty:dirty,remoteExists:Boolean(remote),remoteUpdatedAt:remote?.updatedAt??null,version:remote?.version??0,lastAction:'none'});
    if(!remote){
      if(baseline&&baseline.version>0){this.conflict(null,'云端存档已被删除，请选择保留本机进度重新上传，或使用空白云端进度。');return;}
      if(this.hasProgress(local)){
        if(!baseline){await this.store.setSyncMetadata({version:0,hash:localHash,updatedAt:''});if(!this.alive(epoch))return;}
        await this.upload(local,localHash,0,epoch);
      }else{
        const metadata={version:0,hash:localHash,updatedAt:''};
        await this.store.setSyncMetadata(metadata);
        if(this.alive(epoch))await this.afterSaved(metadata,false,'none',epoch,'账号已连接，开始游玩后会自动保存到云端。');
      }
      return;
    }
    if(localHash===remote.hash){
      const metadata=this.metadata(remote);await this.store.setSyncMetadata(metadata);
      if(this.alive(epoch))await this.afterSaved(metadata,true,'none',epoch);
      return;
    }
    if(!baseline||baseline.version===0){
      if(!this.hasProgress(local))await this.download(remote,localHash,epoch);
      else this.conflict(remote,'本机与云端各有不同进度，请选择要继续使用的一份；不会自动覆盖。');
      return;
    }
    if(remote.version<baseline.version){this.conflict(remote,'云端版本出现回退，请核对后选择要保留的进度。');return;}
    const remoteChanged=remote.version!==baseline.version||remote.hash!==baseline.hash;
    if(remoteChanged){
      if(dirty)this.conflict(remote,'另一台设备与本机都修改了进度，请选择保留本机或云端存档。');
      else await this.download(remote,localHash,epoch);
    }else if(dirty)await this.upload(local,localHash,remote.version,epoch);
    else this.publish({phase:'synced',message:'本机进度已与云端同步。',localDirty:false});
  }

  private async download(remote:CheckedRecord,expectedLocalHash:string,epoch:number){
    if(!this.alive(epoch))return;
    this.publish({phase:'loading',message:'正在载入云端进度……'});
    this.applyingRemote=true;
    let replaced=false;
    try{replaced=await this.store.replaceIfUnchanged(remote.payload,this.metadata(remote),expectedLocalHash);}finally{this.applyingRemote=false;}
    if(!this.alive(epoch))return;
    if(!replaced){
      this.rerun=true;
      this.publish({phase:'saving',message:'检测到新的本机操作，正在重新核对云端版本……',localDirty:true,lastAction:'none'});
      this.scheduleAuto();return;
    }
    await this.afterSaved(this.metadata(remote),true,'downloaded',epoch,'已载入云端进度。');
  }

  private async upload(local:GameSave,hash:string,expectedVersion:number,epoch:number){
    if(!this.alive(epoch))return;
    this.publish({phase:'saving',message:'正在保存到云端，本机进度已保留……',localDirty:true,lastAction:'none'});
    const raw=await this.backend.writeSave(this.userId,structuredClone(local),expectedVersion);
    if(!this.alive(epoch))return;
    const saved=await this.checked(raw);
    if(!saved||saved.version<=expectedVersion||saved.hash!==hash)throw new CloudDataError('云端保存回执与上传内容不一致，请保留本机存档后重试。');
    if(!this.alive(epoch))return;
    const metadata=this.metadata(saved);
    await this.store.setSyncMetadata(metadata);
    if(!this.alive(epoch))return;
    this.conflictRecord=undefined;
    await this.afterSaved(metadata,true,'uploaded',epoch);
  }

  private async afterSaved(metadata:SaveSyncMetadata,remoteExists:boolean,lastAction:CloudSyncStatus['lastAction'],epoch:number,message='本机进度已与云端同步。'){
    const current=await this.store.snapshot(),hash=await saveChecksum(current);
    if(!this.alive(epoch))return;
    const dirty=this.dirty(current,hash,metadata);
    clearTimeout(this.retryTimer);this.retryTimer=undefined;
    this.publish({phase:dirty?'saving':'synced',message:dirty?'本机有新的操作，正在继续同步……':message,localDirty:dirty,remoteExists,remoteUpdatedAt:metadata.updatedAt||null,version:metadata.version,lastAction});
    if(dirty)this.scheduleAuto();
  }
  private conflict(record:CheckedRecord|null,message:string){
    this.conflictRecord=record;
    clearTimeout(this.autoTimer);this.autoTimer=undefined;
    clearTimeout(this.retryTimer);this.retryTimer=undefined;this.rerun=false;
    this.publish({phase:'conflict',message,localDirty:true,remoteExists:Boolean(record),remoteUpdatedAt:record?.updatedAt??null,version:record?.version??0,lastAction:'none'});
  }
  private async failure(error:unknown,epoch:number){
    if(error instanceof CloudConflictError){
      try{const latest=await this.checked(error.latest);if(this.alive(epoch))this.conflict(latest,'另一台设备刚保存了新进度，请重新选择本机或云端存档。');}
      catch(invalid){if(this.alive(epoch))await this.failure(invalid,epoch);}
      return;
    }
    const message=error instanceof Error?error.message:'';
    const offline=!(error instanceof CloudDataError)&&(!this.isOnline()||error instanceof TypeError||/network|fetch|timeout|temporar|unavailable|网络|超时|暂时不可用|ECONN|ENOTFOUND/i.test(message));
    this.publish({phase:offline?'offline':'error',message:offline?'当前无法连接云端，进度已保存在本机；连接恢复后会继续同步。':error instanceof CloudDataError?message:'云存档暂未同步，进度仍保存在本机。请检查账号与服务配置后重试。',lastAction:'none'});
    if(offline&&this.autoSync&&this.retryIntervalMs>0&&!this.retryTimer){
      this.retryTimer=setTimeout(()=>{this.retryTimer=undefined;if(!this.stopped&&this.value.phase!=='conflict')void this.flush();},this.retryIntervalMs);
      this.unref(this.retryTimer);
    }
  }
}
