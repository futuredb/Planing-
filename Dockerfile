FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 FUNBAN_DATA=/data/state.json NODE_OPTIONS=--max-old-space-size=384
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY funban-radar.mjs activity.mjs futuredb-telemetry.mjs server.mjs portal-auth.mjs funban-mcp.mjs state-repository.mjs state-transport.mjs state-operations.mjs task-numbers.mjs ./
COPY mcp-token-store.mjs mcp-token-policy.json team-members.json ./
COPY board-fields.mjs priority-score.mjs inbox-clarifier.mjs trendwatch-contract.mjs trendwatch-service.mjs trendwatch-worker.mjs trendwatch-lite.mjs trendwatch-codex.mjs trendwatch-openrouter.mjs trendwatch-concepts.mjs trendwatch-quick.mjs ./
COPY trendwatch-config.mjs openrouter-fetch.mjs telegram-reactions.mjs ./
COPY scripts/check-openrouter.mjs ./scripts/check-openrouter.mjs
RUN mkdir -p /data
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
