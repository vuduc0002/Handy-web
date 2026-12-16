import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createProjectLoader, PROJECT_ROOT } from './helpers/ts-loader.mjs'
import { createFakeSupabase } from './helpers/fake-supabase.mjs'
import { createComponentHarness, setupBrowserGlobals } from './helpers/react-harness.mjs'

const require = createRequire(path.join(PROJECT_ROOT, 'package.json'))
const { NextRequest } = require('next/server')

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const USER_ID = '22222222-2222-4222-8222-222222222222'
const WORD_ID = '33333333-3333-4333-8333-333333333333'
const SUPPORT_ID = '44444444-4444-4444-8444-444444444444'
const MISSING_UUID = '99999999-9999-4999-8999-999999999999'

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00')
const WEBP_BYTES = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ')

function createSeededEnv() {
  const fake = createFakeSupabase({
    authUsers: [
      { id: ADMIN_ID, email: 'admin@handy.id.vn', created_at: '2026-01-01T00:00:00Z' },
      { id: USER_ID, email: 'student@handy.id.vn', created_at: '2026-02-01T00:00:00Z' },
    ],
    tokens: {
      'admin-token': ADMIN_ID,
      'user-token': USER_ID,
    },
    profiles: [
      {
        id: ADMIN_ID,
        email: 'admin@handy.id.vn',
        role: 'ADMIN',
        is_premium: false,
        vip_until: null,
        plan_type: null,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: USER_ID,
        email: 'student@handy.id.vn',
        role: 'USER',
        is_premium: false,
        vip_until: null,
        plan_type: null,
        created_at: '2026-02-01T00:00:00Z',
      },
    ],
    support_requests: [
      {
        id: SUPPORT_ID,
        full_name: 'Nguyen Van A',
        contact_info: 'a@example.com',
        category: 'Thanh toán',
        content: 'Cần hỗ trợ kiểm tra giao dịch',
        status: 'pending',
        created_at: '2026-10-01T10:00:00Z',
      },
    ],
    vocabularies: [
      {
        id: WORD_ID,
        topic_id: '55555555-5555-4555-8555-555555555555',
        word: 'Xin chào',
        meaning: 'Lời chào',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        illustration_url: null,
        gesture_image_url: null,
        is_deleted: false,
      },
    ],
  })

  const loader = createProjectLoader({
    '@/lib/supabaseAdmin': { supabaseAdmin: fake.supabaseAdmin },
    '@/lib/supabaseClient': { supabase: fake.supabase },
  })

  return { fake, loader }
}

test('Stage 1.1: lib/types isVipProfile & lib/plans single source of truth', () => {
  const { loader } = createSeededEnv()
  const { isVipProfile } = loader.load('@/lib/types')
  const { PLANS, PLAN_PRICES, MIN_PLAN_PRICE } = loader.load('@/lib/plans')

  assert.equal(isVipProfile(null), false)
  assert.equal(isVipProfile(undefined), false)
  // ADMIN không tự động có VIP nếu is_premium === false
  assert.equal(isVipProfile({ role: 'ADMIN', is_premium: false, vip_until: null }), false)
  assert.equal(isVipProfile({ role: 'ADMIN', is_premium: true, vip_until: null }), true)
  assert.equal(
    isVipProfile({ role: 'ADMIN', is_premium: true, vip_until: '2020-01-01T00:00:00.000Z' }),
    false
  )
  // Custom plan còn hạn và hết hạn
  assert.equal(
    isVipProfile({
      role: 'USER',
      is_premium: true,
      plan_type: 'custom',
      vip_until: new Date(Date.now() + 86400000).toISOString(),
    }),
    true
  )
  assert.equal(
    isVipProfile({
      role: 'USER',
      is_premium: true,
      plan_type: 'custom',
      vip_until: new Date(Date.now() - 86400000).toISOString(),
    }),
    false
  )
  assert.equal(
    isVipProfile({ role: 'USER', is_premium: true, vip_until: 'invalid-date' }),
    false
  )

  assert.deepEqual(PLAN_PRICES, {
    '3m': 69000,
    '6m': 119000,
    '1y': 259000,
    lifetime: 699000,
  })
  assert.equal(MIN_PLAN_PRICE, 69000)
  assert.equal(PLANS.length, 4)
  assert.deepEqual(
    PLANS.map((p) => [p.id, p.label, p.priceDisplay]),
    [
      ['3m', 'Gói Standard (3 tháng)', '69.000đ'],
      ['6m', 'Gói Plus (6 tháng)', '119.000đ'],
      ['1y', 'Gói Pro (12 tháng)', '259.000đ'],
      ['lifetime', 'Gói Premium (Trọn Đời)', '699.000đ'],
    ]
  )
})

