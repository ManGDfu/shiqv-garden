import type {GameSave} from '../types';
import {CloudConflictError,type CloudBackend,type CloudBasePublicConfig,type CloudSaveRecord,type CloudUser} from './types';

const SAVE_TABLE='shiqu_saves';
const SAVE_COLUMNS='owner_id,version,payload,updated_at';

// The published 3.11.2 aggregate declarations refer to missing subpackage .d.ts
// files. Keep the narrow contract used here explicit, and validate server data.
interface SdkResult {data?:unknown;error?:unknown;status?:number}
export interface CloudBaseAuthClient {
  getSession():Promise<SdkResult>;
  signInWithPassword(credentials:{email:string;password:string}):Promise<SdkResult>;
  signUp(credentials:{email:string;password:string}):Promise<SdkResult>;
  signOut():Promise<SdkResult|void>;
  onAuthStateChange(listener:(event:string,session:unknown)=>void):{
    data:{subscription:{unsubscribe():void}};
  };
}
export interface CloudBaseSaveQuery extends PromiseLike<SdkResult> {
  select(columns:string):CloudBaseSaveQuery;
  eq(column:string,value:string|number):CloudBaseSaveQuery;
  limit(count:number):CloudBaseSaveQuery;
}
export interface CloudBaseDatabaseClient {
  from(table:string):{
    select(columns:string):CloudBaseSaveQuery;
    insert(value:Record<string,unknown>):CloudBaseSaveQuery;
    update(value:Record<string,unknown>):CloudBaseSaveQuery;
  };
}

function object(value:unknown):Record<string,unknown>|null {
  return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
}

function errorCode(error:unknown):string {
  const e=object(error);
  // The live Web SDK wraps PG SQLSTATEs, e.g. DATABASE_23505. Accept the
  // unwrapped shape as well, so duplicate first saves reach conflict handling.
  return String(e?.code??e?.error_code??e?.error??'').replace(/^DATABASE_([0-9A-Z]{5})$/,'$1');
}

function cloudError(error:unknown):Error {
  const code=errorCode(error);
  const messages:Record<string,string>={
    invalid_credentials:'邮箱或密码不正确。',
    invalid_password:'密码不正确或不符合云端要求。',
    user_not_found:'这个邮箱尚未注册，请先注册。',
    login_type_disabled:'云端尚未开启此登录方式，请联系小园管理员。',
    unimplemented:'云端邮箱或密码登录尚未配置完成，请联系小园管理员。',
    unauthenticated:'登录已过期，请重新登录。',
    permission_denied:'云端访问被拒绝，请检查登录状态、安全域名和存档权限。',
    '42501':'云端存档权限尚未配置完成，请联系小园管理员。',
    resource_exhausted:'请求过于频繁或云端额度已用完，请稍后重试。',
    unreachable:'无法连接云端，请检查网络后重试。',
    unavailable:'云端服务暂时不可用，请稍后重试。',
  };
  const raw=object(error)?.message;
  const message=messages[code]??(typeof raw==='string'&&raw?raw.slice(0,300):'云端请求失败，请稍后重试。');
  const result=new Error(message);
  result.name='CloudBaseError';
  return result;
}

function resultData(result:SdkResult):Record<string,unknown> {
  if(result.error)throw cloudError(result.error);
  const data=object(result.data);
  if(!data)throw new Error('云端返回的数据格式不正确，请稍后重试。');
  return data;
}

function userFrom(value:unknown):CloudUser|null {
  if(value==null)return null;
  const user=object(value);
  if(!user||typeof user.id!=='string'||!user.id||user.id.length>64)throw new Error('云端未返回有效的用户身份，请重新登录。');
  return {id:user.id,email:typeof user.email==='string'?user.email:''};
}

function authenticatedUser(result:SdkResult):CloudUser {
  const data=resultData(result),session=object(data.session);
  const user=userFrom(session?.user??data.user);
  if(!session||!user)throw new Error('登录尚未完成，请重新登录。');
  return user;
}

function rowsFrom(result:SdkResult):unknown[] {
  if(result.error)throw cloudError(result.error);
  if(!Array.isArray(result.data))throw new Error('云端存档返回的数据格式不正确，请稍后重试。');
  return result.data;
}

function recordFrom(value:unknown,expectedOwner:string):CloudSaveRecord {
  const row=object(value);
  if(!row||row.owner_id!==expectedOwner||!Number.isSafeInteger(row.version)||Number(row.version)<1||
    typeof row.updated_at!=='string'||!Number.isFinite(Date.parse(row.updated_at))||!Object.hasOwn(row,'payload')){
    throw new Error('云端存档记录不完整，请联系小园管理员。');
  }
  return {version:Number(row.version),payload:row.payload,updatedAt:row.updated_at};
}

/** Uses real Auth and PostgreSQL clients. Exported for contract-level tests. */
export class CloudBaseBackend implements CloudBackend {
  readonly providerId:string;
  private verifyRegistration:((params:{token:string})=>Promise<SdkResult>)|null=null;
  private registrationGeneration=0;

  constructor(private readonly auth:CloudBaseAuthClient,private readonly database:CloudBaseDatabaseClient,envId:string){
    this.providerId=`cloudbase:${envId}`;
  }

  async currentUser():Promise<CloudUser|null>{
    const data=resultData(await this.auth.getSession());
    if(data.session==null)return null;
    const session=object(data.session);
    if(!session)throw new Error('云端会话格式不正确，请重新登录。');
    return userFrom(session.user);
  }

