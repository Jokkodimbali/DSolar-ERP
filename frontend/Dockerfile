FROM node:22-bookworm-slim AS build

WORKDIR /app
ENV npm_config_update_notifier=false

COPY package.json package-lock.json ./
RUN npm ci

COPY . ./
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine AS runtime

ENV API_UPSTREAM=backend:3000
ENV NGINX_ENVSUBST_FILTER=^API_UPSTREAM

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build --chown=nginx:nginx /app/dist/dsolar-erp/browser/ /usr/share/nginx/html/

EXPOSE 8080
