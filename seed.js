import 'dotenv/config'
import { MongoClient } from 'mongodb'

const lessons = [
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

const uri = process.env.MONGODB_URI
const databaseName = process.env.DB_NAME || 'after_school_club'

if (!uri) {
  throw new Error('MONGODB_URI is required. Add it to the backend .env file.')
}

const client = new MongoClient(uri)

try {
  await client.connect()
  const collection = client.db(databaseName).collection('lesson')
  const existingCount = await collection.countDocuments()

  if (existingCount > 0) {
    console.log(`Seed skipped: the lesson collection already contains ${existingCount} records.`)
  } else {
    const result = await collection.insertMany(lessons)
    console.log(`Inserted ${result.insertedCount} lessons into ${databaseName}.lesson.`)
  }
} finally {
  await client.close()
}
