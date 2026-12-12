# Etapa 1: instalación de dependencias de producción
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

# Etapa 2: imagen final ligera y sin privilegios root
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src

# Ejecutar siempre como usuario no root provisto por la imagen oficial de Node
USER node

EXPOSE 3000

CMD ["node", "src/server.js"]
