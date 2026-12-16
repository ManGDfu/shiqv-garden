import assert from 'node:assert/strict';
import {readFile,readdir,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from '@playwright/test';

// Render local build files at the intended HTTPS origin without uploading them.
// CloudBase API requests stay real: this checks CORS, not publication or TLS.
const origin=process.env.SHIQU_HOST_ORIGIN||'https://shiqu-garden-d7guc7twt4e78daf3-1525658281.tcloudbaseapp.com';
const root=path.resolve('dist');
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.woff2':'font/woff2','.svg':'image/svg+xml'};
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
try{
  const page=await browser.newPage();
  await page.route(origin+'/**',async route=>{
    const pathname=decodeURIComponent(new URL(route.request().url()).pathname),file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!file.startsWith(root+path.sep)){await route.abort();return;}
    try{if(!(await stat(file)).isFile())throw new Error('Missing');await route.fulfill({status:200,contentType:types[path.extname(file)]||'application/octet-stream',body:await readFile(file)});}catch{await route.fulfill({status:404,body:'Missing local build file'});}
  });
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'登录与云存档',exact:true}).click();
  await page.getByRole('button',{name:'登录并读取云存档'}).waitFor();
  const chunk=(await readdir(path.join(root,'assets'))).find(name=>/^cloudbase-.*\.js$/.test(name));
  const result=await page.evaluate(async chunk=>{
    const module=await import('/assets/'+chunk),create=Object.values(module).find(value=>typeof value==='function'&&value.constructor.name==='AsyncFunction');
    if(!create)throw new Error('CloudBase factory export not found in production chunk');
    const config=await(await fetch('/cloudbase-config.json')).json(),backend=await create(config);
    const response=await backend.database.from('shiqu_saves').select('owner_id').limit(1);
    return{origin:location.origin,anonymousDenied:!!response.error,code:response.error?.code||'',message:response.error?.message||''};
  },chunk);
  assert(result.anonymousDenied);
  assert.match(result.code,/^(?:DATABASE_)?42501$/,'Expected PostgreSQL denial after successful CORS, not a gateway/network/CORS error');
  await writeFile('docs/hosting-origin-checks.json',JSON.stringify({date:new Date().toISOString(),scope:'Local build routed in browser at intended origin; API requests real. This does not prove upload, CDN/TLS or physical mobile access.',published:false,...result},null,2));
  console.log(JSON.stringify(result));
}finally{await browser.close();}
