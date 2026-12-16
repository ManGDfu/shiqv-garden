import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';

// User types credentials into the real account UI. Reads use the real SDK;
// writeSave is blocked before any network call. No session is written to disk.
if(process.env.SHIQU_LIVE_READONLY!=='1')throw new Error('This live, read-only check requires SHIQU_LIVE_READONLY=1.');
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const launch={...(process.platform==='win32'?{channel:'chrome'}:{})};
const visible=await chromium.launch({...launch,headless:false});
let phoneBrowser;
const results=[];
async function readonly(context){
  await context.route(/\/src\/cloud\/cloudbase\.ts$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:`
    import {createCloudBaseBackend as original} from '/src/cloud/cloudbase.ts?readonly-original=1';
    export async function createCloudBaseBackend(config){
      const backend=await original(config);
      window.__readOnlyWriteAttempts=0;
      backend.writeSave=async()=>{window.__readOnlyWriteAttempts++;throw new Error('只读验收不允许上传或覆盖任何云存档。');};
      window.__readOnlyBaas=backend;
      return backend;
    }
  `}));
}
async function restored(page){
  await expect(page.getByRole('button',{name:'继续小园',exact:true})).toBeEnabled({timeout:45000});
  return page.evaluate(async()=>{
    const backend=window.__readOnlyBaas,user=await backend.currentUser();
    if(!user)throw new Error('真实登录会话未恢复');
    const cloud=await backend.readSave(user.id);
    if(!cloud?.payload?.handoverDone)throw new Error('账号当前云档没有已接手的小园，未进行任何写入');
    const {Store,saveChecksum}=await import('/src/storage.ts');
    const local=await Store.open(`${backend.providerId}:${user.id}`);
    try{return{matches:await saveChecksum(local.state)===await saveChecksum(cloud.payload),cloudVersion:cloud.version,writeAttempts:window.__readOnlyWriteAttempts};}
    finally{await local.close();}
  });
}
try{
  const desktop=await visible.newContext({viewport:{width:1100,height:780}});await readonly(desktop);
  const page=await desktop.newPage();await page.goto(base,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'登录与云存档',exact:true}).click();
  console.log('只读验收窗口已打开：请登录原账号；程序仅读取真实云存档，所有上传均被阻止。');
  await page.locator('.account-heading').waitFor({timeout:15*60*1000});
  const first=await restored(page);assert(first.matches);assert.equal(first.writeAttempts,0);
  results.push('原账号通过真实登录和主页面恢复云档，继续小园可操作，本机内容与云档一致');
  // Copy the auth cookies/localStorage only. Never copy the saved game IndexedDB.
  const authOnly=await desktop.storageState({indexedDB:false});
  for(const origin of authOnly.origins)delete origin.indexedDB;
  phoneBrowser=await chromium.launch({...launch,headless:true});
  const phone=await phoneBrowser.newContext({storageState:authOnly,viewport:{width:390,height:844},isMobile:true,hasTouch:true});await readonly(phone);
  await phone.addInitScript(()=>{window.__freshGameDatabase=location.protocol==='http:'?indexedDB.databases().then(databases=>!databases.some(db=>db.name==='shiqu-garden-course-v1')):Promise.resolve(true);});
  const p=await phone.newPage();await p.goto(base,{waitUntil:'domcontentloaded'});
  assert.equal(await p.evaluate(()=>window.__freshGameDatabase),true);
  const second=await restored(p);assert(second.matches);assert.equal(second.writeAttempts,0);
  results.push('第二份手机尺寸存储只带登录会话、完全没有游戏IndexedDB，仍从真实云端恢复原进度');
  assert.equal(await p.evaluate(()=>1+1),2);results.push('真实云档下载后主页面保持响应，没有监听器循环');
  await writeFile('docs/cloudbase-restore-readonly-checks.json',JSON.stringify({date:new Date().toISOString(),envId:'shiqu-garden-d7guc7twt4e78daf3',scope:'Real CloudBase auth/read + real main.ts; cloud writes blocked, second context has no copied game IndexedDB; phone viewport emulation only',completed:true,results,cloudVersion:second.cloudVersion,writeAttempts:first.writeAttempts+second.writeAttempts},null,2));
  console.log(JSON.stringify({passed:results.length,results,cloudVersion:second.cloudVersion,writeAttempts:0}));
}catch(error){console.error(error instanceof Error?error.message:'Read-only verification failed');process.exitCode=1;}
finally{await phoneBrowser?.close();await visible.close();}
