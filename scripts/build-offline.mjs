import {build} from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const read=file=>fs.readFileSync(file,'utf8');
const result=await build({
 entryPoints:['src/main.ts'],bundle:true,format:'iife',target:'es2022',charset:'utf8',minify:true,
 outdir:'out',write:false,external:['/assets/*'],plugins:[{name:'local-only',setup(b){
 b.onLoad({filter:/[\\/]cloud[\\/]account\.ts$/},()=>({contents:`export class AccountUI {
    playPending=false;guardPlay(){return true} noteGuestChoice(){} initialize(){} mountToolbar(){} clearRegistration(){}
    mountTitle(menu){const info=document.createElement("small");info.textContent="离线版 · 进度保存在本机";menu.append(info)}
 }`}));
 b.onLoad({filter:/[\\/](garden|main)\.ts$/},({path:file})=>{
   const contents=read(file)
    .replace("body.append(button('账号与云存档',()=>accounts.show(),'button wide'));","")
    .replace("；登录账号后也会同步到云端。","。")
    .replace("游客进度保存在当前浏览器；登录后可通过云存档在电脑和手机间同步。","离线版保存在当前浏览器，换设备前请导出存档。")
    .replace(/游客进度保存在本机；登录后[^']+/,"离线版仅在本机保存。换设备前请在设置中导出存档。")
    .replace("'moods/'+key+'.svg'","localFile('moods/'+key+'.svg')")
    .replace("'moods/'+d.key+'.svg'","localFile('moods/'+d.key+'.svg')")
    .replace('assets/scene-${state}.webp',"${localFile('assets/scene-'+state+'.webp')}")
    .replace(`'url("moods/'+mood+'.png")'`,`'url("'+localFile('moods/'+mood+'.png')+'")'`);
   return {contents,loader:'ts'};
 });
 }}]
});
const files={};
for(const dir of ['assets','moods']){
 for(const name of fs.readdirSync('public/'+dir,{recursive:true})){
  const key=dir+'/'+name.replaceAll('\\','/');
  const type={'.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'}[path.extname(key)];
  if(type)files[key]=[type,fs.readFileSync('public/'+key).toString('base64')];
 }
}
function start(files,css,code){
 const urls={};
 for(const [key,[type,encoded]] of Object.entries(files)){
  const bin=atob(encoded),bytes=new Uint8Array(bin.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=bin.charCodeAt(i);
  urls[key]=URL.createObjectURL(new Blob([bytes],{type}));
 }
 window.localFile=key=>urls[key]??key;
 const resolve=text=>text.replace(/\/?((?:assets|moods)\/(?:fonts\/)?[\w.一-龥-]+\.(?:webp|svg|png|woff2))/g,(all,key)=>urls[key]??all);
 const style=document.createElement('style');style.textContent=resolve(css);document.head.append(style);
 const script=document.createElement('script');script.textContent=resolve(code);document.body.append(script);
}
const output=ext=>result.outputFiles.find(f=>f.path.endsWith(ext)).text;
const safe=s=>JSON.stringify(s).replaceAll('<','\\u003c');
const html=read('index.html').split('<div id="app"></div>')[0]+'<div id="app"></div><script>('+start.toString()+')('+safe(files)+','+safe(output('.css'))+','+safe(output('.js'))+')</script></body></html>';
fs.mkdirSync('离线试玩',{recursive:true});
fs.writeFileSync('离线试玩/index.html',html);
console.log(Object.keys(files).length,html.length);
