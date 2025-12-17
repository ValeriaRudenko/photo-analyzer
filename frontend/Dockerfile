FROM node:20-alpine
WORKDIR /app

ENV NODE_ENV=development
# These URLs are injected into the client bundle. Default to localhost so the
# user's browser can reach the APIs through the ports exposed by Docker Compose.
ENV VITE_AUTH_API_URL=http://localhost:5003
ENV VITE_UPLOADER_API_URL=http://localhost:5000

COPY package*.json ./
RUN npm ci --silent

COPY . .

EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]
