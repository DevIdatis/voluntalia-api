FROM node:24-alpine AS base
WORKDIR /app
COPY package*.json ./

# Migraciones y datos de referencia: necesita sequelize-cli, que no va en producción
FROM base AS migrate
RUN npm ci
COPY .sequelizerc ./
COPY src ./src
USER node
CMD ["sh", "-c", "npx sequelize-cli db:migrate && npx sequelize-cli db:seed:all"]

# API
FROM base AS prod
ENV NODE_ENV=production
RUN npm ci --omit=dev
COPY scripts ./scripts
COPY src ./src
# El volumen de archivos hereda este propietario la primera vez que se crea
RUN mkdir -p /data/files && chown node:node /data/files
USER node
EXPOSE 4000
CMD ["node", "src/app.js"]
