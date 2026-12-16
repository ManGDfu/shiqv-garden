import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';

const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180',results=[],errors=[];
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
await mkdir('docs/screenshots',{recursive:true});
try{
  for(const viewport of [{width:1366,height:768},{width:844,height:390},{width:390,height:844}]){
    const context=await browser.newContext({viewport});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.stack));
    await page.route(/\/src\/main\.ts(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
    await page.goto(base,{waitUntil:'networkidle'});
    await page.evaluate(async()=>{
      const {mountGarden}=await import('/src/garden.ts'),{createSave,reduce}=await import('/src/domain.ts');
      let save=reduce(createSave(),{type:'handover',nickname:'场景回归',appearance:'girl'}),elapsed=0;
      const dispatch=command=>save=reduce(save,command);
      for(const zone of ['clean_a','clean_b','clean_c'])dispatch({type:'clean',zone});dispatch({type:'explore',eventId:'EX02'});dispatch({type:'repair',building:'CERAMIC'});
      const recipe={shape:'bowl',method:'wheel',palette:'white',pattern:'plain'};
      dispatch({type:'prepareCraft',kind:'ceramic',recipe});const sampleId=save.pendingCraft.workId;dispatch({type:'saveCraft',name:'样品碗'});dispatch({type:'bind',slotId:'sample_ceramic',workId:sampleId});
      dispatch({type:'prepareCraft',kind:'ceramic',recipe:{...recipe,pattern:'branch'},appearance:{patternOffset:.12}});const detailId=save.pendingCraft.workId;dispatch({type:'saveCraft',name:'折枝花碗'});dispatch({type:'bind',slotId:'yard_3',workId:detailId});
      dispatch({type:'startRun',themeId:'TH_CERAMIC',performanceId:null});const runId=save.activeRun.runId;dispatch({type:'advanceRun',elapsedMs:20000});dispatch({type:'settle',runId,kind:'completed'});dispatch({type:'ackResult'});
      const host=document.createElement('div');Object.assign(host.style,{position:'fixed',inset:'0'});document.body.replaceChildren(host);
      const mounted=mountGarden(host,{getState:()=>save,getElapsed:()=>elapsed,onAction:()=>{},onFrame:()=>{}});
      window.lifecycle={mounted,get save(){return save;},idleState:JSON.stringify(save),start:()=>{dispatch({type:'startRun',themeId:'TH_CERAMIC',performanceId:null});elapsed=0;mounted.scene.refresh();},setElapsed:t=>elapsed=t,dispatch};
    });
    await expect(page.locator('[data-scene-action="shop"]')).toHaveCount(1,{timeout:20000});
    await page.waitForTimeout(500);
    const initial=await page.evaluate(()=>{
      const {mounted,save,idleState}=window.lifecycle,s=mounted.scene;
      const objects=s.children.list.filter(o=>o.texture).map(o=>o.texture.key);
      return {clutter:objects.filter(k=>/^corner-|^clean_/.test(k)),people:s.people.size,bubbles:document.querySelectorAll('[data-visitor-bubble]').length,stateUnchanged:JSON.stringify(save)===idleState,works:objects.filter(k=>k.startsWith('work-appearance')),backgroundCount:objects.filter(k=>k==='garden').length};
    });
    assert.deepEqual(initial.clutter,[],'cleaned scene must not leave rubbish overlays');assert.equal(initial.people,2);assert.equal(initial.bubbles,2);assert(initial.stateUnchanged,'ambient visitors must not write progress');assert.equal(initial.backgroundCount,1);assert.equal(initial.works.length,2,'sample and courtyard preserve full appearance');
    const retained=await page.evaluate(()=>{
      const s=window.lifecycle.mounted.scene,background=s.background,person=[...s.people.values()][0],target=document.querySelector('[data-scene-action="shop"]'),work=s.layers.get('slot-yard_3').objects[0];
      s.zoom(.3);s.cameras.main.scrollX+=20;const before=[s.cameras.main.zoom,s.cameras.main.scrollX,s.cameras.main.scrollY];
      for(let i=0;i<100;i++)s.refresh();s.setMode('garden');
      return {background:s.background===background,person:[...s.people.values()][0]===person,target:document.querySelector('[data-scene-action="shop"]')===target,work:s.layers.get('slot-yard_3').objects[0]===work,camera:JSON.stringify(before)===JSON.stringify([s.cameras.main.zoom,s.cameras.main.scrollX,s.cameras.main.scrollY])};
    });
    assert(Object.values(retained).every(Boolean),`unchanged refresh must retain scene objects and camera: ${JSON.stringify(retained)}`);
    const coverage=await page.evaluate(()=>{
      const scene=window.lifecycle.mounted.scene;scene.zoom(-100);const camera=scene.cameras.main;
      return {worldWidth:camera.width/camera.zoom,worldHeight:camera.height/camera.zoom};
    });assert(coverage.worldWidth<=1600.01&&coverage.worldHeight<=960.01,'even minimum zoom must fill the garden viewport without a blank green strip');
    await page.evaluate(()=>window.lifecycle.mounted.scene.center());
    await page.screenshot({path:`docs/screenshots/scene-idle-fixed-${viewport.width}.png`});
    await page.evaluate(()=>window.lifecycle.start());await page.waitForTimeout(100);
    assert.equal(await page.evaluate(()=>window.lifecycle.save.activeRun.visitorPlan.map(v=>window.lifecycle.mounted.scene.people.get(v.visitorId)).filter(p=>p.visible).length),0,'welcome clock=0 hides event visitors');
    await page.evaluate(()=>window.lifecycle.setElapsed(1500));await page.waitForTimeout(50);
    const enter=await page.evaluate(()=>window.lifecycle.save.activeRun.visitorPlan.map(v=>window.lifecycle.mounted.scene.people.get(v.visitorId)).map(p=>({x:p.x,y:p.y,visible:p.visible})));
    assert(enter.every(p=>p.visible&&p.y>640),'visitors first walk on south street and through gate');
    await page.screenshot({path:`docs/screenshots/scene-gate-fixed-${viewport.width}.png`});
    await page.evaluate(()=>window.lifecycle.setElapsed(10500));await page.waitForTimeout(50);
    await expect(page.locator('.scene-visitor-bubble:not([hidden])').first()).toBeVisible();
    await page.screenshot({path:`docs/screenshots/scene-visitors-fixed-${viewport.width}.png`});
    await page.evaluate(()=>{const s=window.lifecycle.mounted.scene;s.setMode('street');s.setMode('garden');s.refresh();});
    await expect(page.locator('[data-scene-action="shop"]')).toHaveCount(1);
    await page.evaluate(()=>window.lifecycle.mounted.destroy());await expect(page.locator('.scene-hotspots')).toHaveCount(0);
    results.push({viewport,initial,retained,checks:'complete appearance textures, corner rubbish removed, familiar idle visitors without progress writes, 100 refreshes preserve canvas objects/camera/DOM, clock-zero welcome, grounded entrance, visible speech, mode-switch/destroy cleanup'});
    await context.close();
  }
  assert.deepEqual(errors,[]);await writeFile('docs/scene-bugfix-checks.json',JSON.stringify({date:'2026-11-28',scope:'real Phaser with reducer fixtures; no CloudBase requests or player writes',results,errors},null,2));console.log(JSON.stringify({results,errors},null,2));
}finally{await browser.close();}
