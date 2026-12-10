# RecoverTrack CRM — Loan Recovery & Field Agent Tracking System

Complete end-to-end Loan Recovery CRM, Data Segregation, Live GPS Tracking, and Field Visit Photo Verification system.

## Project Structure

- `backend/` — Node.js + Express REST API supporting **both** Local SQLite/Disk (default on laptop) **and** ₹0 Free Cloud PostgreSQL + Supabase Storage (`DATABASE_URL` + `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`).
- `admin-web/` — React + Vite Laptop Admin Portal (Dashboard, Excel Upload & Data Segregation, Bulk & Zone Auto-Assignment, Interactive Live Map with Agent Routes & Visit Pins, Photo Verification, Agent ID Creation).
- `agent-mobile/` — React Native (Expo) Android/iOS Mobile App for Field Agents.

---

## 1. ₹0 (100% Free) 24×7 Cloud Deployment (Works Even When Laptop Is Off)

### Step A — Free Database & Photo Storage (Supabase)
1. Create a free account at **https://supabase.com** and click **New Project** (choose Mumbai `ap-south-1` region).
2. Copy **PostgreSQL Connection String** (`Project Settings -> Database -> Connection string -> URI` — use Transaction Pooler port `6543` if IPv4 is needed) -> save as `DATABASE_URL`.
3. Copy **Project URL** (`Project Settings -> API -> Project URL`) -> save as `SUPABASE_URL`.
4. Copy **service_role secret key** (`Project Settings -> API -> Project API keys -> service_role`) -> save as `SUPABASE_SERVICE_ROLE_KEY`.

### Step B — Free Web Server (Render.com)
1. Push this folder to a **GitHub** repository.
2. Create a free account at **https://render.com** -> **New +** -> **Web Service** (or **Blueprint** using `render.yaml`).
3. Connect your GitHub repo (`Docker` runtime is auto-detected from `Dockerfile`).
4. Add Environment Variables:
   - `JWT_SECRET` = any random secret string
   - `ADMIN_USERNAME` = `admin`
   - `ADMIN_PASSWORD` = your strong admin password
   - `DATABASE_URL` = your Supabase PostgreSQL URI
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key
5. Click **Deploy Web Service**. You will get a permanent URL like `https://recovertrack-crm.onrender.com`.

### Step C — Keep Free Server Awake 24×7 (Free)
1. Create a free monitor on **https://uptimerobot.com** or **https://cron-job.org**.
2. Ping `https://your-render-url.onrender.com/api/health` every **10 minutes** so Render never goes to sleep.

---

## 2. Quick Start on Your Laptop

Double-click **`start-live-crm.bat`** to start the backend + Admin Portal (`http://localhost:5000`) and a live Cloudflare HTTPS tunnel, or run manually:
```bash
cd backend
npm start
```
Open `http://localhost:5000` (`admin` / `Admin@123`).

---

## 3. Build Android APK (`agent-mobile/`)

```bash
cd agent-mobile
npx eas-cli login --device
set EAS_NO_VCS=1
npx eas-cli build -p android --profile preview
```
On the Agent Mobile App Login screen, tap **Server URL Settings** and enter your live `https://...` server URL.
