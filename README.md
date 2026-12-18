# DhakaClean — Backend API (Express + TypeScript + MongoDB)

Smart Waste Collection & Recycling Platform backend for Dhaka, Bangladesh.

## Setup
1. Copy `.env.example` to `.env` and fill in:
   - `MONGODB_URI`
   - `BETTER_AUTH_URL` (e.g. `http://localhost:3000`)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE=false`, `BACKEND_URL`
   - `GEMINI_API_KEY`
2. Install dependencies: `npm install`
3. Seed Dhaka waste categories, service areas, and recycling centers: `npm run seed`
4. Start dev server: `npm run dev`
