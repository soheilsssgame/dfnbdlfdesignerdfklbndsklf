FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.mjs ./server.mjs
COPY server ./server
COPY db ./db
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8787
CMD ["sh", "-c", "node db/migrate.mjs && node server.mjs"]
