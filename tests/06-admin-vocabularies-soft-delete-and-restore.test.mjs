import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createProjectLoader, PROJECT_ROOT } from './helpers/ts-loader.mjs'
import { createFakeSupabase } from './helpers/fake-supabase.mjs'
import { createComponentHarness, extractText, setupBrowserGlobals } from './helpers/react-harness.mjs'

const require = createRequire(path.join(PROJECT_ROOT, 'package.json'))
const { NextRequest } = require('next/server')

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const USER_ID = '22222222-2222-4222-8222-222222222222'
const TOPIC_ACTIVE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TOPIC_DELETED_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const VOCAB_ACTIVE_ID = '11111111-aaaa-4aaa-8aaa-111111111111'
const VOCAB_DELETED_IN_ACTIVE_TOPIC_ID = '22222222-aaaa-4aaa-8aaa-222222222222'
const VOCAB_IN_DELETED_TOPIC_ACTIVE_FLAG_ID = '33333333-bbbb-4bbb-8bbb-333333333333'
const VOCAB_IN_DELETED_TOPIC_DELETED_FLAG_ID = '44444444-bbbb-4bbb-8bbb-444444444444'
const MISSING_UUID = '99999999-9999-4999-8999-999999999999'

function createVocabTestEnv(overrides = {}) {
  const fake = createFakeSupabase({
    authUsers: [
      { id: ADMIN_ID, email: 'admin@handy.id.vn', created_at: '2026-01-01T00:00:00Z' },
      { id: USER_ID, email: 'student@handy.id.vn', created_at: '2026-02-01T00:00:00Z' },
    ],
    tokens: {
      'admin-token': ADMIN_ID,
      'user-token': USER_ID,
    },
    currentUser: { id: ADMIN_ID, email: 'admin@handy.id.vn' },
    currentSessionToken: 'admin-token',
    profiles: [
      {
        id: ADMIN_ID,
        email: 'admin@handy.id.vn',
        role: 'ADMIN',
        is_premium: true,
        vip_until: null,
        plan_type: 'lifetime',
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
    topics: [
      {
        id: TOPIC_ACTIVE_ID,
        title: 'Chủ đề Đang Mở',
        description: 'Chủ đề đang hiển thị cho học viên',
        is_free: true,
        is_deleted: false,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: TOPIC_DELETED_ID,
        title: 'Chủ đề Đã Xóa',
        description: 'Chủ đề đã xóa mềm',
        is_free: false,
        is_deleted: true,
        created_at: '2026-01-02T00:00:00Z',
      },
    ],
    vocabularies: [
      {
        id: VOCAB_ACTIVE_ID,
        topic_id: TOPIC_ACTIVE_ID,
        word: 'Xin chào',
        meaning: 'Lời chào cơ bản',
        description: 'Vẫy tay nhẹ',
        video_url: 'https://www.youtube.com/embed/hLEQuuht_wI',
        is_deleted: false,
        created_at: '2026-01-01T01:00:00Z',
      },
      {
        id: VOCAB_DELETED_IN_ACTIVE_TOPIC_ID,
        topic_id: TOPIC_ACTIVE_ID,
        word: 'Cảm ơn',
        meaning: 'Bày tỏ lòng biết ơn',
        description: null,
        video_url: 'https://www.youtube.com/embed/YSPRe4TeTxw',
        is_deleted: true,
        created_at: '2026-01-01T02:00:00Z',
      },
      {
        id: VOCAB_IN_DELETED_TOPIC_ACTIVE_FLAG_ID,
        topic_id: TOPIC_DELETED_ID,
        word: 'Con mèo',
        meaning: 'Loài mèo quen thuộc',
        description: 'Vuốt ria mèo',
        video_url: 'https://www.youtube.com/embed/vipCatVideo',
        is_deleted: false,
        created_at: '2026-01-02T01:00:00Z',
      },
      {
        id: VOCAB_IN_DELETED_TOPIC_DELETED_FLAG_ID,
        topic_id: TOPIC_DELETED_ID,
        word: 'Con chó',
        meaning: 'Người bạn trung thành',
        description: null,
        video_url: 'https://www.youtube.com/embed/vipDogVideo',
        is_deleted: true,
        created_at: '2026-01-02T02:00:00Z',
      },
    ],
    ...overrides,
  })

  const loader = createProjectLoader({
    '@/lib/supabaseAdmin': { supabaseAdmin: fake.supabaseAdmin },
    '@/lib/supabaseClient': { supabase: fake.supabase },
  })

  return { fake, loader }
}

function wireMockFetchToAdminRoutes(loader) {
  const topicsRoute = loader.load('@/app/api/admin/topics/route')
  const vocabsRoute = loader.load('@/app/api/admin/vocabularies/route')
  const calls = []

  const mockFetch = async (input, init = {}) => {
    const rawUrl = typeof input === 'string' ? input : input.url
    const fullUrl = rawUrl.startsWith('http') ? rawUrl : `http://localhost${rawUrl}`
    const method = (init.method || 'GET').toUpperCase()
    calls.push({ url: rawUrl, method, body: init.body })

    const req = new NextRequest(fullUrl, {
      method,
      headers: init.headers || {},
      body: init.body,
    })

    const pathname = new URL(fullUrl).pathname
    if (pathname === '/api/admin/topics') {
      return topicsRoute[method](req)
    }
    if (pathname === '/api/admin/vocabularies') {
      return vocabsRoute[method](req)
    }
    throw new Error(`Unexpected fetch URL in test: ${rawUrl}`)
  }

  return { mockFetch, calls }
}

test('Admin Vocabs 6.1: /api/admin/vocabularies (GET/POST/PATCH) & /api/admin/topics (GET/POST) enforce Admin JWT auth', async () => {
  const { loader } = createVocabTestEnv()
  const vocabsRoute = loader.load('@/app/api/admin/vocabularies/route')
  const topicsRoute = loader.load('@/app/api/admin/topics/route')

  const checks = [
    [vocabsRoute.GET, 'http://localhost/api/admin/vocabularies', 'GET', undefined],
    [
      vocabsRoute.POST,
      'http://localhost/api/admin/vocabularies',
      'POST',
      JSON.stringify({
        topic_id: TOPIC_ACTIVE_ID,
        word: 'Tạm biệt',
        meaning: 'Chào tạm biệt',
        video_url: 'https://youtu.be/abc123',
      }),
    ],
    [
      vocabsRoute.PATCH,
      'http://localhost/api/admin/vocabularies',
      'PATCH',
      JSON.stringify({ id: VOCAB_ACTIVE_ID, is_deleted: true }),
    ],
    [topicsRoute.GET, 'http://localhost/api/admin/topics', 'GET', undefined],
    [
      topicsRoute.POST,
      'http://localhost/api/admin/topics',
      'POST',
      JSON.stringify({ title: 'Chủ đề mới', is_free: true }),
    ],
  ]

  for (const [handler, url, method, body] of checks) {
    const noAuth = await handler(
      new NextRequest(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body,
      })
    )
    assert.equal(noAuth.status, 401, `${method} ${url} without auth must return 401`)

    const userAuth = await handler(
      new NextRequest(url, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          Authorization: 'Bearer user-token',
        },
        body,
      })
    )
    assert.equal(userAuth.status, 403, `${method} ${url} with USER role must return 403`)
  }
})

