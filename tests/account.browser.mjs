import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';

// Real DOM + IndexedDB; the injected backend is deliberately not Tencent Cloud.
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const results=[],errors=[];
await mkdir('test-results',{recursive:true});
async function harness(viewport={width:1366,height:900}){
  const context=await browser.newContext({viewport});const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,r=>r.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
  await page.goto(base,{waitUntil:'networkidle'});
  await page.evaluate(async()=>{
    await import('/src/style.css');
    const {Store}=await import('/src/storage.ts');
    const {AccountUI}=await import('/src/cloud/account.ts');
    const {createSave,reduce}=await import('/src/domain.ts');
    const {CloudConflictError}=await import('/src/cloud/types.ts');
    const records=new Map(),users=new Map([['a@example.test',{id:'a',email:'a@example.test'}],['b@example.test',{id:'b',email:'b@example.test'}]]);
    const remoteA=reduce(createSave(),{type:'handover',nickname:'云端甲',appearance:'girl'});
    records.set('a',{version:1,payload:remoteA,updatedAt:new Date().toISOString()});
    let current=null,listener=()=>{},registration=false,releaseLogin=null,delayLogin=false,offline=false;
    const backend={providerId:'cloudbase',
      currentUser:async()=>current,
      onUserChange(fn){listener=fn;return()=>{listener=()=>{};};},
      async signIn(email,password){if(delayLogin)await new Promise(resolve=>releaseLogin=resolve);if(password!=='test-password'||!users.has(email))throw new Error('邮箱或密码不正确');current=users.get(email);listener(current);return current;},
      async beginRegistration(email,password){registration=true;this.pending={email,password};},
      async completeRegistration(code){if(!registration)throw new Error('注册已取消');if(code!=='123456')throw new Error('验证码不正确');registration=false;current={id:'registered',email:this.pending.email};listener(current);return current;},
      cancelRegistration(){registration=false;delete this.pending;},
      async signOut(){current=null;listener(null);},
      async readSave(id){if(offline)throw new Error('Network unavailable');return structuredClone(records.get(id)||null);},
      async writeSave(id,payload,version){if(offline)throw new Error('Network unavailable');const old=records.get(id);if((old?.version||0)!==version)throw new CloudConflictError(structuredClone(old||null));const row={version:version+1,payload:structuredClone(payload),updatedAt:new Date().toISOString()};records.set(id,row);return structuredClone(row);}
    };
    let store=await Store.open();await store.dispatch({type:'handover',nickname:'游客原档',appearance:'boy'});
    const close=()=>{ui.clearRegistration();document.querySelector('#modal-overlay')?.remove();};
    const modal=(title,render)=>{close();const overlay=document.createElement('div');overlay.id='modal-overlay';overlay.className='modal-overlay';const dialog=document.createElement('section');dialog.className='modal-dialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-label',title);const header=document.createElement('header');header.className='modal-header';const h=document.createElement('h2');h.textContent=title;const b=document.createElement('button');b.className='icon-button';b.textContent='关闭';b.onclick=close;header.append(h,b);const body=document.createElement('div');body.className='modal-body';dialog.append(header,body);overlay.append(dialog);document.body.append(overlay);render(body);};
    const notices=[];
    const ui=new AccountUI({getStore:()=>store,useStore:async next=>{close();if(store!==next)await store.close();store=next;},modal,returnToGame:close,notify:msg=>notices.push(msg)});
    document.querySelector('#app').innerHTML='<main><div id="test-menu"></div></main>';
    await ui.initializeBackend(backend);ui.mountTitle(document.querySelector('#test-menu'));ui.show();
    window.accountTest={ui,backend,records,notices,get store(){return store;},get current(){return current;},get registration(){return registration;},set offline(value){offline=value;},set delayLogin(value){delayLogin=value;},release(){releaseLogin?.();},remoteChange(id){const old=records.get(id);records.set(id,{...old,version:old.version+1,payload:reduce(old.payload,{type:'clean',zone:'clean_a'})});}};
  });
  page.on('dialog',d=>d.accept());return{context,page};
}
async function login(page,email='a@example.test'){
  await page.getByLabel('邮箱',{exact:true}).fill(email);await page.getByLabel('密码',{exact:true}).fill('test-password');
  await page.getByRole('button',{name:'登录并读取云存档'}).click();
  await expect(page.locator('.account-heading')).toBeVisible();
}
async function layout(page,label){
  const bounds=await page.evaluate(()=>{
    const nodes=[...document.querySelectorAll('.account-dialog,.account-body,.account-body input,.account-body button')].filter(n=>n.getBoundingClientRect().width&&n.getBoundingClientRect().height);
    const failures=nodes.filter(n=>{const r=n.getBoundingClientRect();return r.top< -1||r.left< -1||r.bottom>innerHeight+1||r.right>innerWidth+1||n.scrollHeight>n.clientHeight+2;}).map(n=>n.className||n.tagName);
    return{failures,overflow:document.documentElement.scrollWidth>innerWidth};
  });assert.deepEqual(bounds,{failures:[],overflow:false},label);results.push(label);
}
try{
  const {context,page}=await harness();
  await login(page);
  assert.equal(await page.evaluate(()=>accountTest.store.state.player.nickname),'云端甲');
  assert.equal(await page.evaluate(()=>accountTest.store.profileId),'cloudbase:a');results.push('登录读取云档，真实IndexedDB按账号隔离');
  await page.getByRole('button',{name:'退出登录',exact:true}).click();
  await expect(page.getByLabel('邮箱',{exact:true})).toBeVisible();
  assert.equal(await page.evaluate(()=>accountTest.store.state.player.nickname),'游客原档');results.push('退出登录恢复原游客档');
  await login(page,'b@example.test');
  assert.equal(await page.evaluate(()=>accountTest.store.state.handoverDone),false);results.push('账号乙不会继承账号甲或游客进度');
  await page.getByRole('button',{name:'将本机游客进度迁入此账号'}).click();
  await expect.poll(()=>page.evaluate(()=>accountTest.records.get('b')?.payload.player.nickname)).toBe('游客原档');
  assert.equal(await page.evaluate(async()=>{const {Store}=await import('/src/storage.ts');const guest=await Store.open();const name=guest.state.player.nickname;await guest.close();return name;}),'游客原档');results.push('显式迁移游客进度并上传，游客原档保留');
  await page.evaluate(async()=>{accountTest.offline=true;await accountTest.store.dispatch({type:'clean',zone:'clean_a'});});
  await page.waitForTimeout(1500);assert.equal(await page.evaluate(()=>accountTest.store.state.cleanedZones.includes('clean_a')),true);
  await page.evaluate(()=>accountTest.ui.show());await expect(page.locator('.account-heading')).toContainText('离线');
  await page.evaluate(()=>accountTest.offline=false);await page.getByRole('button',{name:'立即同步'}).click();
  await expect.poll(()=>page.evaluate(()=>accountTest.records.get('b')?.payload.cleanedZones.includes('clean_a'))).toBe(true);results.push('断网保留本机操作，恢复联网可同步');
  await page.evaluate(async()=>{accountTest.remoteChange('b');await accountTest.store.dispatch({type:'clean',zone:'clean_b'});});
  await page.getByRole('button',{name:'立即同步'}).click();
  await expect(page.getByRole('button',{name:'使用云端进度'})).toBeVisible();
  await page.getByRole('button',{name:'保留本机并上传'}).click();
  await expect.poll(()=>page.evaluate(()=>accountTest.records.get('b')?.payload.cleanedZones.includes('clean_b'))).toBe(true);results.push('并发冲突通过明确选择解决');
  await page.getByRole('button',{name:'退出登录',exact:true}).click();
  await page.getByRole('button',{name:'注册账号',exact:true}).click();
  await page.getByLabel('邮箱',{exact:true}).fill('new@example.test');await page.getByLabel('密码',{exact:true}).fill('test-password');
  await page.getByRole('button',{name:'发送注册验证码'}).click();await expect(page.getByLabel('邮箱验证码')).toBeVisible();
  await page.getByLabel('邮箱验证码').fill('999999');await page.getByRole('button',{name:'验证邮箱并创建账号'}).click();await expect(page.getByRole('alert')).toContainText('验证码不正确');
  await page.getByRole('button',{name:'关闭',exact:true}).click();assert.equal(await page.evaluate(()=>accountTest.registration),false);results.push('错误验证码保留表单，关闭注册清除验证闭包');
  await page.evaluate(()=>accountTest.ui.show());await page.evaluate(()=>accountTest.delayLogin=true);
  await page.getByLabel('邮箱',{exact:true}).fill('a@example.test');await page.getByLabel('密码',{exact:true}).fill('test-password');await page.getByRole('button',{name:'登录并读取云存档'}).click();
  await page.getByRole('button',{name:'关闭',exact:true}).click();await page.evaluate(()=>accountTest.release());await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>accountTest.store.profileId),'guest');assert.equal(await page.evaluate(()=>accountTest.current),null);results.push('登录等待时取消，不切换存档或残留登录态');
  await context.close();
  for(const viewport of [{width:1366,height:900},{width:844,height:390},{width:667,height:375},{width:390,height:844}]){
    const {context,page}=await harness(viewport);const size=`${viewport.width}×${viewport.height}`;
    await layout(page,`${size}登录完整可见`);
    await page.getByRole('button',{name:'注册账号',exact:true}).click();await page.getByLabel('邮箱',{exact:true}).fill('new@example.test');await page.getByLabel('密码',{exact:true}).fill('test-password');await page.getByRole('button',{name:'发送注册验证码'}).click();await expect(page.getByLabel('邮箱验证码')).toBeVisible();
    await layout(page,`${size}注册验证码完整可见`);
    await page.getByLabel('邮箱验证码').fill('123456');await page.getByRole('button',{name:'验证邮箱并创建账号'}).click();await expect(page.locator('.account-heading')).toBeVisible();await layout(page,`${size}已登录卡片完整可见`);
    await page.screenshot({path:`test-results/account-${viewport.width}x${viewport.height}.png`});await context.close();
  }
  assert.deepEqual(errors,[]);await writeFile('docs/account-checks.json',JSON.stringify({date:new Date().toISOString(),scope:'Real browser DOM and IndexedDB with injected fake backend; not live Tencent Cloud verification',results,errors},null,2));console.log(JSON.stringify({passed:results.length,results,errors},null,2));
}catch(error){for(const c of browser.contexts())for(const page of c.pages()){console.log('FAILED_PAGE',await page.locator('body').innerText());await page.screenshot({path:'test-results/account-failure.png'});}throw error;}finally{await browser.close();}
