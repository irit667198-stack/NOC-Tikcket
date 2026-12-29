FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
RUN apk add --no-cache sqlite tzdata curl
ENV TZ=Asia/Tehran
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/shared ./src/shared
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/Dockerfile ./Dockerfile
COPY --from=builder /app/.dockerignore ./.dockerignore
COPY --from=builder /app/docker-compose.yml ./docker-compose.yml
COPY --from=builder /app/deploy.sh ./deploy.sh
COPY --from=builder /app/backup.sh ./backup.sh
COPY --from=builder /app/nginx ./nginx
RUN mkdir -p /data/uploads /data/backups
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://localhost:3000/api/health || exit 1
CMD ["node", "server.ts"]
