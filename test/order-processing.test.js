import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { ObjectId } from 'mongodb'

import { app } from '../server.js'

const mathematicsId = '64b000000000000000000011'
const englishId = '64b000000000000000000012'

async function startTestServer(t) {
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

function createLesson(id, topic, price, space) {
  return { _id: new ObjectId(id), topic, price, space }
}

function attachMockOrderDatabase(t, initialLessons) {
  const hadDatabase = Object.hasOwn(app.locals, 'database')
  const originalDatabase = app.locals.database
  const hadMongoClient = Object.hasOwn(app.locals, 'mongoClient')
  const originalMongoClient = app.locals.mongoClient
  const lessons = new Map(initialLessons.map((lesson) => [lesson._id.toHexString(), lesson]))
  const state = {
    lessons,
    savedOrders: [],
    lessonUpdates: [],
    sessionStarts: 0,
    sessionEnds: 0
  }

  const lessonCollection = {
    async findOne(filter) {
      const lesson = lessons.get(filter._id.toHexString())
      return lesson ? { ...lesson } : null
    },
    async updateOne(filter, update) {
      const id = filter._id.toHexString()
      const lesson = lessons.get(id)
      const minimumSpace = filter.space?.$gte
      const decrement = update.$inc?.space
      const matched = Boolean(lesson) &&
        typeof minimumSpace === 'number' &&
        lesson.space >= minimumSpace &&
        decrement === -minimumSpace

      state.lessonUpdates.push({ id, minimumSpace, decrement, matched })
      if (!matched) return { modifiedCount: 0 }

      lesson.space += decrement
      return { modifiedCount: 1 }
    }
  }

  const orderCollection = {
    async insertOne(order) {
      state.savedOrders.push(order)
      return { insertedId: new ObjectId('64b000000000000000000099') }
    }
  }

  app.locals.database = {
    collection(name) {
      if (name === 'lesson') return lessonCollection
      if (name === 'order') return orderCollection
      throw new Error(`Unexpected collection: ${name}`)
    }
  }
  app.locals.mongoClient = {
    startSession() {
      state.sessionStarts += 1
      return {
        async withTransaction(callback) {
          await callback()
        },
        async endSession() {
          state.sessionEnds += 1
        }
      }
    }
  }

  t.after(() => {
    if (hadDatabase) app.locals.database = originalDatabase
    else delete app.locals.database
    if (hadMongoClient) app.locals.mongoClient = originalMongoClient
    else delete app.locals.mongoClient
  })

  return state
}

async function submitOrder(baseUrl, body) {
  return fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}

test('POST /orders saves customer and lesson details and reduces each lesson by its quantity', async (t) => {
  const state = attachMockOrderDatabase(t, [
    createLesson(mathematicsId, 'Mathematics', 25, 5),
    createLesson(englishId, 'English', 20, 4)
  ])
  const baseUrl = await startTestServer(t)
  const response = await submitOrder(baseUrl, {
    name: 'Alex Smith',
    phone: '07123456789',
    items: [
      { lessonId: mathematicsId, quantity: 2 },
      { lessonId: englishId, quantity: 1 }
    ]
  })

  assert.equal(response.status, 201)
  const responseBody = await response.json()
  assert.equal(responseBody.message, 'Order received.')
  assert.equal(responseBody.order.name, 'Alex Smith')
  assert.equal(responseBody.order.phone, '07123456789')
  assert.equal(responseBody.order.total, 70)
  assert.deepEqual(responseBody.order.items, [
    { lessonId: mathematicsId, topic: 'Mathematics', price: 25, quantity: 2 },
    { lessonId: englishId, topic: 'English', price: 20, quantity: 1 }
  ])
  assert.ok(responseBody.order._id)
  assert.ok(Number.isFinite(Date.parse(responseBody.order.createdAt)))

  assert.equal(state.savedOrders.length, 1)
  assert.equal(state.savedOrders[0].createdAt instanceof Date, true)
  assert.equal(state.savedOrders[0].name, 'Alex Smith')
  assert.equal(state.savedOrders[0].phone, '07123456789')
  assert.equal(state.savedOrders[0].total, 70)
  assert.deepEqual(state.savedOrders[0].items.map(({ lessonId: savedLessonId, topic, price, quantity }) => ({
    lessonId: savedLessonId.toHexString(),
    topic,
    price,
    quantity
  })), [
    { lessonId: mathematicsId, topic: 'Mathematics', price: 25, quantity: 2 },
    { lessonId: englishId, topic: 'English', price: 20, quantity: 1 }
  ])
  assert.equal(state.lessons.get(mathematicsId).space, 3)
  assert.equal(state.lessons.get(englishId).space, 3)
  assert.deepEqual(state.lessonUpdates.map(({ minimumSpace, decrement, matched }) => ({
    minimumSpace,
    decrement,
    matched
  })), [
    { minimumSpace: 2, decrement: -2, matched: true },
    { minimumSpace: 1, decrement: -1, matched: true }
  ])
  assert.equal(state.sessionStarts, 1)
  assert.equal(state.sessionEnds, 1)
})

test('POST /orders returns 409 and preserves availability when spaces are insufficient', async (t) => {
  const state = attachMockOrderDatabase(t, [
    createLesson(mathematicsId, 'Mathematics', 25, 1)
  ])
  const baseUrl = await startTestServer(t)
  const response = await submitOrder(baseUrl, {
    name: 'Alex Smith',
    phone: '07123456789',
    items: [{ lessonId: mathematicsId, quantity: 2 }]
  })

  assert.equal(response.status, 409)
  assert.match((await response.json()).error, /not have enough spaces/)
  assert.equal(state.savedOrders.length, 0)
  assert.equal(state.lessons.get(mathematicsId).space, 1)
  assert.equal(state.lessonUpdates.length, 0)
  assert.equal(state.sessionStarts, 1)
  assert.equal(state.sessionEnds, 1)
})
