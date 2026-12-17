import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const zh = JSON.parse(readFileSync(join(__dirname, '../src/i18n/locales/zh.json'), 'utf8'));
const en = JSON.parse(readFileSync(join(__dirname, '../src/i18n/locales/en.json'), 'utf8'));

function flattenKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

const zhKeys = flattenKeys(zh);
const enKeys = flattenKeys(en);
const zhSet = new Set(zhKeys);
const enSet = new Set(enKeys);

const missingInEn = zhKeys.filter((k) => !enSet.has(k));
const missingInZh = enKeys.filter((k) => !zhSet.has(k));

if (missingInEn.length > 0 || missingInZh.length > 0) {
  console.error('MiniProgram i18n key mismatch:', { missingInEn, missingInZh });
  process.exit(1);
}

console.log(`MiniProgram i18n gate passed (${zhKeys.length} keys matched across zh.json & en.json).`);
