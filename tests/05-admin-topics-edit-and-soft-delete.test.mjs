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
const TOPIC_FREE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TOPIC_VIP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const MISSING_UUID = '99999999-9999-4999-8999-999999999999'

function createTopicsTestEnv(overrides = {}) {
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
        id: TOPIC_FREE_ID,
        title: 'Chủ đề 1: Chào hỏi cơ bản',
        description: 'Các mẫu câu chào hỏi hằng ngày',
        is_free: true,
        is_deleted: false,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: TOPIC_VIP_ID,
        title: 'Chủ đề 2: Động vật quanh em',
        description: 'Ký hiệu tên các loài động vật',
        is_free: false,
        is_deleted: false,
        created_at: '2026-01-02T00:00:00Z',
      },
    ],
    vocabularies: [
      {
        id: 'v-free-1',
        topic_id: TOPIC_FREE_ID,
        word: 'Xin chào',
        meaning: 'Lời chào thông dụng',
        description: 'Vẫy tay nhẹ',
        video_url: 'https://www.youtube.com/watch?v=hLEQuuht_wI',
        is_deleted: false,
        created_at: '2026-01-01T01:00:00Z',
      },
      {
        id: 'v-free-deleted',
        topic_id: TOPIC_FREE_ID,
        word: 'Từ đã ẩn riêng',
        meaning: 'Từ này đã xóa mềm riêng từ trước',
        description: null,
        video_url: 'https://www.youtube.com/watch?v=YSPRe4TeTxw',
        is_deleted: true,
        created_at: '2026-01-01T02:00:00Z',
      },
      {
        id: 'v-vip-1',
        topic_id: TOPIC_VIP_ID,
        word: 'Con mèo',
        meaning: 'Loài mèo quen thuộc',
        description: 'Vuốt ria mèo',
        video_url: 'https://www.youtube.com/watch?v=vipCatVideo',
        is_deleted: false,
        created_at: '2026-01-02T01:00:00Z',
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

test('Admin Topics 5.1: PATCH /api/admin/topics enforces Admin JWT auth (401/403)', async () => {
  const { loader } = createTopicsTestEnv()
  const { PATCH } = loader.load('@/app/api/admin/topics/route')

  const noAuth = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: TOPIC_FREE_ID, title: 'Tên mới' }),
    })
  )
  assert.equal(noAuth.status, 401)

  const userAuth = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer user-token',
      },
      body: JSON.stringify({ id: TOPIC_FREE_ID, title: 'Tên mới' }),
    })
  )
  assert.equal(userAuth.status, 403)
})

test('Admin Topics 5.2: PATCH /api/admin/topics validates JSON, UUID, title, boolean fields & 404', async () => {
  const { loader } = createTopicsTestEnv()
  const { PATCH } = loader.load('@/app/api/admin/topics/route')

  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer admin-token',
  }

  // Invalid JSON
  const badJson = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: '{invalid-json',
    })
  )
  assert.equal(badJson.status, 400)

  // Invalid UUID
  const badUuid = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: 'not-a-uuid', title: 'Chủ đề mới' }),
    })
  )
  assert.equal(badUuid.status, 400)

  // Empty / whitespace title
  const emptyTitle = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID, title: '    ' }),
    })
  )
  assert.equal(emptyTitle.status, 400)

  // Too long title (> 200 chars)
  const longTitle = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID, title: 'A'.repeat(201) }),
    })
  )
  assert.equal(longTitle.status, 400)

  // Invalid boolean type for is_deleted / is_free
  const badDeleted = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID, is_deleted: 'true' }),
    })
  )
  assert.equal(badDeleted.status, 400)

  const badFree = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID, is_free: 1 }),
    })
  )
  assert.equal(badFree.status, 400)

  // Empty update payload (no updatable fields)
  const noFields = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID }),
    })
  )
  assert.equal(noFields.status, 400)

  // Missing topic ID -> 404
  const notFound = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: MISSING_UUID, title: 'Không tồn tại' }),
    })
  )
  assert.equal(notFound.status, 404)
})

