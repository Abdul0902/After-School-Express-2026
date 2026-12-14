# After-School Club API

Express and MongoDB API for the CST3144 after-school lessons application.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and replace the `MONGODB_URI` placeholder with your MongoDB Atlas connection string. Keep `.env` private and never commit it.
3. Run `npm run seed` to insert the ten sample lessons into the `lesson` collection. The seed script leaves an existing collection untouched.
4. Run `npm run dev` to start the API on port 3000.

## Environment configuration

- `MONGODB_URI` is required and must use the `mongodb://` or `mongodb+srv://` scheme.
- `DB_NAME` is optional and defaults to `after_school_club`. If supplied, it must be a valid MongoDB database name shorter than 64 UTF-8 bytes.
- `PORT` is optional and defaults to `3000`. It must be a whole number from `1` through `65535`; the deployment platform can provide this value.
- `FRONTEND_ORIGIN` is optional and defaults to `http://localhost:5173`. Set one HTTP(S) origin or a comma-separated list of origins, without URL paths. The API enables CORS for the configured origins.

Startup validates this configuration before connecting to MongoDB or listening for requests. `.env.example` contains a placeholder connection string only; replace it in your local `.env` file and keep credentials out of source control.

Run the configuration tests with `npm test`.

## Routes

- `GET /lessons` returns lesson records with MongoDB `_id` values.
- `POST /orders` accepts `{ "name": "Alex Smith", "phone": "07123456789", "items": [{ "lessonId": "<lesson _id>", "quantity": 1 }] }`. It validates the details, checks availability, reduces spaces, and stores the order in `order`.
- `PUT /lessons/:id` updates one or more of `topic`, `location`, `price`, `space`, and `icon`.
- `/images/<filename>` serves files from the `images` directory.

The API uses the native MongoDB Node.js driver. It requires an Atlas deployment that supports multi-document transactions for order submission.
