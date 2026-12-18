# Photo Analyzer

A microservices-based web application for uploading photo series, detecting near-duplicates, evaluating image quality, and selecting the best shots.

## Architecture

```mermaid
flowchart LR
    User --> Nginx["Nginx (:8080)"]
    Nginx --> Frontend["React + TypeScript (:5173)"]
    Nginx --> Auth["Auth Service - Flask (:5003)"]
    Nginx --> Uploader["Uploader Service - Flask (:5000)"]
    Nginx --> Analyzer["Analyzer Service - Flask (:5001)"]
    Auth --> Mongo["MongoDB (:27017)"]
    Uploader --> Mongo
```

## Photo Analysis Pipeline (`analyzer/`)
- **Near-Duplicate Grouping (`dhash_analysis.py`):** Perceptual difference hashing (dHash) on grayscale-normalized images with multi-threaded processing (`ThreadPoolExecutor`) to group similar shots.
- **Eye-State Detection (`eye_analysis.py`):** Detects closed eyes using **MediaPipe Face Mesh** facial landmarks and **Eye Aspect Ratio (EAR)**.
- **Image Quality Metrics (`quality_analysis.py`):** Evaluates sharpness/blur via Variance of Laplacian and exposure balance.

## Tech Stack
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Playwright (E2E tests in `frontend/tests/e2e/`)
- **Backend:** Python, Flask, JWT Authentication, OpenCV, MediaPipe, Pillow, NumPy
- **Infrastructure:** Docker Compose, Nginx, MongoDB

---

This project bundles two Flask services (`auth` and `uploader`) with a React + TypeScript frontend. The quickest way to spin everything up locally is:

## 1. Start the backends with Docker Compose

```bash
docker compose up --build
```

This command launches six containers:

- **mongo** on port `27017`
- **auth** API on port `5003`
- **uploader** API on port `5000`
- **analyzer** API on port `5001`
- **frontend** on port `5173`
- **nginx** reverse proxy on port `8080`

Open `http://localhost:8080` in your browser to use the app via the Nginx reverse proxy. The proxy serves the frontend and forwards API calls to `auth`, `uploader`, and `analyzer`. You can still reach the Vite dev server directly at `http://localhost:5173` if needed. Leave this process running in a terminal window.

> 💡 If you need to shut them down, press `Ctrl+C` in the terminal that is running Compose, then run `docker compose down` to remove the containers.

## 2. Install frontend dependencies

Open a second terminal and install packages for the Vite-based frontend (only needed if you prefer running the frontend locally instead of via Docker):

```bash
cd frontend
npm install
```

## 3. Configure frontend environment (optional)

By default the frontend points to the reverse proxy (`http://localhost:8080/auth` and `/uploader`). If you run the backends without Nginx, create a `.env` file in `frontend/` and override the URLs to the direct ports:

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
