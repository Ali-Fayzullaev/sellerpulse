import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | undefined;

  /** argon2id with the library defaults (memory-hard, OWASP-recommended). */
  hash(password: string): Promise<string> {
    return hash(password);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  }

  /**
   * Spend the same time as a real check when the user does not exist,
   * so response time does not reveal which emails are registered.
   */
  async verifyDummy(password: string): Promise<false> {
    this.dummyHash ??= hash('dummy-password-for-timing');
    await this.verify(await this.dummyHash, password);
    return false;
  }
}
