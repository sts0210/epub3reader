# ── build stage ───────────────────────────────────────────────────────────────
FROM node:20-alpine AS build
WORKDIR /app

# Install deps (incl. devDeps — needed for tsc + vite build)
COPY package.json package-lock.json ./
RUN npm ci

# Build the static SPA (tsc -b && vite build → /app/dist, with PWA sw.js + manifest)
COPY . .
RUN npm run build

# ── runtime stage ─────────────────────────────────────────────────────────────
FROM nginx:alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