test('Stage 1.2: verifyAdminRequest enforces JWT + role === ADMIN', async () => {
  const { loader } = createSeededEnv()
  const { verifyAdminRequest } = loader.load('@/lib/adminAuth')

  const missingHeader = await verifyAdminRequest(new NextRequest('http://localhost/api/admin/test'))
  assert.equal(missingHeader.error.status, 401)

  const invalidJwt = await verifyAdminRequest(
    new NextRequest('http://localhost/api/admin/test', {
      headers: { Authorization: 'Bearer bad-jwt' },
    })
  )
  assert.equal(invalidJwt.error.status, 401)

  const userJwt = await verifyAdminRequest(
    new NextRequest('http://localhost/api/admin/test', {
      headers: { Authorization: 'Bearer user-token' },
    })
  )
  assert.equal(userJwt.error.status, 403)

  const adminJwt = await verifyAdminRequest(
    new NextRequest('http://localhost/api/admin/test', {
      headers: { Authorization: 'Bearer admin-token' },
    })
  )
  assert.equal(adminJwt.error, null)
  assert.equal(adminJwt.userId, ADMIN_ID)
})

test('Stage 1.3: PATCH /api/admin/dashboard supports custom VIP, lifetime null-forcing & strict validation', async () => {
  const { fake, loader } = createSeededEnv()
  const { GET, PATCH } = loader.load('@/app/api/admin/dashboard/route')

  const getUnauth = await GET(new NextRequest('http://localhost/api/admin/dashboard'))
  assert.equal(getUnauth.status, 401)

  const patchUser = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer user-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: USER_ID, is_premium: true, plan_type: 'lifetime' }),
    })
  )
  assert.equal(patchUser.status, 403)

  const badJson = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: '{bad json',
    })
  )
  assert.equal(badJson.status, 400)

  // Admin sửa ngày hết hạn VIP tùy chỉnh (plan_type: 'custom') -> 200 OK
  const customExpiry = '2027-09-15T23:59:59.999Z'
  const patchCustom = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
        plan_type: 'custom',
        vip_until: customExpiry,
      }),
    })
  )
  assert.equal(patchCustom.status, 200)
  const customBody = await patchCustom.json()
  assert.equal(customBody.success, true)
  assert.equal(customBody.profile.plan_type, 'custom')
  assert.equal(customBody.profile.vip_until, customExpiry)
  assert.equal(customBody.profile.is_premium, true)

  // Gói có hạn ('custom' / '3m') nhưng vip_until = null hoặc thiếu -> 400
  const missingCustomDate = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
        plan_type: 'custom',
        vip_until: null,
      }),
    })
  )
  assert.equal(missingCustomDate.status, 400)

  const omittedDate = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
        plan_type: '3m',
      }),
    })
  )
  assert.equal(omittedDate.status, 400)

  // Guard mới: is_premium = true nhưng plan_type = null hoặc thiếu -> bắt buộc trả 400 (tránh tạo VIP không rõ gói)
  const nullPlanPatch = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
        plan_type: null,
        vip_until: null,
      }),
    })
  )
  assert.equal(nullPlanPatch.status, 400)

  const omittedPlanPatch = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
      }),
    })
  )
  assert.equal(omittedPlanPatch.status, 400)

  // Gói 'lifetime' dù client truyền vip_until vẫn ép về null
  const patchLifetime = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
        plan_type: 'lifetime',
        vip_until: '2027-01-01T00:00:00.000Z',
      }),
    })
  )
  assert.equal(patchLifetime.status, 200)
  const lifetimeBody = await patchLifetime.json()
  assert.equal(lifetimeBody.profile.plan_type, 'lifetime')
  assert.equal(lifetimeBody.profile.vip_until, null)

  // Hủy VIP -> reset vip_until & plan_type về null
  const revokeVip = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: false,
      }),
    })
  )
  assert.equal(revokeVip.status, 200)
  const revokeBody = await revokeVip.json()
  assert.equal(revokeBody.profile.is_premium, false)
  assert.equal(revokeBody.profile.plan_type, null)
  assert.equal(revokeBody.profile.vip_until, null)

  // User UUID không tồn tại -> 404
  const notFound = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: MISSING_UUID,
        is_premium: true,
        plan_type: 'lifetime',
      }),
    })
  )
  assert.equal(notFound.status, 404)

  // Plan không hợp lệ -> 400
  const invalidPlan = await PATCH(
    new NextRequest('http://localhost/api/admin/dashboard', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: USER_ID,
        is_premium: true,
        plan_type: 'vip_hacked',
        vip_until: customExpiry,
      }),
    })
  )
  assert.equal(invalidPlan.status, 400)
  assert.equal(fake.state.profiles.find((p) => p.id === USER_ID).is_premium, false)
})

