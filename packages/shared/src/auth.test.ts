import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema, resetPasswordSchema } from './auth.js';

describe('auth schemas', () => {
  it('normalizes email', () => {
    const parsed = registerSchema.parse({
      email: '  Seller@Example.TEST ',
      password: 'long-enough',
    });
    expect(parsed.email).toBe('seller@example.test');
  });

  it('rejects short password on register', () => {
    expect(registerSchema.safeParse({ email: 'a@example.test', password: 'short' }).success).toBe(
      false,
    );
  });

  it('rejects bad email', () => {
    expect(loginSchema.safeParse({ email: 'not-an-email', password: 'x' }).success).toBe(false);
  });

  it('rejects malformed reset token', () => {
    expect(
      resetPasswordSchema.safeParse({ token: '../etc', password: 'long-enough' }).success,
    ).toBe(false);
  });
});
