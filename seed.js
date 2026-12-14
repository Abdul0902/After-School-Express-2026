import 'dotenv/config'
import { MongoClient } from 'mongodb'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const initialLessons = [
  { topic: 'Mathematics', location: 'Colindale', price: 25, space: 5, icon: 'fa-solid fa-calculator' },
  { topic: 'English', location: 'Hampstead', price: 20, space: 5, icon: 'fa-solid fa-book-open' },
  { topic: 'Science', location: 'Brent Cross', price: 30, space: 5, icon: 'fa-solid fa-flask' },
  { topic: 'Art', location: 'Hendon', price: 18, space: 5, icon: 'fa-solid fa-palette' },
  { topic: 'Music', location: 'Finchley', price: 22, space: 5, icon: 'fa-solid fa-music' },
  { topic: 'Computing', location: 'Colindale', price: 28, space: 5, icon: 'fa-solid fa-laptop-code' },
  { topic: 'History', location: 'Hampstead', price: 19, space: 5, icon: 'fa-solid fa-landmark' },
  { topic: 'Geography', location: 'Brent Cross', price: 24, space: 5, icon: 'fa-solid fa-earth-europe' },
  { topic: 'Drama', location: 'Hendon', price: 21, space: 5, icon: 'fa-solid fa-masks-theater' },
  { topic: 'Physical Education', location: 'Finchley', price: 26, space: 5, icon: 'fa-solid fa-futbol' }
]

export async function seedLessons(collection) {
  const existingCount = await collection.countDocuments()

  if (existingCount > 0) {
    return { skipped: true, existingCount }
  }

  const result = await collection.insertMany(initialLessons)
  return { skipped: false, insertedCount: result.insertedCount }
}

export async function runSeed({
  environment = process.env,
  createClient = (uri) => new MongoClient(uri),
  logger = console
} = {}) {
  const uri = typeof environment.MONGODB_URI === 'string'
    ? environment.MONGODB_URI.trim()
    : ''

  if (!uri) {
    throw new Error('MONGODB_URI is required. Add it to the backend .env file.')
  }

  const databaseName = environment.DB_NAME || 'after_school_club'
  const client = createClient(uri)

  try {
    await client.connect()
    const collection = client.db(databaseName).collection('lesson')
    const result = await seedLessons(collection)

    if (result.skipped) {
      logger.log(`Seed skipped: the lesson collection already contains ${result.existingCount} records.`)
    } else {
      logger.log(`Inserted ${result.insertedCount} lessons into ${databaseName}.lesson.`)
    }

    return result
  } finally {
    await client.close()
  }
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMainModule) {
  runSeed().catch((error) => {
    console.error(`Could not seed lessons: ${error.message}`)
    process.exitCode = 1
  })
}
