import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Runtime assets are selected from the existing handoff. Source files are never changed.
// The checked-in public/assets and generated manifest allow normal builds without Python.
// To regenerate from the original handoff: Python 3 + Pillow, npm run prepare:assets.
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artwork = path.resolve(project, '../美工');
const output = path.join(project, 'public/assets');
const read = relative => JSON.parse(readFileSync(path.join(artwork, relative), 'utf8').replace(/^\uFEFF/, ''));
const normalize = relative => relative.split(path.sep).join('/');
const tasks = [];
const provenance = [];
mkdirSync(output, { recursive: true });
const add = (id, relative) => {
  const source = path.join(artwork, relative);
  if (!existsSync(source)) throw new Error(`Missing original asset: ${relative}`);
  const destination = path.join(output, `${id}.webp`);
  tasks.push({ source, destination, id });
  provenance.push({ id, source: normalize(relative), file: `assets/${id}.webp`, contentVersion: relative.includes('_v8') ? 'v8' : 'handoff-current' });
  return `assets/${id}.webp`;
};

const A = {
  garden: '', title: '', titleLogo: '', street: '', ceramicRoom: '', printRoom: '', stageRoom: '',
  handover: '', portraits: {}, halfPortraits: {}, actors: {}, actorSheets: {}, sprites: {},
  buildingOverlays: {}, buildingDoors: {}, cleaning: [], corners: [], foreground: [],
  ceramicMasks: {}, printMasks: {}, printPlates: {}, ceramicSteps: {}, tools: {},
  explorationScenes: {}, explorationObjects: {}, moods: {}, actorFrames: {},
};
const v8 = read('v8美术增改规格.json');
const scene = read('04_小园主场景/06_源稿与规格/04_场景组装规格_v02.json');
const people = read('02_人物/05_源稿与规格/02_游客动作清单_v02.json');
const portraits = read('02_人物/05_源稿与规格/03_立绘与演出规格_v01.json');
const faces = read('02_人物/05_源稿与规格/07_游客头像眼部修订_v03.json');
const ceramic = read('06_昌南陶舍/06_源稿与规格/素材与界面规格_v01.json');
const rubbing = read('07_拓墨轩/06_源稿与规格/素材与界面规格_v01.json');
const exploration = read('05_周边探索/06_源稿与规格/05_探索地点与分层规格_v01.json');
const resource = (spec, module, key, id) => {
  const entry = spec['资源'][key];
  if (!entry) throw new Error(`Unknown asset key ${key}`);
  return add(id, `${module}/${entry['文件']}`);
};

A.garden = add('garden', v8['新增输出']['BG01_地面与外围_全修底']['文件']);
A.title = add('title', '03_启动与新手引导/01_标题界面/P01_标题背景_960x540_v01.png');
A.titleLogo = add('title-logo', '03_启动与新手引导/01_标题界面/P01_游戏字标_v01.png');
A.handover = add('handover', '03_启动与新手引导/02_昵称与委托/P02_南门交接背景_960x540_v01.png');
A.street = add('street', '05_周边探索/01_街区底图与遮挡/BG02_云溪镇周边_干净底图_960x540_v01.png');
A.ceramicRoom = add('ceramic-room', '06_昌南陶舍/02_场景底图/BG_陶舍内景_960x540_v01.png');
A.printRoom = add('print-room', '07_拓墨轩/02_场景底图/BG_拓墨轩内景_960x540_v01.png');
A.stageRoom = add('stage-room', '08_戏台与演出/02_场景底图/BG_戏台近景_960x540_v01.png');

for (const building of ['CERAMIC', 'PRINT', 'STAGE']) {
  for (const [state, suffix] of [['待修', ''], ['修复', '_restored']]) {
    const item = v8['新增输出'][`BG01_${building}_${state}覆盖`];
    A.buildingOverlays[building + suffix] = {
      url: add(`building-${building.toLowerCase()}-${state === '待修' ? 'ruined' : 'restored'}`, item['文件']),
      x: item['世界锚点'][0], y: item['世界锚点'][1], width: item['尺寸'][0], height: item['尺寸'][1],
    };
  }
}
for (const [index, id] of ['clean_a', 'clean_b', 'clean_c'].entries()) {
  const item = scene['资产'][`SC15_清扫区_${index + 1}`];
  const target = scene['开场清扫']['目标世界脚底'][index];
  A.cleaning.push({ id, url: add(id, `04_小园主场景/${item['文件']}`), x: item['世界锚点'][0], y: item['世界锚点'][1], targetX: target[0], targetY: target[1] });
}
for (const [index, name] of ['茶歇角', '小展角', '许愿廊'].entries()) {
  const item = v8['新增输出'][`${name}_待整理`];
  A.corners.push({ url: add(`corner-${index}`, item['文件']), x: item['世界锚点'][0], y: item['世界锚点'][1] });
}
for (const [id, key] of [['CERAMIC', 'SC04_昌南陶舍_开放'], ['PRINT', 'SC04_拓墨轩_开放']]) {
  const item = v8['活动开门图层'][key];
  A.buildingDoors[id] = { url: add(`door-${id.toLowerCase()}`, `04_小园主场景/${item['文件']}`), x: item['世界锚点'][0], y: item['世界锚点'][1], width: item['像素尺寸'][0], height: item['像素尺寸'][1] };
}
for (const [index, key] of ['SC01_西北香樟_树冠遮挡', 'SC01_庭院右树_树冠遮挡', 'SC01_东岸柳_树冠遮挡', 'SC01_东桥_前侧桥栏'].entries()) {
  const item = scene['资产'][key];
  if (item) A.foreground.push({ url: add(`foreground-${index}`, `04_小园主场景/${item['文件']}`), x: item['世界锚点'][0], y: item['世界锚点'][1] });
}

