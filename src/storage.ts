import {createSave,reduce,validateSave} from './domain';
import type {GameSave,Command} from './types';

const DB='shiqu-garden-course-v1';
export interface SaveSyncMetadata {version:number;hash:string;updatedAt:string}
export interface StoreChange {state:GameSave;previous:GameSave;command:Command|null}
function request<T>(r:IDBRequest<T>):Promise<T>{return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??new Error('读取存档失败'));});}
function transactionDone(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??new Error('保存失败，请检查浏览器存储空间'));});}
function stable(value:unknown):string{if(value===null||typeof value!=='object')return JSON.stringify(value);if(Array.isArray(value))return '['+value.map(stable).join(',')+']';return '{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,v])=>JSON.stringify(k)+':'+stable(v)).join(',')+'}';}
export async function saveChecksum(value:unknown){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable(value)));return Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');}

export class Store {
  state:GameSave;
  syncMetadata:SaveSyncMetadata|null;
  readonly profileId:string;
  private db:IDBDatabase;
  private mainKey:string;
  private backupKey:string;
  private metaKey:string;
  private tail:Promise<unknown>=Promise.resolve();
  private listeners=new Set<(change:StoreChange)=>void>();
  warning='';

  private constructor(db:IDBDatabase,state:GameSave,profileId:string,metadata:SaveSyncMetadata|null){
    this.db=db;this.state=state;this.profileId=profileId;this.syncMetadata=metadata;
    this.mainKey=profileId==='guest'?'main':`main:${profileId}`;
    this.backupKey=profileId==='guest'?'backup':`backup:${profileId}`;
    this.metaKey=`sync:${profileId}`;
  }

  static async open(profileId='guest'):Promise<Store>{
    if(!/^[\w:@.-]{1,200}$/.test(profileId))throw new Error('账号存档标识无效');
    if(!globalThis.indexedDB)throw new Error('当前浏览器无法保存游戏，请使用正常模式的 Chrome、Edge 或 Safari 打开。');
    const opening=indexedDB.open(DB,1);opening.onupgradeneeded=()=>opening.result.createObjectStore('saves');
    const db=await request(opening);db.onversionchange=()=>db.close();
    try{
      const mainKey=profileId==='guest'?'main':`main:${profileId}`;
      const backupKey=profileId==='guest'?'backup':`backup:${profileId}`;
      const tx=db.transaction('saves','readonly'),os=tx.objectStore('saves');
      const [main,backup,metadata]=await Promise.all([request(os.get(mainKey)),request(os.get(backupKey)),request(os.get(`sync:${profileId}`))]);
      let state:GameSave,warning='';
      if(main!==undefined){try{state=validateSave(main);}catch{if(backup===undefined)throw new Error('存档无法读取，且没有可用备份。请先保留浏览器数据，并联系制作组。');state=validateSave(backup);warning='主存档异常，已读取上一份有效备份。请导出一份存档留存。';}}
      else if(backup!==undefined){state=validateSave(backup);warning='主存档缺失，已读取上一份有效备份。请导出一份存档留存。';}
      else state=createSave();
      const validMetadata=metadata&&Number.isSafeInteger(metadata.version)&&metadata.version>=0&&typeof metadata.hash==='string'&&/^[a-f0-9]{64}$/.test(metadata.hash)&&typeof metadata.updatedAt==='string'?metadata as SaveSyncMetadata:null;
      const store=new Store(db,state,profileId,validMetadata);store.warning=warning;
      if(main===undefined)await store.persist(state,false);
      else if(!warning&&main.schemaVersion!==state.schemaVersion){
        const migrateTx=db.transaction('saves','readwrite'),done=transactionDone(migrateTx),migrateOs=migrateTx.objectStore('saves');
        migrateOs.put(main,`migration-backup:${profileId}:${main.schemaVersion}`);migrateOs.put(state,mainKey);await done;
      }
      return store;
    }catch(error){db.close();throw error;}
  }

  subscribe(fn:(change:StoreChange)=>void){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
  private async persist(next:GameSave,backup=true,metadata?:SaveSyncMetadata|null){
    const tx=this.db.transaction('saves','readwrite'),done=transactionDone(tx),os=tx.objectStore('saves');
    if(backup)os.put(this.state,this.backupKey);os.put(next,this.mainKey);
    if(metadata!==undefined){if(metadata)os.put(metadata,this.metaKey);else os.delete(this.metaKey);}
    await done;
  }
  private enqueue<T>(fn:()=>Promise<T>):Promise<T>{const result=this.tail.then(fn);this.tail=result.catch(()=>{});return result;}
  private changed(previous:GameSave,command:Command|null){
    const change={state:this.state,previous,command};
    // UI refreshes can unsubscribe and register a new listener. A live Set
    // iteration would visit that new listener again within the same change.
    for(const listener of [...this.listeners])listener(change);
  }
  dispatch(command:Command):Promise<GameSave>{return this.enqueue(async()=>{const previous=this.state,next=reduce(previous,command);if(next!==previous){validateSave(next);await this.persist(next);this.state=next;this.changed(previous,command);}return this.state;});}
  replace(value:unknown,metadata?:SaveSyncMetadata|null){return this.enqueue(async()=>{const previous=this.state,next=validateSave(value);await this.persist(next,true,metadata);this.state=next;if(metadata!==undefined)this.syncMetadata=metadata;this.changed(previous,null);});}
  replaceIfUnchanged(value:unknown,metadata:SaveSyncMetadata,expectedHash:string):Promise<boolean>{return this.enqueue(async()=>{if(await saveChecksum(this.state)!==expectedHash)return false;const previous=this.state,next=validateSave(value);await this.persist(next,true,metadata);this.state=next;this.syncMetadata=metadata;this.changed(previous,null);return true;});}
  setSyncMetadata(metadata:SaveSyncMetadata|null){return this.enqueue(async()=>{await this.persist(this.state,false,metadata);this.syncMetadata=metadata;});}
  reset(){return this.replace(createSave());}
  async snapshot(){await this.tail;return structuredClone(this.state);}
  async close(){await this.tail;this.listeners.clear();this.db.close();}
  async export(){const payload=await this.snapshot();return JSON.stringify({format:'shiqu-garden',formatVersion:1,kind:'save',schemaVersion:payload.schemaVersion,deliveryScope:'core',exportedAt:new Date().toISOString(),payload,sha256:await saveChecksum(payload)},null,2);}
  async import(text:string){
    if(text.length>5_000_000)throw new Error('存档文件过大');
    let obj;try{obj=JSON.parse(text);}catch{throw new Error('这不是有效的JSON存档');}
    if(obj.format!=='shiqu-garden'||obj.formatVersion!==1||obj.kind!=='save')throw new Error('不支持的存档格式，请选择本游戏导出的正式存档。');
    if(obj.sha256!==await saveChecksum(obj.payload))throw new Error('存档校验未通过，当前进度没有改变。');
    await this.replace(obj.payload);
  }
}
