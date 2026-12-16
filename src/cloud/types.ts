import type {GameSave} from '../types';

export interface CloudUser {id:string;email:string}
export interface CloudSaveRecord {version:number;payload:unknown;updatedAt:string}
export class CloudConflictError extends Error {
  constructor(public readonly latest:CloudSaveRecord|null){super('另一台设备已保存了新进度，请先选择要继续使用的存档。');this.name='CloudConflictError';}
}
export interface CloudSaveBackend {
  readonly providerId:string;
  readSave(userId:string):Promise<CloudSaveRecord|null>;
  writeSave(userId:string,payload:GameSave,expectedVersion:number):Promise<CloudSaveRecord>;
}
export interface CloudBackend extends CloudSaveBackend {
  currentUser():Promise<CloudUser|null>;
  onUserChange(listener:(user:CloudUser|null)=>void):()=>void;
  signIn(email:string,password:string):Promise<CloudUser>;
  beginRegistration(email:string,password:string):Promise<void>;
  completeRegistration(code:string):Promise<CloudUser>;
  cancelRegistration():void;
  signOut():Promise<void>;
}
export interface CloudBasePublicConfig {enabled:boolean;envId:string;region:string;publishableKey:string}
