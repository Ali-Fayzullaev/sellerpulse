# One image for all Node apps; docker-compose picks the app with `command`.
FROM node:24-alpine AS build
RUN npm install -g pnpm@10.11.0
WORKDIR /app

# Install dependencies first so this layer is cached when only source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/crypto/package.json packages/crypto/
COPY packages/marketplaces/package.json packages/marketplaces/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY apps/mock-marketplaces/package.json apps/mock-marketplaces/
RUN pnpm install --frozen-lockfile

COPY . .
# Baked into the browser bundle at build time.
ARG NEXT_PUBLIC_API_URL=http://localhost:3001
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# 1 shows the mock demo keys on the connect form.
ARG NEXT_PUBLIC_DEMO_MODE=
ENV NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build

ENV NODE_ENV=production
USER node
