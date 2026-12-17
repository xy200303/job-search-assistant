import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import mammoth from 'mammoth';
import type { GuardService } from '../GuardService';

export async function extractDocumentText(guard: GuardService, targetPath: string): Promise<string> {
  const safePath = guard.resolveSafeFile(targetPath);
  const ext = extname(safePath).toLowerCase();
  if (ext === '.docx') {
    const buf = await readFile(safePath);
    const res = await mammoth.extractRawText({ buffer: buf });
    return res.value;
  }
  const raw = await readFile(safePath, 'utf8');
  return raw;
}
