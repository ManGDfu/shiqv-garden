export type WorkKind = 'ceramic' | 'print';
export type BuildingId = 'CERAMIC' | 'PRINT' | 'STAGE';
export type ThemeId = 'TH_CERAMIC' | 'TH_PRINT' | 'TH_STAGE';
export type PerformanceId = 'huangmei' | 'nuo';
export type Recipe = {shape?:string;method?:string;palette?:string;pattern?:string;plate?:string;ink?:string;technique?:string};
export interface Work {instanceId:string;kind:WorkKind;recipe:Recipe;name:string;authors:string[];variant:string|null;appearance:Record<string,number>;createdAtSequence:number;location:'bag'|'slot';consumedBy:null|'sale'|'order'|'story'}
export interface Option {id:string;name:string;kind:WorkKind;group:keyof Recipe;price:number;initial?:boolean;description:string}
export interface VisitorPlan {visitorId:string;arrivalMs:number;target:WorkKind;jobStartMs:number;jobEndMs:number;watchedShow:boolean}
export interface ActivityRun {durationMs:20000;runId:string;createdRevision:number;elapsedMs:number;seed:string;snapshot:{season?:1;themeId:ThemeId;performanceId:PerformanceId|null;stars:number;capacity:number;displayedWorkIds:string[];activeWorkshops:WorkKind[]};visitorPlan:VisitorPlan[];provisionalIntroIds:string[];processedEventIds:string[]}
export interface RunResult {durationMs:20000|180000;runId:string;kind:'completed'|'aborted';elapsedMs:number;sessionNumber:number|null;themeId:ThemeId;visitorIds:string[];newVisitorIds:string[];completedVisitorIds:string[];themeMet:boolean;incident?:number;income:{decor?:number;bonus?:number;base:number;experience:number;theme:number;first:number;total:number};messageIds:string[];acknowledged:boolean}
export interface PendingCraft {workId:string;kind:WorkKind;recipe:Recipe;authors:string[];variant:string|null;appearance:Record<string,number>}
export interface GameSave {schemaVersion:2;lastOuting?:number;revision:number;deliveryScope:'core';player:{appearance:'boy'|'girl';nickname:string};coins:number;handoverDone:boolean;cleanedZones:string[];explorationDone:string[];clues:string[];restoredBuildings:BuildingId[];unlockedOptions:string[];works:Record<string,Work>;displaySlots:Record<string,string|null>;bestStars:Record<PerformanceId,number>;claimedRewardKeys:string[];completedSessions:number;visitors:Record<string,{firstSeen:boolean;visitCount:number}>;knownKnowledgeIds:string[];messages:string[];readMessages:string[];saleQuota:{ceramic:number;print:number};decorations:{instanceId:string;kind:string;location:'bag'}[];activeRun:ActivityRun|null;pendingCraft:PendingCraft|null;lastRunResult:RunResult|null;journal:RunResult[];settings:{music:number;effects:number;assist:boolean};completedTransactionIds:string[]}
export type Command =
 | {type:'outing';place:string;session:number} | {type:'furnish';key:string}
| {type:'handover';nickname:string;appearance:'boy'|'girl'}
| {type:'clean';zone:string}
| {type:'explore';eventId:string}
| {type:'repair';building:BuildingId}
| {type:'prepareCraft';kind:WorkKind;recipe:Recipe;appearance?:Record<string,number>}
| {type:'saveCraft';name:string}
| {type:'discardCraft'}
| {type:'bind';slotId:string;workId:string|null}
| {type:'rename';workId:string;name:string}
| {type:'sell';workId:string}
| {type:'buyOption';optionId:string}
| {type:'startRun';themeId:ThemeId;performanceId:PerformanceId|null}
| {type:'advanceRun';elapsedMs:number}
| {type:'settle';runId:string;kind:'completed'|'aborted'}
| {type:'ackResult'}
| {type:'practice';performanceId:PerformanceId;stars:number}
| {type:'readKnowledge';id:string}
| {type:'readMessage';id:string}
| {type:'settings';settings:Partial<GameSave['settings']>};
