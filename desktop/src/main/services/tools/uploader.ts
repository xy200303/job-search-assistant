import { readFile } from 'node:fs/promises';
import type { GuardService } from '../GuardService';

// Uploads large local artifacts directly via presigned PUT URL so WSS frames remain lightweight.
export async function uploadArtifactToPresignedUrl(
  guard: GuardService,
  localFilePath: string,
  presignedPutUrl: string,
  mimeType: string,
): Promise<void> {
  const safePath = guard.resolveSafeFile(localFilePath, 200 * 1024 * 1024);
  const body = await readFile(safePath);
  const res = await fetch(presignedPutUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body,
  });
  if (!res.ok) {
    throw new Error(`Presigned upload failed with HTTP ${res.status}`);
  }
}
