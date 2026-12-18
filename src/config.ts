import type { BuildingId, Option, Recipe, ThemeId, WorkKind } from './types';
import {KNOWLEDGE} from './knowledge';

const option = (group: keyof Recipe, value: string, name: string, price: number, description: string, initial = false): Option => ({id:`${group}:${value}`, name, kind:['shape','method','palette','pattern'].includes(group)?'ceramic':'print',group,price,description,initial});

export const OPTIONS: Option[] = [
  option('shape','bowl','碗',0,'敞口的日常器形。',true), option('shape','meiping','梅瓶',0,'保存首件陶作后开放。'),
  option('shape','jar','盖罐',30,'带盖的圆润器形。'),option('shape','yuhuchun','玉壶春瓶',30,'细颈、垂腹的器形。'),option('shape','cupstand','盏托',30,'承托茶盏的小器。'),
  option('method','wheel','拉坯',0,'两次拖动，沿标记整理陶坯。',true),option('method','slab','泥板',30,'长按接缝，让泥板相接。'),option('method','pinch','捏塑',30,'依次完成五个提示点。'),option('method','mold','模印',30,'按压陶模，再整理毛边。'),
  option('palette','white','甜白',0,'温润的浅色外观。',true),option('palette','rice','米色',0,'暖米色的外观。',true),option('palette','qing','影青',25,'青绿的清浅外观。'),option('palette','blue','霁蓝',25,'深蓝色外观。'),option('palette','red','郎窑红',25,'温暖的红色外观。'),option('palette','tea','茶叶末',25,'沉静的茶绿外观。'),option('palette','celadon','豆青',25,'柔和豆绿色外观。'),option('palette','underglaze','釉里红',25,'兼容外观选项；实际工艺与刷色操作不同。'),
  option('pattern','plain','素面',0,'保留器物本色。',true),option('pattern','branch','折枝花',0,'保存首件陶作后开放。'),option('pattern','lotus','缠枝莲',20,'连续的花叶纹样。'),option('pattern','wave','海水江崖',20,'海水与山石纹样。'),option('pattern','dragon','云龙',20,'云与龙的纹样。'),option('pattern','children','婴戏',20,'人物游戏的纹样。'),
  option('plate','tile','瓦当',0,'初始拓版。',true),option('plate','leaf','植物叶脉',0,'观察老树且修复拓墨轩后开放。'),option('plate','cloth','蓝印花布',20,'花布图案的游戏拓版。'),option('plate','stele','碑刻',20,'原创笔划构成的游戏拓版。'),option('plate','mirror','铜镜',20,'铜镜图案的游戏拓版。'),option('plate','brick','砖雕',20,'砖雕图案的游戏拓版。'),
  option('ink','black','墨',0,'初始墨色。',true),option('ink','vermilion','朱',25,'朱色外观。'),option('ink','indigo','蓝',25,'蓝色外观。'),
  option('technique','dab','扑拓',0,'点按拓包，逐步覆盖纸面。',true),option('technique','rub','擦拓',0,'保存首张拓片后开放。'),option('technique','cicada','蝉翼拓',25,'轻拍与较长按压呈现深浅。'),
];

export const BUILDINGS: {id:BuildingId;name:string;cost:number}[] = [
  {id:'CERAMIC',name:'昌南陶舍',cost:50},{id:'PRINT',name:'拓墨轩',cost:150},{id:'STAGE',name:'小园戏台',cost:200},
];
export const THEMES: {id:ThemeId;name:string;description:string}[] = [
  {id:'TH_CERAMIC',name:'陶作雅集',description:'摆好陶作样品，邀请街坊亲手体验。'},
  {id:'TH_PRINT',name:'拓印小展',description:'将拓片摆进院子，分享纸上纹理。'},
  {id:'TH_STAGE',name:'小园听戏',description:'选一段排练过的节目，一起看看动作示意。'},
];
export const SLOTS: {id:string;name:string;kind:WorkKind|null}[] = [
  {id:'sample_ceramic',name:'陶舍样品',kind:'ceramic'}, {id:'sample_print',name:'拓墨样品',kind:'print'},
  ...[1,2,3,4].map(i=>({id:`yard_${i}`,name:`院内展位 ${i}`,kind:null})),
];
export const VISITORS: {id:string;name:string;description:string;likes:ThemeId[]}[] = [
  {id:'06',name:'女大学生',description:'喜欢手作，也留意拓片上的细节。',likes:['TH_CERAMIC','TH_PRINT']},
  {id:'07',name:'男大学生',description:'愿意在陶舍前慢慢试一试。',likes:['TH_CERAMIC']},
  {id:'08',name:'摄影青年',description:'喜欢记录纸面与器物上的纹理。',likes:['TH_PRINT']},
  {id:'09',name:'手艺爱好者',description:'等小展角整理好，再来看看。',likes:[]},
  {id:'10',name:'文化爱好者',description:'喜欢拓印，也愿意看一场戏。',likes:['TH_PRINT']},
  {id:'11',name:'通勤青年',description:'愿意停下脚步，听一段小园节目。',likes:['TH_STAGE']},
  {id:'12',name:'街坊',description:'喜欢在茶歇角休息。',likes:[]},
  {id:'13A',name:'亲子家长',description:'等院角和装饰齐备，再与孩子同来。',likes:['TH_CERAMIC']},
  {id:'13B',name:'亲子孩子',description:'喜欢一起做点有趣的小东西。',likes:['TH_CERAMIC']},
  {id:'14',name:'奶奶',description:'戏台修好后，会来看看节目。',likes:['TH_STAGE']},
  {id:'15',name:'放学少年',description:'放学路过，总想看看今天的新作品。',likes:['TH_CERAMIC','TH_PRINT']},
];

// 仅使用已重新撰写并附可核查来源的这批知识。原内容表的draft不会整体放行。
export const APPROVED_KNOWLEDGE_IDS = KNOWLEDGE.map(k=>k.id);
export const KNOWLEDGE_IDS = [...APPROVED_KNOWLEDGE_IDS];
export const OPTION_BY_ID = new Map(OPTIONS.map(o=>[o.id,o]));
export const optionName = (group:keyof Recipe, value:string|undefined) => OPTION_BY_ID.get(`${group}:${value}`)?.name ?? value ?? '';
