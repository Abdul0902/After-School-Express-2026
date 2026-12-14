import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { ObjectId } from 'mongodb'

import { app } from '../server.js'

const lessonId = '64b000000000000000000001'

async function startTestServer(t) {
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

function attachMockOrderDatabase(t) {
  const hadDatabase = Object.hasOwn(app.locals, 'database')
  const originalDatabase = app.locals.database
  const hadMongoClient = Object.hasOwn(app.locals, 'mongoClient')
  const originalMongoClient = app.locals.mongoClient
  const state = {
    collectionCalls: [],
    sessionStarts: 0,
    savedOrders: [],
    lessonUpdates: [],
    spaces: new Map([[lessonId, 5]])
  }

  const lessonCollection = {
    async findOne(filter) {
      const id = filter._id.toHexString()
      const space = state.spaces.get(id)
      return space === undefined
        ? null
        : { _id: filter._id, topic: 'Art', price: 18, space }
    },
    async updateOne(filter, update) {
      const id = filter._id.toHexString()
      const currentSpace = state.spaces.get(id)
      state.lessonUpdates.push({ id, update })

      if (currentSpace === undefined || currentSpace < filter.space.$gte) {
        return { modifiedCount: 0 }
      }

      state.spaces.set(id, currentSpace + update.$inc.space)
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
      state.collectionCalls.push(name)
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
        async endSession() {}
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

function validOrder(overrides = {}) {
  return {
    name: 'Alex Smith',
    phone: '07123456789',
    items: [{ lessonId, quantity: 1 }],
    ...overrides
  }
}

async function postOrder(baseUrl, body) {
  return fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
}

async function assertRejectedWithoutWrites(response, state, label) {
  assert.equal(response.status, 400, `${label} should return HTTP 400`)
  assert.equal(typeof (await response.json()).error, 'string')
  assert.equal(state.sessionStarts, 0, `${label} should fail before starting a database session`)
  assert.deepEqual(state.collectionCalls, [], `${label} should not access a collection`)
  assert.deepEqual(state.savedOrders, [], `${label} must not save an order`)
  assert.deepEqual(state.lessonUpdates, [], `${label} must not change lesson availability`)
  assert.equal(state.spaces.get(lessonId), 5, `${label} must leave lesson spaces unchanged`)
}

test('POST /orders rejects missing or invalid customer details and empty lesson lists', async (t) => {
  const state = attachMockOrderDatabase(t)
  const baseUrl = await startTestServer(t)
  const invalidOrders = [
    { label: 'missing name', body: validOrder({ name: undefined }) },
    { label: 'invalid name', body: validOrder({ name: 'Alex123' }) },
    { label: 'missing phone', body: validOrder({ phone: undefined }) },
    { label: 'invalid phone', body: validOrder({ phone: 'not-a-phone' }) },
    { label: 'empty lesson list', body: validOrder({ items: [] }) }
  ]

  for (const { label, body } of invalidOrders) {
    await assertRejectedWithoutWrites(await postOrder(baseUrl, body), state, label)
  }
})

test('POST /orders rejects invalid lesson IDs and quantities without writes', async (t) => {
  const state = attachMockOrderDatabase(t)
  const baseUrl = await startTestServer(t)
  const invalidItems = [
    { label: 'invalid lesson ID', item: { lessonId: 'not-a-valid-id', quantity: 1 } },
    { label: 'zero quantity', item: { lessonId, quantity: 0 } },
    { label: 'negative quantity', item: { lessonId, quantity: -1 } },
    { label: 'fractional quantity', item: { lessonId, quantity: 1.5 } },
    { label: 'string quantity', item: { lessonId, quantity: '1' } }
  ]

  for (const { label, item } of invalidItems) {
    await assertRejectedWithoutWrites(
      await postOrder(baseUrl, validOrder({ items: [item] })),
      state,
      label
    )
  }
})

test('POST /orders rejects invalid request body shapes without writes', async (t) => {
  const state = attachMockOrderDatabase(t)
  const baseUrl = await startTestServer(t)

  await assertRejectedWithoutWrites(await postOrder(baseUrl, undefined), state, 'missing request body')
  await assertRejectedWithoutWrites(await postOrder(baseUrl, []), state, 'array request body')
  await assertRejectedWithoutWrites(await postOrder(baseUrl, {}), state, 'empty request object')
})
