import { z } from 'zod';

export const marketplaceSchema = z.enum(['WB', 'OZON']);
export type Marketplace = z.infer<typeof marketplaceSchema>;
