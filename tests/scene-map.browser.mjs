import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';

const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4192';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const results=[],errors=[];
await mkdir('docs/screenshots',{recursive:true});
try{
  for(const size of [{width:1366,height:768},{width:844,height:390},{width:667,height:375},{width:390,height:844}]){
    const context=await browser.newContext({viewport:size,hasTouch:true,isMobile:size.width<900});
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.route(/\/src\/main\.ts(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'application/javascript',body:'export {};'}));
    await page.goto(base,{waitUntil:'networkidle'});
    await page.evaluate(async()=>{
      const {mountGarden}=await import('/src/garden.ts');const {createSave,reduce}=await import('/src/domain.ts');
      let save=reduce(createSave(),{type:'handover',nickname:'地图验收',appearance:'girl'});
      const host=document.createElement('div');host.id='test-scene';Object.assign(host.style,{position:'fixed',inset:'0',width:'100vw',height:'100dvh'});document.body.replaceChildren(host);
      let elapsed=0;window.sceneActions=[];const mounted=mountGarden(host,{getState:()=>save,getElapsed:()=>elapsed,onAction:action=>window.sceneActions.push(action),onFrame:()=>{}});
      window.sceneTest={mounted,prepare:()=>{for(const zone of ['clean_a','clean_b','clean_c'])save=reduce(save,{type:'clean',zone});mounted.scene.refresh();},record:()=>{save=reduce(save,{type:'explore',eventId:'EX02'});mounted.scene.refresh();},run:()=>{
        save=reduce(save,{type:'repair',building:'CERAMIC'});save=reduce(save,{type:'prepareCraft',kind:'ceramic',recipe:{shape:'bowl',method:'wheel',palette:'white',pattern:'plain'}});
        const workId=save.pendingCraft.workId;save=reduce(save,{type:'saveCraft',name:'地图验收碗'});save=reduce(save,{type:'bind',slotId:'sample_ceramic',workId});save=reduce(save,{type:'startRun',themeId:'TH_CERAMIC',performanceId:null});elapsed=7000;mounted.scene.refresh();return save.activeRun.visitorPlan[0].visitorId;
      }};
    });
    await expect(page.locator('.scene-clean')).toHaveCount(3,{timeout:15000});
    const broom=page.locator('[data-scene-action="clean:clean_a"]');await broom.click();
    assert.equal(await page.evaluate(()=>window.sceneActions.at(-1)),'clean:clean_a');
    await page.evaluate(()=>{window.sceneTest.prepare();window.sceneTest.mounted.scene.setMode('street');});
    await expect(page.locator('.scene-pin')).toHaveCount(5);
    await expect(page.locator('[data-scene-action="explore:EX02"]')).toHaveClass(/scene-pin-ready/);
    await expect(page.locator('[data-scene-action="explore:EX01"]')).toHaveClass(/scene-pin-locked/);
    for(const id of ['EX01','EX02','EX03','EX04']){
      const target=page.locator(`[data-scene-action="explore:${id}"]`),box=await target.boundingBox();
      assert(box&&box.width>=44&&box.height>=44,`${size.width}: ${id} touch target`);
      assert(box.x>=0&&box.y>=0&&box.x+box.width<=size.width&&box.y+box.height<=size.height,`${size.width}: ${id} visible`);
      await target.tap();assert.equal(await page.evaluate(()=>window.sceneActions.at(-1)),`explore:${id}`);
    }
    const map=await page.evaluate(()=>{
      const s=window.sceneTest.mounted.scene,c=s.cameras.main;
      const a=c.getWorldPoint(0,0),b=c.getWorldPoint(c.width,c.height),zoom=c.zoom;
      s.zoom(.5);s.zoom(-.3);
      return {a:{x:a.x,y:a.y},b:{x:b.x,y:b.y},zoom,after:c.zoom};
    });
    assert(map.a.x<=1&&map.a.y<=1&&map.b.x>=959&&map.b.y>=539,`entire street is visible at ${size.width}: ${JSON.stringify(map)}`);
    assert.equal(map.zoom,map.after,'street zoom stays fixed');
    await page.evaluate(()=>window.sceneTest.record());await expect(page.locator('[data-scene-action="explore:EX02"]')).toHaveClass(/scene-pin-recorded/);
    await page.evaluate(()=>Promise.all([...document.images].map(image=>image.decode().catch(()=>{}))));
    await page.screenshot({path:`docs/screenshots/scene-street-${size.width}x${size.height}.png`});
    await page.locator('[data-scene-action="garden"]').tap();assert.equal(await page.evaluate(()=>window.sceneActions.at(-1)),'garden');
    await page.evaluate(()=>window.sceneTest.mounted.scene.setMode('garden'));
    await expect(page.locator('.scene-door')).toHaveCount(4);
    if(size.width<size.height)await page.evaluate(()=>window.sceneTest.mounted.scene.cameras.main.centerOn(1000,530));
    await page.locator('[data-scene-action="shop"]').tap();assert.equal(await page.evaluate(()=>window.sceneActions.at(-1)),'shop');
    await page.evaluate(()=>window.sceneTest.mounted.scene.center());
    await page.locator('[data-scene-action="building:CERAMIC"]').tap();assert.equal(await page.evaluate(()=>window.sceneActions.at(-1)),'building:CERAMIC');
    await page.screenshot({path:`docs/screenshots/scene-garden-${size.width}x${size.height}.png`});
    const followed=await page.evaluate(()=>{const id=window.sceneTest.run();return window.sceneTest.mounted.scene.followVisitor(id);});assert.equal(followed,true);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(()=>Boolean(window.sceneTest.mounted.scene.cameras.main._follow)),true);
    await page.evaluate(()=>window.sceneTest.mounted.scene.refresh());
    assert.equal(await page.evaluate(()=>Boolean(window.sceneTest.mounted.scene.cameras.main._follow)),true,'follow rebinds after refresh');
    await page.mouse.move(size.width/2,size.height/2);await page.mouse.down();await page.mouse.move(size.width/2+40,size.height/2+30,{steps:5});await page.mouse.up();
    assert.equal(await page.evaluate(()=>Boolean(window.sceneTest.mounted.scene.cameras.main._follow)),false,'manual pan cancels visitor following');
    results.push(`${size.width}×${size.height}: original pins, locked/ready/recorded state, exact action routing, 44px targets, entire map fit, home, broom/door controls, visitor camera follows/rebinds and cancels on manual pan`);
    await page.evaluate(()=>window.sceneTest.mounted.destroy());await expect(page.locator('.scene-hotspots')).toHaveCount(0);
    await context.close();
  }
  assert.deepEqual(errors,[]);
  await writeFile('docs/scene-map-checks.json',JSON.stringify({date:'2026-11-28',scope:'isolated real Phaser scene with guest reducer fixtures; no CloudBase login or writes',results,errors},null,2));
  console.log(JSON.stringify({results,errors},null,2));
}finally{await browser.close();}
