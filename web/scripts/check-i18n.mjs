import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const zhPath = resolve(__dirname, '../src/i18n/locales/zh.json');
const enPath = resolve(__dirname, '../src/i18n/locales/en.json');
const careerZhPath = resolve(__dirname, '../src/i18n/career.zh.json');
const careerEnPath = resolve(__dirname, '../src/i18n/career.en.json');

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

const zh = { ...JSON.parse(readFileSync(zhPath, 'utf8')), career: JSON.parse(readFileSync(careerZhPath, 'utf8')) };
const en = { ...JSON.parse(readFileSync(enPath, 'utf8')), career: JSON.parse(readFileSync(careerEnPath, 'utf8')) };
const zhKeys = new Set(flattenKeys(zh));
const enKeys = new Set(flattenKeys(en));

const missingInEn = [...zhKeys].filter((k) => !enKeys.has(k));
const missingInZh = [...enKeys].filter((k) => !zhKeys.has(k));

if (missingInEn.length > 0 || missingInZh.length > 0) {
  console.error('i18n key parity check failed:');
  if (missingInEn.length > 0) console.error('  Missing in en.json:', missingInEn);
  if (missingInZh.length > 0) console.error('  Missing in zh.json:', missingInZh);
  process.exit(1);
}

console.log(`i18n gate passed (${zhKeys.size} keys matched across zh.json & en.json).`);
