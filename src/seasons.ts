import type {GameSave} from './types';
export const furniture=[
 {key:'plant',name:'绿植盆栽',cost:0,bonus:3,verb:'浇水',reply:'叶尖挂上了小水珠。'},
 {key:'bench',name:'休息长椅',cost:35,bonus:5,verb:'擦拭',reply:'掸去浮灰，坐下听一会儿风。'},
 {key:'flowers',name:'迎客花箱',cost:40,bonus:5,verb:'修剪',reply:'剪掉枯枝，花苞露了出来。'}
];
export const installed=(s:GameSave,k:string)=>s.claimedRewardKeys.includes('yard:'+k);
export const decorIncome=(s:GameSave)=>furniture.reduce((n,d)=>n+(installed(s,d.key)?d.bonus:0),0);
export const incidents=[
 ['镜头里的小园','摄影爱好者把展品照片分享给朋友，带来了新客。',15],
 ['一对小碗','街坊订了一对同款小碗，留下订金。',10],
 ['树荫下的茶摊','茶摊借用院角歇脚，分来一份茶钱。',8],
 ['手作小聚','几位同学结伴体验，添了一笔材料费。',12],
 ['画里的屋檐','写生的客人买走几张小园明信片。',6],
 ['雨后初晴','躲雨的邻居顺手买了两把小扇。',10]
] as const;
const walks=[
 ['EX02','百货店','替店主理好货架，收到一份谢礼。'],
 ['EX03','河边老树','帮街坊捡回吹落的画稿，收下谢礼。'],
 ['EX01','街角纸铺','帮店家分好纸样，换来几枚园币。'],
 ['EX04','旧戏台遗址','帮周伯收好旧戏单，得了一份跑腿钱。'],
 ['EX02','百货店','替店主画了一张新价签，他把零钱塞进你手心。'],
 ['EX03','河边老树','给乘凉的老人送茶，收下茶钱。']
];
export function outing(s:GameSave){
 if(!s.completedSessions||s.lastOuting===s.completedSessions)return;
 const pool=walks.filter(([id])=>s.explorationDone.includes(id));
 if(!pool.length)return;
 return pool[hash(s.journal.at(-1)?.runId||String(s.completedSessions))%pool.length];
}
export function hash(value:string){let h=0;for(const c of value)h=(Math.imul(h,31)+c.charCodeAt(0))>>>0;return h;}
