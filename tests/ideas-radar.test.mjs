import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configureRadar } from '../funban-radar.mjs'

const env = { FUNBAN_RADAR_ENABLED: '1', FUNBAN_RADAR_ACTORS: 'portal:reader',
  FUNBAN_RADAR_TOKEN: 'x'.repeat(40), FUNBAN_RADAR_ORIGIN: 'http://radar.invalid:8770' }
const req = { actor: { id: 'portal:reader' }, method: 'GET', url: '/api/radar/top?period=d7' }

test('radar is opt-in and scoped to the server-verified identity', async () => {
  let calls = 0
  const reader = configureRadar(env, async () => { calls++; return Response.json({items:[]}) })
  assert.equal(configureRadar({}).available(req.actor), false)
  for (const actor of [null, {id: 'reader'}, {id:'portal:other'}]) {
    assert.equal((await reader.handle({...req, actor}))[0], 404)
  }
  for (const url of ['/api/radar/daily', '/api/radar/../tokens','//elsewhere.invalid/api/radar/top']) {
    assert.equal((await reader.handle({...req, url}))[0], 404)
  }
  assert.equal((await reader.handle({...req, method:'POST'}))[0], 405)
  assert.equal(calls, 0)
})
test('only forwards public read parameters and a dedicated server credential', async () => {
  let seen
  const reader = configureRadar(env, async (url, opts) => {
    seen = [String(url),opts]
    return Response.json({ items: [] })
  })
  assert.deepEqual(await reader.handle({...req, headers:{cookie:'mock'}}), [200,{items:[]}])
  assert.equal(seen[0], 'http://radar.invalid:8770/v1/github/top?period=d7')
  assert.deepEqual(seen[1].headers,{authorization:'Bearer '+env.FUNBAN_RADAR_TOKEN})
  assert.equal(seen[1].redirect, 'error')
  for (const bad of [async () => {throw Error('offline')}, async () => Response.json({})]) {
    assert.deepEqual(await configureRadar(env,bad).handle(req),[503,{}])
  }
})

test('Funban membership uses the portal actor and excludes the configured guest', async () => {
  const members = {...env, FUNBAN_RADAR_ACTORS:'', FUNBAN_RADAR_AUDIENCE:'funban-members', FUNBAN_RADAR_GUEST_ID:'portal:visitor'}
  let calls = 0
  const app = configureRadar(members, async () => { calls++; return Response.json({items:[]}) })
  for (const id of ['portal:visitor', 'guest', 'portal:', 'portal:visitor ', 'portal:1/2', null]) {
    assert.equal(app.available({id}), false)
    assert.equal((await app.handle({...req,actor:{id},headers:{'x-funban-actor-id':'portal:reader'}}))[0],404)
  }
  assert.equal(calls,0)
  for(const id of ['portal:reader','portal:another_user-12']) {
    assert.equal(app.available({id}),true)
    assert.equal((await app.handle({...req,actor:{id}}))[0],200)
  }
  assert.equal(calls,2)
  for(const patch of [{FUNBAN_RADAR_GUEST_ID:''},{FUNBAN_RADAR_GUEST_ID:'visitor'},
      {FUNBAN_RADAR_GUEST_ID:'portal:*'},{FUNBAN_RADAR_AUDIENCE:'invalid'},
      {FUNBAN_RADAR_ENABLED:'0'},{FUNBAN_RADAR_ACTORS:'portal:reader'},{FUNBAN_RADAR_TOKEN:''}]) {
    assert.equal(configureRadar({...members,...patch}).available(req.actor),false)
  }
})
