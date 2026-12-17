import 'dotenv/config'
import cors from 'cors'
import express from 'express'
import { ObjectId, MongoClient } from 'mongodb'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export const app = express()
const DEFAULT_PORT = 3000
const DEFAULT_DATABASE_NAME = 'after_school_club'
const DEFAULT_FRONTEND_ORIGINS = ['http://localhost:5173']
const allowedOrigins = [...DEFAULT_FRONTEND_ORIGINS]

function parseFrontendOrigins(value) {
  if (value !== undefined && typeof value !== 'string') {
    throw new Error('FRONTEND_ORIGIN must be a string containing HTTP(S) origins.')
  }

  const configuredOrigins = value === undefined
    ? DEFAULT_FRONTEND_ORIGINS
    : value.split(',')

  if (!Array.isArray(configuredOrigins) || configuredOrigins.length === 0) {
    throw new Error('FRONTEND_ORIGIN must contain one or more HTTP(S) origins.')
  }

  const normalizedOrigins = configuredOrigins.map((entry) => {
    const origin = entry.trim()
    let parsedOrigin

    try {
      parsedOrigin = new URL(origin)
    } catch {
      throw new Error('FRONTEND_ORIGIN must contain valid HTTP(S) origins separated by commas.')
    }

    if (
      !['http:', 'https:'].includes(parsedOrigin.protocol) ||
      parsedOrigin.username ||
      parsedOrigin.password ||
      parsedOrigin.pathname !== '/' ||
      parsedOrigin.search ||
      parsedOrigin.hash
    ) {
      throw new Error('FRONTEND_ORIGIN entries must be HTTP(S) origins without paths, credentials, queries, or fragments.')
    }

    return parsedOrigin.origin
  })

  return [...new Set(normalizedOrigins)]
}

export function loadConfig(environment = process.env) {
  const mongoUri = typeof environment.MONGODB_URI === 'string'
    ? environment.MONGODB_URI.trim()
    : ''

  if (!mongoUri) {
    throw new Error('MONGODB_URI is required. Add it to the backend .env file.')
  }

  if (!/^mongodb(?:\+srv)?:\/\/\S+$/i.test(mongoUri)) {
    throw new Error('MONGODB_URI must be a MongoDB connection string beginning with mongodb:// or mongodb+srv://.')
  }

  const portValue = environment.PORT === undefined ? String(DEFAULT_PORT) : String(environment.PORT).trim()
  if (!/^\d+$/.test(portValue)) {
    throw new Error('PORT must be an integer between 1 and 65535.')
  }

  const port = Number(portValue)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.')
  }

  const databaseName = environment.DB_NAME === undefined
    ? DEFAULT_DATABASE_NAME
    : typeof environment.DB_NAME === 'string'
      ? environment.DB_NAME.trim()
      : ''

  if (
    !databaseName ||
    Buffer.byteLength(databaseName, 'utf8') >= 64 ||
    /[\/\\."$*<>:|?\0]/.test(databaseName)
  ) {
    throw new Error('DB_NAME must be a valid MongoDB database name shorter than 64 UTF-8 bytes.')
  }

  const frontendOrigins = parseFrontendOrigins(environment.FRONTEND_ORIGIN)

  return { mongoUri, port, databaseName, frontendOrigins }
}

const locations = new Set([
  'Colindale',
  'Hampstead',
  'Brent Cross',
  'Hendon',
  'Finchley'
])

app.use((request, response, next) => {
  const startedAt = Date.now()

  response.on('finish', () => {
    const elapsed = Date.now() - startedAt
    console.log(`${request.method} ${request.originalUrl} ${response.statusCode} ${elapsed}ms`)
  })

  next()
})

app.use(cors({ origin: allowedOrigins }))
app.use(express.json({ limit: '100kb' }))
app.use('/images', express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), 'images')))

// express.static calls next() when the file does not exist, so this runs only for missing images.
app.use('/images', (request, response) => {
  response.status(404).json({ error: `Image not found: ${request.path}` })
})

function getCollection(request, name) {
  return request.app.locals.database.collection(name)
}

