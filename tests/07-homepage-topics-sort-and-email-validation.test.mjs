import test from 'node:test'
import assert from 'node:assert/strict'
import { createProjectLoader } from './helpers/ts-loader.mjs'
import { createFakeSupabase } from './helpers/fake-supabase.mjs'
import { createComponentHarness, extractText, setupBrowserGlobals } from './helpers/react-harness.mjs'

test('Stage 7.1: sortTopics sorts Chủ đề 1, 2, 3, 4, 10 numerically even when created_at timestamps match', () => {
  const loader = createProjectLoader()
  const { extractTopicOrder, sortTopics } = loader.load('@/lib/utils')

  assert.equal(extractTopicOrder('Chủ đề 1: Bảng Chữ Cái'), 1)
  assert.equal(extractTopicOrder('Chủ đề 02: Gia đình'), 2)
  assert.equal(extractTopicOrder('Chu de 10 - Truong hoc'), 10)
  assert.equal(extractTopicOrder('3. Vườn quả'), 3)
  assert.equal(extractTopicOrder('Chủ đề tổng hợp'), null)

  const sameTimestamp = '2026-10-16T11:35:32.330904+00:00'
  const rawTopics = [
    { id: 't2', title: 'Chủ đề 2: Gia đình', created_at: sameTimestamp },
    { id: 't10', title: 'Chủ đề 10: Nghề nghiệp', created_at: '2026-12-01T00:00:00Z' },
    { id: 't3', title: 'Chủ đề 3: Vườn quả', created_at: sameTimestamp },
    { id: 't1', title: 'Chủ đề 1: Bảng Chữ Cái', created_at: sameTimestamp },
    { id: 't4', title: 'Chủ đề 4: Động vật', created_at: '2026-11-30T13:11:43.308211+00:00' },
    { id: 't-extra', title: 'Mở rộng giao tiếp', created_at: '2026-10-01T00:00:00Z' },
  ]

  const sorted = sortTopics(rawTopics)
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['t1', 't2', 't3', 't4', 't10', 't-extra']
  )
  // Does not mutate input array
  assert.equal(rawTopics[0].id, 't2')
})

test('Stage 7.2: Homepage RoadmapSection hides category filter tabs and renders topics ordered 1 -> 2 -> 3 -> 4', async () => {
  const globals = setupBrowserGlobals()
  const fake = createFakeSupabase({ currentUser: null })
  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: fake.supabase },
  })

  try {
    const RoadmapSection = harness.loader.load('@/app/components/landing/RoadmapSection').default
    const sameTs = '2026-10-16T11:35:32.330904+00:00'
    const unsortedTopics = [
      { id: '2', title: 'Chủ đề 2: Gia đình', is_free: false, created_at: sameTs },
      { id: '3', title: 'Chủ đề 3: Vườn quả', is_free: false, created_at: sameTs },
      { id: '1', title: 'Chủ đề 1: Bảng Chữ Cái', is_free: true, created_at: sameTs },
      { id: '4', title: 'Chủ đề 4: Động vật', is_free: false, created_at: '2026-11-30T13:11:43Z' },
    ]

    const view = harness.mount(RoadmapSection, { initialTopics: unsortedTopics })
    await view.flush()

    const fullText = view.text()
    // Category filter labels from homepage must be gone
    assert.equal(fullText.includes('Tất cả'), false, 'Không được hiển thị nút lọc "Tất cả"')
    assert.equal(fullText.includes('Giao tiếp'), false, 'Không được hiển thị nút lọc "Giao tiếp"')
    assert.equal(
      fullText.includes('Con người & cảm xúc'),
      false,
      'Không được hiển thị nút lọc "Con người & cảm xúc"'
    )
    assert.equal(
      fullText.includes('Đời sống hằng ngày'),
      false,
      'Không được hiển thị nút lọc "Đời sống hằng ngày"'
    )

    // Headings inside cards must appear in exact order 1, 2, 3, 4
    const cardTitles = view
      .findAll((node) => node.type === 'h3')
      .map((node) => extractText(node).trim())

    assert.deepEqual(cardTitles, [
      'Chủ đề 1: Bảng Chữ Cái',
      'Chủ đề 2: Gia đình',
      'Chủ đề 3: Vườn quả',
      'Chủ đề 4: Động vật',
    ])

    view.unmount()
  } finally {
    globals.restore()
  }
})

test('Stage 7.3: validateRegistrationEmail catches Gmail typos & short usernames and translateAuthError translates Supabase errors', () => {
  const loader = createProjectLoader()
  const { validateRegistrationEmail, translateAuthError } = loader.load('@/lib/emailValidation')

  // Short Gmail (< 6 chars) like the bounced ngnu@gmail.com
  const shortGmail = validateRegistrationEmail('ngnu@gmail.com')
  assert.equal(shortGmail.valid, false)
  assert.match(shortGmail.error, /6 đến 30 ký tự/)

  // Domain typo like nvanduong620@gmai.com
  const domainTypo = validateRegistrationEmail('  NVanDuong620@GMAI.com  ')
  assert.equal(domainTypo.valid, false)
  assert.equal(domainTypo.suggestedEmail, 'nvanduong620@gmail.com')
  assert.match(domainTypo.error, /gõ nhầm/)

  // Valid emails pass and normalize
  const validGmail = validateRegistrationEmail('  NgNu28@Gmail.com ')
  assert.equal(validGmail.valid, true)
  assert.equal(validGmail.normalizedEmail, 'ngnu28@gmail.com')

  const validDottedGmail = validateRegistrationEmail('dxlbx.tq+handy@gmail.com')
  assert.equal(validDottedGmail.valid, true)
  assert.equal(validDottedGmail.normalizedEmail, 'dxlbx.tq+handy@gmail.com')

  // Non-gmail custom domains (short local-part is allowed outside gmail.com)
  const validCustom = validateRegistrationEmail('hi@handy.id.vn')
  assert.equal(validCustom.valid, true)
  assert.equal(validCustom.normalizedEmail, 'hi@handy.id.vn')

  // Error translation
  const unconfirmed = translateAuthError('Email not confirmed')
  assert.equal(unconfirmed.isUnconfirmed, true)
  assert.match(unconfirmed.text, /chưa được xác nhận/i)

  const rateLimited = translateAuthError('For security purposes, you can only request this after 45 seconds.')
  assert.equal(rateLimited.isRateLimited, true)
  assert.match(rateLimited.text, /45 giây/)
})

