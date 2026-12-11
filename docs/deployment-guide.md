# DRAINCAST AI — Cloud & Local Deployment Guide

## 1. Local Development Setup

### Prerequisites
- Node.js 22+ and npm 10+
- Python 3.12+
- MongoDB Atlas URI (or leave `USE_IN_MEMORY_DB=true` for zero-setup local dev)

### Step-by-Step Local Run
1. Copy `.env.example` to `backend/.env`, `frontend/.env`, and `ai-service/.env` and customize values.
2. **Start Python AI Service (Port 8000):**
   ```bash
   cd ai-service
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   uvicorn main:app --host 0.0.0.0 --port 8000
   ```
3. **Start Node.js Backend API (Port 5000):**
   ```bash
   cd backend
   npm install
   npm run dev
   ```
4. **Start React Frontend (Port 5173):**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

## 2. Production Cloud Deployment

### A. Database — MongoDB Atlas
1. Create a MongoDB Atlas cluster (M0 free tier or dedicated M10+).
2. Create a database user with `readWrite` permissions on `draincast_ai`.
3. Allow Render outbound IP addresses (or configure VPC peering).
4. Copy the `mongodb+srv://...` connection string into the backend `MONGODB_URI` secret and set `USE_IN_MEMORY_DB=false`.

### B. Backend & AI Service — Render (`render.yaml`)
1. Connect your GitHub repository to Render and select **New → Blueprint** using the root `render.yaml`.
2. Render automatically provisions:
   - `draincast-ai-backend` (Node.js web service, health check `/api/health`)
   - `draincast-ai-intelligence` (Python FastAPI service, health check `/health`)
3. Set secret environment variables in Render Dashboard:
   - `MONGODB_URI`: Your MongoDB Atlas connection string (use dedicated least-privilege credentials; rotate any previously shared keys).
   - `CORS_ORIGIN`: Your Netlify production domain (e.g., `https://draincast-ai.netlify.app`).
   - `WEATHER_API_KEY`: Your server-side WeatherAPI.com key (kept secret on backend; rotate any previously shared keys).
   - `ENABLE_DEMO_MODE`: Set to `false` in production (or `true` only for an explicitly labelled showcase instance).
   - **Upload Storage Note:** Render container filesystems are ephemeral; mount a Render Persistent Disk to `UPLOAD_DIR` (or configure external object storage) if uploaded evidence/inspection images must survive deploys.

### C. Frontend — Netlify (`frontend/netlify.toml`)
1. Connect the repository in Netlify (automatically reads `frontend/netlify.toml`).
2. Configure Netlify environment variables:
   - `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com/api`
   - `VITE_SOCKET_URL=https://<your-render-backend>.onrender.com`
3. Deploy — SPA routing redirects and security headers (`X-Frame-Options`, `X-Content-Type-Options`) are applied automatically.

## 3. Environment Variable Reference
See root `.env.example` for every documented variable across backend, frontend, and AI service. Never commit `.env` files or real secrets to Git.
