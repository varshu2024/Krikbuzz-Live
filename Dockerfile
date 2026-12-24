FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm install

COPY client ./client
RUN npm --workspace client run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
RUN npm install --omit=dev --workspace server

COPY server ./server
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 4000
CMD ["node", "server/src/index.js"]
