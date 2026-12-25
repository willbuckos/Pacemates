# PaceMates: a plain Node server with no dependencies.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY *.js sample-photos.json ./
COPY public ./public
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data
EXPOSE 8080
# saved data (accounts, events, voice cheers) lives on a persistent disk mounted at /data
CMD ["node", "server.js"]
