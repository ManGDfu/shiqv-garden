import test from 'node:test';
import assert from 'node:assert/strict';
import {CloudBaseBackend,type CloudBaseAuthClient,type CloudBaseDatabaseClient,type CloudBaseSaveQuery} from '../src/cloud/cloudbase';
import {CloudConflictError} from '../src/cloud/types';
import {createSave} from '../src/domain';

// Contract doubles exercise client conflict decisions. They are deliberately
// not described as a real CloudBase/RLS/network test.
type Result={data?:unknown;error?:unknown};
type Row={owner_id:string;version:number;payload:unknown;updated_at:string};
const user={id:'player-a',email:'player-a@example.com'};
const session=()=>({user});

function authClient(overrides:Partial<CloudBaseAuthClient>={}):CloudBaseAuthClient {
  return {
    async getSession(){return {data:{session:session(),user},error:null};},
    async signInWithPassword(){return {data:{session:session(),user},error:null};},
    async signUp(){return {data:{verifyOtp:async()=>({data:{session:session(),user},error:null})},error:null};},
    async signOut(){return {data:{},error:null};},
    onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};},
    ...overrides,
  };
}

class MemoryDatabase implements CloudBaseDatabaseClient {
  readonly rows=new Map<string,Row>();
  readonly requests:Array<{kind:string;filters:Map<string,string|number>}>=[];
  nextError:unknown=null;
  from(table:string){
    assert.equal(table,'shiqu_saves');
    return {
      select:(_columns:string)=>new Query(this,'select'),
      insert:(value:Record<string,unknown>)=>new Query(this,'insert',value),
      update:(value:Record<string,unknown>)=>new Query(this,'update',value),
    };
  }
}

class Query implements CloudBaseSaveQuery {
  private readonly filters=new Map<string,string|number>();
  private maximum=Infinity;
  constructor(private readonly database:MemoryDatabase,private readonly kind:'select'|'insert'|'update',private readonly value:Record<string,unknown>={}){}
  select(_columns:string):CloudBaseSaveQuery{return this;}
  eq(column:string,value:string|number):CloudBaseSaveQuery{this.filters.set(column,value);return this;}
  limit(count:number):CloudBaseSaveQuery{this.maximum=count;return this;}
  then<T=Result,U=never>(resolve?:((value:Result)=>T|PromiseLike<T>)|null,reject?:((reason:unknown)=>U|PromiseLike<U>)|null):PromiseLike<T|U>{
    return Promise.resolve().then(()=>this.execute()).then(resolve,reject);
  }
  private execute():Result{
    this.database.requests.push({kind:this.kind,filters:new Map(this.filters)});
    if(this.database.nextError){const error=this.database.nextError;this.database.nextError=null;return {data:null,error};}
    const clone=(rows:Row[])=>JSON.parse(JSON.stringify(rows));
    if(this.kind==='insert'){
      const owner=String(this.value.owner_id);
      if(this.database.rows.has(owner))return {data:null,error:{code:'23505',message:'duplicate key'}};
      const row:Row={owner_id:owner,version:Number(this.value.version),payload:this.value.payload,updated_at:'2026-11-26T10:00:00.000Z'};
      this.database.rows.set(owner,row);
      return {data:clone([row]),error:null};
    }
    const matches=[...this.database.rows.values()].filter(row=>[...this.filters].every(([key,value])=>row[key as keyof Row]===value));
    if(this.kind==='update'){
      assert(this.filters.has('owner_id'),'updates must constrain owner');
      assert(this.filters.has('version'),'updates must compare the expected version atomically');
      for(const row of matches){row.version=Number(this.value.version);row.payload=this.value.payload;row.updated_at='2026-11-26T10:00:01.000Z';}
    }
    return {data:clone(matches.slice(0,this.maximum)),error:null};
  }
}

