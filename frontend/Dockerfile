FROM node:20-alpine
WORKDIR /app

ENV NODE_ENV=development
# These URLs are injected into the client bundle. Default to localhost so the
# user's browser can reach the APIs through the reverse proxy exposed by Docker Compose.
ENV VITE_AUTH_API_URL=http://localhost:8080/auth
ENV VITE_UPLOADER_API_URL=http://localhost:8080/uploader
ENV VITE_ANALYZER_API_URL=http://localhost:8080/analyzer

COPY package*.json ./
RUN npm ci --silent

COPY . .

EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]