test('Admin Vocabs 6.2: PATCH /api/admin/vocabularies validates payload, UUID, types & 404', async () => {
  const { loader } = createVocabTestEnv()
  const { PATCH } = loader.load('@/app/api/admin/vocabularies/route')

  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer admin-token',
  }

  const badJson = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: '{invalid',
    })
  )
  assert.equal(badJson.status, 400)

  const badId = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: 'not-a-uuid', is_deleted: true }),
    })
  )
  assert.equal(badId.status, 400)

  const badBool = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: VOCAB_ACTIVE_ID, is_deleted: 'true' }),
    })
  )
  assert.equal(badBool.status, 400)

  const emptyFields = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: VOCAB_ACTIVE_ID }),
    })
  )
  assert.equal(emptyFields.status, 400)

  const missingVocab = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: MISSING_UUID, is_deleted: true }),
    })
  )
  assert.equal(missingVocab.status, 404)
})

test('Admin Vocabs 6.3: Soft-delete works via supabaseAdmin, restore works only for active topic and blocks deleted topic with 409', async () => {
  const { fake, loader } = createVocabTestEnv()
  const { PATCH } = loader.load('@/app/api/admin/vocabularies/route')

  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer admin-token',
  }

  // 1. Xóa mềm từ vựng đang hiển thị -> 200 OK và cập nhật DB qua supabaseAdmin
  const delRes = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: VOCAB_ACTIVE_ID, is_deleted: true }),
    })
  )
  assert.equal(delRes.status, 200)
  const delBody = await delRes.json()
  assert.equal(delBody.success, true)
  assert.equal(delBody.data.is_deleted, true)
  assert.equal(
    fake.state.vocabularies.find((v) => v.id === VOCAB_ACTIVE_ID).is_deleted,
    true
  )
  assert.ok(
    fake.state.queryLogs.some(
      (q) => q.roleContext === 'admin' && q.table === 'vocabularies' && q.type === 'update'
    ),
    'Phải update bảng vocabularies bằng supabaseAdmin để bypass RLS'
  )

  // 2. Khôi phục từ vựng trong chủ đề đang hiển thị -> 200 OK
  const restoreActiveRes = await PATCH(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: VOCAB_ACTIVE_ID, is_deleted: false }),
    })
  )
  assert.equal(restoreActiveRes.status, 200)
  const restoreActiveBody = await restoreActiveRes.json()
  assert.equal(restoreActiveBody.data.is_deleted, false)
  assert.equal(
    fake.state.vocabularies.find((v) => v.id === VOCAB_ACTIVE_ID).is_deleted,
    false
  )

  // 3. Khôi phục từ vựng thuộc chủ đề ĐÃ XÓA (dù is_deleted riêng = true hay false) -> 409 "Chủ đề này đã bị xóa"
  for (const vocabId of [
    VOCAB_IN_DELETED_TOPIC_DELETED_FLAG_ID,
    VOCAB_IN_DELETED_TOPIC_ACTIVE_FLAG_ID,
  ]) {
    const beforeState = fake.state.vocabularies.find((v) => v.id === vocabId).is_deleted
    const blockedRes = await PATCH(
      new NextRequest('http://localhost/api/admin/vocabularies', {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ id: vocabId, is_deleted: false }),
      })
    )
    assert.equal(blockedRes.status, 409)
    const blockedBody = await blockedRes.json()
    assert.equal(blockedBody.error, 'Chủ đề này đã bị xóa')
    assert.equal(
      fake.state.vocabularies.find((v) => v.id === vocabId).is_deleted,
      beforeState,
      'Không được thay đổi DB khi chủ đề cha đã bị xóa'
    )
  }
})

