FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY packages/shared/package*.json packages/shared/
COPY packages/fraud/package*.json packages/fraud/
COPY services/tracker/package*.json services/tracker/
RUN npm ci --workspace=packages/shared --workspace=packages/fraud --workspace=services/tracker --include-workspace-root
COPY packages/shared packages/shared
COPY packages/fraud packages/fraud
COPY services/tracker services/tracker
RUN npm run build --workspace=packages/shared && npm run build --workspace=packages/fraud && npm run build --workspace=services/tracker

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/fraud/dist ./packages/fraud/dist
COPY --from=builder /app/packages/fraud/package.json ./packages/fraud/package.json
COPY --from=builder /app/services/tracker/dist ./services/tracker/dist
COPY --from=builder /app/services/tracker/package.json ./services/tracker/package.json
EXPOSE 4100
CMD ["node", "services/tracker/dist/index.js"]
