# The web console, served by nginx, which also passes /v1 to the API server. Build from the
# repository root:
#   docker build -f web/Dockerfile -t web-search-web .
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter ./web
COPY web web
ARG VITE_COGNITO_REGION=us-east-1
ARG VITE_COGNITO_CLIENT_ID=
ARG VITE_SITE_NAME="HawkVance Web Search"
ARG VITE_CONTACT_EMAIL=
ARG VITE_REPOSITORY_URL=https://github.com/Kritantasasanroy/hawkvance-web-search
ENV VITE_COGNITO_REGION=$VITE_COGNITO_REGION \
    VITE_COGNITO_CLIENT_ID=$VITE_COGNITO_CLIENT_ID \
    VITE_SITE_NAME=$VITE_SITE_NAME \
    VITE_CONTACT_EMAIL=$VITE_CONTACT_EMAIL \
    VITE_REPOSITORY_URL=$VITE_REPOSITORY_URL
RUN pnpm --filter ./web build

FROM nginx:1.27-alpine
ENV API_UPSTREAM=http://server:3000 \
    COGNITO_REGION=us-east-1
COPY web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/web/dist /usr/share/nginx/html
EXPOSE 80