test('Admin Vocabs 6.4: POST /api/admin/vocabularies (single & batch) blocks soft-deleted topic with 409 and works for active topic', async () => {
  const { fake, loader } = createVocabTestEnv()
  const { POST } = loader.load('@/app/api/admin/vocabularies/route')

  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer admin-token',
  }

  // Single insert vào chủ đề đã xóa -> 409
  const blockedSingle = await POST(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        topic_id: TOPIC_DELETED_ID,
        word: 'Từ mới',
        meaning: 'Ý nghĩa',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      }),
    })
  )
  assert.equal(blockedSingle.status, 409)
  assert.equal((await blockedSingle.json()).error, 'Chủ đề này đã bị xóa')

  // Batch insert vào chủ đề đã xóa -> 409
  const blockedBatch = await POST(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        topic_id: TOPIC_DELETED_ID,
        items: [{ word: 'Từ batch', meaning: 'Nghĩa batch', video_url: '' }],
      }),
    })
  )
  assert.equal(blockedBatch.status, 409)
  assert.equal((await blockedBatch.json()).error, 'Chủ đề này đã bị xóa')

  // Single insert vào chủ đề đang hoạt động -> 201
  const okSingle = await POST(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        topic_id: TOPIC_ACTIVE_ID,
        word: 'Tạm biệt',
        meaning: 'Lời chào chia tay',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      }),
    })
  )
  assert.equal(okSingle.status, 201)
  const okSingleBody = await okSingle.json()
  assert.equal(okSingleBody.data.word, 'Tạm biệt')
  assert.equal(okSingleBody.data.is_deleted, false)
  assert.ok(okSingleBody.data.video_url.includes('/embed/dQw4w9WgXcQ'))

  // Batch insert vào chủ đề đang hoạt động -> 201
  const okBatch = await POST(
    new NextRequest('http://localhost/api/admin/vocabularies', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        topic_id: TOPIC_ACTIVE_ID,
        items: [
          { word: 'Mẹ', meaning: 'Người mẹ', video_url: '' },
          { word: 'Bố', meaning: 'Người bố', video_url: 'https://youtu.be/dQw4w9WgXcQ' },
        ],
      }),
    })
  )
  assert.equal(okBatch.status, 201)
  assert.equal((await okBatch.json()).count, 2)
  assert.ok(fake.state.vocabularies.some((v) => v.word === 'Mẹ'))
  assert.ok(fake.state.vocabularies.some((v) => v.word === 'Bố'))
})

