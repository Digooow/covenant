# syntax=docker/dockerfile:1

ARG INCLUDE_DEVKIT_DOCS=false

FROM node:22-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS base

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

FROM base AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mcp/package.json apps/mcp/

RUN --mount=type=cache,target=/root/.npm \
  npm ci \
    --workspace=@covenant/shared \
    --workspace=@covenant/mcp \
    --workspace=covenant-api \
    --include-workspace-root

COPY packages/shared/ packages/shared/
COPY apps/mcp/ apps/mcp/
COPY apps/api/ apps/api/

RUN npm run build:shared \
  && npm run build:mcp \
  && npx --workspace=covenant-api prisma generate \
  && npm run build:api

FROM base AS prod-deps

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mcp/package.json apps/mcp/

RUN --mount=type=cache,target=/root/.npm \
  npm ci --omit=dev \
    --workspace=@covenant/shared \
    --workspace=@covenant/mcp \
    --workspace=covenant-api \
    --include-workspace-root

COPY apps/api/prisma/ apps/api/prisma/

RUN ./node_modules/.bin/prisma generate --schema=apps/api/prisma/schema.prisma \
  && rm -rf \
    /app/node_modules/prisma \
    /app/node_modules/@prisma/engines \
    /app/node_modules/effect \
    /app/node_modules/fast-check \
    /app/node_modules/typescript \
    /app/node_modules/@types

FROM base AS devkit-assets-false
RUN mkdir -p /devkit-assets

FROM base AS devkit-assets-true
WORKDIR /devkit-assets
COPY --chown=node:node AGENTS.md README.md ./
COPY --chown=node:node docs ./docs
COPY --chown=node:node apps/mcp/README.md ./apps/mcp/README.md
COPY --chown=node:node apps/web/src/styles/_tokens.scss ./apps/web/src/styles/_tokens.scss

FROM devkit-assets-${INCLUDE_DEVKIT_DOCS} AS devkit-assets

FROM base AS runner

RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

ENV NODE_ENV=production
ENV API_PORT=3000

WORKDIR /app
RUN chown node:node /app

COPY --chown=node:node --from=prod-deps /app/package.json ./package.json
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --chown=node:node --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --chown=node:node --from=builder /app/apps/mcp/package.json ./apps/mcp/package.json
COPY --chown=node:node --from=builder /app/apps/mcp/dist ./apps/mcp/dist
COPY --chown=node:node --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --chown=node:node --from=builder /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node --from=builder /app/apps/api/assets ./apps/api/assets
COPY --chown=node:node --from=devkit-assets /devkit-assets/ ./

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.API_PORT || process.env.PORT || 3000) + '/health/live').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "apps/api/dist/main.js"]
