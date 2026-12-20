import {
  ForbiddenException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { SecretBox } from '@sellerpulse/crypto';
import { Prisma, type PrismaClient } from '@sellerpulse/db';
import { MarketplaceError, WB_CATEGORIES, type WbCategory } from '@sellerpulse/marketplaces';
import type { ConnectShopInput, ShopResponse } from '@sellerpulse/shared';
import { randomUUID } from 'node:crypto';
import type { MarketplaceClients } from '../core/marketplaces.js';
import { RateLimiter } from '../core/rate-limiter.js';
import { MARKETPLACES, PRISMA, SECRET_BOX } from '../core/tokens.js';
import { APP_CONFIG, type AppConfig } from '../config.js';

/** Without these WB categories we cannot load products, stocks and orders. */
const REQUIRED_WB_SCOPES: WbCategory[] = ['content', 'analytics'];
/** Connect attempts per user per hour: stops using SellerPulse to test stolen keys. */
export const CONNECT_LIMIT = { windowSec: 60 * 60, perUser: 10 };

/** Only these columns ever leave the database through the API. */
const PUBLIC_SHOP = {
  id: true,
  marketplace: true,
  name: true,
  status: true,
  scopes: true,
  createdAt: true,
  syncStates: {
    select: { entity: true, status: true, lastSuccessAt: true, lastError: true, nextRunAt: true },
    orderBy: { entity: 'asc' },
  },
} as const;

type PublicShop = Prisma.ShopGetPayload<{ select: typeof PUBLIC_SHOP }>;

function toResponse({ syncStates, ...shop }: PublicShop): ShopResponse {
  return {
    ...shop,
    createdAt: shop.createdAt.toISOString(),
    sync: syncStates.map((s) => ({
      ...s,
      lastSuccessAt: s.lastSuccessAt?.toISOString() ?? null,
      nextRunAt: s.nextRunAt.toISOString(),
    })),
  };
}

function marketplaceFailure(error: unknown): never {
  if (error instanceof MarketplaceError) {
    if (error.kind === 'auth') {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: 'INVALID_API_KEY',
        message: 'Маркетплейс не принял ключ. Проверьте, что ключ скопирован полностью.',
      });
    }
    if (error.kind === 'rate_limit') {
      throw new HttpException(
        {
          statusCode: 503,
          code: 'MARKETPLACE_RATE_LIMITED',
          message: 'Маркетплейс просит подождать. Попробуйте через минуту.',
          retryAfterSec: error.retryAfterSec ?? 60,
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    throw new HttpException(
      {
        statusCode: 503,
        code: 'MARKETPLACE_UNAVAILABLE',
        message: 'Маркетплейс не отвечает. Попробуйте позже.',
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
  throw error;
}

@Injectable()
export class ShopsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(SECRET_BOX) private readonly secrets: SecretBox,
    @Inject(MARKETPLACES) private readonly clients: MarketplaceClients,
    private readonly rateLimiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(userId: string): Promise<ShopResponse[]> {
    const shops = await this.prisma.shop.findMany({
      where: { userId },
      select: PUBLIC_SHOP,
      orderBy: { createdAt: 'asc' },
    });
    return shops.map(toResponse);
  }

  /** Always filtered by owner: someone else's shop looks exactly like a missing one (404). */
  async get(userId: string, shopId: string): Promise<ShopResponse> {
    const shop = await this.prisma.shop.findFirst({
      where: { id: shopId, userId },
      select: PUBLIC_SHOP,
    });
    if (!shop) throw this.notFound();
    return toResponse(shop);
  }

  async connect(userId: string, input: ConnectShopInput): Promise<ShopResponse> {
    const { count, retryAfterSec } = await this.rateLimiter.hit(
      `shop-connect:${userId}`,
      CONNECT_LIMIT.windowSec,
    );
    if (count > CONNECT_LIMIT.perUser) {
      throw new HttpException(
        {
          statusCode: 429,
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Слишком много попыток подключения, попробуйте позже',
          retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const fingerprint = this.secrets.fingerprint(input.apiKey);
    const duplicate = await this.prisma.shop.findUnique({
      where: {
        userId_marketplace_keyFingerprint: {
          userId,
          marketplace: input.marketplace,
          keyFingerprint: fingerprint,
        },
      },
      select: { id: true },
    });
    if (duplicate) throw this.alreadyConnected();

    const { name, scopes } =
      input.marketplace === 'WB'
        ? await this.checkWbKey(input.apiKey)
        : await this.checkOzon(input.clientId, input.apiKey);

    const id = randomUUID();
    try {
      const shop = await this.prisma.shop.create({
        data: {
          id,
          userId,
          marketplace: input.marketplace,
          name,
          clientId: input.marketplace === 'OZON' ? input.clientId : null,
          apiKeyEnc: this.secrets.encrypt(input.apiKey, `shop:${id}`),
          keyFingerprint: fingerprint,
          scopes,
        },
        select: PUBLIC_SHOP,
      });
      return toResponse(shop);
    } catch (error) {
      // Two identical requests at once: the unique index lets only one through.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw this.alreadyConnected();
      }
      throw error;
    }
  }

  /** Disconnect: the row and the encrypted key are deleted. */
  async disconnect(userId: string, shopId: string): Promise<void> {
    // The shared demo account must keep its shops for the next visitor.
    if (this.config.DEMO_MODE) {
      const user = await this.prisma.user.findUnique({ where: { id: userId } });
      if (user?.email === this.config.DEMO_EMAIL) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'DEMO_ACCOUNT',
          message: 'В демо-аккаунте магазины отключить нельзя. Создайте свой аккаунт',
        });
      }
    }
    const { count } = await this.prisma.shop.deleteMany({ where: { id: shopId, userId } });
    if (count === 0) throw this.notFound();
  }

  /** Checks the key with real API calls: seller-info, then /ping per category. */
  private async checkOzon(clientId: string, apiKey: string) {
    try {
      await this.clients.ozon(clientId, apiKey).check();
    } catch (error) {
      marketplaceFailure(error);
    }
    return { name: 'Ozon · ' + clientId, scopes: ['products'] };
  }

  private async checkWbKey(apiKey: string): Promise<{ name: string; scopes: WbCategory[] }> {
    const client = this.clients.wb(apiKey);
    let name: string;
    try {
      const info = await client.sellerInfo();
      name = info.tradeMark || info.name || 'Магазин WB';
    } catch (error) {
      marketplaceFailure(error);
    }

    const scopes: WbCategory[] = [];
    for (const category of WB_CATEGORIES) {
      try {
        await client.ping(category);
        scopes.push(category);
      } catch (error) {
        // auth here means "this key has no such category"; anything else is a real failure.
        if (!(error instanceof MarketplaceError && error.kind === 'auth'))
          marketplaceFailure(error);
      }
    }

    const missing = REQUIRED_WB_SCOPES.filter((s) => !scopes.includes(s));
    if (missing.length > 0) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: 'MISSING_SCOPES',
        message: `У ключа нет нужных категорий: ${missing.join(', ')}. Создайте ключ с категориями Контент и Аналитика.`,
        missing,
      });
    }
    return { name, scopes };
  }

  private notFound(): NotFoundException {
    return new NotFoundException({
      statusCode: 404,
      code: 'SHOP_NOT_FOUND',
      message: 'Магазин не найден',
    });
  }

  private alreadyConnected(): ConflictException {
    return new ConflictException({
      statusCode: 409,
      code: 'SHOP_ALREADY_CONNECTED',
      message: 'Этот ключ уже подключён',
    });
  }
}