test('Admin Vocabs 6.5: GET /api/admin/topics and /api/admin/vocabularies return active + deleted rows & support filters', async () => {
  const { loader } = createVocabTestEnv()
  const topicsRoute = loader.load('@/app/api/admin/topics/route')
  const vocabsRoute = loader.load('@/app/api/admin/vocabularies/route')

  const headers = { Authorization: 'Bearer admin-token' }

  const allTopicsRes = await topicsRoute.GET(
    new NextRequest('http://localhost/api/admin/topics', { headers })
  )
  assert.equal(allTopicsRes.status, 200)
  const allTopics = (await allTopicsRes.json()).data
  assert.equal(allTopics.length, 2)
  assert.equal(allTopics.some((t) => t.id === TOPIC_DELETED_ID && t.is_deleted === true), true)

  const singleTopicRes = await topicsRoute.GET(
    new NextRequest(`http://localhost/api/admin/topics?id=${TOPIC_DELETED_ID}`, { headers })
  )
  assert.equal(singleTopicRes.status, 200)
  assert.equal((await singleTopicRes.json()).data.id, TOPIC_DELETED_ID)

  const allVocabsRes = await vocabsRoute.GET(
    new NextRequest('http://localhost/api/admin/vocabularies', { headers })
  )
  assert.equal(allVocabsRes.status, 200)
  const allVocabs = (await allVocabsRes.json()).data
  assert.equal(allVocabs.length, 4)

  const filteredVocabsRes = await vocabsRoute.GET(
    new NextRequest(`http://localhost/api/admin/vocabularies?topicId=${TOPIC_ACTIVE_ID}`, {
      headers,
    })
  )
  assert.equal(filteredVocabsRes.status, 200)
  const filteredVocabs = (await filteredVocabsRes.json()).data
  assert.equal(filteredVocabs.length, 2)
  assert.ok(filteredVocabs.every((v) => v.topic_id === TOPIC_ACTIVE_ID))
})