test('Stage 1.4: /api/admin/support GET/PATCH auth, JSON, UUID & 404 handling', async () => {
  const { loader } = createSeededEnv()
  const { GET, PATCH } = loader.load('@/app/api/admin/support/route')

  assert.equal((await GET(new NextRequest('http://localhost/api/admin/support'))).status, 401)
  assert.equal(
    (
      await GET(
        new NextRequest('http://localhost/api/admin/support', {
          headers: { Authorization: 'Bearer user-token' },
        })
      )
    ).status,
    403
  )

  const okGet = await GET(
    new NextRequest('http://localhost/api/admin/support', {
      headers: { Authorization: 'Bearer admin-token' },
    })
  )
  assert.equal(okGet.status, 200)
  assert.equal((await okGet.json()).data.length, 1)

  const badJson = await PATCH(
    new NextRequest('http://localhost/api/admin/support', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token' },
      body: 'not-json',
    })
  )
  assert.equal(badJson.status, 400)

  const badUuid = await PATCH(
    new NextRequest('http://localhost/api/admin/support', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: '../bad', status: 'resolved' }),
    })
  )
  assert.equal(badUuid.status, 400)

  const badStatus = await PATCH(
    new NextRequest('http://localhost/api/admin/support', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: SUPPORT_ID, status: 'deleted' }),
    })
  )
  assert.equal(badStatus.status, 400)

  const missingRow = await PATCH(
    new NextRequest('http://localhost/api/admin/support', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: MISSING_UUID, status: 'resolved' }),
    })
  )
  assert.equal(missingRow.status, 404)

  const okPatch = await PATCH(
    new NextRequest('http://localhost/api/admin/support', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: SUPPORT_ID, status: 'resolved' }),
    })
  )
  assert.equal(okPatch.status, 200)
  const okBody = await okPatch.json()
  assert.equal(okBody.data.status, 'resolved')
  assert.ok(okBody.data.updated_at)
})