test('Stage 7.4: LoginPage blocks typo/short Gmail before signUp, catches empty identities, and supports resend on unconfirmed login', async () => {
  const globals = setupBrowserGlobals()
  globalThis.window.location = { origin: 'https://handy.id.vn' }
  const signUpCalls = []
  const resendCalls = []
  const mockSupabase = {
    auth: {
      async getSession() {
        return { data: { session: null }, error: null }
      },
      async signUp(payload) {
        signUpCalls.push(payload)
        return {
          data: { user: { id: 'u1', email: payload.email, identities: [] }, session: null },
          error: null,
        }
      },
      async signInWithPassword() {
        return { data: { user: null, session: null }, error: new Error('Email not confirmed') }
      },
      async resend(payload) {
        resendCalls.push(payload)
        return { data: {}, error: null }
      },
    },
  }

  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: mockSupabase },
    'next/navigation': {
      useRouter: () => ({ prefetch() {}, replace() {}, refresh() {}, push() {} }),
      useSearchParams: () => new URLSearchParams('mode=register'),
    },
  })

  try {
    const LoginPage = harness.loader.load('@/app/login/page').default
    const view = harness.mount(LoginPage)
    await view.flush()

    const getEmailInput = () =>
      view.findAll((n) => n.type === 'input' && n.props?.id === 'email')[0]
    const getPasswordInput = () =>
      view.findAll((n) => n.type === 'input' && n.props?.id === 'password')[0]
    const getForm = () => view.findAll((n) => n.type === 'form')[0]

    // 1. Short Gmail (ngnu@gmail.com) -> blocked client-side, 0 signUp calls
    getEmailInput().props.onChange({ target: { value: 'ngnu@gmail.com' } })
    getPasswordInput().props.onChange({ target: { value: '123456' } })
    await view.flush()
    await getForm().props.onSubmit({ preventDefault() {} })
    await view.flush()

    assert.equal(signUpCalls.length, 0, 'Gmail < 6 ký tự không được gọi signUp')
    assert.ok(view.text().includes('6 đến 30 ký tự'))

    // 2. Typo email (@gmai.com) -> blocked client-side, shows 1-click suggestion, 0 signUp calls
    getEmailInput().props.onChange({ target: { value: 'nvanduong620@gmai.com' } })
    await view.flush()
    await getForm().props.onSubmit({ preventDefault() {} })
    await view.flush()

    assert.equal(signUpCalls.length, 0, 'Email gõ nhầm đuôi @gmai.com không được gọi signUp')
    assert.ok(view.text().includes('Đổi thành nvanduong620@gmail.com'))

    // 3. Click suggestion button, then submit -> calls signUp with emailRedirectTo & catches empty identities
    const suggestBtn = view.findAll(
      (n) => n.type === 'button' && extractText(n).includes('nvanduong620@gmail.com')
    )[0]
    assert.ok(suggestBtn)
    suggestBtn.props.onClick()
    await view.flush()
    await getForm().props.onSubmit({ preventDefault() {} })
    await view.flush()

    assert.equal(signUpCalls.length, 1)
    assert.equal(signUpCalls[0].email, 'nvanduong620@gmail.com')
    assert.equal(signUpCalls[0].options?.emailRedirectTo, 'https://handy.id.vn/')
    assert.ok(
      view.text().includes('đã được đăng ký trước đó'),
      'Phải cảnh báo khi identities rỗng thay vì báo đã gửi mail'
    )

    // 4. Switch to login tab & fail with "Email not confirmed" -> shows Vietnamese message + resend button
    const loginTab = view.findAll(
      (n) => n.type === 'button' && n.props?.role === 'tab' && extractText(n) === 'Đăng nhập'
    )[0]
    loginTab.props.onClick()
    await view.flush()
    await getForm().props.onSubmit({ preventDefault() {} })
    await view.flush()

    assert.ok(view.text().includes('Email này chưa được xác nhận'))
    const resendBtn = view.findAll(
      (n) => n.type === 'button' && extractText(n).includes('Gửi lại email xác nhận')
    )[0]
    assert.ok(resendBtn, 'Phải hiển thị nút Gửi lại email xác nhận khi gặp lỗi Email not confirmed')
    await resendBtn.props.onClick()
    await view.flush()

    assert.equal(resendCalls.length, 1)
    assert.equal(resendCalls[0].email, 'nvanduong620@gmail.com')
    assert.equal(resendCalls[0].type, 'signup')
    assert.equal(resendCalls[0].options?.emailRedirectTo, 'https://handy.id.vn/')

    view.unmount()
  } finally {
    globals.restore()
  }
})
