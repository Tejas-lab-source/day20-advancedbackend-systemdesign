# One image for every Node service. docker-compose.yml picks which file to run.
# Node runs TypeScript files directly (it strips the types), so the backend needs no build step.

FROM node:26.15.1-alpine AS web
WORKDIR /code
COPY package.json package-lock.json ./
RUN npm ci
COPY dashboard/web dashboard/web
RUN npm run build:web

FROM node:26.15.1-alpine
WORKDIR /code
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY services services
COPY dashboard/server dashboard/server
COPY --from=web /code/dashboard/web/dist dashboard/web/dist
CMD ["node", "services/app/server.ts"]
