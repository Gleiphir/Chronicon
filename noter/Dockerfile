FROM node:20-alpine AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN apk add --no-cache python3 make g++ \
    && npm ci
COPY tsconfig.json tsconfig.server.json tsconfig.web.json vite.config.ts ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:20-alpine

RUN apk add --no-cache exiftool ffmpeg vips-tools

WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-web ./dist-web
COPY schema ./schema

CMD ["node", "dist/cli.js", "serve", "--config", "/config/config.yaml"]