test('Admin Vocabs 6.6: AdminPage UI soft-deletes/restores via API, marks deleted-topic vocabs as deleted & blocks restore with error toast', async () => {
  const globals = setupBrowserGlobals()
  const prevFetch = globalThis.fetch
  try {
    const { fake, loader } = createVocabTestEnv()
    const { mockFetch, calls } = wireMockFetchToAdminRoutes(loader)
    globalThis.fetch = mockFetch

    const mockRouter = { push() {}, replace() {}, refresh() {} }
    const harness = createComponentHarness({
      '@/lib/supabaseClient': { supabase: fake.supabase },
      'next/navigation': {
        useRouter: () => mockRouter,
      },
      'qrcode.react': { QRCodeCanvas: () => null },
      '@/app/components/ImageDropzone': { default: () => null },
      '@/app/components/ImportExcelModal': { default: () => null },
    })

    const { default: AdminPage } = harness.loader.load('@/app/admin/page')
    const view = harness.mount(AdminPage)
    await view.flush(40)

    const findRowByWord = (word) =>
      view.findAll((n) => n.type === 'tr' && extractText(n).includes(word))[0]

    const findRowToggleButton = (row) =>
      view
        .findAll((n) => n.type === 'button')
        .find(
          (btn) =>
            extractText(row).includes(extractText(btn)) &&
            (extractText(btn).includes('Xóa') || extractText(btn).includes('Khôi phục')) &&
            // ensure button is inside this exact row
            (function contains(node, target) {
              if (!node || typeof node !== 'object') return false
              if (node === target) return true
              return (node.children || []).some((c) => contains(c, target))
            })(row, btn)
        )

    // 1. Trạng thái ban đầu:
    // - "Xin chào" (chủ đề mở, is_deleted=false) -> Đang hiển thị + nút Xóa
    // - "Cảm ơn" (chủ đề mở, is_deleted=true) -> Đã xóa mềm + nút Khôi phục
    // - "Con mèo" (chủ đề ĐÃ XÓA, is_deleted=false) -> Đã xóa mềm + Chủ đề đã xóa + nút Khôi phục (KHÔNG hiện Đang hiển thị!)
    // - "Con chó" (chủ đề ĐÃ XÓA, is_deleted=true) -> Đã xóa mềm + Chủ đề đã xóa + nút Khôi phục
    const rowXinChao = findRowByWord('Xin chào')
    assert.ok(extractText(rowXinChao).includes('Đang hiển thị'))
    assert.ok(extractText(findRowToggleButton(rowXinChao)).includes('Xóa'))

    const rowCamOn = findRowByWord('Cảm ơn')
    assert.ok(extractText(rowCamOn).includes('Đã xóa mềm'))
    assert.ok(!extractText(rowCamOn).includes('Chủ đề đã xóa'))
    assert.ok(extractText(findRowToggleButton(rowCamOn)).includes('Khôi phục'))

    const rowConMeo = findRowByWord('Con mèo')
    assert.ok(extractText(rowConMeo).includes('Đã xóa mềm'))
    assert.ok(extractText(rowConMeo).includes('Chủ đề đã xóa'))
    assert.ok(!extractText(rowConMeo).includes('Đang hiển thị'))
    assert.ok(extractText(findRowToggleButton(rowConMeo)).includes('Khôi phục'))

    // 2. Ấn Xóa "Xin chào" -> gọi PATCH /api/admin/vocabularies (không gọi client supabase update)
    const clientUpdatesBefore = fake.state.queryLogs.filter(
      (q) => q.roleContext === 'client' && q.table === 'vocabularies' && q.type === 'update'
    ).length

    await findRowToggleButton(rowXinChao).props.onClick()
    await view.flush(40)

    const clientUpdatesAfter = fake.state.queryLogs.filter(
      (q) => q.roleContext === 'client' && q.table === 'vocabularies' && q.type === 'update'
    ).length
    assert.equal(clientUpdatesAfter, clientUpdatesBefore, 'Không được gọi supabase client update trực tiếp')
    assert.ok(
      calls.some((c) => c.url === '/api/admin/vocabularies' && c.method === 'PATCH'),
      'Phải gọi PATCH /api/admin/vocabularies'
    )
    assert.equal(fake.state.vocabularies.find((v) => v.id === VOCAB_ACTIVE_ID).is_deleted, true)
    assert.ok(extractText(findRowByWord('Xin chào')).includes('Đã xóa mềm'))
    assert.ok(extractText(findRowToggleButton(findRowByWord('Xin chào'))).includes('Khôi phục'))

    // 3. Ấn Khôi phục "Xin chào" (chủ đề đang mở) -> khôi phục thành công
    await findRowToggleButton(findRowByWord('Xin chào')).props.onClick()
    await view.flush(40)
    assert.equal(fake.state.vocabularies.find((v) => v.id === VOCAB_ACTIVE_ID).is_deleted, false)
    assert.ok(extractText(findRowByWord('Xin chào')).includes('Đang hiển thị'))

    // 4. Ấn Khôi phục "Con mèo" (thuộc chủ đề đã bị xóa) -> không khôi phục & báo lỗi "Chủ đề này đã bị xóa"
    const patchCountBeforeBlocked = calls.filter(
      (c) => c.url === '/api/admin/vocabularies' && c.method === 'PATCH'
    ).length
    await findRowToggleButton(findRowByWord('Con mèo')).props.onClick()
    await view.flush(40)

    assert.equal(
      calls.filter((c) => c.url === '/api/admin/vocabularies' && c.method === 'PATCH').length,
      patchCountBeforeBlocked,
      'Chặn ngay trên client không gọi PATCH khi chủ đề đã xóa'
    )
    assert.ok(
      view.text().includes('Chủ đề này đã bị xóa'),
      'Phải hiển thị thông báo lỗi "Chủ đề này đã bị xóa"'
    )
    assert.ok(extractText(findRowByWord('Con mèo')).includes('Đã xóa mềm'))

    // 5. Chuyển sang Tab Chủ đề -> xóa mềm "Chủ đề Đang Mở" -> quay lại Tab Từ vựng:
    //    "Xin chào" phải tự chuyển sang Đã xóa mềm + Chủ đề đã xóa và không thể khôi phục!
    const topicsTabBtn = view
      .findAll((n) => n.type === 'button')
      .find((b) => extractText(b).includes('Chủ đề ('))
    topicsTabBtn.props.onClick()
    await view.flush(30)

    const softDeleteTopicBtn = view
      .findAll((n) => n.type === 'button')
      .find((b) => extractText(b).includes('Xóa mềm') && b.props.title === 'Xóa mềm chủ đề này')
    assert.ok(softDeleteTopicBtn, 'Tìm thấy nút Xóa mềm chủ đề')
    await softDeleteTopicBtn.props.onClick()
    await view.flush(40)

    const vocabTabBtn = view
      .findAll((n) => n.type === 'button')
      .find((b) => extractText(b).includes('Từ vựng ('))
    vocabTabBtn.props.onClick()
    await view.flush(30)

    const rowXinChaoAfterTopicDelete = findRowByWord('Xin chào')
    assert.ok(extractText(rowXinChaoAfterTopicDelete).includes('Đã xóa mềm'))
    assert.ok(extractText(rowXinChaoAfterTopicDelete).includes('Chủ đề đã xóa'))
    assert.ok(!extractText(rowXinChaoAfterTopicDelete).includes('Đang hiển thị'))

    // Lọc theo trạng thái "Đang hiển thị" -> 0 kết quả khi cả 2 chủ đề đều đã xóa
    const statusSelect = view
      .findAll((n) => n.type === 'select')
      .find((s) => extractText(s).includes('Mọi trạng thái'))
    statusSelect.props.onChange({ target: { value: 'ACTIVE' } })
    await view.flush(20)
    assert.ok(
      view.text().includes('Không tìm thấy từ vựng nào'),
      'Bộ lọc Đang hiển thị không được hiện từ vựng thuộc chủ đề đã xóa'
    )

    // Lọc theo trạng thái "Đã xóa mềm" -> hiển thị đủ cả 4 từ
    const statusSelectAgain = view
      .findAll((n) => n.type === 'select')
      .find((s) => extractText(s).includes('Mọi trạng thái'))
    statusSelectAgain.props.onChange({ target: { value: 'DELETED' } })
    await view.flush(20)
    assert.ok(findRowByWord('Xin chào'))
    assert.ok(findRowByWord('Cảm ơn'))
    assert.ok(findRowByWord('Con mèo'))
    assert.ok(findRowByWord('Con chó'))

    // 6. Khôi phục lại "Chủ đề Đang Mở" -> "Xin chào" trở lại Đang hiển thị, "Cảm ơn" vẫn Đã xóa mềm và khôi phục được!
    view
      .findAll((n) => n.type === 'button')
      .find((b) => extractText(b).includes('Chủ đề ('))
      .props.onClick()
    await view.flush(20)

    const restoreTopicBtns = view
      .findAll((n) => n.type === 'button')
      .filter((b) => extractText(b).includes('Khôi phục') && b.props.title === 'Khôi phục chủ đề này')
    assert.equal(restoreTopicBtns.length, 2)
    await restoreTopicBtns[0].props.onClick() // Chủ đề Đang Mở là item đầu tiên theo created_at
    await view.flush(40)

    view
      .findAll((n) => n.type === 'button')
      .find((b) => extractText(b).includes('Từ vựng ('))
      .props.onClick()
    await view.flush(20)

    // Đưa statusFilter về ALL
    view
      .findAll((n) => n.type === 'select')
      .find((s) => extractText(s).includes('Mọi trạng thái'))
      .props.onChange({ target: { value: 'ALL' } })
    await view.flush(20)

    assert.ok(extractText(findRowByWord('Xin chào')).includes('Đang hiển thị'))
    assert.ok(extractText(findRowByWord('Cảm ơn')).includes('Đã xóa mềm'))
    assert.ok(!extractText(findRowByWord('Cảm ơn')).includes('Chủ đề đã xóa'))

    // Giờ khôi phục "Cảm ơn" phải thành công!
    await findRowToggleButton(findRowByWord('Cảm ơn')).props.onClick()
    await view.flush(40)
    assert.equal(
      fake.state.vocabularies.find((v) => v.id === VOCAB_DELETED_IN_ACTIVE_TOPIC_ID).is_deleted,
      false
    )
    assert.ok(extractText(findRowByWord('Cảm ơn')).includes('Đang hiển thị'))

    view.unmount()
  } finally {
    globalThis.fetch = prevFetch
    globals.restore()
  }
})

