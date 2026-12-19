import type { PrismaClient, SyncEntity } from '@sellerpulse/db';
import type { Clock } from './clock.js';
import { SYNC_ENTITIES } from './runner.js';

export interface DueSync {
  shopId: string;
  entity: SyncEntity;
}

/** A RUNNING state older than this is assumed stuck (the worker died mid-job). */
const STUCK_MS = 30 * 60_000;

/** Finds (shop, data kind) pairs whose next run time has come. */
export async function findDueSyncs(prisma: PrismaClient, clock: Clock): Promise<DueSync[]> {
  const shops = await prisma.shop.findMany({
    where: { status: 'ACTIVE', marketplace: 'WB' },
    select: { id: true },
  });
  // New shops get their state rows here, due immediately.
  await prisma.syncState.createMany({
    data: shops.flatMap((s) =>
      SYNC_ENTITIES.map((entity) => ({ shopId: s.id, entity, nextRunAt: new Date(clock.now()) })),
    ),
    skipDuplicates: true,
  });

  const now = new Date(clock.now());
  return prisma.syncState.findMany({
    where: {
      shop: { status: 'ACTIVE', marketplace: 'WB' },
      nextRunAt: { lte: now },
      OR: [
        { status: { not: 'RUNNING' } },
        { status: 'RUNNING', updatedAt: { lt: new Date(clock.now() - STUCK_MS) } },
      ],
    },
    select: { shopId: true, entity: true },
    orderBy: { nextRunAt: 'asc' },
  });
}
