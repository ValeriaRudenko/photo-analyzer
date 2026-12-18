# CLAUDE.md

Guidance for AI coding agents (Claude Code, Cursor) working in this repository.

## Architecture
- `frontend/`: React + TypeScript + Vite + Tailwind CSS (`npm run build`, `npm run lint`, Playwright E2E in `frontend/tests/e2e/`).
- `auth/`: Flask JWT authentication service (port `5003`).
- `uploader/`: Flask file upload & gallery API (port `5000`).
- `analyzer/`: Flask computer vision service (port `5001`) — `dhash_analysis.py`, `eye_analysis.py` (MediaPipe Face Mesh EAR), `quality_analysis.py` (Laplacian sharpness & exposure).
- `nginx/`: Reverse proxy routing `/auth`, `/uploader`, `/analyzer`, and frontend on port `8080`.
- `docker-compose.yml`: Full 6-container local stack with MongoDB (`27017`).

## Guardrails & Verification
- Keep `JWT_SECRET_KEY` consistent across `auth`, `uploader`, and `analyzer` via environment variables; never commit real `.env` files or secrets.
- Always run TypeScript check and build in `frontend/` (`npm run build`) and Playwright E2E tests (`npx playwright test`) after frontend or API contract changes.
- Preserve strict TypeScript types in `frontend/src/types/index.ts` and validate request payloads in Flask routes before DB/file operations.
