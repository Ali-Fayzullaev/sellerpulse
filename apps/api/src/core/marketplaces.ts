import { WbClient } from '@sellerpulse/marketplaces';
import type { AppConfig } from '../config.js';

/** Builds marketplace clients for a given key. Addresses come from env (mock or real API). */
export class MarketplaceClients {
  constructor(private readonly config: AppConfig) {}

  wb(apiKey: string): WbClient {
    return new WbClient({
      apiKey,
      timeoutMs: this.config.MARKETPLACE_TIMEOUT_MS,
      urls: {
        common: this.config.WB_COMMON_API_URL,
        content: this.config.WB_CONTENT_API_URL,
        analytics: this.config.WB_ANALYTICS_API_URL,
        feedbacks: this.config.WB_FEEDBACKS_API_URL,
      },
    });
  }
}
