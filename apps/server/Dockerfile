# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
WORKDIR /app

FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/game-core/package.json ./packages/game-core/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY tests/package.json ./tests/package.json

RUN pnpm install --frozen-lockfile --filter @diplomacy-chess/server...

COPY packages/game-core ./packages/game-core
COPY apps/server ./apps/server

RUN pnpm --filter @diplomacy-chess/game-core build && pnpm --filter @diplomacy-chess/server build

FROM base AS runner
ENV NODE_ENV=production

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node packages/game-core/package.json ./packages/game-core/package.json
COPY --chown=node:node apps/server/package.json ./apps/server/package.json
COPY --chown=node:node apps/web/package.json ./apps/web/package.json
COPY --chown=node:node tests/package.json ./tests/package.json

RUN pnpm install --frozen-lockfile --prod --filter @diplomacy-chess/server...

COPY --from=builder --chown=node:node /app/packages/game-core/dist ./packages/game-core/dist
COPY --from=builder --chown=node:node /app/apps/server/dist ./apps/server/dist
COPY --from=builder --chown=node:node /app/apps/server/drizzle ./apps/server/drizzle

USER node
EXPOSE 3000

CMD ["node", "apps/server/dist/index.js"]
