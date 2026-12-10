# The API server. Build from the repository root:
#   docker build -f server/Dockerfile -t web-search-server .
FROM node:25-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter ./server
COPY server server
RUN pnpm --filter ./server build \
 && pnpm --filter ./server deploy --prod /out

FROM node:25-alpine
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/health >/dev/null || exit 1
# Applies the migrations, then serves.
CMD ["node", "dist/main.js"]
