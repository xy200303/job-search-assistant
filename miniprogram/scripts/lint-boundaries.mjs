import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(__dirname, '../src');

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name === 'miniprogram_npm') continue;
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...walk(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

let hasError = false;
for (const file of walk(srcRoot)) {
  const rel = relative(srcRoot, file).replace(/\\/g, '/');
  const content = readFileSync(file, 'utf8');

  if (rel.endsWith('.ts')) {
    if (rel !== 'api/client.ts' && /\bwx\.request\s*\(/.test(content)) {
      console.error(`Boundary violation in ${rel}: direct wx.request() forbidden outside api/client.ts`);
      hasError = true;
    }
    if (rel !== 'api/ws.ts' && /\bwx\.connectSocket\s*\(/.test(content)) {
      console.error(`Boundary violation in ${rel}: direct wx.connectSocket() forbidden outside api/ws.ts`);
      hasError = true;
    }
    if (rel.includes('pages/admin')) {
      console.error(`Boundary violation in ${rel}: /admin/* console is forbidden inside miniprogram`);
      hasError = true;
    }
  }

  if (rel.endsWith('.wxss') && rel !== 'app.wxss') {
    if (/#[0-9a-fA-F]{3,8}\b/.test(content)) {
      console.error(`Style violation in ${rel}: bare hex color forbidden; use CSS Variables from app.wxss`);
      hasError = true;
    }
  }
}

if (hasError) {
  process.exit(1);
}
console.log('MiniProgram boundary & CSS variable lint gate passed.');
