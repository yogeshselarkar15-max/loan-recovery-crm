FROM node:24-slim

WORKDIR /app

# Build Admin Web Portal
COPY admin-web/package*.json ./admin-web/
RUN cd admin-web && npm ci
COPY admin-web/ ./admin-web/
RUN cd admin-web && npm run build

# Install Backend API
COPY backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev
COPY backend/ ./backend/

ENV PORT=5000
ENV DB_PATH=/app/data/recovery.db
ENV UPLOADS_DIR=/app/uploads

RUN mkdir -p /app/data /app/uploads/visits

EXPOSE 5000

CMD ["node", "backend/src/server.js"]
