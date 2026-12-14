import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'

import { app } from '../server.js'

test('GET /lessons returns a sorted JSON array from the lesson collection', async (t) => {
  const originalDatabase = app.locals.database
  const unsortedLessons = [
    { _id: 'lesson-science', topic: 'Science', location: 'Brent Cross', price: 30, space: 5 },
    { _id: 'lesson-art', topic: 'Art', location: 'Hendon', price: 18, space: 5 }
  ]
  let collectionName
  let filter
  let sortOptions

  app.locals.database = {
    collection(name) {
      collectionName = name

      return {
        find(query) {
          filter = query

          return {
            sort(options) {
              sortOptions = options
              return this
            },
            async toArray() {
              const lessons = [...unsortedLessons]
              return sortOptions?.topic === 1
                ? lessons.sort((first, second) => first.topic.localeCompare(second.topic))
                : lessons
            }
          }
        }
      }
    }
  }

  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    app.locals.database = originalDatabase
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  })

  await once(server, 'listening')
  const address = server.address()
  const response = await fetch(`http://127.0.0.1:${address.port}/lessons`)

  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') || '', /^application\/json\b/i)

  const lessons = await response.json()
  assert.ok(Array.isArray(lessons))
  assert.deepEqual(lessons.map((lesson) => lesson.topic), ['Art', 'Science'])
  assert.equal(collectionName, 'lesson')
  assert.deepEqual(filter, {})
  assert.deepEqual(sortOptions, { topic: 1 })
})
