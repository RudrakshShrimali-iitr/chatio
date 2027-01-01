# server/Dockerfile
FROM node:22-alpine
WORKDIR /app

# 1. Install dependencies (cached layer)
COPY package*.json ./
RUN npm ci

# 2. Copy Prisma schema + config and generate client
COPY prisma ./prisma
COPY prisma7.config.ts ./
RUN npx prisma generate --config prisma7.config.ts

# 3. Copy source code
COPY tsconfig.json ./
COPY src ./src

EXPOSE 5001
CMD ["npm", "start"]
