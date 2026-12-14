import assert from 'node:assert/strict'
import test from 'node:test'

import { loadConfig } from '../server.js'

const validEnvironment = (overrides = {}) => ({
  MONGODB_URI: 'mongodb://localhost:27017/after_school_club',
  ...overrides
})

test('uses the existing defaults when optional configuration is omitted', () => {
  const config = loadConfig(validEnvironment())

  assert.equal(config.port, 3000)
  assert.equal(config.databaseName, 'after_school_club')
  assert.deepEqual(config.frontendOrigins, ['http://localhost:5173'])
})

test('accepts a configured port, database name, and comma-separated frontend origins', () => {
  const config = loadConfig(validEnvironment({
    PORT: '8080',
    DB_NAME: 'club_data',
    FRONTEND_ORIGIN: 'https://club.example, https://admin.example/'
  }))

  assert.equal(config.port, 8080)
  assert.equal(config.databaseName, 'club_data')
  assert.deepEqual(config.frontendOrigins, ['https://club.example', 'https://admin.example'])
})

test('requires a MongoDB URI with a supported scheme', () => {
  assert.throws(() => loadConfig({}), /MONGODB_URI is required/)
  assert.throws(
    () => loadConfig(validEnvironment({ MONGODB_URI: 'https://db.example' })),
    /mongodb:\/\/ or mongodb\+srv:\/\//
  )
})

test('requires PORT to be an integer from 1 through 65535', () => {
  for (const PORT of ['', 'abc', '1.5', '0', '65536']) {
    assert.throws(() => loadConfig(validEnvironment({ PORT })), /PORT must be an integer/)
  }

  assert.equal(loadConfig(validEnvironment({ PORT: '65535' })).port, 65535)
})

test('validates MongoDB database names', () => {
  for (const DB_NAME of ['', '   ', 'invalid.name', 'invalid/name', 'x'.repeat(64)]) {
    assert.throws(() => loadConfig(validEnvironment({ DB_NAME })), /DB_NAME must be a valid MongoDB database name/)
  }
})

test('rejects invalid frontend origins and accepts only HTTP(S) origins', () => {
  for (const FRONTEND_ORIGIN of ['', 'https://club.example/path', 'ftp://club.example', '*', null]) {
    assert.throws(() => loadConfig(validEnvironment({ FRONTEND_ORIGIN })), /FRONTEND_ORIGIN/)
  }
})
