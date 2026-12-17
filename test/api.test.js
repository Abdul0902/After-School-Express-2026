import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { ObjectId } from 'mongodb'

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
  const missingImageBody = await missingImageResponse.json()

  assert.equal(missingImageResponse.status, 404)
  assert.deepEqual(missingImageBody, { error: 'Image not found: /does-not-exist.svg' })
})

function createLessonFixture() {
  return {
    _id: new ObjectId('64b000000000000000000001'),
    topic: 'Art',
    location: 'Hendon',
    price: 18,
    space: 5,
    icon: 'fa-solid fa-palette'
  }
}

function attachMockLessonDatabase(t, lesson) {
  const originalDatabase = app.locals.database
  const updateCalls = []
  const collection = {
    async updateOne(filter, update) {
      updateCalls.push({ filter, update: JSON.parse(JSON.stringify(update)) })

      if (filter._id.toHexString() !== lesson._id.toHexString()) {
        return { matchedCount: 0 }
      }

      Object.assign(lesson, update.$set)
      return { matchedCount: 1 }
    },
    async findOne(filter) {
      return filter._id.toHexString() === lesson._id.toHexString()
        ? { ...lesson }
        : null
    }
  }

  app.locals.database = {
    collection(name) {
      assert.equal(name, 'lesson')
      return collection
    }
  }
  t.after(() => {
    app.locals.database = originalDatabase
  })

  return { updateCalls }
}

async function sendLessonUpdate(baseUrl, id, requestBody) {
  const body = requestBody === undefined
    ? undefined
    : typeof requestBody === 'string'
      ? requestBody
      : JSON.stringify(requestBody)

  return fetch(`${baseUrl}/lessons/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body
  })
}

test('PUT /lessons/:id updates permitted fields with absolute values and returns the updated lesson', async (t) => {
  const lesson = createLessonFixture()
  const initialSpace = lesson.space
  const { updateCalls } = attachMockLessonDatabase(t, lesson)
  const baseUrl = await startTestServer(t)
  const updates = [
    { field: 'space', value: 3 },
    { field: 'topic', value: 'Advanced Art' },
    { field: 'location', value: 'Finchley' },
    { field: 'price', value: 32 },
    { field: 'icon', value: 'fa-solid fa-paintbrush' }
  ]

  for (const { field, value } of updates) {
    const response = await sendLessonUpdate(baseUrl, lesson._id.toHexString(), { [field]: value })

    assert.equal(response.status, 200, `${field} update should succeed`)
    assert.deepEqual(await response.json(), JSON.parse(JSON.stringify(lesson)))
    assert.deepEqual(updateCalls.at(-1).update, { $set: { [field]: value } })
  }

  assert.equal(initialSpace, 5)
  assert.equal(updateCalls[0].update.$set.space, 3)
  assert.equal(Object.hasOwn(updateCalls[0].update, '$inc'), false)
})

test('PUT /lessons/:id rejects invalid MongoDB ObjectIds without changing a lesson', async (t) => {
  const lesson = createLessonFixture()
  const beforeUpdate = JSON.stringify(lesson)
  const { updateCalls } = attachMockLessonDatabase(t, lesson)
  const baseUrl = await startTestServer(t)
  const response = await sendLessonUpdate(baseUrl, 'not-a-mongodb-id', { space: 3 })

  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /valid MongoDB ObjectId/)
  assert.equal(JSON.stringify(lesson), beforeUpdate)
  assert.equal(updateCalls.length, 0)
})

test('PUT /lessons/:id rejects invalid bodies, values, and fields without changing a lesson', async (t) => {
  const lesson = createLessonFixture()
  const beforeUpdate = JSON.stringify(lesson)
  const { updateCalls } = attachMockLessonDatabase(t, lesson)
  const baseUrl = await startTestServer(t)
  const invalidRequests = [
    { label: 'missing body', body: undefined },
    { label: 'array body', body: '[]' },
    { label: 'empty object', body: {} },
    { label: 'negative space', body: { space: -1 } },
    { label: 'fractional space', body: { space: 2.5 } },
    { label: 'empty topic', body: { topic: '  ' } },
    { label: 'unknown location', body: { location: 'London' } },
    { label: 'zero price', body: { price: 0 } },
    { label: 'invalid icon', body: { icon: 'solid palette' } },
    { label: 'unsupported field', body: { capacity: 4 } }
  ]

  for (const { label, body } of invalidRequests) {
    const response = await sendLessonUpdate(baseUrl, lesson._id.toHexString(), body)

    assert.equal(response.status, 400, `${label} should return HTTP 400`)
    assert.equal(typeof (await response.json()).error, 'string')
    assert.equal(JSON.stringify(lesson), beforeUpdate, `${label} must not modify the mock lesson`)
  }

  assert.equal(updateCalls.length, 0)
})

test('PUT /lessons/:id returns 404 when a valid ID does not match a lesson', async (t) => {
  const lesson = createLessonFixture()
  const beforeUpdate = JSON.stringify(lesson)
  const { updateCalls } = attachMockLessonDatabase(t, lesson)
  const baseUrl = await startTestServer(t)
  const missingId = '64b000000000000000000002'
  const response = await sendLessonUpdate(baseUrl, missingId, { space: 3 })

  assert.equal(response.status, 404)
  assert.match((await response.json()).error, /Lesson was not found/)
  assert.equal(JSON.stringify(lesson), beforeUpdate)
  assert.equal(updateCalls.length, 1)
})
