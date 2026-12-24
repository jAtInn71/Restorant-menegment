# syntax=docker/dockerfile:1

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Also used on its own: it updates the database and makes the first admin.
FROM deps AS tools
COPY . .
COPY deploy/with-secrets.sh /usr/local/bin/with-secrets
ENTRYPOINT ["with-secrets"]
CMD ["npx", "drizzle-kit", "migrate"]

FROM tools AS build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-alpine AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 STORAGE_DIR=/data
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY deploy/with-secrets.sh /usr/local/bin/with-secrets
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3000
ENTRYPOINT ["with-secrets"]
CMD ["node", "server.js"]