  onUserChange(listener:(user:CloudUser|null)=>void):()=>void {
    const {data:{subscription}}=this.auth.onAuthStateChange((_event,session)=>{
      // No asynchronous SDK calls inside its auth callback: some SDK events
      // are emitted while the session refresh lock is held.
      const current=object(session);
      listener(current?userFrom(current.user):null);
    });
    return ()=>subscription.unsubscribe();
  }

  async signIn(email:string,password:string):Promise<CloudUser>{
    this.cancelRegistration();
    return authenticatedUser(await this.auth.signInWithPassword({email:email.trim(),password}));
  }

  async beginRegistration(email:string,password:string):Promise<void>{
    this.cancelRegistration();
    const generation=this.registrationGeneration;
    const data=resultData(await this.auth.signUp({email:email.trim(),password}));
    if(generation!==this.registrationGeneration)return;
    if(typeof data.verifyOtp!=='function')throw new Error('云端未返回邮箱验证步骤，请重新获取验证码。');
    // Retain the SDK closure only in memory; never persist passwords/OTP codes.
    this.verifyRegistration=data.verifyOtp as (params:{token:string})=>Promise<SdkResult>;
  }

  async completeRegistration(code:string):Promise<CloudUser>{
    const verify=this.verifyRegistration,generation=this.registrationGeneration;
    if(!verify)throw new Error('请先填写邮箱和密码并获取验证码。');
    const token=code.trim();
    if(!token)throw new Error('请输入邮件中的验证码。');
    const user=authenticatedUser(await verify({token}));
    // Leave the callback available after a failed verification, so the player
    // can correct a mistyped code without requesting another email.
    if(generation===this.registrationGeneration)this.cancelRegistration();
    return user;
  }

  cancelRegistration():void {
    this.registrationGeneration++;
    this.verifyRegistration=null;
  }

  async signOut():Promise<void>{
    this.cancelRegistration();
    const result=await this.auth.signOut();
    if(result?.error)throw cloudError(result.error);
  }

  private async requireOwner(userId:string):Promise<void>{
    const user=await this.currentUser();
    if(!user||user.id!==userId)throw new Error('当前登录账号与存档不一致，请重新登录。');
  }

  async readSave(userId:string):Promise<CloudSaveRecord|null>{
    await this.requireOwner(userId);
    return this.readOwnSave(userId);
  }

  private async readOwnSave(userId:string):Promise<CloudSaveRecord|null>{
    const rows=rowsFrom(await this.database.from(SAVE_TABLE).select(SAVE_COLUMNS).eq('owner_id',userId).limit(2));
    if(rows.length>1)throw new Error('云端存档表缺少唯一约束，请联系小园管理员。');
    return rows.length?recordFrom(rows[0],userId):null;
  }

  async writeSave(userId:string,payload:GameSave,expectedVersion:number):Promise<CloudSaveRecord>{
    if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0||expectedVersion>=2_147_483_647){
      throw new Error('云端存档版本不正确，请重新读取存档。');
    }
    await this.requireOwner(userId);
    // Capture the submitted snapshot before the asynchronous request. The PG
    // version is a separate concurrency token, not GameSave.revision.
    const snapshot:unknown=JSON.parse(JSON.stringify(payload));
    const table=this.database.from(SAVE_TABLE);
    const result=expectedVersion===0
      ?await table.insert({owner_id:userId,version:1,payload:snapshot}).select(SAVE_COLUMNS)
      :await table.update({version:expectedVersion+1,payload:snapshot})
        .eq('owner_id',userId).eq('version',expectedVersion).select(SAVE_COLUMNS);
    if(result.error){
      if(expectedVersion===0&&errorCode(result.error)==='23505'){
        throw new CloudConflictError(await this.readOwnSave(userId));
      }
      throw cloudError(result.error);
    }
    const rows=rowsFrom(result);
    // The comparison and update are one SQL statement. Empty RETURNING means
    // another device changed the version; it never authorizes a blind retry.
    if(rows.length===0)throw new CloudConflictError(await this.readOwnSave(userId));
    if(rows.length!==1)throw new Error('云端返回了多条存档，请联系小园管理员。');
    const saved=recordFrom(rows[0],userId);
    if(saved.version!==expectedVersion+1)throw new Error('云端存档版本异常，请重新读取存档。');
    return saved;
  }
}

export async function createCloudBaseBackend(config:CloudBasePublicConfig):Promise<CloudBackend>{
  if(config.enabled!==true)throw new Error('此版本尚未启用云端存档。');
  if(typeof config.envId!=='string'||typeof config.region!=='string'||typeof config.publishableKey!=='string'||
    !config.envId.trim()||!config.region.trim()||!config.publishableKey.trim()){
    throw new Error('云端存档尚未配置完成，请联系小园管理员。');
  }
  // Kept out of the initial game bundle and not evaluated in local-only mode.
  const {default:cloudbase}=await import('@cloudbase/js-sdk');
  const app=cloudbase.init({env:config.envId.trim(),region:config.region.trim(),accessKey:config.publishableKey.trim(),persistence:'local'});
  return new CloudBaseBackend(app.auth as unknown as CloudBaseAuthClient,app.rdb() as unknown as CloudBaseDatabaseClient,config.envId.trim());
}
