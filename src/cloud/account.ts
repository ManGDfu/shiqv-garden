import {Store} from '../storage';
import {CloudSync} from './sync';
import type {CloudBackend,CloudBasePublicConfig,CloudUser} from './types';
import './account.css';

interface AccountHost {
  getStore():Store;
  useStore(store:Store):Promise<void>;
  modal(title:string,render:(body:HTMLElement)=>void,options?:{pause?:boolean;close?:boolean}):void;
  returnToGame():void;
  notify(message:string):void;
}
const el=(tag:string,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const action=(text:string,fn:()=>unknown,cls='button')=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.onclick=()=>void fn();return b;};
const message=(error:unknown)=>error instanceof Error?error.message:'操作没有完成，请稍后重试。';
function textField(label:string,type:string,autocomplete:string){const wrap=el('label','account-field',label),input=document.createElement('input');input.type=type;input.className='text-input';input.setAttribute('autocomplete',autocomplete);input.required=true;input.setAttribute('aria-label',label);wrap.append(input);return{wrap,input};}

export class AccountUI {
  private backend:CloudBackend|null=null;
  private sync:CloudSync|null=null;
  private user:CloudUser|null=null;
  private available:'loading'|'disabled'|'ready'|'failed'='loading';
  private unsubscribeAuth:(()=>void)|undefined;
  private busy=false;
  private guestChosen=false;
  private notifyStamp='';
  private uiGeneration=0;
  private switching=false;

