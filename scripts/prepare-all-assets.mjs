import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
for(const script of ['prepare-assets.mjs','prepare-ui-art.mjs','prepare-scene-art.mjs','prepare-craft-art.mjs','prepare-practice-art.mjs','prepare-collections-art.mjs'])execFileSync(process.execPath,[path.join(project,'scripts',script)],{cwd:project,stdio:'inherit'});
