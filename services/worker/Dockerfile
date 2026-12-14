FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY packages/shared/package*.json packages/shared/
COPY packages/fraud/package*.json packages/fraud/
COPY services/worker/package*.json services/worker/
RUN npm ci --workspace=packages/shared --workspace=packages/fraud --workspace=services/worker --include-workspace-root
COPY packages/shared packages/shared
COPY packages/fraud packages/fraud
COPY services/worker services/worker
RUN npm run build --workspace=packages/shared && npm run build --workspace=packages/fraud && npm run build --workspace=services/worker

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/fraud/dist ./packages/fraud/dist
COPY --from=builder /app/packages/fraud/package.json ./packages/fraud/package.json
COPY --from=builder /app/services/worker/dist ./services/worker/dist
COPY --from=builder /app/services/worker/package.json ./services/worker/package.json
CMD ["node", "services/worker/dist/index.js"]