function validName(value) {
  return typeof value === 'string' && /^[A-Za-z][A-Za-z '-]{1,59}$/.test(value.trim())
}

function validPhone(value) {
  if (typeof value !== 'string' || !/^[0-9+(). -]{7,20}$/.test(value.trim())) {
    return false
  }

  return value.replace(/\D/g, '').length >= 7
}

function validateLessonUpdate(body) {
  const permittedFields = new Set(['topic', 'location', 'price', 'space', 'icon'])
  const entries = Object.entries(body)

  if (entries.length === 0 || entries.some(([field]) => !permittedFields.has(field))) {
    return 'Provide at least one permitted lesson field.'
  }

  for (const [field, value] of entries) {
    if (field === 'topic' && (typeof value !== 'string' || !value.trim())) {
      return 'Topic must be a non-empty string.'
    }

    if (field === 'location' && (typeof value !== 'string' || !locations.has(value))) {
      return 'Location must be one of the five supported North London locations.'
    }

    if (field === 'price' && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) {
      return 'Price must be a number greater than zero.'
    }

    if (field === 'space' && (!Number.isInteger(value) || value < 0)) {
      return 'Space must be a non-negative whole number.'
    }

    if (field === 'icon' && (typeof value !== 'string' || !/^fa-[a-z0-9 -]+$/.test(value))) {
      return 'Icon must be a Font Awesome class name.'
    }
  }

  return null
}

app.get('/lessons', async (request, response, next) => {
  try {
    const lessons = await getCollection(request, 'lesson')
      .find({})
      .sort({ topic: 1 })
      .toArray()

    response.json(lessons)
  } catch (error) {
    next(error)
  }
})

app.post('/orders', async (request, response, next) => {
  const { name, phone, items } = request.body || {}

  if (!validName(name) || !validPhone(phone) || !Array.isArray(items) || items.length === 0) {
    return response.status(400).json({
      error: 'Enter a valid name and telephone number, and include at least one lesson.'
    })
  }

  const requestedItems = new Map()
  for (const item of items) {
    if (
      !item ||
      typeof item.lessonId !== 'string' ||
      !ObjectId.isValid(item.lessonId) ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1
    ) {
      return response.status(400).json({
        error: 'Each order item needs a valid lesson ID and a positive whole-number quantity.'
      })
    }

    const lessonId = new ObjectId(item.lessonId)
    const key = lessonId.toHexString()
    requestedItems.set(key, {
      lessonId,
      quantity: (requestedItems.get(key)?.quantity || 0) + item.quantity
    })
  }

  const client = request.app.locals.mongoClient
  const session = client.startSession()

  try {
    let savedOrder
    await session.withTransaction(async () => {
      const lessonsCollection = getCollection(request, 'lesson')
      const orderItems = []
      let total = 0

      for (const { lessonId, quantity } of requestedItems.values()) {
        const lesson = await lessonsCollection.findOne({ _id: lessonId }, { session })
        if (!lesson || lesson.space < quantity) {
          const unavailableError = new Error('One or more lessons do not have enough spaces.')
          unavailableError.statusCode = 409
          throw unavailableError
        }

        const update = await lessonsCollection.updateOne(
          { _id: lessonId, space: { $gte: quantity } },
          { $inc: { space: -quantity } },
          { session }
        )

        if (update.modifiedCount !== 1) {
          const unavailableError = new Error('One or more lessons do not have enough spaces.')
          unavailableError.statusCode = 409
          throw unavailableError
        }

        orderItems.push({
          lessonId,
          topic: lesson.topic,
          price: lesson.price,
          quantity
        })
        total += lesson.price * quantity
      }

      const order = {
        name: name.trim(),
        phone: phone.trim(),
        items: orderItems,
        total,
        createdAt: new Date()
      }

      const result = await getCollection(request, 'order').insertOne(order, { session })
      savedOrder = { ...order, _id: result.insertedId }
    })

    response.status(201).json({ message: 'Order received.', order: savedOrder })
  } catch (error) {
    if (error.statusCode === 409) {
      return response.status(409).json({ error: error.message })
    }

    next(error)
  } finally {
    await session.endSession()
  }
})

app.put('/lessons/:id', async (request, response, next) => {
  if (!ObjectId.isValid(request.params.id)) {
    return response.status(400).json({ error: 'Lesson ID must be a valid MongoDB ObjectId.' })
  }

  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) {
    return response.status(400).json({ error: 'Request body must be a JSON object.' })
  }

  const validationError = validateLessonUpdate(request.body)
  if (validationError) {
    return response.status(400).json({ error: validationError })
  }

  try {
    const lessons = getCollection(request, 'lesson')
    const lessonId = new ObjectId(request.params.id)
    const result = await lessons.updateOne(
      { _id: lessonId },
      { $set: request.body }
    )

    if (result.matchedCount === 0) {
      return response.status(404).json({ error: 'Lesson was not found.' })
    }

    const updatedLesson = await lessons.findOne({ _id: lessonId })
    response.json(updatedLesson)
  } catch (error) {
    next(error)
  }
})

app.use((error, request, response, next) => {
  if (response.headersSent) {
    return next(error)
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return response.status(400).json({ error: 'Request body must contain valid JSON.' })
  }

  console.error(error)
  response.status(500).json({ error: 'An unexpected server error occurred.' })
})

export async function startServer() {
  const config = loadConfig()
  allowedOrigins.splice(0, allowedOrigins.length, ...config.frontendOrigins)

  const mongoClient = new MongoClient(config.mongoUri)
  await mongoClient.connect()
  app.locals.mongoClient = mongoClient
  app.locals.database = mongoClient.db(config.databaseName)

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`After-school API listening on port ${config.port}`)
  })

  let mongoClosePromise
  const closeMongoClient = () => {
    if (!mongoClosePromise) {
      mongoClosePromise = mongoClient.close()
    }
    return mongoClosePromise
  }

  const shutdown = () => {
    server.close((error) => {
      if (error) {
        console.error('Could not close the HTTP server cleanly.')
        process.exitCode = 1
      }

      closeMongoClient().catch(() => {
        console.error('Could not close the MongoDB connection cleanly.')
        process.exitCode = 1
      })
    })
  }

  server.once('close', () => {
    process.off('SIGTERM', shutdown)
    closeMongoClient().catch(() => {
      console.error('Could not close the MongoDB connection cleanly.')
      process.exitCode = 1
    })
  })
  process.once('SIGTERM', shutdown)
  return server
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().catch((error) => {
    console.error(`Could not start the API: ${error.message}`)
    process.exitCode = 1
  })
}
