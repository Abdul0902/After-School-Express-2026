# After-School Club API

Express and MongoDB API for the CST3144 after-school lessons application.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `MONGODB_URI` to your MongoDB Atlas connection string.
3. Run `npm run seed` to insert the ten sample lessons into the `lesson` collection. The seed script leaves an existing collection untouched.
4. Run `npm run dev` to start the API on port 3000.

The database name defaults to `after_school_club` and can be changed with `DB_NAME`. Set `FRONTEND_ORIGIN` to the allowed frontend origin. Multiple origins can be separated with commas.

## Routes

- `GET /lessons` returns lesson records with MongoDB `_id` values.
- `POST /orders` accepts `{ "name": "Alex Smith", "phone": "07123456789", "items": [{ "lessonId": "<lesson _id>", "quantity": 1 }] }`. It validates the details, checks availability, reduces spaces, and stores the order in `order`.
- `PUT /lessons/:id` updates one or more of `topic`, `location`, `price`, `space`, and `icon`.
- `/images/<filename>` serves files from the `images` directory.

The API uses the native MongoDB Node.js driver. It requires an Atlas deployment that supports multi-document transactions for order submission.
