# Node runs the TypeScript sources directly (built-in type stripping), so
# there is no build step: install production dependencies and copy src.
FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
USER node
EXPOSE 3001
# Applies better-auth's schema and the SQL migrations, then serves.
CMD ["npm", "start"]
