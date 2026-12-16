import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),art=path.resolve(root,'../美工');
const sources={
  panel:'01_通用界面/02_面板/UI01_通用面板_空底_v01.png',
  button:'01_通用界面/01_按钮/UI01_通用按钮_默认_v01.png',
  selected:'01_通用界面/01_按钮/UI01_通用按钮_选中_v01.png',
  disabled:'01_通用界面/01_按钮/UI01_通用按钮_禁用_v01.png',
  icon:'01_通用界面/01_按钮/UI01_图标按钮底_默认_v01.png',
  dialogue:'03_启动与新手引导/02_昵称与委托/P02_交接对话框_空底_v01.png',
  role:'03_启动与新手引导/02_昵称与委托/P02_角色选择卡_默认_v01.png',
  roleSelected:'03_启动与新手引导/02_昵称与委托/P02_角色选择卡_选中_v01.png',
  reward:'09_开门活动/03_数据与奖励/首场活动奖励券_v01.png',
};
mkdirSync(path.join(root,'public/assets'),{recursive:true});
const tasks=Object.entries(sources).map(([id,source])=>({id,source:path.join(art,source),destination:path.join(root,'public/assets',`ui-${id}.webp`)}));
const script='import sys,json\nfrom PIL import Image\nfor t in json.load(sys.stdin):\n im=Image.open(t["source"]).convert("RGBA")\n im.save(t["destination"],"WEBP",lossless=True,method=6)\n';
const result=spawnSync('python',['-X','utf8','-c',script],{input:JSON.stringify(tasks),encoding:'utf8'});if(result.status!==0)throw Error(result.stderr);
writeFileSync(path.join(root,'src/ui-art.generated.json'),JSON.stringify({assets:Object.fromEntries(tasks.map(t=>[t.id,`assets/ui-${t.id}.webp`])),provenance:Object.entries(sources).map(([id,source])=>({id,source,file:`assets/ui-${id}.webp`}))},null,2)+'\n');
console.log(`Prepared ${tasks.length} original UI layers; original artwork unchanged.`);
