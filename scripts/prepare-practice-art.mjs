import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

// Export existing layered artwork without changing the originals.
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const artwork=path.resolve(project,'../美工');
const files={
  musician:'02_人物/04_演员与乐师/20_侧幕乐师/CH12_20_侧幕乐师_关键姿势图集_v01.png',
  spotlight:'08_戏台与演出/04_演出层/聚光_暖色_v01.png',
  shadow:'08_戏台与演出/04_演出层/台板脚底阴影_v01.png',
  beat:'08_戏台与演出/05_排演反馈/鼓点_击鼓_v01.png',
  hit:'08_戏台与演出/05_排演反馈/鼓点_合拍_v01.png',
  miss:'08_戏台与演出/05_排演反馈/鼓点_漏拍_v01.png',
  panel:'01_通用界面/02_面板/UI01_通用面板_空底_v01.png',
  button:'01_通用界面/01_按钮/UI01_通用按钮_默认_v01.png',
  selected:'01_通用界面/01_按钮/UI01_通用按钮_选中_v01.png',
};
mkdirSync(path.join(project,'public/assets'),{recursive:true});
const tasks=Object.entries(files).map(([id,source])=>({id,source:path.join(artwork,source),destination:path.join(project,`public/assets/pr-${id}.webp`)}));
const result=spawnSync('python',['-X','utf8','-c',String.raw`
from PIL import Image
import json,sys
for item in json.load(sys.stdin):
    with Image.open(item['source']) as image:
        image.save(item['destination'],format='WEBP',lossless=True,quality=100,method=6,exact=True)
`],{input:JSON.stringify(tasks),encoding:'utf8'});
if(result.status!==0)throw new Error(result.stderr);
writeFileSync(path.join(project,'src/practice-art.ts'),`// Layered art exported by scripts/prepare-practice-art.mjs.\nexport const PRACTICE_ART=${JSON.stringify(Object.fromEntries(Object.keys(files).map(id=>[id,`assets/pr-${id}.webp`])),null,2)} as const;\n`);
console.log(`Exported ${tasks.length} rehearsal layers.`);
