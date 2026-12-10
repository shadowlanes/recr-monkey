# Build stage: needs dev dependencies (typescript) to compile.
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

# Runtime stage: production dependencies only, unprivileged user.
FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# src/auth-config.ts is read by the better-auth CLI (npm run startDocker).
COPY tsconfig.json ./
COPY src ./src
COPY migrations ./migrations
COPY migrate.js ./
USER node
EXPOSE 3001
CMD ["npm", "start"]
