import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createProjectLoader, PROJECT_ROOT } from './helpers/ts-loader.mjs'
import { createFakeSupabase } from './helpers/fake-supabase.mjs'

const require = createRequire(path.join(PROJECT_ROOT, 'package.json'))
const { NextRequest } = require('next/server')

const USER_ID = '550e8400-e29b-41d4-a716-446655440000'
const USER_RAW_32 = '550e8400e29b41d4a716446655440000'
const MISSING_PROFILE_USER_ID = '660e8400-e29b-41d4-a716-446655440001'
const SEPAY_SECRET = 'test-sepay-secret-key'

function setupSepayEnv(seedOverrides = {}) {
  process.env.SEPAY_API_KEY = SEPAY_SECRET
  delete process.env.SEPAY_ACCOUNT_NUMBER

  const fake = createFakeSupabase({
    authUsers: [
      { id: USER_ID, email: 'vip@handy.id.vn' },
      { id: MISSING_PROFILE_USER_ID, email: 'noprofile@handy.id.vn' },
    ],
    profiles: [
      {
        id: USER_ID,
        email: 'vip@handy.id.vn',
        role: 'USER',
        is_premium: false,
        vip_until: null,
        plan_type: null,
      },
    ],
    ...seedOverrides,
  })

  const loader = createProjectLoader({
    '@/lib/supabaseAdmin': { supabaseAdmin: fake.supabaseAdmin },
  })
  const { GET, POST } = loader.load('@/app/api/sepay/route')
  return { fake, GET, POST }
}

