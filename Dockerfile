FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./

# Compilation TypeScript (avec les dépendances de développement)
FROM deps AS build
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# Image finale : code compilé et dépendances de production uniquement
FROM deps AS runtime
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/build ./build
USER node
EXPOSE 2567
CMD ["node", "build/index.js"]
