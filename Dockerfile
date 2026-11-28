# und3r in one container: the API serves the web build on its own origin (WEB_DIR), so the app,
# /v1 and /media share a domain. State (PGlite, media, secrets) lives in DATA_DIR, a volume.
# See "Deploy" in the README.

FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
# Public build-time settings of the web app (Pollar's publishable key; empty = no email/Google).
ARG VITE_POLLAR_PUBLISHABLE_KEY=""
RUN npm run build -w @und3r/core -w @und3r/contracts \
  && npm run build -w @und3r/api \
  && npm run build -w @und3r/web \
  && npm prune --omit=dev --no-audit --no-fund

FROM node:26-slim
ENV NODE_ENV=production \
  DATA_DIR=/data \
  WEB_DIR=/app/apps/web/dist \
  TRUST_PROXY=true
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/core/package.json packages/core/
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/contracts/package.json packages/contracts/
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
COPY --from=build /app/apps/web/dist apps/web/dist
COPY deploy/entrypoint.sh deploy/entrypoint.sh
CMD ["sh", "deploy/entrypoint.sh"]
