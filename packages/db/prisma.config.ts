import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // `prisma generate` does not connect, so a placeholder is fine there.
    url: process.env['DATABASE_URL'] ?? 'postgresql://placeholder@localhost:5432/placeholder',
  },
});
