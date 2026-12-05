# syntax=docker/dockerfile:1
# Multi-stage build (Plan §3). The final image contains only what runs: the bundled server
# (tsup inlines @cg/shared), the built client, and the three runtime deps (express, ws, zod).

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY . .
# Railway passes its variables as build args; the client shows the commit in Credits.
ARG RAILWAY_GIT_COMMIT_SHA=""
# builds shared (type-check) -> client (vite) -> server (tsup, bundles shared)
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
# @cg/shared is bundled into the server, so only express, ws and zod are needed at runtime.
# npm 10 still resolves devDependency metadata without a lockfile (and @cg/shared is not on the
# registry), so strip devDependencies from the manifest before installing.
COPY server/package.json ./package.json
RUN npm pkg delete devDependencies scripts \
  && npm install --omit=dev --no-audit --no-fund \
  && npm cache clean --force
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/client/dist ./client/dist
USER node
EXPOSE 3000
CMD ["node", "server/dist/index.js"]
