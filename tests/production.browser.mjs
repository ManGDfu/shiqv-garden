import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4181',results=[],errors=[],failedRequests=[];
const {version}=JSON.parse(await readFile('package.json','utf8'));
try{
  const context=await browser.newContext({viewport:{width:1366,height:900}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',response=>{if(response.url().startsWith(base)&&response.status()>=400)failedRequests.push({path:new URL(response.url()).pathname,status:response.status()});});
  await page.goto(base,{waitUntil:'domcontentloaded'});await expect(page.getByRole('button',{name:'开始游戏',exact:true})).toBeVisible();
  assert.equal(await page.locator('.title-foot').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.dataset.gameVersion),version);results.push('正式静态构建载入，首页提示移除');
  await page.getByRole('button',{name:'登录与云存档',exact:true}).click();await expect(page.getByRole('button',{name:'登录并读取云存档'})).toBeVisible({timeout:15000});results.push('正式构建成功加载公开配置和真实CloudBase SDK');
  for(const viewport of [{width:1366,height:900},{width:844,height:390},{width:667,height:375},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const button=await page.getByRole('button',{name:'登录并读取云存档'}).boundingBox();assert(button.y>=0&&button.y+button.height<=viewport.height);results.push(`${viewport.width}×${viewport.height}静态构建登录卡片可操作`);
  }
  await page.getByRole('button',{name:'返回小园',exact:true}).click();await page.setViewportSize({width:1366,height:900});
  await page.getByRole('button',{name:'开始游戏',exact:true}).click();await page.getByRole('textbox',{name:'昵称'}).fill('构建验收');await page.getByRole('button',{name:'与周伯见面'}).click();await page.getByRole('button',{name:'下一句',exact:true}).click();await page.getByRole('button',{name:'下一句',exact:true}).click();await page.getByRole('button',{name:'接下小园',exact:true}).click();await page.locator('#garden-viewport canvas').waitFor();results.push('正式Phaser构建与本地交接流程正常');
  await page.screenshot({path:`test-results/production-v${version}-desktop.png`});
  await page.setViewportSize({width:667,height:375});await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);results.push('正式构建手机横屏场景及工具栏无横向溢出');
  await page.screenshot({path:`test-results/production-v${version}-landscape.png`});
  assert.deepEqual(failedRequests,[]);assert.deepEqual(errors,[]);
  await writeFile(`docs/production-v${version}-checks.json`,JSON.stringify({date:new Date().toISOString(),base,version,scope:'Production static build served locally; not an online deployment check',results,errors,failedRequests},null,2));console.log(JSON.stringify({passed:results.length,results,errors,failedRequests},null,2));await context.close();
}finally{await browser.close();}