test('Stage 1.5: /api/admin/vocabularies/image magic-bytes check, path-traversal safety & 404 cleanup', async () => {
  const { fake, loader } = createSeededEnv()
  const { POST, DELETE } = loader.load('@/app/api/admin/vocabularies/image/route')

  const makeUploadReq = (file, wordId = WORD_ID, imageType = 'illustration', token = 'admin-token') => {
    const fd = new FormData()
    if (file) fd.append('file', file)
    if (wordId) fd.append('wordId', wordId)
    if (imageType) fd.append('imageType', imageType)
    return new NextRequest('http://localhost/api/admin/vocabularies/image', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    })
  }

  assert.equal(
    (await POST(makeUploadReq(new File([PNG_BYTES], 'a.png', { type: 'image/png' }), WORD_ID, 'illustration', null))).status,
    401
  )
  assert.equal(
    (await POST(makeUploadReq(new File([PNG_BYTES], 'a.png', { type: 'image/png' }), WORD_ID, 'illustration', 'user-token'))).status,
    403
  )

  // File text/HTML giả mạo đuôi .jpg & MIME image/jpeg -> MUST fail 400
  const spoofedJpg = new File(['<script>alert(1)</script>not-an-image'], 'evil.jpg', {
    type: 'image/jpeg',
  })
  const spoofRes = await POST(makeUploadReq(spoofedJpg))
  assert.equal(spoofRes.status, 400)

  // Quá dung lượng 5MB -> 400
  const bigBuf = new Uint8Array(5 * 1024 * 1024 + 1)
  bigBuf.set(PNG_BYTES, 0)
  const bigRes = await POST(makeUploadReq(new File([bigBuf], 'big.png', { type: 'image/png' })))
  assert.equal(bigRes.status, 400)

  // PNG, JPEG, GIF, WEBP hợp lệ kèm tên file traversal -> 200 & tên an toàn
  for (const [bytes, mime, expectedExt] of [
    [PNG_BYTES, 'image/png', 'png'],
    [JPEG_BYTES, 'image/jpeg', 'jpg'],
    [GIF_BYTES, 'image/gif', 'gif'],
    [WEBP_BYTES, 'image/webp', 'webp'],
  ]) {
    const file = new File([bytes], '../../../hacked.exe', { type: mime })
    const res = await POST(makeUploadReq(file, WORD_ID, 'illustration'))
    assert.equal(res.status, 200)
    const json = await res.json()
    assert.match(json.fileName, new RegExp(`^word_${WORD_ID}_illustration-\\d+\\.${expectedExt}$`))
    assert.ok(!json.fileName.includes('..'))
  }

  // wordId không tồn tại -> 404 & tự dọn file vừa upload khỏi bucket
  const beforeCount = fake.state.storageObjects.size
  const notFoundUpload = await POST(
    makeUploadReq(new File([PNG_BYTES], 'ok.png', { type: 'image/png' }), MISSING_UUID, 'gesture')
  )
  assert.equal(notFoundUpload.status, 404)
  assert.equal(fake.state.storageObjects.size, beforeCount)

  // DELETE: wordId không tồn tại -> 404 và KHÔNG xóa storage
  const storageRemoveBefore = fake.state.storageLogs.filter((l) => l.op === 'remove').length
  const delMissing = await DELETE(
    new NextRequest('http://localhost/api/admin/vocabularies/image', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wordId: MISSING_UUID,
        imageType: 'illustration',
        imageUrl: `https://mock.supabase.co/storage/v1/object/public/handy-images/word_${WORD_ID}_illustration-1.png`,
      }),
    })
  )
  assert.equal(delMissing.status, 404)
  assert.equal(fake.state.storageLogs.filter((l) => l.op === 'remove').length, storageRemoveBefore)

  // DELETE: path traversal imageUrl -> không gọi storage.remove
  const delTraversal = await DELETE(
    new NextRequest('http://localhost/api/admin/vocabularies/image', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wordId: WORD_ID,
        imageType: 'illustration',
        imageUrl: 'https://mock.supabase.co/storage/v1/object/public/handy-images/../secret.png',
      }),
    })
  )
  assert.equal(delTraversal.status, 200)
  assert.equal(fake.state.storageLogs.filter((l) => l.op === 'remove').length, storageRemoveBefore)
})

