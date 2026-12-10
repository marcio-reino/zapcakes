FROM node:20-slim AS build

WORKDIR /app

COPY frontend/package*.json ./
RUN npm install

COPY frontend/ ./

ENV VITE_API_URL=https://api.zapcakes.com/api
RUN npm run build

FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html

# nginx com cabeçalhos de segurança (arquivos versionados no repositório)
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY frontend/security_headers.conf frontend/security_headers_public.conf /etc/nginx/

EXPOSE 80
