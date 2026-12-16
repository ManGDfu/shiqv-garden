import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const artwork=path.resolve(project,'../美工');
const sources={
  ready:'05_周边探索/04_地图标记与交互/UI04_地图标记_可探索_v01.png',
  home:'05_周边探索/04_地图标记与交互/UI04_地图标记_回小园_v01.png',
  locked:'05_周边探索/04_地图标记与交互/UI04_地图标记_未解锁_v01.png',
  recorded:'05_周边探索/04_地图标记与交互/UI04_地图标记_已探索_v01.png',
  label:'05_周边探索/04_地图标记与交互/UI04_地点标签空底_v01.png',
  broom:'04_小园主场景/05_场景动效/SC15_扫帚_v02.png',
};
const script=`import json,sys\nfrom pathlib import Path\nfrom PIL import Image\nd=json.loads(sys.stdin.buffer.read().decode('utf-8'))\nfor key,relative in d['sources'].items():\n image=Image.open(Path(d['artwork'])/relative).convert('RGBA')\n image.save(Path(d['project'])/'public/assets'/('scene-'+key+'.webp'),format='WEBP',lossless=True)\nprint('Prepared '+str(len(d['sources']))+' original scene assets.')\n`;
const result=spawnSync('python',['-c',script],{input:JSON.stringify({project,artwork,sources}),encoding:'utf8'});
if(result.status!==0)throw new Error(result.stderr||'Scene art export failed');
process.stdout.write(result.stdout);
