FROM node:20-alpine
RUN apk add --no-cache python3 make g++ tzdata
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /var/log/app && chown -R node:node /app /var/log/app
USER node
ENV NODE_ENV=production \
    TZ=UTC \
    PORT=3000 \
    LOG_FILE=/var/log/app/app.json \
    LOG_MAX_FIELD_LENGTH=2048
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "app.js"]
