# ShopSphere — Role-Based E-Commerce Platform

A full-stack role-based e-commerce web application built with **Node.js**, **Express**, **PostgreSQL**, **Cloudinary**, **Razorpay (Test Mode)**, and **HTML5 / CSS3 / Vanilla JavaScript (ES Modules)**.

---

## Tech Stack
- **Frontend:** HTML5, CSS3, Vanilla JavaScript (ES Modules) — deployed on **Vercel**
- **Backend:** Node.js, Express.js — deployed on **Render**
- **Database:** PostgreSQL (`pg`)
- **Integrations:** Cloudinary (Product Image Upload), Razorpay (Test Mode Checkout + HMAC Signature Verification), JWT + `bcrypt`

---

## Live URLs
- **Backend (Render):** `https://shopsphere-backend-17lm.onrender.com`
- **Frontend (Vercel):** `https://frontend-shampath48.vercel.app/`
- **Frontend (Github):** `https://github.com/shampath48/frontend`

---

## Roles & Permissions

| Role | Capabilities (Enforced on Backend & UI) |
| :--- | :--- |
| **Admin** | Full platform control: manage all products, view & update all orders + order statuses, view platform-wide sales stats, and manage user roles. |
| **Sales Person** | Seller hub: create, edit, and delete **only their own** products; view seller stats and orders containing their products. |
| **User** | Storefront shopper: browse, search, and filter products; manage wishlist & cart; pay via Razorpay Test Mode; view own order history. |

---

## Test Login Credentials

Run `npm run seed` in `backend/` to create the schema and seed these test accounts:

| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@example.com` | `Password123!` |
| **Sales Person** | `sales@example.com` | `Password123!` |
| **User** | `user@example.com` | `Password123!` |

*(You can also click the quick-fill buttons on `login.html`.)*

---

## Environment Variables (`.env.example`)

Copy `.env.example` to `backend/.env` and fill in your credentials (never commit `backend/.env`):

| Variable | Description |
| :--- | :--- |
| `PORT` | Backend server port (default `5000`; Render sets this automatically) |
| `NODE_ENV` | `development` locally (SSL off) or `production` on Render (SSL enabled) |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret key for signing/verifying JWTs |
| `FRONTEND_URL` | Deployed frontend origin allowed by CORS (e.g. `https://your-app.vercel.app`) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `RAZORPAY_KEY_ID` | Razorpay Test Mode Key ID (`rzp_test_...`) |
| `RAZORPAY_KEY_SECRET` | Razorpay Test Mode Key Secret |

---

## Setup & Installation (Local Development)

1. Create a PostgreSQL database (e.g., `ecommerce_db`).
2. Copy `.env.example` to `backend/.env` and fill in your local PostgreSQL (`NODE_ENV=development`), JWT, Cloudinary, and Razorpay test credentials.
3. Install dependencies, seed the database, and start the backend:
   ```bash
   cd backend
   npm install
   npm run seed
   npm run dev
   ```
4. Serve the `frontend/` directory locally (e.g. with VS Code Live Server on `http://127.0.0.1:5500` or `npx serve frontend -l 3000`).
   - `frontend/js/config.js` automatically points to `http://localhost:5000/api` on `localhost`/`127.0.0.1` and to the Render URL in production.

---

## Screenshots
*(Add 2–3 screenshots of your live application before submitting:)*
- Storefront & Filters (`index.html`)
  <img width="1900" height="960" alt="image" src="https://github.com/user-attachments/assets/00061f34-b606-4a4c-ba3f-3c8b9460708a" />
- Role Dashboard — Admin / Sales Person (`dashboard.html`)
  <img width="1875" height="892" alt="image" src="https://github.com/user-attachments/assets/a3495d5d-5b2b-4aed-b6a3-483e5ed823a8" />

- Cart & Razorpay Test Checkout (`cart.html`) / Order History (`orders.html`)
  <img width="1892" height="887" alt="image" src="https://github.com/user-attachments/assets/6d5e53b6-67b9-484f-90e1-c4c32078a222" />


---

## Feature Completion Summary

