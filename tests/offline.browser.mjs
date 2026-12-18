import {chromium} from '@playwright/test';
import {pathToFileURL} from 'node:url';
const b=await chromium.launch({channel:'msedge'}),p=await b.newPage({offline:true});p.setDefaultTimeout(6500);
const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,160))});
p.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.text().slice(0,130))});
p.on('requestfailed',r=>console.log('failed',r.url().slice(0,100)));
try{
await p.goto(pathToFileURL(process.argv[2]||'离线试玩/index.html').href);
await p.getByText('开始游戏',{exact:true}).click();
await p.getByRole('textbox',{name:'昵称'}).fill('小园主');
await p.getByText('与周伯见面',{exact:true}).click();for(let i=0;i<2;i++)await p.getByText('下一句',{exact:true}).click();await p.getByText('接下小园',{exact:true}).click();
await p.locator('canvas').first().waitFor();await p.waitForTimeout(1600);
console.log((await p.locator('body').innerText()).slice(-200));
console.log('pins',await p.locator('[data-scene-action]').count());
console.log('brooms',await p.locator('.scene-clean img').evaluateAll(els=>els.map(i=>[i.naturalWidth,i.src.slice(0,20)])));
await p.locator('.scene-clean').first().click();await p.waitForTimeout(3400);
if(await p.locator('.scene-clean').count()!==2)throw Error('Cleaning failed');
await p.screenshot({path:'test-results/edge.png'});
await p.reload();await p.getByText('继续小园',{exact:true}).click();await p.locator('canvas').first().waitFor();await p.waitForTimeout(1200);
if(await p.locator('.scene-clean').count()!==2)throw Error('Restore failed');
console.log('restored',p.url(),errors.length);
if(errors.length)process.exitCode=1;
}finally{await b.close()}
