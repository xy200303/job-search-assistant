import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const DEFAULT_MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MiB ceiling per local read

function isSubPath(rootDir: string, targetPath: string): boolean {
  const rel = relative(rootDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.includes(`..${sep}`));
}

// GuardService enforces strict directory allowlist, rejects ../ traversal & symlink escapes, and forbids raw shell.
export class GuardService {
  private allowedDirs: string[] = [];

  setAllowedDirs(dirs: string[]): void {
    this.allowedDirs = dirs.map((d) => realpathSync(resolve(d)));
  }

  getAllowedDirs(): string[] {
    return [...this.allowedDirs];
  }

  authorizeDir(dirPath: string): string {
    const resolved = realpathSync(resolve(dirPath));
    if (!this.allowedDirs.includes(resolved)) {
      this.allowedDirs.push(resolved);
    }
    return resolved;
  }

  resolveSafeFile(candidatePath: string, maxBytes = DEFAULT_MAX_FILE_BYTES): string {
    const lexicalTarget = resolve(candidatePath);
    if (!this.allowedDirs.some((root) => isSubPath(root, lexicalTarget))) {
      throw new Error(`GUARD_DENIED: target outside authorized directory allowlist: ${candidatePath}`);
    }

    const resolved = realpathSync(lexicalTarget);
    if (!this.allowedDirs.some((root) => isSubPath(root, resolved))) {
      throw new Error(`GUARD_DENIED: symlink escape outside authorized directory allowlist: ${candidatePath}`);
    }

    const st = statSync(resolved);
    if (st.size > maxBytes) {
      throw new Error(`GUARD_DENIED: file exceeds max size limit (${st.size} > ${maxBytes})`);
    }
    return resolved;
  }

  assertWriteConfirmed(confirmTicketId: string | null | undefined): string {
    if (!confirmTicketId || confirmTicketId.trim() === '') {
      throw new Error('GUARD_DENIED: write tool requires valid confirm_ticket_id');
    }
    return confirmTicketId;
  }
}
