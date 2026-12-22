FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js bot.js grupos.js comandos.js ./
COPY public ./public

RUN mkdir -p /app/dados/sessoes

EXPOSE 3000
CMD ["node", "server.js"]
