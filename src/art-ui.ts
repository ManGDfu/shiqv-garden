import catalog from './ui-art.generated.json';
import './art-ui.css';
export const UI=catalog.assets;
for(const [name,originalUrl]of Object.entries(UI)){const url=name==='selected'?'assets/ui-selected-frame.svg':originalUrl;document.documentElement.style.setProperty(`--art-${name}`,`url("${new URL(url,document.baseURI).href}")`);}
/** A scene is composed from background, independent art and live controls. */
export function sceneModal(body:HTMLElement,background:string,mode:string){
  const dialog=body.closest<HTMLElement>('.modal-dialog')!;
  dialog.classList.add('art-scene-dialog',`art-scene-${mode}`);
  body.classList.add('art-scene-body',`art-page-${mode}`);
  dialog.style.setProperty('--scene-background',`url("${new URL(background,document.baseURI).href}")`);
}
export function paperModal(body:HTMLElement,mode:string){body.classList.add('art-designed-body',`art-paper-${mode}`);body.closest('.modal-dialog')!.classList.add('art-designed-dialog',`art-designed-${mode}`);}
export function settlementLayout(body:HTMLElement){
  paperModal(body,'settlement');const left=document.createElement('section'),right=document.createElement('section');left.className='art-settlement-summary';right.className='art-settlement-notes';
  for(const child of [...body.children]){if(child.matches('.settlement-heading,.income-list'))left.append(child);else right.append(child);}
  body.append(left,right);
}
