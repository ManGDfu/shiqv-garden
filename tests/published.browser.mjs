import assert from 'node:assert/strict';
import {mkdir,writeFile,readdir,readFile} from 'node:fs/promises';
import {chromium,expect,devices} from '@playwright/test';

const base=process.env.SHIQU_PUBLISHED_URL||'https://shiqu-garden-d7guc7twt4e78daf3-1525658281.tcloudbaseapp.com/';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const results=[],errors=[],failedAssets=[];
const {version}=JSON.parse(await readFile('package.json','utf8'));
const buildEntry=(await readFile('dist/index.html','utf8')).match(/assets\/([^"\s]+\.js)/)?.[1];
await mkdir('test-results',{recursive:true});
const cloudChunk=(await readdir('dist/assets')).find(name=>/^cloudbase-.*\.js$/.test(name));
async function open(page,label){
  page.on('pageerror',e=>errors.push({label,message:e.message}));
  page.on('response',response=>{const url=new URL(response.url());if(url.origin===new URL(base).origin&&response.status()>=400&&(/\.(js|css|woff2|webp|json)$/.test(url.pathname)||url.pathname==='/'))failedAssets.push({label,path:url.pathname,status:response.status()});});
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
  const confirm=page.getByText('确定访问',{exact:true});
  if(await confirm.isVisible()){await confirm.click();results.push(`${label}首次访问提示可确认`);}
  await expect(page.getByRole('button',{name:'开始游戏',exact:true})).toBeVisible({timeout:60000});
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.title(),'拾趣小园');assert.equal(await page.locator('.title-foot').count(),0);
  results.push(`${label}公开HTTPS入口、标题、字体及首页菜单正常`);
}
try{
  const desktop=await browser.newContext({viewport:{width:1366,height:900}}),page=await desktop.newPage();
  await open(page,'电脑');
  await page.getByRole('button',{name:'登录与云存档',exact:true}).click();
  await expect(page.getByRole('button',{name:'登录并读取云存档'})).toBeVisible({timeout:20000});
  const auth=await page.evaluate(async chunk=>{
    const module=await import('/assets/'+chunk),create=Object.values(module).find(v=>typeof v==='function'&&v.constructor.name==='AsyncFunction');
    const config=await(await fetch('/cloudbase-config.json')).json(),backend=await create(config);
    const row=await backend.database.from('shiqu_saves').select('owner_id').limit(1);
    return{enabled:config.enabled,envId:config.envId,region:config.region,anonymousDenied:!!row.error,code:row.error?.code||''};
  },cloudChunk);
  assert.equal(auth.envId,'shiqu-garden-d7guc7twt4e78daf3');assert.equal(auth.enabled,true);assert(auth.anonymousDenied);assert.match(auth.code,/^(?:DATABASE_)?42501$/);
  results.push('实际已发布来源加载真实CloudBase SDK及公开配置，匿名请求被PG权限拒绝');
  await page.getByRole('button',{name:'返回小园',exact:true}).click();await page.screenshot({path:'test-results/published-desktop-title.png'});
  await page.getByRole('button',{name:'开始游戏',exact:true}).click();await page.getByRole('textbox',{name:'昵称'}).fill('发布验收');
  await page.getByRole('button',{name:'与周伯见面'}).click();await page.getByRole('button',{name:'下一句',exact:true}).click();await page.getByRole('button',{name:'下一句',exact:true}).click();await page.getByRole('button',{name:'接下小园',exact:true}).click();await page.locator('#garden-viewport canvas').waitFor({timeout:60000});
  await expect(page.locator('#coin-counter')).toContainText('100');results.push('实际线上游客交接、100园币及Phaser场景启动成功');
  await page.waitForTimeout(300);await page.screenshot({path:'test-results/published-desktop-garden.png'});await desktop.close();
  const mobile=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844}}),phone=await mobile.newPage();
  await open(phone,'手机尺寸模拟');await phone.getByRole('button',{name:'开始游戏',exact:true}).tap();
  await phone.getByRole('textbox',{name:'昵称'}).fill('手机验收');await phone.getByRole('button',{name:'与周伯见面'}).tap();await phone.getByRole('button',{name:'下一句',exact:true}).tap();await phone.getByRole('button',{name:'下一句',exact:true}).tap();await phone.getByRole('button',{name:'接下小园',exact:true}).tap();await phone.locator('#garden-viewport canvas').waitFor({timeout:60000});
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);results.push('390×844手机尺寸触控交接和场景正常，无横向溢出');
  await phone.setViewportSize({width:844,height:390});await phone.waitForTimeout(300);
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const sizes=await phone.evaluate(()=>({legacySidebar:document.querySelectorAll('.garden-sidebar').length,stage:document.querySelector('.garden-stage').getBoundingClientRect().toJSON(),version:document.documentElement.dataset.gameVersion}));assert.equal(sizes.legacySidebar,0);assert.equal(sizes.stage.width,844);assert.equal(sizes.stage.height,390);assert.equal(sizes.version,version);results.push('844×390横屏地图占满视口，无固定左栏；实际发布版本正确');
  await phone.screenshot({path:'test-results/published-mobile-landscape.png'});await mobile.close();
  assert.deepEqual(errors,[]);assert.deepEqual(failedAssets,[]);
  await writeFile(`docs/published-v${version}-checks.json`,JSON.stringify({date:new Date().toISOString(),url:base,version,buildEntry,scope:'Real published HTTPS origin and live CloudBase API; Chrome desktop and phone viewport/touch emulation, not physical iOS/Android verification',results,errors,failedAssets},null,2));
  console.log(JSON.stringify({url:base,passed:results.length,results,errors,failedAssets},null,2));
}catch(error){for(const context of browser.contexts())for(const page of context.pages()){console.log('FAILED_PAGE',await page.locator('body').innerText());await page.screenshot({path:'test-results/published-failure.png'});}throw error;}
finally{await browser.close();}
