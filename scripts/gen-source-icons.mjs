// Regenerates src/components/icons/clothSourceIcons.ts' ECHO_BURGER_DATAURL from
// public/AEE_Source_EchoBurger.png (the 50x50 ECHO burger badge).
//   node scripts/gen-source-icons.mjs
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, dirname} from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const png = readFileSync(join(root, 'public', 'AEE_Source_EchoBurger.png'));
if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Not a PNG file');
const target = join(root, 'src', 'components', 'icons', 'clothSourceIcons.ts');
const text = readFileSync(target, 'utf8');
const next = text.replace(/export const ECHO_BURGER_DATAURL = '[^']*';/,
  `export const ECHO_BURGER_DATAURL = 'data:image/png;base64,${png.toString('base64')}';`);
if (next === text) throw new Error('ECHO_BURGER_DATAURL declaration not found');
writeFileSync(target, next);
console.log(`Embedded ${png.length} bytes`);
