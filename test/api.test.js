import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'

import { app } from '../server.js'

async function startTestServer(t) {
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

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

test('request logger records the method, request path, and response status', async (t) => {
  const originalLog = console.log
  const logOutput = []
  console.log = (...values) => logOutput.push(values.join(' '))
  t.after(() => {
    console.log = originalLog
  })

  const baseUrl = await startTestServer(t)
  const response = await fetch(`${baseUrl}/missing-for-logger?check=request`)
  await response.text()

  assert.equal(response.status, 404)
  assert.match(logOutput.join('\n'), /GET \/missing-for-logger\?check=request 404 \d+ms/)
})

test('CORS grants the configured frontend origin and denies an unconfigured origin', async (t) => {
  const baseUrl = await startTestServer(t)
  const allowedResponse = await fetch(`${baseUrl}/missing-for-cors`, {
    headers: { Origin: 'http://localhost:5173' }
  })
  const deniedResponse = await fetch(`${baseUrl}/missing-for-cors`, {
    headers: { Origin: 'https://unconfigured.example' }
  })

  assert.equal(allowedResponse.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.equal(deniedResponse.headers.get('access-control-allow-origin'), null)
  await allowedResponse.text()
  await deniedResponse.text()
})

test('static image middleware serves an existing image and returns 404 for a missing image', async (t) => {
  const baseUrl = await startTestServer(t)
  const imageResponse = await fetch(`${baseUrl}/images/mathematics.svg`)

  assert.equal(imageResponse.status, 200)
  assert.match(imageResponse.headers.get('content-type') || '', /^image\/svg\+xml\b/i)
  assert.match(await imageResponse.text(), /Mathematics lesson illustration/)

  const missingImageResponse = await fetch(`${baseUrl}/images/does-not-exist.svg`)
  const missingImageBody = await missingImageResponse.text()

  assert.equal(missingImageResponse.status, 404)
  assert.match(missingImageBody, /Cannot GET \/images\/does-not-exist\.svg/)
})