const roleIds = { '01': 'boy', '01B': 'girl', '02': 'atao', '03': 'xiaoyin', '04': 'zhou', '05': 'shopkeeper' };
for (const person of portraits['对话角色']) {
  const key = roleIds[person['图鉴']];
  A.portraits[key] = add(`portrait-${key}`, `02_人物/${person['头像']}`);
  A.halfPortraits[key] = add(`half-${key}`, `02_人物/${person['立绘']}`);
}
for (const visitor of people['游客']) {
  const id = visitor['图鉴'];
  const sprite = visitor['小园'];
  A.sprites[id] = {
    url: add(`sprite-${id.toLowerCase()}`, `02_人物/${sprite['文件']}`),
    frameWidth: sprite['帧尺寸'][0], frameHeight: sprite['帧尺寸'][1],
    anchorX: sprite['脚底锚点'][0], anchorY: sprite['脚底锚点'][1],
    directions: sprite['方向行从零计'], animations: sprite['动画列从零计'],
  };
}
for (const person of faces['人物']) {
  const id = person['图鉴'];
  A.portraits[id] = add(`portrait-${id.toLowerCase()}`, `02_人物/${person['头像'].default}`);
  A.moods[id] = {};
  for (const mood of ['happy', 'calm', 'unhappy']) A.moods[id][mood] = add(`portrait-${id.toLowerCase()}-${mood}`, `02_人物/${person['头像'][mood]}`);
}
for (const [id, chinese] of [['huangmei', '黄梅戏演员'], ['nuo', '傩舞演员']]) {
  const actor = portraits['演员与乐师'].find(person => person['人物'] === chinese);
  A.actors[id] = add(`actor-${id}`, `02_人物/${actor['站姿']}`);
  A.actorSheets[id] = add(`actor-${id}-sheet`, `02_人物/${actor['关键姿势']['文件']}`);
  A.actorFrames[id] = { frameWidth: 384, frameHeight: 448, anchorX: 192, anchorY: 438, sequence: v8['八拍试播'][chinese.replace('演员', '')]['索引从零开始'] };
}

const shapes = { bowl: '碗', meiping: '梅瓶', jar: '盖罐', yuhuchun: '玉壶春瓶', cupstand: '盏托' };
const palettes = { white: '甜白', rice: '米色', qing: '影青', blue: '霁蓝', red: '郎窑红', tea: '茶叶末', celadon: '豆青', underglaze: '釉里红' };
const patterns = { branch: '折枝花', lotus: '缠枝莲', wave: '海水江崖', dragon: '云龙', children: '婴戏' };
const plates = { tile: '瓦当', leaf: '植物叶脉', cloth: '蓝印花布', stele: '碑刻', mirror: '铜镜', brick: '砖雕' };
const inks = { black: '墨', vermilion: '朱', indigo: '蓝' };
const techniques = { dab: '扑拓', rub: '擦拓', cicada: '蝉翼拓' };
const ceramicImages = {}, printImages = {}, patternImages = {}, variantImages = {};
for (const [id, name] of Object.entries(shapes)) {
  A.ceramicMasks[id] = resource(ceramic, '06_昌南陶舍', `器形遮罩_${name}`, `mask-ceramic-${id}`);
  A.ceramicSteps[id] = {};
  for (const [state, chinese] of [['form', '初坯'], ['trim', '利坯'], ['pattern', '画坯'], ['glaze', '湿釉']]) {
    A.ceramicSteps[id][state] = add(`ceramic-${id}-${state}`, `06_昌南陶舍/03_器形与制作中间态/${name}_${chinese}_v01.png`);
  }
  for (const [paletteId, paletteName] of Object.entries(palettes)) {
    ceramicImages[`${id}:${paletteId}`] = resource(ceramic, '06_昌南陶舍', `${name}_${paletteName}`, `ceramic-${id}-${paletteId}`);
  }
}
for (const [id, name] of Object.entries(patterns)) patternImages[id] = resource(ceramic, '06_昌南陶舍', `纹样_${name}`, `pattern-${id}`);
for (const [id, name] of [['crackle', '裂纹'], ['flow', '流釉'], ['shift', '偏色']]) variantImages[id] = resource(ceramic, '06_昌南陶舍', `窑变_${name}`, `variant-${id}`);
for (const [plateId, plateName] of Object.entries(plates)) {
  A.printMasks[plateId] = resource(rubbing, '07_拓墨轩', `纹样遮罩_${plateName}`, `mask-print-${plateId}`);
  A.printPlates[plateId] = resource(rubbing, '07_拓墨轩', `拓版_${plateName}`, `plate-${plateId}`);
  for (const [inkId, inkName] of Object.entries(inks)) {
    for (const [techniqueId, techniqueName] of Object.entries(techniques)) {
      printImages[`${plateId}:${inkId}:${techniqueId}`] = add(`print-${plateId}-${inkId}-${techniqueId}`, `07_拓墨轩/05_拓印成果/${plateName}_${inkName}_${techniqueName}_v01.png`);
    }
  }
}
const explorationSpots = {}, explorationHotspots = {};
for (const [key, place] of [['EX01', 'paper'], ['EX02', 'goods'], ['EX03', 'tree'], ['EX04', 'stage']]) {
  const item = exploration['位置'][place];
  A.explorationScenes[key] = add(`exploration-${key.toLowerCase()}`, `05_周边探索/${item['近景文件']}`);
  A.explorationObjects[key] = add(`exploration-object-${key.toLowerCase()}`, `05_周边探索/${item['物件文件']}`);
  explorationSpots[key] = { x: item['锚点'][0], y: item['锚点'][1] };
  explorationHotspots[key] = item['点击多边形'];
}
// Keep tools as optional small decorative assets; they remain separate from UI labels.
for (const [key, item] of Object.entries(ceramic['资源'])) {
  if (item['文件'].startsWith('02_操作台与电窑/') && !key.includes('状态')) {
    const id = `tool-${Object.keys(A.tools).length}`;
    A.tools[key] = add(id, `06_昌南陶舍/${item['文件']}`);
  }
}

