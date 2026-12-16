import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const base=process.env.SHIQU_TEST_URL||'http://127.0.0.1:4180';
const browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{})});
const errors=[];
await mkdir('docs/screenshots',{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:1150,height:840}});
  page.on('pageerror',error=>errors.push(error.message));
  // Isolated actual browser canvas/module test: do not initialize accounts or live saves.
  await page.route(/\/src\/main\.ts(?:\?.*)?$/,route=>route.fulfill({contentType:'application/javascript',body:'export {};'}));
  await page.goto(base,{waitUntil:'networkidle'});
  const results=await page.evaluate(async()=>{
    const {renderWorkAppearance,workAppearanceKey,patternOffsetPercent}=await import('/src/work-appearance.ts');
    const results=[];
    const fixture=(shape='bowl',pattern='branch',variant=null,offset=0)=>({kind:'ceramic',recipe:{shape,method:'wheel',palette:'blue',pattern},variant,appearance:{patternOffset:offset}});
    const pixels=canvas=>canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    const difference=(a,b)=>{const x=pixels(a),y=pixels(b);let rgb=0,alpha=0,leaks=0;for(let i=0;i<x.length;i+=4){if(x[i+3]!==y[i+3])alpha++;if(x[i]!==y[i]||x[i+1]!==y[i+1]||x[i+2]!==y[i+2])rgb++;if(x[i+3]===0&&y[i+3]!==0)leaks++;}return {rgb,alpha,leaks};};
    document.body.innerHTML='<h1>作品图层回归：原器形 / 纹样 / 窑变 / 偏左 / 偏右</h1><div id="gallery"></div>';
    Object.assign(document.body.style,{margin:'20px',background:'#f6eed9',color:'#493c2d',fontFamily:'sans-serif'});
    const gallery=document.querySelector('#gallery');Object.assign(gallery.style,{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:'10px'});
    for(const shape of ['bowl','meiping','jar','yuhuchun','cupstand']){
      const source=fixture(shape,'plain');
      Object.freeze(source.recipe);Object.freeze(source.appearance);Object.freeze(source);
      const plain=await renderWorkAppearance(source,192),pattern=await renderWorkAppearance(fixture(shape),192),variant=await renderWorkAppearance(fixture(shape,'branch','crackle'),192),left=await renderWorkAppearance(fixture(shape,'branch','crackle',-.15),192),right=await renderWorkAppearance(fixture(shape,'branch','crackle',.15),192);
      const diffs={pattern:difference(plain,pattern),variant:difference(pattern,variant),offset:difference(left,right)};
      results.push({shape,diffs,cached:pattern===await renderWorkAppearance(fixture(shape),192),dimensions:[pattern.width,pattern.height]});
      for(const [name,image] of [['原器形',plain],['纹样',pattern],['窑变',variant],['偏左',left],['偏右',right]]){
        const figure=document.createElement('figure'),label=document.createElement('figcaption');figure.style.margin='0';figure.style.background='#e8d6b4';label.textContent=shape+' · '+name;label.style.fontSize='12px';const copy=document.createElement('canvas');copy.width=copy.height=128;copy.getContext('2d').imageSmoothingEnabled=false;copy.getContext('2d').drawImage(image,0,0,128,128);figure.append(copy,label);gallery.append(figure);
      }
    }
    const first=fixture('bowl','lotus','flow',-.15),snapshot=structuredClone(first),firstRender=renderWorkAppearance(first);
    first.recipe.pattern='dragon';first.variant='shift';first.appearance.patternOffset=.15;
    const original=await firstRender;
    const mutationSafety={sameSnapshot:original===await renderWorkAppearance(snapshot),distinctNewAppearance:original!==await renderWorkAppearance(first),originalSize:original.width};
    const print={kind:'print',recipe:{plate:'leaf',ink:'black',technique:'dab'},variant:null,appearance:{inkDepth:.45}};
    const printImage=await renderWorkAppearance(print),printPixels=pixels(printImage);
    return {results,mutationSafety,print:{width:printImage.width,height:printImage.height,visible:[...printPixels].filter((value,i)=>i%4===3&&value>0).length},offset:[patternOffsetPercent({patternOffset:-.15}),patternOffsetPercent({patternOffset:.15})],differentKeys:workAppearanceKey(first)!==workAppearanceKey(snapshot)};
  });
  for(const result of results.results){
    assert(result.diffs.pattern.rgb>50,result.shape+': saved pattern is visible');
    assert(result.diffs.variant.rgb>0,result.shape+': kiln variation is visible');
    assert(result.diffs.offset.rgb>50,result.shape+': left and right offsets differ');
    for(const diff of Object.values(result.diffs)){assert.equal(diff.alpha,0,result.shape+': layers retain silhouette');assert.equal(diff.leaks,0,result.shape+': no layers escape silhouette');}
    assert(result.cached,result.shape+': unchanged appearance reuses texture');assert.deepEqual(result.dimensions,[192,192]);
  }
  assert.deepEqual(results.offset,[-15,15]);assert(results.differentKeys);
  assert.deepEqual(results.mutationSafety,{sameSnapshot:true,distinctNewAppearance:true,originalSize:256});
  assert.equal(results.print.width,256);assert.equal(results.print.height,256);assert(results.print.visible>1000);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'docs/screenshots/work-appearance-layer-proof.png',fullPage:true});
  const report={date:'2026-11-28',scope:'isolated browser canvas using real WebP layers; no accounts, save modifications or CloudBase requests',...results,errors};
  await writeFile('docs/work-appearance-checks.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
}finally{await browser.close();}
