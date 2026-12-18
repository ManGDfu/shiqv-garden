import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {join,extname} from 'node:path';
const root=fileURLToPath(new URL('./dist/',import.meta.url));
const mime={'.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const port=4176;
const server=createServer(async(req,res)=>{
 try{
  const path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^(index\.html|cloudbase-config\.json|(?:assets|assets\/fonts|moods)\/[a-zA-Z0-9_.\-一-龥]+)$/.test(file)||!mime[extname(file)])throw Error();
  const bytes=await readFile(join(root,file));
  res.writeHead(200,{'Content-Type':mime[extname(file)],'Cache-Control':'no-cache'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
server.listen(port,'127.0.0.1',()=>{
 const url='http://127.0.0.1:'+port+'/';
 console.log('拾趣小园 0.5.0  '+url+'  关闭此窗口即可结束服务。');
 if(process.platform==='win32'&&!process.argv.includes('--quiet'))execFile('explorer.exe',[url]);
});
