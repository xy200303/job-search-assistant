import { safeStorage } from 'electron';

export class SecretBox {
  encryptString(plain: string): Buffer {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS keyring encryption is unavailable');
    }
    return safeStorage.encryptString(plain);
  }

  decryptString(cipher: Buffer): string {
    return safeStorage.decryptString(cipher);
  }
}