test('Admin Topics 5.3: PATCH /api/admin/topics edits title/description/is_free and soft-deletes/restores without mutating vocabularies', async () => {
  const { fake, loader } = createTopicsTestEnv()
  const { PATCH } = loader.load('@/app/api/admin/topics/route')

  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer admin-token',
  }

  // 1. Sửa tên, mô tả (rỗng -> null) và chuyển sang VIP
  const editRes = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        id: TOPIC_FREE_ID,
        title: '  Chủ đề 1: Giao tiếp cơ bản (Mới)  ',
        description: '   ',
        is_free: false,
      }),
    })
  )
  assert.equal(editRes.status, 200)
  const editBody = await editRes.json()
  assert.equal(editBody.success, true)
  assert.equal(editBody.data.title, 'Chủ đề 1: Giao tiếp cơ bản (Mới)')
  assert.equal(editBody.data.description, null)
  assert.equal(editBody.data.is_free, false)
  assert.equal(editBody.data.is_deleted, false)

  // 2. Xóa mềm chủ đề -> topics.is_deleted = true, vocabularies bên trong giữ nguyên trạng thái riêng
  const softDelRes = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID, is_deleted: true }),
    })
  )
  assert.equal(softDelRes.status, 200)
  const softDelBody = await softDelRes.json()
  assert.equal(softDelBody.data.is_deleted, true)

  const vActive = fake.state.vocabularies.find((v) => v.id === 'v-free-1')
  const vDeleted = fake.state.vocabularies.find((v) => v.id === 'v-free-deleted')
  assert.equal(vActive.is_deleted, false, 'Xóa mềm chủ đề không được ghi đè vocabularies.is_deleted')
  assert.equal(vDeleted.is_deleted, true, 'Từ vựng đã xóa mềm riêng phải giữ nguyên is_deleted = true')

  // 3. Khôi phục chủ đề -> topics.is_deleted = false, trạng thái từ vựng bên trong bảo toàn nguyên vẹn
  const restoreRes = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ id: TOPIC_FREE_ID, is_deleted: false }),
    })
  )
  assert.equal(restoreRes.status, 200)
  const restoreBody = await restoreRes.json()
  assert.equal(restoreBody.data.is_deleted, false)
  assert.equal(fake.state.vocabularies.find((v) => v.id === 'v-free-1').is_deleted, false)
  assert.equal(fake.state.vocabularies.find((v) => v.id === 'v-free-deleted').is_deleted, true)
})

test('Admin Topics 5.4: PATCH /api/admin/topics returns clear 500 error if DB migration 003 has not been applied (PG 42703)', async () => {
  const { fake, loader } = createTopicsTestEnv()
  fake.state.hooks.failTopicsMissingIsDeleted = true
  const { PATCH } = loader.load('@/app/api/admin/topics/route')

  const res = await PATCH(
    new NextRequest('http://localhost/api/admin/topics', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token',
      },
      body: JSON.stringify({ id: TOPIC_FREE_ID, is_deleted: true }),
    })
  )

  assert.equal(res.status, 500)
  const body = await res.json()
  assert.match(body.error, /003_topics_soft_delete\.sql/)
})

test('Admin Topics 5.5: Header search hides vocabularies under a soft-deleted topic and shows them again after restore', async () => {
  const globals = setupBrowserGlobals()
  try {
    const { fake } = createTopicsTestEnv()
    // Đánh dấu TOPIC_FREE_ID là đã xóa mềm
    fake.state.topics.find((t) => t.id === TOPIC_FREE_ID).is_deleted = true

    const harness = createComponentHarness({
      '@/lib/supabaseClient': { supabase: fake.supabase },
      '@/lib/authUtils': { logoutUser: async () => {} },
      'next/navigation': {
        useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
        usePathname: () => '/',
        useSearchParams: () => new URLSearchParams(),
      },
    })

    const { default: Header } = harness.loader.load('@/app/components/Header')
    const view = harness.mount(Header)
    await view.flush()

    const findSearchInput = () =>
      view
        .findAll((node) => node.type === 'input' && typeof node.props?.placeholder === 'string')
        .find((node) => node.props.placeholder.includes('Tìm'))

    const searchInput = findSearchInput()
    assert.ok(searchInput, 'Tìm thấy ô tìm kiếm trên Header')

    // Tìm "Xin chào" (thuộc chủ đề đã xóa mềm) -> không được trả về kết quả
    searchInput.props.onChange({ target: { value: 'Xin chào' } })
    await view.flush(360)

    const bodyTextWhenDeleted = view.text()
    assert.equal(
      bodyTextWhenDeleted.includes('Lời chào thông dụng'),
      false,
      'Từ vựng thuộc chủ đề đã xóa mềm phải bị ẩn khỏi tìm kiếm Header'
    )

    // Khôi phục chủ đề và tìm lại -> phải hiển thị trở lại
    fake.state.topics.find((t) => t.id === TOPIC_FREE_ID).is_deleted = false
    findSearchInput().props.onChange({ target: { value: 'Xin' } })
    await view.flush(360)

    const bodyTextWhenRestored = view.text()
    assert.equal(
      bodyTextWhenRestored.includes('Xin chào'),
      true,
      'Sau khi khôi phục chủ đề, từ vựng phải tìm kiếm được trở lại'
    )

    view.unmount()
  } finally {
    globals.restore()
  }
})