test('Admin Vocabs 6.7: AdminTopicDetailPage marks vocabs as deleted when topic is deleted & blocks restore with error toast', async () => {
  const globals = setupBrowserGlobals()
  const prevFetch = globalThis.fetch
  try {
    const { fake, loader } = createVocabTestEnv()
    const { mockFetch } = wireMockFetchToAdminRoutes(loader)
    globalThis.fetch = mockFetch

    const mockRouter = { push() {}, replace() {}, refresh() {} }
    const harness = createComponentHarness({
      '@/lib/supabaseClient': { supabase: fake.supabase },
      'next/navigation': {
        useRouter: () => mockRouter,
      },
      '@/app/components/ImageDropzone': { default: () => null },
      '@/app/components/ImportExcelModal': { default: () => null },
    })

    const { default: AdminTopicDetailPage } = harness.loader.load('@/app/admin/topics/[id]/page')
    const view = harness.mount(AdminTopicDetailPage, {
      params: { id: TOPIC_DELETED_ID },
    })
    await view.flush(40)

    const rowConMeo = view.findAll((n) => n.type === 'tr' && extractText(n).includes('Con mèo'))[0]
    assert.ok(rowConMeo, 'Hiển thị từ Con mèo trong trang chi tiết chủ đề đã xóa')
    assert.ok(extractText(rowConMeo).includes('Đã xóa mềm'))
    assert.ok(extractText(rowConMeo).includes('Chủ đề đã xóa'))
    assert.ok(!extractText(rowConMeo).includes('Đang hiển thị'))

    const restoreBtn = view
      .findAll((n) => n.type === 'button')
      .find(
        (b) =>
          extractText(b).includes('Khôi phục') &&
          b.props.title === 'Không thể khôi phục vì chủ đề này đã bị xóa'
      )
    assert.ok(restoreBtn, 'Phải hiển thị nút Khôi phục với cảnh báo chủ đề đã bị xóa')
    await restoreBtn.props.onClick()
    await view.flush(30)

    assert.ok(
      view.text().includes('Chủ đề này đã bị xóa'),
      'Trang chi tiết chủ đề cũng phải báo lỗi "Chủ đề này đã bị xóa" khi bấm Khôi phục'
    )

    view.unmount()
  } finally {
    globalThis.fetch = prevFetch
    globals.restore()
  }
})