const positionMap = { pottery_sample: 'sample_ceramic', rubbing_sample: 'sample_print', courtyard_01: 'yard_1', courtyard_02: 'yard_2', courtyard_03: 'yard_3', courtyard_04: 'yard_4' };
const displayPositions = {};
for (const [key, point] of Object.entries(scene['展品绘制锚点'])) displayPositions[positionMap[key]] = { x: point[0], y: point[1] };
const gardenSpots = { CERAMIC: { x: 650, y: 332 }, PRINT: { x: 930, y: 332 }, STAGE: { x: 527, y: 460 } };
const gardenHotspots = { CERAMIC: [530,214,251,157], PRINT: [813,214,251,157], STAGE: [432,374,188,177], shop: [1009,426,110,107], street: [1120,675,125,80] };
const generated = { assets: A, ceramicImages, printImages, patternImages, variantImages, displayPositions, gardenSpots, gardenHotspots, explorationSpots, explorationHotspots, provenance };
// Publish paths before conversion so parallel UI work can import the contract immediately.
writeFileSync(path.join(project, 'src/assets.generated.json'), `${JSON.stringify(generated, null, 2)}\n`, 'utf8');
if (process.argv.includes('--manifest-only')) {
  console.log(`Prepared manifest for ${tasks.length} runtime images.`);
  process.exit(0);
}

const python = String.raw`
from pathlib import Path
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
import json,sys
tasks=json.load(sys.stdin)
def convert(task):
 src,dst=Path(task['source']),Path(task['destination'])
 with Image.open(src) as im:
  # Lossless WebP preserves pixel edges and alpha masks at original dimensions.
  dst.parent.mkdir(parents=True,exist_ok=True)
  if not dst.exists() or dst.stat().st_size==0 or dst.stat().st_mtime<src.stat().st_mtime:
   im.load()
   im.save(dst,format='WEBP',lossless=True,quality=100,method=6,exact=True)
  return {'id':task['id'],'width':im.width,'height':im.height,'bytes':dst.stat().st_size}
with ThreadPoolExecutor(max_workers=4) as pool:
 result=list(pool.map(convert,tasks))
json.dump(result,sys.stdout)
`;
console.log(`Preparing ${tasks.length} selected runtime images...`);
const result = spawnSync('python', ['-X', 'utf8', '-c', python], { input: JSON.stringify(tasks), encoding: 'utf8', maxBuffer: 5_000_000 });
if (result.status !== 0) throw new Error(`Asset conversion failed: ${result.stderr}`);
const dimensions = JSON.parse(result.stdout);
for (const entry of provenance) Object.assign(entry, dimensions.find(d => d.id === entry.id));
writeFileSync(path.join(project, 'src/assets.generated.json'), `${JSON.stringify(generated, null, 2)}\n`, 'utf8');
const total = dimensions.reduce((sum, item) => sum + item.bytes, 0);
console.log(`Prepared ${tasks.length} images, ${(total / 1024 / 1024).toFixed(2)} MiB. Manifest: src/assets.generated.json`);
