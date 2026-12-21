# DhakaClean — Smart Waste Collection & Recycling Platform (Backend API)

RESTful API for the **DhakaClean** Smart Waste Collection & Recycling Platform, built with **Node.js**, **Express**, **TypeScript**, and **MongoDB (Mongoose)**.

---

## Live Links
- **Backend API:** `<add-your-live-backend-url>`
- **Frontend:** `<add-your-live-frontend-url>`

---

## Core Capabilities
- **JWT & Role-Based Access Control:** Verifies Better Auth JWT tokens (`Authorization: Bearer <token>`) via JWKS (`jose`) and enforces `customer`, `operator`, and `admin` permissions with resource-ownership checks.
- **Collection Lifecycle Workflow:**
  `REQUESTED` → `APPROVED` → `SCHEDULED` → `COLLECTED` → `AWAITING_PAYMENT` → `PAID` → `COMPLETED` (plus `REJECTED` and `CANCELLED` pre-collection).
- **MongoDB Aggregation Analytics:** Powering Admin KPIs, monthly request/revenue trends, category breakdowns, area-wise collection stats, recycling center performance, and status distributions.
- **SSLCommerz Payment Integration:** Creates payment sessions, handles `success` / `fail` / `cancel` / `ipn` callbacks, verifies transactions server-side, and prevents duplicate payments.
- **Cloudinary Media Uploads:** Validates file type and size before uploading waste, category, profile, and collection proof images.
- **Google Gemini AI Assistant:** Dedicated `/api/ai/chat` endpoint using `@google/genai` (`gemini-3.5-flash-lite`) with waste-management system instructions.
- **In-App Notifications:** Persists user-targeted notifications in MongoDB across all workflow transitions.

---

## Tech Stack
- **Runtime & Framework:** Node.js, Express.js, TypeScript
- **Database:** MongoDB & Mongoose
- **Auth Verification:** `jose` (JWKS verification against Better Auth)
- **Validation & Security:** Zod, Helmet, CORS, Morgan
- **Integrations:** SSLCommerz, Cloudinary, Google Gemini (`@google/genai`), Multer

---

## API Route Groups
| Prefix | Description |
| :--- | :--- |
| `GET /api/health` | Health check endpoint |
| `/api/public` | Public active waste categories, Dhaka service areas, recycling centers, and impact stats |
| `/api/customer` | Customer overview, pickup requests, request details/cancel, payment history, profile |
| `/api/operator` | Operator overview, assigned requests, scheduling, collection weighing, recycling sorting |
| `/api/admin` | Admin KPIs & aggregations, CRUD for categories/areas/operators, request approval/rejection |
| `/api/payments` | SSLCommerz session init and server-side verification callbacks |
| `/api/notifications` | Fetch notifications, mark one or all as read |
| `/api/upload` | Authenticated Cloudinary image upload |
| `/api/ai` | Gemini AI recycling assistant (`POST /api/ai/chat`) |

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your credentials:
   ```env
   PORT=5000
   NODE_ENV=development
   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/dhakaclean?retryWrites=true&w=majority

   # Frontend URL (CORS & Better Auth JWKS)
   FRONTEND_URL=http://localhost:3000
   BETTER_AUTH_URL=http://localhost:3000
   JWT_ISSUER=http://localhost:3000
   JWT_AUDIENCE=http://localhost:3000

   # Cloudinary
   CLOUDINARY_CLOUD_NAME=your_cloud_name
   CLOUDINARY_API_KEY=your_api_key
   CLOUDINARY_API_SECRET=your_api_secret

   # SSLCommerz
   SSLCOMMERZ_STORE_ID=your_store_id
   SSLCOMMERZ_STORE_PASSWORD=your_store_password
   SSLCOMMERZ_IS_LIVE=false
   BACKEND_URL=http://localhost:5000

   # Google Gemini AI
   GEMINI_API_KEY=your_gemini_api_key
   ```

3. **Seed initial data (waste categories, Dhaka service areas, recycling centers):**
   ```bash
   npm run seed
   ```

4. **Start the development server:**
   ```bash
   npm run dev
   ```
   The API will run at [http://localhost:5000](http://localhost:5000) (verify with `GET /api/health`).

---

## Scripts
- `npm run dev` — Start Express server with hot reload (`tsx watch`)
- `npm run build` — Compile TypeScript to `dist/`
- `npm start` — Run compiled production build (`node dist/index.js`)
- `npm run seed` — Seed waste categories, Dhaka areas, and recycling centers
