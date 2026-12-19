/** The sync must pause (rate limit) and continue later from its saved cursor. */
export class SyncDelay extends Error {
  constructor(readonly delayMs: number) {
    super(`sync paused for ${delayMs} ms`);
    this.name = 'SyncDelay';
  }
}
