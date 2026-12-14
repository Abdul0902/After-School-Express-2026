import assert from 'node:assert/strict'
import test from 'node:test'

import { initialLessons, runSeed } from '../seed.js'

function createSeedHarness({ existingCount = 0, failureAt } = {}) {
  const state = {
    databaseName: null,
    collectionName: null,
    collectionCalls: [],
    connectCalls: 0,
    closeCalls: 0,
    countCalls: 0,
    insertCalls: 0,
    insertedDocuments: [],
    logMessages: []
  }

  const collection = {
    async countDocuments() {
      state.countCalls += 1
      if (failureAt === 'countDocuments') throw new Error('countDocuments failed')
      return existingCount
    },
    async insertMany(documents) {
      state.insertCalls += 1
      if (failureAt === 'insertMany') throw new Error('insertMany failed')
      state.insertedDocuments = documents.map((document) => ({ ...document }))
      return { insertedCount: documents.length }
    }
  }

  const client = {
    async connect() {
      state.connectCalls += 1
      if (failureAt === 'connect') throw new Error('connection failed')
    },
    db(name) {
      state.databaseName = name
      return {
        collection(name) {
          state.collectionName = name
          state.collectionCalls.push(name)
          return collection
        }
      }
    },
    async close() {
      state.closeCalls += 1
    }
  }

  return { client, state }
}

function seedWithHarness(harness, environment = {}) {
  return runSeed({
    environment: {
      MONGODB_URI: 'mongodb://seed-test.invalid',
      ...environment
    },
    createClient: () => harness.client,
    logger: { log: (message) => harness.state.logMessages.push(message) }
  })
}

test('seed data contains at least ten lessons', () => {
  assert.ok(initialLessons.length >= 10)
})

test('every seed lesson contains the required fields', () => {
  const requiredFields = ['topic', 'price', 'location', 'space', 'icon']

  for (const lesson of initialLessons) {
    for (const field of requiredFields) {
      assert.ok(Object.hasOwn(lesson, field), `lesson is missing ${field}`)
    }
    assert.equal(typeof lesson.topic, 'string')
    assert.equal(typeof lesson.price, 'number')
    assert.equal(typeof lesson.location, 'string')
    assert.equal(typeof lesson.icon, 'string')
    assert.match(lesson.icon, /^fa-[a-z0-9 -]+$/)
  }
})

test('every seed lesson starts with exactly five spaces', () => {
  assert.ok(initialLessons.every((lesson) => lesson.space === 5))
})

test('seed inserts lessons into the lesson collection and closes the client after success', async () => {
  const harness = createSeedHarness()
  const result = await seedWithHarness(harness, { DB_NAME: 'test_after_school' })

  assert.deepEqual(result, { skipped: false, insertedCount: initialLessons.length })
  assert.equal(harness.state.databaseName, 'test_after_school')
  assert.deepEqual(harness.state.collectionCalls, ['lesson'])
  assert.equal(harness.state.insertedDocuments.length, initialLessons.length)
  assert.equal(harness.state.closeCalls, 1)
})

test('seed skips an existing lesson collection without inserting duplicates', async () => {
  const harness = createSeedHarness({ existingCount: 3 })
  const result = await seedWithHarness(harness)

  assert.deepEqual(result, { skipped: true, existingCount: 3 })
  assert.deepEqual(harness.state.collectionCalls, ['lesson'])
  assert.equal(harness.state.insertCalls, 0)
  assert.deepEqual(harness.state.insertedDocuments, [])
  assert.equal(harness.state.closeCalls, 1)
})

test('seed closes the client when connecting fails', async () => {
  const harness = createSeedHarness({ failureAt: 'connect' })

  await assert.rejects(seedWithHarness(harness), /connection failed/)
  assert.equal(harness.state.closeCalls, 1)
  assert.equal(harness.state.collectionCalls.length, 0)
})

test('seed propagates database errors and closes the client after failures', async (t) => {
  for (const failureAt of ['countDocuments', 'insertMany']) {
    await t.test(`${failureAt} failure`, async () => {
      const harness = createSeedHarness({ failureAt })

      await assert.rejects(seedWithHarness(harness), new RegExp(`${failureAt} failed`))
      assert.equal(harness.state.closeCalls, 1)
      assert.deepEqual(harness.state.collectionCalls, ['lesson'])
    })
  }
})
