import { describe, expect, it } from 'vitest';
import { generateMasterKey, SecretBox } from './secret-box.js';

const box = new SecretBox(generateMasterKey());
const SECRET = 'wb-demo-key-1';

describe('SecretBox', () => {
  it('round-trips and never stores the plaintext', () => {
    const enc = box.encrypt(SECRET, 'shop:1');
    expect(enc).toMatch(/^v1\./);
    expect(enc).not.toContain(SECRET);
    expect(box.decrypt(enc, 'shop:1')).toBe(SECRET);
  });

  it('uses a fresh IV each time', () => {
    expect(box.encrypt(SECRET, 'shop:1')).not.toBe(box.encrypt(SECRET, 'shop:1'));
  });

  it('detects tampering', () => {
    const [v, iv, tag, ct] = box.encrypt(SECRET, 'shop:1').split('.');
    const flipped = Buffer.from(ct!, 'base64url');
    flipped[0] = flipped[0]! ^ 1;
    expect(() =>
      box.decrypt([v, iv, tag, flipped.toString('base64url')].join('.'), 'shop:1'),
    ).toThrow();
  });

  it('does not decrypt in another context (row swap)', () => {
    const enc = box.encrypt(SECRET, 'shop:1');
    expect(() => box.decrypt(enc, 'shop:2')).toThrow();
  });

  it('does not decrypt with another master key', () => {
    const enc = box.encrypt(SECRET, 'shop:1');
    expect(() => new SecretBox(generateMasterKey()).decrypt(enc, 'shop:1')).toThrow();
  });

  it('rejects a master key of the wrong size', () => {
    expect(() => new SecretBox(Buffer.alloc(16).toString('base64'))).toThrow(/32 bytes/);
  });

  it('fingerprint is stable, keyed and does not contain the secret', () => {
    const f = box.fingerprint(SECRET);
    expect(f).toBe(box.fingerprint(SECRET));
    expect(f).not.toContain(SECRET);
    expect(new SecretBox(generateMasterKey()).fingerprint(SECRET)).not.toBe(f);
  });
});
