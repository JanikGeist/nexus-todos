FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json .npmrc ./
# The GitHub Packages token is a BuildKit secret, so it never lands in a layer.
RUN --mount=type=secret,id=npm_token NODE_AUTH_TOKEN="$(cat /run/secrets/npm_token)" npm ci
COPY . .
RUN npm run prisma:generate
RUN npm run build

FROM node:22-alpine
# tini is PID 1: it forwards SIGTERM to node and reaps child processes.
RUN apk add --no-cache openssl tini
ENV NODE_ENV=production NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app
COPY package*.json .npmrc ./
RUN --mount=type=secret,id=npm_token NODE_AUTH_TOKEN="$(cat /run/secrets/npm_token)" npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY prisma ./prisma
# The files stay root-owned, so the app can't change its own code.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO/dev/null http://127.0.0.1:3000/health || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# Migrations run once per deploy, as a one-off container before `up -d`
# (`docker compose run --rm --no-deps nexus-todos npx prisma migrate deploy`).
CMD ["node", "dist/src/main"]