test('Admin Vocabs 6.8: VideoQuizModal distractor pool filters out vocabularies under soft-deleted topics', async () => {
  const globals = setupBrowserGlobals()
  try {
    const { fake } = createVocabTestEnv()
    const harness = createComponentHarness({
      '@/lib/supabaseClient': { supabase: fake.supabase },
    })

    const { default: VideoQuizModal } = harness.loader.load('@/app/components/VideoQuizModal')
    const view = harness.mount(VideoQuizModal, {
      isOpen: true,
      onClose() {},
      topicTitle: 'Chủ đề Đang Mở',
      vocabularies: [
        {
          id: VOCAB_ACTIVE_ID,
          word: 'Xin chào',
          meaning: 'Lời chào cơ bản',
          video_url: 'https://www.youtube.com/embed/hLEQuuht_wI',
        },
      ],
    })
    await view.flush(40)

    const quizText = view.text()
    assert.equal(
      quizText.includes('Con mèo'),
      false,
      'Từ vựng thuộc chủ đề đã xóa mềm không được xuất hiện làm đáp án nhiễu trong Quiz'
    )
    assert.ok(
      fake.state.queryLogs.some(
        (q) =>
          q.table === 'vocabularies' &&
          q.filters.some((f) => f.col === 'topics.is_deleted' && f.val === false)
      ),
      'VideoQuizModal phải lọc topics.is_deleted = false khi truy vấn danh sách nhiễu'
    )

    view.unmount()
  } finally {
    globals.restore()
  }
})