  constructor(private host:AccountHost){}
  get cloudUser(){return this.user;}
  get playPending(){
    if(this.available==='loading'||this.switching)return true;
    const status=this.sync?.status;
    return !!this.user&&!!status&&(status.phase==='loading'||status.phase==='conflict'||
      (!this.host.getStore().state.handoverDone&&(status.phase==='offline'||status.phase==='error')));
  }
  guardPlay(){if(!this.playPending)return true;this.host.notify(this.label());return false;}
  clearRegistration(){this.uiGeneration++;this.backend?.cancelRegistration();}
  noteGuestChoice(){if(!this.user)this.guestChosen=true;}
  async initialize(){
    try{
      const response=await fetch(new URL('cloudbase-config.json',document.baseURI),{cache:'no-store'});
      if(!response.ok){this.available='disabled';this.updateIndicators();if(document.querySelector('[data-account-loading]'))this.show();return;}
      const config=await response.json() as CloudBasePublicConfig;
      if(!config.enabled||!config.envId||!config.publishableKey){this.available='disabled';this.updateIndicators();if(document.querySelector('[data-account-loading]'))this.show();return;}
      const {createCloudBaseBackend}=await import('./cloudbase');
      await this.initializeBackend(await createCloudBaseBackend(config));
    }catch{this.available='failed';this.updateIndicators();if(document.querySelector('[data-account-loading]'))this.show();}
  }
  async initializeBackend(backend:CloudBackend){
    this.backend=backend;
    const user=await backend.currentUser();
    if(user&&!this.guestChosen)await this.useAccount(user);
    this.available='ready';
    this.unsubscribeAuth?.();
    this.unsubscribeAuth=backend.onUserChange(next=>{
      if(this.busy)return;
      if(!next&&this.user){this.sync?.stop();this.sync=null;this.host.notify('登录状态已失效，当前进度仍在本机。重新登录后可继续同步。');this.user=null;}
      // Token refresh does not replace a running game or its active crafting UI.
      if(next&&this.user?.id===next.id)this.user=next;
      this.updateIndicators();
    });
    this.updateIndicators();
    if(document.querySelector('[data-account-loading]'))this.show();
  }
  mountTitle(menu:HTMLElement){
    const b=action(this.user?'账号与云存档':'登录与云存档',()=>this.show(),'button title-button');b.dataset.accountOpen='';menu.append(b);
    const status=el('span','account-title-status');status.dataset.accountStatus='';menu.append(status);this.updateIndicators();
  }
  mountToolbar(host:HTMLElement){const b=action('账号',()=>this.show(),'icon-button account-toolbar');b.dataset.accountOpen='';b.setAttribute('aria-label','账号与云存档');host.prepend(b);this.updateIndicators();}
  private label(){
    if(this.switching||this.available==='loading')return'正在读取账号与云存档，请稍候';
    if(!this.user)return this.host.getStore().profileId==='guest'?'游客进度 · 保存在本机':'账号进度 · 等待重新登录';
    const status=this.sync?.status;
    if(status?.phase==='conflict')return'云存档有冲突 · 请先选择';
    if(status?.phase==='offline')return'离线游玩 · 进度已留在本机';
    if(status?.phase==='error')return'云存档暂未同步';
    if(status?.phase==='saving'||status?.phase==='loading'||status?.localDirty)return'本机已保存 · 正在同步云端';
    return status?.remoteExists?'本机与云端进度已同步':'登录成功 · 开始游玩后自动保存';
  }
  private updateIndicators(){
    document.querySelectorAll<HTMLButtonElement>('[data-play-action]').forEach(n=>n.disabled=this.playPending);
    document.querySelectorAll<HTMLElement>('[data-account-status]').forEach(n=>n.textContent=this.label());
    const status=this.sync?.status;
    document.querySelectorAll<HTMLElement>('[data-account-open]').forEach(n=>{
      n.title=this.label();n.classList.toggle('account-needs-attention',!!status&&(status.localDirty||['conflict','offline','error'].includes(status.phase)));
      if(n.classList.contains('account-toolbar'))n.textContent=!this.user?'登录':status?.phase==='conflict'?'选存档':status?.phase==='offline'?'离线':status?.phase==='error'?'待同步':status?.localDirty||status?.phase==='saving'||status?.phase==='loading'?'同步中':'已同步';
    });
    if(status?.phase==='conflict'&&this.notifyStamp!==`conflict:${status.version}`){this.notifyStamp=`conflict:${status.version}`;this.host.notify('另一台设备保存了新进度，请在“账号与云存档”中选择要继续的存档。');}
  }
  private async useAccount(user:CloudUser,stillWanted:()=>boolean=()=>true){
    this.switching=true;
    this.sync?.stop();this.sync=null;this.user=null;
    this.updateIndicators();
    let profile:Store|undefined,nextSync:CloudSync|undefined,installed=false;
    try{
      profile=await Store.open(`${this.backend!.providerId}:${user.id}`);
      nextSync=new CloudSync(profile,this.backend!,user.id,()=>this.updateIndicators());this.sync=nextSync;
      // Finish the first cloud read before showing this account's local menu.
      // A fresh device must never expose a blank new-game entry as a loaded save.
      await nextSync.start();
      if(!stillWanted()){await this.backend!.signOut().catch(()=>{});return false;}
      this.user=user;
      await this.host.useStore(profile);installed=true;
      return true;
    }finally{
      if(!installed){nextSync?.stop();if(profile&&this.host.getStore()!==profile)await profile.close();if(this.sync===nextSync)this.sync=null;this.user=null;}
      this.switching=false;this.updateIndicators();
    }
  }
  show(){
    const run=!!this.host.getStore().state.activeRun;
    this.host.modal('账号与云存档',body=>{
      body.classList.add('account-body');
      const dialog=body.parentElement!;dialog.classList.add('account-dialog');
      if(this.user)this.renderSignedIn(body);
      else if(this.available==='loading'){const loading=el('p','account-message','正在连接云存档服务。你也可以先在本机游玩。');loading.dataset.accountLoading='';body.append(loading);}
      else if(this.available!=='ready'){
        body.append(el('h3','','本机游玩随时可用'),el('p','account-message',this.available==='disabled'?'云存档服务尚未开放。当前进度继续保存在本机，之后可登录并迁移。':'暂时无法连接云存档服务。你的本地进度不受影响。'));
        if(this.available==='failed')body.append(action('重新连接',async()=>{this.available='loading';this.show();await this.initialize();this.show();}));
      }else this.renderSignIn(body);
      body.append(action(run?'返回暂停菜单':'返回小园',()=>this.host.returnToGame(),'button account-return'));
    },{pause:run,close:!run});
  }
  private renderSignIn(body:HTMLElement){
    const tabs=el('div','account-tabs'),panel=el('div','account-panel');
    const draw=(register:boolean)=>{
      const generation=++this.uiGeneration;
      this.backend?.cancelRegistration();tabs.replaceChildren();panel.replaceChildren();
      tabs.append(action('登录',()=>draw(false),`tab-button ${register?'':'active'}`),action('注册账号',()=>draw(true),`tab-button ${register?'active':''}`));
      const form=document.createElement('form');form.className='account-form';
      const email=textField('邮箱','email','email'),password=textField('密码','password',register?'new-password':'current-password');password.input.minLength=register?8:1;password.input.maxLength=128;
      const note=el('p','account-message',register?'使用邮箱注册。验证通过后，即可在电脑和手机登录同一账号。':'登录后会读取这个账号的云存档。游客进度会单独保留。');
      const error=el('p','account-error');error.setAttribute('role','alert');
      form.append(email.wrap,password.wrap);
      let verification:ReturnType<typeof textField>|null=null,sent=false;
      const submit=document.createElement('button');submit.type='submit';submit.className='button primary';submit.textContent=register?'发送注册验证码':'登录并读取云存档';
      const lock=(locked:boolean)=>{form.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(n=>n.disabled=locked);this.busy=locked;};
      const clearSensitive=()=>{password.input.value='';if(verification)verification.input.value='';};
      form.onsubmit=async event=>{
        event.preventDefault();if(this.busy)return;error.textContent='';lock(true);
        try{
          if(register&&!sent){
            await this.backend!.beginRegistration(email.input.value.trim(),password.input.value);
            if(generation!==this.uiGeneration){this.backend!.cancelRegistration();return;}
            sent=true;verification=textField('邮箱验证码','text','one-time-code');verification.input.inputMode='numeric';verification.input.maxLength=12;
            form.insertBefore(verification.wrap,submit);email.input.disabled=true;password.input.disabled=true;
            note.textContent='验证码已发送，请检查邮箱及垃圾邮件，填写收到的验证码。';submit.textContent='验证邮箱并创建账号';
          }else{
            const user=register?await this.backend!.completeRegistration(verification!.input.value.trim()):await this.backend!.signIn(email.input.value.trim(),password.input.value);
            if(generation!==this.uiGeneration){clearSensitive();await this.backend!.signOut().catch(()=>{});return;}
            clearSensitive();note.textContent='正在读取这个账号的云存档，请稍候……';
            if(await this.useAccount(user,()=>generation===this.uiGeneration))this.show();
          }
        }catch(e){error.textContent=message(e);}
        finally{lock(false);if(sent){email.input.disabled=true;password.input.disabled=true;}if(register&&sent)verification?.input.focus();}
      };
      form.append(submit,error);panel.append(note,form);
    };
    body.append(tabs,panel);draw(false);
  }
  private renderSignedIn(body:HTMLElement){
    const heading=el('div','account-heading');heading.append(el('h3','',this.user!.email),el('p','account-message',this.label()));body.append(heading);
    const status=el('p','account-sync-detail',this.sync?.status.message||'本机进度会在操作后自动同步。');status.dataset.accountStatus='';body.append(status);
    const error=el('p','account-error');error.setAttribute('role','alert');body.append(error);
    const run=async(fn:()=>Promise<void>)=>{if(this.busy)return;this.busy=true;body.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true);try{await fn();}catch(e){error.textContent=message(e);}finally{this.busy=false;if(document.contains(body))body.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=false);}};
    const buttons=el('div','account-actions');
    if(this.sync?.status.phase==='conflict'){
      body.append(el('p','account-message','两台设备都修改过进度。选择一份继续，不会把园币或奖励相加；读取云端时会保留本机上一份备份。'));
      buttons.append(action('使用云端进度',()=>run(async()=>{await this.sync!.resolveConflict('cloud');await this.host.useStore(this.host.getStore());this.show();}),'button primary'),action('保留本机并上传',()=>run(async()=>{await this.sync!.resolveConflict('local');this.show();})));
    }else buttons.append(action('立即同步',()=>run(async()=>{await this.sync?.flush();this.show();}),'button primary'));
    buttons.append(action('退出登录',()=>run(async()=>{
      await this.sync?.flush();
      if(this.sync?.status.localDirty&&!confirm('还有进度未同步到云端，但已保存在这台设备。确认退出登录？'))return;
      await this.backend!.signOut();this.sync?.stop();this.sync=null;this.user=null;this.guestChosen=true;
      await this.host.useStore(await Store.open());this.show();
    })));
    body.append(buttons);
    if(this.host.getStore().profileId!=='guest')body.append(action('将本机游客进度迁入此账号',()=>run(async()=>{
      const guest=await Store.open();const snapshot=await guest.snapshot();await guest.close();
      if(!snapshot.handoverDone){this.host.notify('这台设备还没有可迁移的游客进度。');return;}
      if(!confirm('将用本机游客进度替换当前账号进度并上传。游客原档仍会保留，账号上一份本地进度会备份。确认迁入？'))return;
      await this.host.getStore().replace(snapshot);await this.sync?.flush();await this.host.useStore(this.host.getStore());this.show();
    }),'quiet-button'));
    body.append(el('p','soft-note','同一账号在多台设备游玩时，切换设备前请先同步。网络不可用时保留本机进度，恢复联网后再同步。'));
  }
}
