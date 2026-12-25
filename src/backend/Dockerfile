# Node runs the TypeScript sources directly (built-in type stripping), so
# there is no build step: install production dependencies, then ship them
# with src on a Node image that has no package managers.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM node:24-alpine
# OS fixes released since the base image was built. npm, Yarn and Corepack
# are never used at runtime; dropping them drops their bundled dependencies
# (and the scanner findings that come with them).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
USER node
# No development defaults, no dev login; local compose turns them back on.
ENV NODE_ENV=production
EXPOSE 3001
# Node directly (not npm) so SIGTERM reaches the app on redeploy (main.ts
# handles it). Applies better-auth's schema and the SQL migrations, then serves.
CMD ["node", "src/main.ts"]