| Feature | What Was Implemented | How It Works | Assumptions / Limitations |
| :--- | :--- | :--- | :--- |
| **Authentication** | Register, login, `/me` profile sync | Passwords hashed with `bcrypt` (10 rounds); JWTs (`7d` expiry) signed with `JWT_SECRET`. `authenticate` middleware verifies the JWT and queries PostgreSQL for the user's live role. | Public registration always assigns `'user'` role; Admins promote/demote roles via the Admin Dashboard. |
| **Role-Based Access Control** | Route-level enforcement for `admin`, `sales_person`, and `user` | `authorizeRoles(...)` middleware returns `403 Forbidden` for unauthorized roles; product update/delete routes check `seller_id === req.user.id` unless `admin`. Frontend nav & dashboard adapt by role. | UI links hide restricted sections, while all enforcement happens on the Express API. |
| **Product CRUD & Cloudinary Upload** | Public browse/search/filter + protected create/edit/delete | `GET /api/products` filters by `keyword`, `category`, `minPrice`, `maxPrice`. `POST`/`PUT` accept `multipart/form-data` via `multer` (memory storage, 5 MB image limit), stream buffers to Cloudinary, and store only `secure_url` in PostgreSQL. | Only image MIME types up to 5 MB are accepted. |
| **Wishlist & Cart** | Add/remove wishlist items; add/update/remove cart items with live badge count | Backed by `wishlist_items` and `cart_items` tables with `UNIQUE (user_id, product_id)` constraints (`ON CONFLICT`) and server-side stock checks. | Requires authentication; unauthenticated clicks redirect to `login.html`. |
| **Razorpay Checkout (Test Mode)** | Order creation, HMAC signature verification, atomic order creation & stock deduction | `POST /api/orders/create-razorpay-order` calculates totals server-side. After Razorpay checkout, `POST /api/orders/verify-payment` verifies the SHA-256 HMAC signature, locks rows (`FOR UPDATE`), deducts stock, saves `orders` + `order_items`, and clears `cart_items` inside a DB transaction. | Configured for Razorpay Test Mode (`INR`). |
| **Order History & Role Dashboards** | Separate views for User, Sales Person, and Admin | Users view `/orders/my`; Sales Persons see seller stats, own products, and `/orders/sales`; Admins see platform stats (`total_revenue`, `total_orders`, `total_products`, `total_users`), all orders + status updates, all products, and user role management. | Admins cannot demote their own account. |
| **Deployment** | Backend on Render + PostgreSQL, Frontend on Vercel | Render runs `npm install` / `npm start` with Internal `DATABASE_URL` and SSL in production; Vercel serves static `frontend/` pointing to Render via `config.js`. | Render Free tier sleeps after ~15 minutes of inactivity (first request takes ~30–50s). |

---

## Mandatory Implementation Report

### 1. Completed Features
All core requirements are implemented end-to-end:
- PostgreSQL schema (`users`, `products`, `cart_items`, `wishlist_items`, `orders`, `order_items`) and idempotent seeding (`backend/sql/seed.js`).
- JWT + `bcrypt` authentication and server-enforced RBAC for `admin`, `sales_person`, and `user`.
- Product listing, keyword/category/price filtering, and role-protected Product CRUD with Cloudinary image streaming.
- Persistent Wishlist and Cart with live quantity/stock validation and navbar badge count.
- Razorpay Test Mode checkout with server-side HMAC signature verification and transactional order creation + stock deduction.
- Dedicated User Order History, Sales Person Dashboard (own products + seller stats + orders containing their products), and Admin Dashboard (platform stats, all products, all orders & status updates, user role management).

### 2. How Each Feature Was Implemented
- **Database & Security:** Parameterized SQL via `pg` `Pool` (`backend/config/db.js`) prevents SQL injection. `backend/middleware/auth.js` verifies the Bearer JWT and fetches the latest user record from PostgreSQL so role updates take effect immediately.
- **Role Scoping:** `backend/routes/products.js` checks `product.seller_id !== req.user.id` for `sales_person`; `backend/routes/orders.js` scopes `/my` by `user_id`, `/sales` by `oi.seller_id`, and `/admin/all` + `/:id/status` + `backend/routes/users.js` to `admin` only.
- **Media & Payments:** `multer.memoryStorage()` streams images directly to Cloudinary without touching disk. Razorpay totals are computed exclusively from database prices on the backend, and orders are only committed after `crypto.createHmac('sha256', ...)` matches `razorpay_signature`.

### 3. Challenges Faced & How They Were Solved
- **Render PostgreSQL SSL & URL configuration:** Local Postgres typically runs without SSL whereas Render requires SSL in production. Solved in `backend/config/db.js` by enabling `ssl: { rejectUnauthorized: false }` only when `NODE_ENV === 'production'`.
- **Database seeding without SSH on Render Free tier:** Render's Free plan disables SSH/one-off jobs. Solved by making `backend/sql/seed.js` idempotent (`CREATE TABLE IF NOT EXISTS`, `ON CONFLICT DO NOTHING`) so it could be run once during startup or via External Database URL.
- **Frontend API connection & CORS:** Fixed a syntax error in `frontend/js/config.js` (`''...''` double quotes) and configured `FRONTEND_URL` in `backend/server.js` CORS whitelist so Vercel requests succeed.
- **Role-change staleness & inventory consistency:** Updated `authenticate` middleware to read the user's live role from PostgreSQL instead of relying solely on cached JWT claims, and updated `verify-payment` to atomically verify and decrement `products.stock` inside a `BEGIN`/`COMMIT` transaction.

### 4. Pending Features / Known Limitations
- **Git repository structure:** Currently `backend/` and `frontend/` are tracked in separate Git repositories (`shampath48/backend` and `shampath48/frontend`); if a single combined repository with a PR is required for submission, merge both folders under one root repo and open/merge a feature-branch Pull Request.
- **Render Free tier cold starts & DB expiry:** Render Free web services spin down after inactivity, and Free Postgres instances expire after 30 days.
- **No order cancellation stock restock:** Changing an order status to `cancelled` in the Admin Dashboard updates `orders.status` but does not automatically restore `products.stock`.

### 5. Test Credentials
- **Admin:** `admin@example.com` / `Password123!`
- **Sales Person:** `sales@example.com` / `Password123!`
- **User:** `user@example.com` / `Password123!`
