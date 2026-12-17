import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const zhPath = resolve(__dirname, '../src/shared/locales/zh.json');
const enPath = resolve(__dirname, '../src/shared/locales/en.json');

function flattenKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

const zhKeys = new Set(flattenKeys(JSON.parse(readFileSync(zhPath, 'utf8'))));
const enKeys = new Set(flattenKeys(JSON.parse(readFileSync(enPath, 'utf8'))));

const missingInEn = [...zhKeys].filter((k) => !enKeys.has(k));
const missingInZh = [...enKeys].filter((k) => !zhKeys.has(k));

if (missingInEn.length > 0 || missingInZh.length > 0) {
  console.error('Desktop i18n key parity check failed:');
  if (missingInEn.length > 0) console.error('  Missing in en.json:', missingInEn);
  if (missingInZh.length > 0) console.error('  Missing in zh.json:', missingInZh);
  process.exit(1);
}

console.log(`Desktop i18n gate passed (${zhKeys.size} keys matched across shared/locales/{zh,en}.json).`);