test('Admin Topics 5.6: Direct URL access to soft-deleted topic on /topics/[id] and /practice/[topicId] blocks content cleanly', async () => {
  const { fake } = createTopicsTestEnv()
  fake.state.topics.find((t) => t.id === TOPIC_FREE_ID).is_deleted = true

  // 1. /topics/[id] trả initialTopic = null và initialVocabularies = []
  let capturedTopicDetailProps = null
  const topicPageLoader = createProjectLoader({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    '@/app/components/TopicDetailView': {
      default: (props) => {
        capturedTopicDetailProps = props
        return null
      },
    },
  })
  const { default: TopicDetailPage } = topicPageLoader.load('@/app/topics/[id]/page')
  const topicElement = await TopicDetailPage({ params: Promise.resolve({ id: TOPIC_FREE_ID }) })
  // React element props
  const resolvedProps = capturedTopicDetailProps || topicElement?.props
  assert.equal(resolvedProps.initialTopic, null, 'Chủ đề đã xóa mềm phải trả initialTopic = null')
  assert.deepEqual(resolvedProps.initialVocabularies, [], 'Chủ đề đã xóa mềm không được trả từ vựng')
  assert.equal(
    resolvedProps.otherTopics.some((t) => t.id === TOPIC_FREE_ID),
    false,
    'otherTopics không được chứa chủ đề đã xóa mềm'
  )

  // 2. /practice/[topicId] gọi redirect('/practice') khi chủ đề đã xóa mềm
  let redirectedTo = null
  const practicePageLoader = createProjectLoader({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    '@/app/components/PracticeView': { default: () => null },
    'next/navigation': {
      redirect: (target) => {
        redirectedTo = target
        throw new Error(`NEXT_REDIRECT:${target}`)
      },
    },
  })
  const { default: PracticeByTopicPage } = practicePageLoader.load('@/app/practice/[topicId]/page')

  await assert.rejects(
    () => PracticeByTopicPage({ params: Promise.resolve({ topicId: TOPIC_FREE_ID }) }),
    /NEXT_REDIRECT:\/practice/
  )
  assert.equal(redirectedTo, '/practice')
})

test('Admin Topics 5.7: All 9 student-facing topic query sites filter is_deleted = false & migration SQL exists', () => {
  const migrationPath = path.join(PROJECT_ROOT, 'supabase/migrations/003_topics_soft_delete.sql')
  const migrationSql = fs.readFileSync(migrationPath, 'utf8')
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false/i)

  const studentQueryFiles = [
    'app/page.tsx',
    'app/topics/page.tsx',
    'app/topics/[id]/page.tsx',
    'app/components/TopicsGrid.tsx',
    'app/practice/page.tsx',
    'app/practice/[topicId]/page.tsx',
    'app/quiz/page.tsx',
    'app/profile/page.tsx',
  ]

  for (const relPath of studentQueryFiles) {
    const content = fs.readFileSync(path.join(PROJECT_ROOT, relPath), 'utf8')
    assert.match(
      content,
      /\.eq\(['"]is_deleted['"],\s*false\)/,
      `${relPath} phải lọc .eq('is_deleted', false) khi truy vấn topics`
    )
  }

  const headerContent = fs.readFileSync(path.join(PROJECT_ROOT, 'app/components/Header.tsx'), 'utf8')
  assert.match(
    headerContent,
    /\.eq\(['"]topics\.is_deleted['"],\s*false\)/,
    'Header.tsx phải lọc topics.is_deleted = false khi tìm kiếm từ vựng'
  )
})
