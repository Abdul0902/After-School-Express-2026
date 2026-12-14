import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { MongoClient, ObjectId } from 'mongodb'

import { app } from '../server.js'

const integrationUri = process.env.MONGODB_INTEGRATION_URI
const testDatabasePrefix = 'after_school_test_'

test('MongoDB transaction integration rolls back earlier lesson changes when an order fails', {
  skip: integrationUri ? false : 'Set MONGODB_INTEGRATION_URI to run this replica-set integration test.'
}, async (t) => {
  const client = new MongoClient(integrationUri)
  const databaseName = `${testDatabasePrefix}${randomUUID().replaceAll('-', '')}`
  const hadDatabase = Object.hasOwn(app.locals, 'database')
  const originalDatabase = app.locals.database
  const hadMongoClient = Object.hasOwn(app.locals, 'mongoClient')
  const originalMongoClient = app.locals.mongoClient
  const cleanupErrors = []
  let database
  let server

  t.after(async () => {
    if (server?.listening) {
      try {
        await new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve())
        })
      } catch (error) {
        cleanupErrors.push(error)
      }
    }

    if (database) {
      try {
        if (!databaseName.startsWith(testDatabasePrefix)) {
          throw new Error('Refusing to drop a database outside the integration test namespace.')
        }
        await client.db(databaseName).dropDatabase()
      } catch (error) {
        cleanupErrors.push(error)
      }
    }

    try {
      await client.close()
    } catch (error) {
      cleanupErrors.push(error)
    } finally {
      if (hadDatabase) app.locals.database = originalDatabase
      else delete app.locals.database
      if (hadMongoClient) app.locals.mongoClient = originalMongoClient
      else delete app.locals.mongoClient
    }

    if (cleanupErrors.length > 0) {
      throw new AggregateError(cleanupErrors, 'Integration test cleanup failed.')
    }
  })

  await client.connect()
  const topology = await client.db('admin').command({ hello: 1 })
  if (!topology.setName && topology.msg !== 'isdbgrid') {
    t.skip('MongoDB transactions require a replica set or sharded cluster.')
  }

  database = client.db(databaseName)
  const mathematicsId = new ObjectId()
  const artId = new ObjectId()
  await database.collection('lesson').insertMany([
    { _id: mathematicsId, topic: 'Mathematics', price: 25, space: 5 },
    { _id: artId, topic: 'Art', price: 18, space: 0 }
  ])

  app.locals.mongoClient = client
  app.locals.database = database
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const response = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Alex Smith',
      phone: '07123456789',
      items: [
        { lessonId: mathematicsId.toHexString(), quantity: 1 },
        { lessonId: artId.toHexString(), quantity: 1 }
      ]
    })
  })

  assert.equal(response.status, 409)
  assert.match((await response.json()).error, /not have enough spaces/)
  assert.equal((await database.collection('lesson').findOne({ _id: mathematicsId })).space, 5)
  assert.equal((await database.collection('lesson').findOne({ _id: artId })).space, 0)
  assert.equal(await database.collection('order').countDocuments(), 0)
})