test('Stage 1.6: ImageDropzone goes 100% through server API (no direct supabase.storage) & handles errors cleanly', async () => {
  const globals = setupBrowserGlobals()
  const { fake, loader } = createSeededEnv()
  const { POST, DELETE } = loader.load('@/app/api/admin/vocabularies/image/route')

  fake.state.currentUser = { id: ADMIN_ID, email: 'admin@handy.id.vn' }
  fake.state.currentSessionToken = 'admin-token'

  const fetchCalls = []
  let forceNextDeleteFail = false
  const prevFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url, method: init.method || 'GET' })
    if (url === '/api/admin/vocabularies/image' && init.method === 'POST') {
      return POST(new NextRequest(`http://localhost${url}`, { method: 'POST', headers: init.headers, body: init.body }))
    }
    if (url === '/api/admin/vocabularies/image' && init.method === 'DELETE') {
      if (forceNextDeleteFail) {
        forceNextDeleteFail = false
        return Response.json({ error: 'Forbidden' }, { status: 403 })
      }
      return DELETE(new NextRequest(`http://localhost${url}`, { method: 'DELETE', headers: init.headers, body: init.body }))
    }
    throw new Error(`Unexpected fetch: ${url}`)
  }

  try {
    const harness = createComponentHarness({
      '@/lib/supabaseClient': { supabase: fake.supabase },
    })
    const ImageDropzone = harness.loader.load('@/app/components/ImageDropzone').default

    const updates = []
    const view = harness.mount(ImageDropzone, {
      wordId: WORD_ID,
      imageType: 'illustration',
      currentUrl: null,
      onUploadSuccess: (u) => updates.push(u),
    })

    const pngFile = new File([PNG_BYTES], 'valid.png', { type: 'image/png' })
    const dropContainer = view.findAll((n) => typeof n.props?.onDrop === 'function')[0]
    await dropContainer.props.onDrop({
      preventDefault() {},
      stopPropagation() {},
      dataTransfer: { files: [pngFile] },
    })
    await view.flush()

    assert.equal(fake.state.storageLogs.filter((l) => l.roleContext === 'client').length, 0)
    assert.equal(fake.state.queryLogs.filter((q) => q.roleContext === 'client').length, 0)
    assert.deepEqual(fetchCalls, [{ url: '/api/admin/vocabularies/image', method: 'POST' }])
    assert.equal(updates.length, 1)
    assert.ok(updates[0].includes('https://mock.supabase.co'))

    const fakeJpg = new File(['hello world'], 'fake.jpg', { type: 'image/jpeg' })
    await dropContainer.props.onDrop({
      preventDefault() {},
      stopPropagation() {},
      dataTransfer: { files: [fakeJpg] },
    })
    await view.flush()
    assert.ok(globals.alerts.some((msg) => msg.includes('không phải hình ảnh hợp lệ')))

    forceNextDeleteFail = true
    const delBtn = view.findAll((n) => n.type === 'button' && n.props?.title === 'Xóa ảnh này')[0]
    await delBtn.props.onClick({ stopPropagation() {} })
    await view.flush()
    assert.ok(globals.alerts.some((msg) => msg.includes('Forbidden')))
    assert.equal(updates.length, 1)

    const delBtn2 = view.findAll((n) => n.type === 'button' && n.props?.title === 'Xóa ảnh này')[0]
    await delBtn2.props.onClick({ stopPropagation() {} })
    await view.flush()
    assert.equal(updates[1], null)

    view.unmount()
  } finally {
    globalThis.fetch = prevFetch
    globals.restore()
  }
})

