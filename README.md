# Photo Analyzer Frontend + Backend Setup

This project bundles two Flask services (`auth` and `uploader`) with a React + TypeScript frontend. The quickest way to spin everything up locally is:

## 1. Start the backends with Docker Compose

```bash
docker compose up --build
```

This command launches five containers:

- **mongo** on port `27017`
- **auth** API on port `5003`
- **uploader** API on port `5000`
- **analyzer** API on port `5001`
- **frontend** on port `5173`

Open `http://localhost:5173` in your browser to use the app. The frontend container talks to the backend services over the Compose network (`auth:5003`, `uploader:5000`) while the app running in your browser calls the APIs via the exposed host ports (`http://localhost:5003`, `http://localhost:5000`). Leave this process running in a terminal window.

> 💡 If you need to shut them down, press `Ctrl+C` in the terminal that is running Compose, then run `docker compose down` to remove the containers.

## 2. Install frontend dependencies

Open a second terminal and install packages for the Vite-based frontend (only needed if you prefer running the frontend locally instead of via Docker):

```bash
cd frontend
npm install
```

## 3. Configure frontend environment (optional)

By default the frontend points to `http://localhost:5003` for the auth API and `http://localhost:5000` for the uploader API. If you run the backends on different ports, create a `.env` file in `frontend/` and override the URLs:

```bash
VITE_AUTH_API_URL=http://localhost:5003
VITE_UPLOADER_API_URL=http://localhost:5000
```

## 4. Run the frontend dev server

Still inside the `frontend/` directory:

```bash
npm run dev
```

Vite will print a local URL (typically `http://localhost:5173`). Open it in your browser—the app will communicate with the Dockerized backends automatically as long as both terminals are running.

## 5. Production build preview (optional)

```bash
npm run build
npm run preview
```

This builds the static assets and serves them via Vite's preview server. Ensure Docker Compose is still running so API requests succeed.

## Troubleshooting

- **CORS / networking issues** – make sure you're using `localhost` (not `127.0.0.1` on macOS with Docker Desktop) and that the ports in `.env` match the ones exposed by Docker Compose.
- **Token errors** – delete the `photo-analyzer-token` key from `localStorage` and log in again.
- **File uploads fail** – confirm the `uploader` container has permission to write to `backend/uploader/public` on your machine.

Happy hacking! ✨