test('two devices creating the same first cloud save cannot silently overwrite each other',async()=>{
  const db=new MemoryDatabase(),a=new CloudBaseBackend(authClient(),db,'env'),b=new CloudBaseBackend(authClient(),db,'env');
  const left=createSave(),right={...createSave(),coins:345};
  const results=await Promise.allSettled([a.writeSave(user.id,left,0),b.writeSave(user.id,right,0)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const conflict=results.find(r=>r.status==='rejected');
  assert(conflict?.status==='rejected'&&conflict.reason instanceof CloudConflictError);
  assert(conflict.reason.latest);
  assert.equal(conflict.reason.latest.version,1);
  assert.equal(db.rows.get(user.id)!.version,1);
  assert.deepEqual(conflict.reason.latest.payload,db.rows.get(user.id)!.payload);
});

test('a stale expected version returns the winner and leaves its progress intact',async()=>{
  const db=new MemoryDatabase(),a=new CloudBaseBackend(authClient(),db,'env'),b=new CloudBaseBackend(authClient(),db,'env');
  await a.writeSave(user.id,createSave(),0);
  const [aRead,bRead]=await Promise.all([a.readSave(user.id),b.readSave(user.id)]);
  assert.equal(aRead!.version,bRead!.version);
  const left={...createSave(),coins:201},right={...createSave(),coins:999};
  const results=await Promise.allSettled([a.writeSave(user.id,left,aRead!.version),b.writeSave(user.id,right,bRead!.version)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const saved=results.find(r=>r.status==='fulfilled');
  assert(saved?.status==='fulfilled');
  assert.equal(saved.value.version,2);
  const conflict=results.find(r=>r.status==='rejected');
  assert(conflict?.status==='rejected'&&conflict.reason instanceof CloudConflictError);
  assert.deepEqual(conflict.reason.latest,saved.value);
  assert.deepEqual((await a.readSave(user.id))!.payload,saved.value.payload);
});

test('the live SDK DATABASE_ prefix still turns a duplicate first save into a conflict',async()=>{
  const db=new MemoryDatabase(),backend=new CloudBaseBackend(authClient(),db,'env');
  const winner=await backend.writeSave(user.id,createSave(),0);
  db.nextError={code:'DATABASE_23505',message:'duplicate key value violates unique constraint'};
  await assert.rejects(backend.writeSave(user.id,{...createSave(),coins:999},0),error=>{
    assert(error instanceof CloudConflictError);
    assert.deepEqual(error.latest,winner);
    return true;
  });
  assert.deepEqual(await backend.readSave(user.id),winner);
});

test('a missing row for an existing version is a conflict, not permission to insert',async()=>{
  const db=new MemoryDatabase(),backend=new CloudBaseBackend(authClient(),db,'env');
  await assert.rejects(backend.writeSave(user.id,createSave(),8),error=>error instanceof CloudConflictError&&error.latest===null);
  assert.equal(db.rows.size,0);
  assert.equal(db.requests.filter(r=>r.kind==='insert').length,0);
});

test('switching accounts rejects reads and writes for the previous owner before querying PG',async()=>{
  const db=new MemoryDatabase(),backend=new CloudBaseBackend(authClient(),db,'env');
  await assert.rejects(backend.readSave('player-b'),/账号与存档不一致/);
  await assert.rejects(backend.writeSave('player-b',createSave(),0),/账号与存档不一致/);
  assert.equal(db.requests.length,0);
});

test('registration verifies through the SDK closure and allows correcting a wrong code',async()=>{
  let attempts=0,received='';
  const backend=new CloudBaseBackend(authClient({async signUp(credentials){
    received=credentials.email;
    return {data:{verifyOtp:async({token}:{token:string})=>{
      attempts++;
      return token==='123456'?{data:{session:session(),user},error:null}:{data:{session:null},error:{code:'invalid_argument',message:'验证码不正确'}};
    }},error:null};
  }}),new MemoryDatabase(),'env');
  await assert.rejects(backend.completeRegistration('123456'),/先填写/);
  await backend.beginRegistration(' player-a@example.com ','password');
  assert.equal(received,'player-a@example.com');
  await assert.rejects(backend.completeRegistration('000000'),/验证码不正确/);
  assert.deepEqual(await backend.completeRegistration('123456'),user);
  assert.equal(attempts,2);
  await assert.rejects(backend.completeRegistration('123456'),/先填写/);
});

test('canceling an in-flight registration cannot restore its verification callback',async()=>{
  let finish!:(value:Result)=>void;
  const backend=new CloudBaseBackend(authClient({signUp:()=>new Promise(resolve=>{finish=resolve;})}),new MemoryDatabase(),'env');
  const pending=backend.beginRegistration(user.email,'password');
  backend.cancelRegistration();
  finish({data:{verifyOtp:async()=>({data:{session:session(),user},error:null})},error:null});
  await pending;
  await assert.rejects(backend.completeRegistration('123456'),/先填写/);
});

test('permission errors are not interpreted as empty saves or successful logout',async()=>{
  const db=new MemoryDatabase(),backend=new CloudBaseBackend(authClient({async signOut(){return {data:{},error:{code:'unreachable'}};}}),db,'env');
  for(const code of ['42501','DATABASE_42501']){
    db.nextError={code};
    await assert.rejects(backend.readSave(user.id),/权限尚未配置/);
  }
  await assert.rejects(backend.signOut(),/无法连接云端/);
});