test('Stage 1.7: profile/checkout custom plan labels + admin/users custom modal & admin auth overlays', async () => {
  const globals = setupBrowserGlobals()
  const { fake, loader } = createSeededEnv()
  const { GET, PATCH } = loader.load('@/app/api/admin/dashboard/route')
  const { GET: supportGet, PATCH: supportPatch } = loader.load('@/app/api/admin/support/route')

  const futureDate = '2027-08-20T16:59:59.999Z'
  const expectedDateStr = new Date(futureDate).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
  fake.state.currentUser = { id: USER_ID, email: 'student@handy.id.vn', created_at: '2026-01-01T00:00:00Z' }
  fake.state.currentSessionToken = 'user-token'
  fake.state.profiles[1] = {
    ...fake.state.profiles[1],
    is_premium: true,
    plan_type: 'custom',
    vip_until: futureDate,
  }

  const pushCalls = []
  const routerStub = {
    push: (u) => pushCalls.push(u),
    replace: (u) => pushCalls.push(u),
    refresh() {},
  }

  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    'next/navigation': {
      useRouter: () => routerStub,
      useSearchParams: () => new URLSearchParams('plan=3m'),
      usePathname: () => '/profile',
    },
  })

  try {
    // 1) ProfilePage với plan_type: 'custom'
    const ProfilePage = harness.loader.load('@/app/profile/page').default
    const profileView = harness.mount(ProfilePage)
    await profileView.flush()
    profileView.findByText('Gói VIP', 'button')[0].props.onClick()
    await profileView.flush()

    const profileText = profileView.text()
    assert.ok(profileText.includes('Gói VIP Tùy Chỉnh'))
    assert.ok(!profileText.includes('Gói VIP Trọn Đời'))
    assert.ok(profileText.includes(expectedDateStr))
    profileView.unmount()

    // ProfilePage fallback plan lạ nhưng có hạn + edge case plan_type='lifetime' nhưng vip_until khác null
    fake.state.profiles[1] = {
      ...fake.state.profiles[1],
      is_premium: true,
      plan_type: 'promo_legacy',
      vip_until: futureDate,
    }
    const profileLegacyView = harness.mount(ProfilePage)
    await profileLegacyView.flush()
    profileLegacyView.findByText('Gói VIP', 'button')[0].props.onClick()
    await profileLegacyView.flush()
    assert.ok(!profileLegacyView.text().includes('Gói VIP Trọn Đời'))
    assert.ok(profileLegacyView.text().includes(expectedDateStr))
    profileLegacyView.unmount()

    fake.state.profiles[1].plan_type = 'custom'

    // 2) PricingPage & CheckoutPage renders new plan names/prices and "Gói VIP Tùy Chỉnh"
    const PricingPage = harness.loader.load('@/app/pricing/page').default
    const pricingView = harness.mount(PricingPage)
    await pricingView.flush()
    const pricingText = pricingView.text()
    assert.ok(pricingText.includes('Gói Standard (3 tháng)'))
    assert.ok(pricingText.includes('69.000đ'))
    assert.ok(pricingText.includes('Gói Plus (6 tháng)'))
    assert.ok(pricingText.includes('119.000đ'))
    assert.ok(pricingText.includes('Gói Pro (12 tháng)'))
    assert.ok(pricingText.includes('259.000đ'))
    assert.ok(pricingText.includes('Gói Premium (Trọn Đời)'))
    assert.ok(pricingText.includes('699.000đ'))
    pricingView.unmount()

    const CheckoutPage = harness.loader.load('@/app/checkout/page').default
    const checkoutView = harness.mount(CheckoutPage)
    await checkoutView.flush()
    const checkoutText = checkoutView.text()
    assert.ok(checkoutText.includes('Gói VIP Tùy Chỉnh'))
    assert.ok(checkoutText.includes('Bạn đã là Thành viên VIP'))
    checkoutView.unmount()

    // 3) AdminUsersPage edit date -> 'custom' -> real PATCH /api/admin/dashboard + pagination safeCurrentUserPage
    for (let i = 0; i < 12; i++) {
      fake.state.profiles.push({
        id: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`,
        email: `extra${i}@handy.id.vn`,
        role: 'USER',
        is_premium: false,
        vip_until: null,
        plan_type: null,
        created_at: '2026-03-01T00:00:00Z',
      })
    }

    fake.state.currentUser = { id: ADMIN_ID, email: 'admin@handy.id.vn' }
    fake.state.currentSessionToken = 'admin-token'

    const prevFetch = globalThis.fetch
    globalThis.fetch = async (url, init = {}) => {
      if (url === '/api/admin/dashboard' && (!init.method || init.method === 'GET')) {
        return GET(new NextRequest(`http://localhost${url}`, { headers: init.headers }))
      }
      if (url === '/api/admin/dashboard' && init.method === 'PATCH') {
        return PATCH(
          new NextRequest(`http://localhost${url}`, {
            method: 'PATCH',
            headers: init.headers,
            body: init.body,
          })
        )
      }
      throw new Error(`Unexpected fetch ${url}`)
    }

    try {
      const AdminUsersPage = harness.loader.load('@/app/admin/users/page').default
      const usersView = harness.mount(AdminUsersPage)
      await usersView.flush()

      const nextBtn = usersView.findByText('Sau', 'button')[0]
      nextBtn.props.onClick()
      await usersView.flush()
      assert.ok(usersView.text().includes('2 / 2'))

      const searchInput = usersView.findAll(
        (n) => n.type === 'input' && String(n.props?.placeholder || '').includes('Tìm user')
      )[0]
      searchInput.props.onChange({ target: { value: 'student@handy.id.vn' } })
      await usersView.flush()
      assert.ok(usersView.text().includes('1 / 1'))
      assert.ok(usersView.text().includes('Đang xem 1 - 1 trên 1'))

      const editBtn = usersView.findByText('Chỉnh sửa VIP', 'button')[0]
      editBtn.props.onClick()
      await usersView.flush()

      const dateInput = usersView.findAll((n) => n.type === 'input' && n.props?.type === 'date')[0]
      dateInput.props.onChange({ target: { value: '2027-11-30' } })
      await usersView.flush()

      const saveBtn = usersView.findByText('Lưu thay đổi', 'button')[0]
      await saveBtn.props.onClick()
      await usersView.flush()

      const updatedStudent = fake.state.profiles.find((p) => p.id === USER_ID)
      assert.equal(updatedStudent.plan_type, 'custom')
      assert.equal(updatedStudent.is_premium, true)
      assert.ok(updatedStudent.vip_until.startsWith('2027-11-'))
      assert.ok(usersView.text().includes('Tùy chỉnh'))
      usersView.unmount()
    } finally {
      globalThis.fetch = prevFetch
    }

    // 4) AdminSupportPage auth overlay, non-admin redirect (no mockAdmin bypass) & safeCurrentPage pagination
    fake.state.currentUser = { id: USER_ID, email: 'student@handy.id.vn' }
    fake.state.currentSessionToken = 'user-token'

    const AdminSupportPage = harness.loader.load('@/app/admin/support/page').default
    const supportView = harness.mount(AdminSupportPage)
    const initialOverlay = supportView.findAll(
      (n) => n.type === 'div' && String(n.props?.className || '').includes('fixed inset-0 z-50 bg-gray-50')
    )
    assert.equal(initialOverlay.length, 1)
    await supportView.flush()
    assert.ok(pushCalls.includes('/'))
    supportView.unmount()

    for (let i = 0; i < 12; i++) {
      fake.state.support_requests.push({
        id: `44444444-4444-4444-8444-4444444444${String(i).padStart(2, '0')}`,
        full_name: `Khách ${i}`,
        contact_info: `khach${i}@example.com`,
        category: 'Khác',
        content: `Nội dung ${i}`,
        status: 'pending',
        created_at: '2026-10-02T10:00:00Z',
      })
    }
    fake.state.currentUser = { id: ADMIN_ID, email: 'admin@handy.id.vn' }
    fake.state.currentSessionToken = 'admin-token'
    const prevFetch2 = globalThis.fetch
    globalThis.fetch = async (url, init = {}) => {
      if (url === '/api/admin/support' && (!init.method || init.method === 'GET')) {
        return supportGet(new NextRequest(`http://localhost${url}`, { headers: init.headers }))
      }
      if (url === '/api/admin/support' && init.method === 'PATCH') {
        return supportPatch(
          new NextRequest(`http://localhost${url}`, {
            method: 'PATCH',
            headers: init.headers,
            body: init.body,
          })
        )
      }
      throw new Error(`Unexpected fetch ${url}`)
    }
    try {
      const supportAdminView = harness.mount(AdminSupportPage)
      await supportAdminView.flush()
      const nextSupportBtn = supportAdminView.findAll((n) => n.type === 'button' && n.props?.title === 'Trang sau')[0]
      nextSupportBtn.props.onClick()
      await supportAdminView.flush()
      assert.ok(supportAdminView.text().includes('Trang 2 / 2'))

      const supportSearch = supportAdminView.findAll(
        (n) => n.type === 'input' && String(n.props?.placeholder || '').includes('Tìm')
      )[0]
      supportSearch.props.onChange({ target: { value: 'Nguyen Van A' } })
      await supportAdminView.flush()
      assert.ok(supportAdminView.text().includes('Trang 1 / 1'))
      supportAdminView.unmount()
    } finally {
      globalThis.fetch = prevFetch2
    }

    // 5) AdminMarketing route removed & AdminDashboardPage metrics/charts + auth overlay
    assert.equal(fs.existsSync(path.join(PROJECT_ROOT, 'app/admin/marketing')), false)

    const AdminLayout = harness.loader.load('@/app/admin/layout').default
    const layoutView = harness.mount(AdminLayout, { children: 'content' })
    await layoutView.flush()
    assert.ok(!layoutView.text().includes('Marketing'))
    const navHrefs = layoutView
      .findAll((n) => n.type === 'a')
      .map((n) => n.props?.href)
    assert.ok(!navHrefs.includes('/admin/marketing'))
    assert.ok(navHrefs.includes('/admin/dashboard'))
    layoutView.unmount()

    const dashboardData = harness.loader.load('@/app/admin/dashboard/dashboardData')
    assert.equal(dashboardData.DASHBOARD_OVERVIEW.totalRevenue, 1_663_000)
    assert.equal(dashboardData.DASHBOARD_OVERVIEW.totalWebBuyers, 17)
    assert.equal(dashboardData.DASHBOARD_OVERVIEW.vipConversionRateLabel, 'Chưa đủ dữ liệu để tính')
    assert.equal(dashboardData.DASHBOARD_OVERVIEW.vipExpiringSoonCount, 0)
    assert.equal(dashboardData.DASHBOARD_OVERVIEW.revenue30DaysTotal, 1_525_000)
    assert.equal(dashboardData.DASHBOARD_OVERVIEW.newWebBuyers7Days, 4)

    const planCountSum = dashboardData.PLAN_BREAKDOWN.reduce((s, p) => s + p.count, 0)
    const planRevenueSum = dashboardData.PLAN_BREAKDOWN.reduce((s, p) => s + p.revenue, 0)
    assert.equal(planCountSum, 17)
    assert.equal(planRevenueSum, 1_663_000)

    assert.equal(dashboardData.REVENUE_30_DAYS.length, 30)
    const rev30Sum = dashboardData.REVENUE_30_DAYS.reduce((s, d) => s + d.revenue, 0)
    assert.equal(rev30Sum, 1_525_000)

    assert.equal(dashboardData.GROWTH_7_DAYS.length, 7)
    const growth7Sum = dashboardData.GROWTH_7_DAYS.reduce((s, d) => s + d.count, 0)
    assert.equal(growth7Sum, 4)
    dashboardData.GROWTH_7_DAYS.forEach((day) => {
      const revMatch = dashboardData.REVENUE_30_DAYS.find((r) => r.dateKey === day.dateKey)
      assert.ok(revMatch, `Missing ${day.dateKey} in REVENUE_30_DAYS`)
      assert.equal(revMatch.orders, day.count)
    })

    const RechartsStub = ({ children }) => ({ type: 'div', props: { children: children ?? null } })
    const dashboardHarness = createComponentHarness({
      '@/lib/supabaseClient': { supabase: fake.supabase },
      'next/navigation': {
        useRouter: () => routerStub,
        useSearchParams: () => new URLSearchParams(),
        usePathname: () => '/admin/dashboard',
      },
      recharts: {
        ResponsiveContainer: RechartsStub,
        AreaChart: RechartsStub,
        Area: RechartsStub,
        BarChart: RechartsStub,
        Bar: RechartsStub,
        XAxis: RechartsStub,
        YAxis: RechartsStub,
        CartesianGrid: RechartsStub,
        Tooltip: RechartsStub,
        PieChart: RechartsStub,
        Pie: RechartsStub,
        Cell: RechartsStub,
        Legend: RechartsStub,
      },
    })
    const prevFetchDash = globalThis.fetch
    globalThis.fetch = async (url) => {
      throw new Error(`AdminDashboardPage should not fetch ${url}`)
    }
    try {
      const AdminDashboardPage = dashboardHarness.loader.load('@/app/admin/dashboard/page').default
      const dashView = dashboardHarness.mount(AdminDashboardPage)
      const dashOverlay = dashView.findAll(
        (n) => n.type === 'div' && String(n.props?.className || '').includes('fixed inset-0 z-50 bg-gray-50')
      )
      assert.equal(dashOverlay.length, 1)
      await dashView.flush()
      const dashText = dashView.text()
      assert.ok(dashText.includes('1.663.000'))
      assert.ok(dashText.includes('17 người'))
      assert.ok(dashText.includes('Chưa đủ dữ liệu để tính'))
      assert.ok(dashText.includes('0 tài khoản'))
      assert.ok(dashText.includes('1.525.000'))
      assert.ok(dashText.includes('Standard 3 tháng'))
      assert.ok(dashText.includes('Plus 6 tháng'))
      assert.ok(dashText.includes('Pro 1 năm'))
      assert.ok(dashText.includes('Premium trọn đời'))
      assert.ok(!dashText.toLowerCase().includes('pilot'))
      assert.ok(!dashText.includes('Sức khỏe giao dịch'))
      assert.ok(!dashText.includes('10 Giao dịch gần nhất'))
      dashView.unmount()
    } finally {
      globalThis.fetch = prevFetchDash
    }
  } finally {
    globals.restore()
  }
})
