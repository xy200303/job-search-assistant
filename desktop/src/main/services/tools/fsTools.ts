import { readdirSync } from 'node:fs';
import type { GuardService } from '../GuardService';

export function listAllowedDirectoryEntries(guard: GuardService, dirPath: string): string[] {
  const safeDir = guard.resolveSafeFile(dirPath, Number.MAX_SAFE_INTEGER);
  return readdirSync(safeDir);
}