function makeSepayReq(payload, apiKey = SEPAY_SECRET, ip = '10.0.0.1') {
  return new NextRequest('http://localhost/api/sepay', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Apikey ${apiKey}`,
      'x-forwarded-for': ip,
    },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
}

test('Stage 2.1: GET healthcheck, Auth 401/429 rate-limit, JSON 400, transferType out & account mismatch', async () => {
  const { fake, GET, POST } = setupSepayEnv()

  const health = await GET()
  assert.equal(health.status, 200)
  assert.equal((await health.json()).status, 'ok')

  const badJson = await POST(makeSepayReq('{broken'))
  assert.equal(badJson.status, 400)

  const outTx = await POST(
    makeSepayReq({
      transferType: 'out',
      transferAmount: 259000,
      content: `HD1Y ${USER_ID}`,
      referenceCode: 'FT_OUT_1',
    })
  )
  assert.equal(outTx.status, 200)
  assert.equal((await outTx.json()).ignored, true)
  assert.equal(fake.state.profiles[0].is_premium, false)

  process.env.SEPAY_ACCOUNT_NUMBER = '999988887777'
  const wrongAcc = await POST(
    makeSepayReq({
      transferType: 'in',
      accountNumber: '111122223333',
      transferAmount: 259000,
      content: `HD1Y ${USER_ID}`,
      referenceCode: 'FT_ACC_1',
    })
  )
  assert.equal(wrongAcc.status, 400)
  delete process.env.SEPAY_ACCOUNT_NUMBER

  for (let i = 0; i < 10; i++) {
    const res = await POST(makeSepayReq({ transferAmount: 69000 }, 'wrong-key', '192.168.1.99'))
    assert.equal(res.status, 401)
  }
  const limited = await POST(makeSepayReq({ transferAmount: 69000 }, 'wrong-key', '192.168.1.99'))
  assert.equal(limited.status, 429)
  assert.ok(limited.headers.get('Retry-After'))
})

test('Stage 2.2: UUID extraction handles HD<uuid> without space, HD3M<uuid>+suffix & dashed/spaced UUIDs', async () => {
  const contents = [
    `MBVCB.HD${USER_RAW_32}.FT123456`,
    `HD${USER_RAW_32}`,
    `HD ${USER_RAW_32.slice(0, 8)} ${USER_RAW_32.slice(8, 12)} ${USER_RAW_32.slice(12, 16)} ${USER_RAW_32.slice(16, 20)} ${USER_RAW_32.slice(20)} FT99`,
    `SEVQR.HD3M${USER_RAW_32}.FT98765`,
    `HANDYVIP 3M ${USER_ID} FT001`,
  ]

  for (let idx = 0; idx < contents.length; idx++) {
    const { fake, POST } = setupSepayEnv()
    const res = await POST(
      makeSepayReq({
        transferType: 'in',
        transferAmount: 69000,
        content: contents[idx],
        referenceCode: `FT_UUID_${idx}`,
      })
    )
    assert.equal(res.status, 200, `Failed for content: ${contents[idx]}`)
    const json = await res.json()
    assert.equal(json.user_id, USER_ID)
    assert.equal(json.plan_type, '3m')
    assert.equal(fake.state.profiles[0].is_premium, true)
  }
})

test('Stage 2.3: Pricing lock (no 6000 threshold, no lifetime fallback) & underpaid FAILED audit', async () => {
  const { fake, POST } = setupSepayEnv()

  const tx6k = await POST(
    makeSepayReq({
      transferType: 'in',
      transferAmount: 6000,
      content: `HDLIFETIME ${USER_ID}`,
      referenceCode: 'FT_6K',
    })
  )
  assert.equal(tx6k.status, 400)
  assert.equal(fake.state.profiles[0].is_premium, false)
  assert.equal(fake.state.transactions[0].status, 'FAILED')
  assert.equal(fake.state.transactions[0].payment_method, 'VIETQR_UNDERPAID:FT_6K')

  const underpaidLifetime = await POST(
    makeSepayReq({
      transferType: 'in',
      transferAmount: 69000,
      content: `HDLIFETIME ${USER_ID}`,
      referenceCode: 'FT_UNDER_LT',
    })
  )
  assert.equal(underpaidLifetime.status, 400)
  assert.equal(fake.state.profiles[0].is_premium, false)

  const inferred6m = await POST(
    makeSepayReq({
      transferType: 'in',
      transferAmount: 119000,
      content: `HD${USER_RAW_32}`,
      referenceCode: 'FT_INF_6M',
    })
  )
  assert.equal(inferred6m.status, 200)
  const inferredJson = await inferred6m.json()
  assert.equal(inferredJson.plan_type, '6m')
  assert.equal(fake.state.profiles[0].plan_type, '6m')
})

test('Stage 2.4: Renewal stacks on existing vip_until & lifetime plan is protected against downgrade', async () => {
  const existingFuture = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const { fake, POST } = setupSepayEnv({
    profiles: [
      {
        id: USER_ID,
        email: 'vip@handy.id.vn',
        role: 'USER',
        is_premium: true,
        plan_type: '3m',
        vip_until: existingFuture.toISOString(),
      },
    ],
  })

  const renewRes = await POST(
    makeSepayReq({
      transferType: 'in',
      transferAmount: 119000,
      content: `HD6M ${USER_ID}`,
      referenceCode: 'FT_RENEW_1',
    })
  )
  assert.equal(renewRes.status, 200)
  const expectedStacked = new Date(existingFuture.getTime())
  expectedStacked.setMonth(expectedStacked.getMonth() + 6)
  assert.equal(fake.state.profiles[0].vip_until, expectedStacked.toISOString())
  assert.equal(fake.state.profiles[0].plan_type, '6m')

  const toLifetime = await POST(
    makeSepayReq({
      transferType: 'in',
      transferAmount: 699000,
      content: `HDLIFETIME ${USER_ID}`,
      referenceCode: 'FT_LT_UPGRADE',
    })
  )
  assert.equal(toLifetime.status, 200)
  assert.equal(fake.state.profiles[0].plan_type, 'lifetime')
  assert.equal(fake.state.profiles[0].vip_until, null)

  const attemptDowngrade = await POST(
    makeSepayReq({
      transferType: 'in',
      transferAmount: 69000,
      content: `HD3M ${USER_ID}`,
      referenceCode: 'FT_DOWNGRADE_GUARD',
    })
  )
  assert.equal(attemptDowngrade.status, 200)
  assert.equal(fake.state.profiles[0].plan_type, 'lifetime')
  assert.equal(fake.state.profiles[0].vip_until, null)
})

test('Stage 2.5: Concurrent Promise.all webhooks hit 23505 via Claim-Transaction-First & never double-extend VIP', async () => {
  const { fake, POST } = setupSepayEnv()

  let arrived = 0
  let releaseGate
  const gate = new Promise((resolve) => {
    releaseGate = resolve
  })

  fake.state.hooks.onBeforeTxInsert = async () => {
    arrived += 1
    if (arrived === 2) {
      releaseGate()
    } else {
      await gate
    }
  }

  const payload = {
    transferType: 'in',
    transferAmount: 69000,
    content: `HD3M ${USER_ID}`,
    referenceCode: 'FT_RACE_001',
  }

  const [res1, res2] = await Promise.all([POST(makeSepayReq(payload)), POST(makeSepayReq(payload))])
  assert.equal(res1.status, 200)
  assert.equal(res2.status, 200)

  const body1 = await res1.json()
  const body2 = await res2.json()
  const dupCount = [body1, body2].filter((b) => b.duplicate === true).length
  assert.equal(dupCount, 1, 'Exactly one concurrent request must detect duplicate 23505')

  assert.equal(fake.state.transactions.filter((t) => t.status === 'SUCCESS').length, 1)
  const monthsDiff =
    (new Date(fake.state.profiles[0].vip_until).getTime() - Date.now()) / (24 * 60 * 60 * 1000)
  assert.ok(monthsDiff > 85 && monthsDiff < 95, `Expected ~3 months VIP, got ${monthsDiff} days`)
})

test('Stage 2.6: existingTxError fails closed 500, profiles.update error rolls back transaction, missing profile & body.id fallback', async () => {
  {
    const { fake, POST } = setupSepayEnv()
    fake.state.hooks.failExistingTxSelect = true
    const res = await POST(
      makeSepayReq({
        transferType: 'in',
        transferAmount: 69000,
        content: `HD3M ${USER_ID}`,
        referenceCode: 'FT_ERR_CHECK',
      })
    )
    assert.equal(res.status, 500)
    assert.equal(fake.state.profiles[0].is_premium, false)
    assert.equal(fake.state.transactions.length, 0)
  }

  {
    const { fake, POST } = setupSepayEnv()
    fake.state.hooks.failProfilesUpdate = true
    const res = await POST(
      makeSepayReq({
        transferType: 'in',
        transferAmount: 69000,
        content: `HD3M ${USER_ID}`,
        referenceCode: 'FT_ROLLBACK_1',
      })
    )
    assert.equal(res.status, 500)
    assert.equal(fake.state.transactions.length, 0, 'Claimed transaction must be rolled back on profile failure')
    assert.equal(fake.state.profiles[0].is_premium, false)
  }

  {
    const { fake, POST } = setupSepayEnv()
    const res = await POST(
      makeSepayReq({
        transferType: 'in',
        transferAmount: 259000,
        content: `HD1Y ${MISSING_PROFILE_USER_ID}`,
        referenceCode: 'FT_FAILSAFE_1',
      })
    )
    assert.equal(res.status, 200)
    const createdProfile = fake.state.profiles.find((p) => p.id === MISSING_PROFILE_USER_ID)
    assert.ok(createdProfile)
    assert.equal(createdProfile.is_premium, true)
    assert.equal(createdProfile.plan_type, '1y')
  }

  {
    const { fake, POST } = setupSepayEnv()
    const payloadNoRef = {
      id: 987654321,
      transferType: 'in',
      transferAmount: 69000,
      content: `HD3M ${USER_ID}`,
    }
    const r1 = await POST(makeSepayReq(payloadNoRef))
    assert.equal(r1.status, 200)
    const r2 = await POST(makeSepayReq(payloadNoRef))
    assert.equal(r2.status, 200)
    assert.equal((await r2.json()).duplicate, true)
    assert.equal(fake.state.transactions.length, 1)
    assert.equal(fake.state.transactions[0].payment_method, 'VIETQR:987654321')
  }
})

test('Stage 2.7: extractUserUuid cleanly handles mixed HANDYVIP + HD<32hex> & trailing HD bank tags', async () => {
  const mixedCases = [
    [`HANDYVIP 3M HD${USER_RAW_32}`, '3m', 69000],
    [`NGUYEN VAN A HANDY HD${USER_RAW_32} CHUYEN TIEN HD999`, '6m', 119000],
    [`HANDY 6M HD ${USER_RAW_32}`, '6m', 119000],
    [`FT123456.HD${USER_RAW_32}`, '3m', 69000],
    [`CHUYEN KHOAN HANDY HD1Y ${USER_RAW_32.slice(0, 16)} ${USER_RAW_32.slice(16)}`, '1y', 259000],
  ]

  for (let idx = 0; idx < mixedCases.length; idx++) {
    const [content, expectedPlan, amount] = mixedCases[idx]
    const { fake, POST } = setupSepayEnv()
    const res = await POST(
      makeSepayReq({
        transferType: 'in',
        transferAmount: amount,
        content,
        referenceCode: `FT_MIXED_${idx}`,
      })
    )
    assert.equal(res.status, 200, `Mixed prefix failed for: ${content}`)
    const json = await res.json()
    assert.equal(json.user_id, USER_ID)
    assert.equal(json.plan_type, expectedPlan)
    assert.equal(fake.state.profiles[0].is_premium, true)
  }
})
