import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

// Separate, lossless exports from the art handoff. Never alter the original art.
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const sources={
 paper:'07_拓墨轩/04_纸张与过程/宣纸_干纸_v01.png',
 wetPaper:'07_拓墨轩/04_纸张与过程/宣纸_湿纸_v01.png',
 table:'07_拓墨轩/02_工作台与工具/传拓毡面工作台_v01.png',
 paperStack:'07_拓墨轩/02_工作台与工具/宣纸叠_v01.png',
 clamp:'07_拓墨轩/02_工作台与工具/夹纸木夹_v01.png',
 water:'07_拓墨轩/02_工作台与工具/喷水壶_v01.png',
 ink:'07_拓墨轩/02_工作台与工具/墨碟_v01.png',
 dab:'07_拓墨轩/02_工作台与工具/织布拓包_v01.png',
 rub:'07_拓墨轩/02_工作台与工具/擦拭布_v01.png',
 drops:'07_拓墨轩/02_工作台与工具/水滴_v01.png',
 corner:'07_拓墨轩/02_工作台与工具/翘起纸角_v01.png',
};
for(const [id,name]of Object.entries({white:'甜白',rice:'米色',qing:'影青',blue:'霁蓝',red:'郎窑红',tea:'茶叶末',celadon:'豆青',underglaze:'釉里红'}))sources['palette_'+id]=`06_昌南陶舍/04_釉色与纹样/釉色_${name}_v01.png`;
const output=path.join(project,'public/assets');mkdirSync(output,{recursive:true});
const tasks=Object.entries(sources).map(([id,source])=>({id,source:path.resolve(project,'../美工',source),destination:path.join(output,`cf-${id}.webp`)}));
const python=String.raw`from PIL import Image
import sys,json
for task in json.load(sys.stdin):
 with Image.open(task['source']) as im:
  im.save(task['destination'],format='WEBP',lossless=True,quality=100,method=6,exact=True)
`;
const result=spawnSync('python',['-X','utf8','-c',python],{input:JSON.stringify(tasks),encoding:'utf8'});
if(result.status!==0)throw new Error(result.stderr);
writeFileSync(path.join(project,'src/craft-art.ts'),`// Original layered art exported by scripts/prepare-craft-art.mjs.\nexport const CRAFT_ART=${JSON.stringify(Object.fromEntries(tasks.map(t=>[t.id,`assets/cf-${t.id}.webp`])),null,2)};\n`);
console.log(`Prepared ${tasks.length} workshop art layers.`);
