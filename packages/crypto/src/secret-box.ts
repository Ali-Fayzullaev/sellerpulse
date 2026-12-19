import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Encrypts seller API keys with AES-256-GCM.
 *
 * - A new random 12-byte IV for every encryption, so the same key never gives the same ciphertext.
 * - GCM adds an auth tag: any change to the stored value makes decryption fail.
 * - `context` (for example `shop:<id>`) is bound as additional authenticated data,
 *   so a ciphertext copied to another shop row does not decrypt.
 * - Stored format `v1.<iv>.<tag>.<ciphertext>` (base64url). The version allows key rotation later.
 */
const VERSION = 'v1';
const IV_BYTES = 12;

export class SecretBox {
  private readonly encKey: Buffer;
  private readonly fingerprintKey: Buffer;

  /** `masterKeyBase64`: 32 random bytes in base64 (ENCRYPTION_KEY). */
  constructor(masterKeyBase64: string) {
    const master = Buffer.from(masterKeyBase64, 'base64');
    if (master.length !== 32) {
      throw new Error('ENCRYPTION_KEY must be 32 bytes encoded as base64');
    }
    // Separate keys for separate jobs, derived from one master key.
    this.encKey = Buffer.from(
      hkdfSync('sha256', master, Buffer.alloc(0), 'sellerpulse:encrypt:v1', 32),
    );
    this.fingerprintKey = Buffer.from(
      hkdfSync('sha256', master, Buffer.alloc(0), 'sellerpulse:fingerprint:v1', 32),
    );
  }

  encrypt(plaintext: string, context: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv, tag, ciphertext]
      .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
      .join('.');
  }

  decrypt(stored: string, context: string): string {
    const [version, iv, tag, ciphertext] = stored.split('.');
    if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
      throw new Error('Unsupported encrypted value');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.encKey, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /**
   * Keyed hash (HMAC) of a secret: lets us find duplicates without storing the secret.
   * A plain SHA-256 would let anyone with the database test guessed keys offline.
   */
  fingerprint(value: string): string {
    return createHmac('sha256', this.fingerprintKey).update(value, 'utf8').digest('base64url');
  }
}

/** Generates a value for ENCRYPTION_KEY. */
export function generateMasterKey(): string {
  return randomBytes(32).toString('base64');
}
