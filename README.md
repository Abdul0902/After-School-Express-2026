# After-School Club API

Express and MongoDB API for the CST3144 After-School Club lessons application. The API provides a lesson catalogue, order submission with availability checks, and lesson updates. Lesson and order records are stored in MongoDB.

## Technologies

- Node.js with ES modules
- Express
- MongoDB Node.js driver (native driver; no Mongoose)
- `node:test` and Node.js assertions for automated tests
- Postman collection for manual API requests

## Project structure

```text
after-school-express/
├── images/                              # Static image assets
│   ├── mathematics.svg
│   └── science.svg
├── postman/
│   └── after-school-club.postman_collection.json
├── test/                                # API, configuration, order, and seed tests
├── .env.example                         # Safe configuration template
├── package.json
├── package-lock.json
├── seed.js                              # Inserts initial lessons if collection is empty
└── server.js                            # Express app, routes, and server startup
```

## Prerequisites

- Node.js 20.19.0 or later, as required by the installed MongoDB driver.
- npm.
- A MongoDB deployment. Order submission uses a multi-document transaction, so the MongoDB deployment must support transactions (for example, an Atlas cluster or a replica set).

## Installation and local development

From this repository directory:

```bash
npm install
cp .env.example .env
```

Edit `.env` with your MongoDB connection string and any local configuration. Keep `.env` private; it is ignored by Git. Never put database credentials in source files or commit them.

Seed the initial lessons when appropriate, then start the development server:

```bash
npm run seed
npm run dev
```

The development command uses Node's watch mode. The API defaults to port `3000` and listens on `0.0.0.0`, so it is also compatible with hosted services that provide a `PORT` environment variable. For a normal production start, use `npm start`.

The seed script inserts ten initial lessons into the `lesson` collection only when that collection is empty. If it already contains records, seeding is skipped; the script does not delete or overwrite existing lessons.

## Environment configuration

Set variables in your local `.env` file or in the hosting provider's environment settings:

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string beginning with `mongodb://` or `mongodb+srv://`. Keep credentials private. |
| `DB_NAME` | No | MongoDB database name. Defaults to `after_school_club`; supplied names must meet MongoDB's naming restrictions. |
| `PORT` | No | Server port, as a whole number from `1` to `65535`. Defaults to `3000`. Hosting platforms can provide this value. |
| `FRONTEND_ORIGIN` | No | One HTTP(S) frontend origin, or several comma-separated origins. Defaults to `http://localhost:5173`. Do not include paths, query strings, or fragments. |

Configuration is validated before the server connects to MongoDB. `.env.example` contains placeholders and safe local defaults, not working credentials.

## API routes

All request and response bodies use JSON where applicable.

### `GET /lessons`

Returns the lessons sorted by topic. Each record includes its MongoDB `_id`, which is used by the update and order routes.

### `POST /orders`

Submits an order. Example body:

```json
{
  "name": "Alex Smith",
  "phone": "07123456789",
  "items": [
    { "lessonId": "<lesson MongoDB _id>", "quantity": 1 }
  ]
}
```

The API validates the customer and items, checks lesson availability, reduces each lesson's spaces, calculates the total, and saves the order in the `order` collection within a MongoDB transaction. A successful response uses HTTP `201` and includes a confirmation message and saved order. Invalid input returns HTTP `400`; insufficient availability returns HTTP `409`.

### `PUT /lessons/:id`

Updates a lesson using its MongoDB `_id`. The JSON object may contain one or more supported fields: `topic`, `location`, `price`, `space`, and `icon`. For example, `{ "space": 3 }` sets availability to the absolute value `3`; it does not decrement availability. A successful response returns the updated lesson. Invalid IDs or values return HTTP `400`, and an unknown valid ID returns HTTP `404`.

### `GET /images/:filename`

Serves static files from the repository's `images/` directory. A missing file returns HTTP `404`.

## Automated tests

Run the complete test suite with:

```bash
npm test
```

The tests use mocked MongoDB operations for API, validation, and seed behavior, so they do not require the normal coursework database. The transaction integration test is opt-in and runs only when `MONGODB_INTEGRATION_URI` is set to an isolated MongoDB replica-set test database. It does not fall back to `MONGODB_URI`.

## Postman collection

Import `postman/after-school-club.postman_collection.json` into Postman. Its `baseUrl` collection variable defaults to `http://localhost:3000`. Run **GET Lessons** first; it captures a lesson's MongoDB `_id` in the `lessonId` variable for the sample POST and PUT requests.

The valid POST example creates an order and reduces lesson availability. Use it only against a database where changing sample data is acceptable. The PUT example sets `space` to the absolute value `3`; it may be changed to another non-negative whole number.

## Deployment

The server can run on a Node.js hosting service that supports a start command and environment variables. The configured start command is `npm start`; the server uses the platform-provided `PORT` and binds to `0.0.0.0`. Configure `MONGODB_URI`, optionally `DB_NAME`, and `FRONTEND_ORIGIN` in the host's private environment settings. The database must support MongoDB transactions for order submission.

No deployed backend URL or hosting configuration file is included in this repository. Set the frontend origin to the actual deployed frontend origin when known; do not use a placeholder as a live value.
