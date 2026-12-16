import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const files={
 'book':'11_许愿墙与手帐/04_手帐/手帐内页_v01.png',
 'slot':'10_背包布置与商店/02_商店与背包组件/物品格_默认_v01.png',
 'slot-selected':'10_背包布置与商店/02_商店与背包组件/物品格_选中_v01.png',
 'plant':'10_背包布置与商店/05_装饰物件/盆栽_v01.png'
};
const tasks=Object.entries(files).map(([id,source])=>({source:path.join(root,'../美工',source),destination:path.join(root,`public/assets/coll-${id}.webp`)}));
const result=spawnSync('python',['-X','utf8','-c',`from PIL import Image
import json,sys
for item in json.load(sys.stdin):
 with Image.open(item['source']) as image:
  image.save(item['destination'],format='WEBP',lossless=True,quality=100,method=6,exact=True)
`],{input:JSON.stringify(tasks),encoding:'utf8'});
if(result.status!==0)throw new Error(result.stderr);
console.log(`Exported ${tasks.length} existing collection assets.`);
