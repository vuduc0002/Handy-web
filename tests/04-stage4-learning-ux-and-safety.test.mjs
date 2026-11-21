import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createProjectLoader, PROJECT_ROOT } from './helpers/ts-loader.mjs'
import { createFakeSupabase } from './helpers/fake-supabase.mjs'
import { createComponentHarness, setupBrowserGlobals } from './helpers/react-harness.mjs'

const require = createRequire(path.join(PROJECT_ROOT, 'package.json'))
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const USER_VIP_ID = '77777777-7777-4777-8777-777777777777'
const ADMIN_NO_VIP_ID = '88888888-8888-4888-8888-888888888888'

test('Stage 4.1: getEmbedYoutubeUrl sanitizes XSS schemes, prevents duplicate params & supports mp4/relative paths', () => {
  const loader = createProjectLoader()
  const { getEmbedYoutubeUrl } = loader.load('@/lib/utils')

  assert.equal(getEmbedYoutubeUrl(''), '')
  assert.equal(getEmbedYoutubeUrl('   '), '')
  assert.equal(getEmbedYoutubeUrl('javascript:alert(1)'), '')
  assert.equal(getEmbedYoutubeUrl('data:text/html,<script>'), '')
  assert.equal(getEmbedYoutubeUrl('vbscript:msgbox(1)'), '')
  assert.equal(getEmbedYoutubeUrl('ftp://example.com/v.mp4'), '')

  assert.equal(
    getEmbedYoutubeUrl('https://www.youtube.com/watch?v=hLEQuuht_wI'),
    'https://www.youtube.com/embed/hLEQuuht_wI?autoplay=1&rel=0&enablejsapi=1'
  )
  assert.equal(
    getEmbedYoutubeUrl('https://youtu.be/YSPRe4TeTxw'),
    'https://www.youtube.com/embed/YSPRe4TeTxw?autoplay=1&rel=0&enablejsapi=1'
  )
  assert.equal(
    getEmbedYoutubeUrl('https://youtube.com/shorts/abcdefghijk'),
    'https://www.youtube.com/embed/abcdefghijk?autoplay=1&rel=0&enablejsapi=1'
  )

  const alreadyEmbed = 'https://www.youtube.com/embed/hLEQuuht_wI?autoplay=1&enablejsapi=1'
  const parsed = new URL(getEmbedYoutubeUrl(alreadyEmbed))
  assert.equal(parsed.searchParams.getAll('autoplay').length, 1)
  assert.equal(parsed.searchParams.getAll('enablejsapi').length, 1)

  assert.equal(getEmbedYoutubeUrl('https://cdn.example.com/sign.mp4'), 'https://cdn.example.com/sign.mp4')
  assert.equal(getEmbedYoutubeUrl('/videos/hello.mp4'), '/videos/hello.mp4')
})

test('Stage 4.2: SSR Server Components prioritize free topic on /practice & block VIP vocabularies from RSC props', async () => {
  const fake = createFakeSupabase({
    topics: [
      { id: 't-vip-first', title: 'Chủ đề VIP 1', description: 'VIP', is_free: false, created_at: '2026-01-01' },
      { id: 't-free-second', title: 'Chủ đề Free 2', description: 'Free', is_free: true, created_at: '2026-01-02' },
    ],
    vocabularies: [
      { id: 'v-vip-1', topic_id: 't-vip-first', word: 'VIP Secret', meaning: 'Secret', video_url: 'https://youtu.be/secret12345', is_deleted: false },
      { id: 'v-free-1', topic_id: 't-free-second', word: 'Xin chào', meaning: 'Hello', video_url: 'https://youtu.be/hLEQuuht_wI', is_deleted: false },
    ],
  })

  const StubPracticeView = (props) => ({ type: 'div', props })
  const StubTopicDetailView = (props) => ({ type: 'div', props })

  const loader = createProjectLoader({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    '@/app/components/PracticeView': { __esModule: true, default: StubPracticeView },
    '@/app/components/TopicDetailView': { __esModule: true, default: StubTopicDetailView },
  })

  const PracticeGeneralPage = loader.load('@/app/practice/page').default
  const PracticeByTopicPage = loader.load('@/app/practice/[topicId]/page').default
  const TopicDetailPage = loader.load('@/app/topics/[id]/page').default

  const generalTree = await PracticeGeneralPage({ searchParams: Promise.resolve({}) })
  assert.equal(generalTree.props.children.props.topicId, 't-free-second')
  assert.equal(generalTree.props.children.props.initialTopic.is_free, true)
  assert.equal(generalTree.props.children.props.initialVocabularies.length, 1)
  assert.equal(generalTree.props.children.props.initialVocabularies[0].word, 'Xin chào')

  const generalVipTree = await PracticeGeneralPage({
    searchParams: Promise.resolve({ topicId: 't-vip-first' }),
  })
  assert.equal(generalVipTree.props.children.props.topicId, 't-vip-first')
  assert.deepEqual(generalVipTree.props.children.props.initialVocabularies, [])

  const practiceVipTree = await PracticeByTopicPage({ params: Promise.resolve({ topicId: 't-vip-first' }) })
  assert.deepEqual(practiceVipTree.props.children.props.initialVocabularies, [])

  const topicVipTree = await TopicDetailPage({ params: Promise.resolve({ id: 't-vip-first' }) })
  assert.deepEqual(topicVipTree.props.initialVocabularies, [])
})

test('Stage 4.3: Real React 19 SSR markup prevents VIP autoplay flash and empty/XSS iframes', () => {
  const fake = createFakeSupabase()
  const loader = createProjectLoader({
    react: React,
    'react/jsx-runtime': require('react/jsx-runtime'),
    '@/lib/supabaseClient': { supabase: fake.supabase },
    'next/navigation': {
      useRouter: () => ({ push() {}, replace() {} }),
      useSearchParams: () => new URLSearchParams(),
      usePathname: () => '/topics/t-vip',
    },
    'next/link': { __esModule: true, default: ({ href, children, ...p }) => React.createElement('a', { href, ...p }, children) },
    'next/dynamic': { __esModule: true, default: () => () => null },
    '@/lib/toast': { toast: { error() {}, success() {} } },
  })

  const TopicDetailView = loader.load('@/app/components/TopicDetailView').default
  const PracticeView = loader.load('@/app/components/PracticeView').default

  const topicSsrHtml = renderToStaticMarkup(
    React.createElement(TopicDetailView, {
      topicId: 't-vip',
      initialTopic: { id: 't-vip', title: 'VIP Topic', is_free: false },
      initialVocabularies: [],
      otherTopics: [],
    })
  )
  assert.ok(topicSsrHtml.includes('Đang kiểm tra quyền truy cập'))
  assert.ok(!topicSsrHtml.includes('<iframe'))
  assert.ok(!topicSsrHtml.includes('<video'))

  const emptyUrlHtml = renderToStaticMarkup(
    React.createElement(TopicDetailView, {
      topicId: 't-free',
      initialTopic: { id: 't-free', title: 'Free Topic', is_free: true },
      initialVocabularies: [
        { id: 'w1', topic_id: 't-free', word: 'Chào', meaning: 'Hi', description: null, video_url: '' },
      ],
      otherTopics: [],
    })
  )
  assert.ok(!emptyUrlHtml.includes('<iframe'))
  assert.ok(emptyUrlHtml.includes('Chưa có video minh họa cho từ này'))

  const practiceSsrHtml = renderToStaticMarkup(
    React.createElement(PracticeView, {
      topicId: 't-vip',
      initialTopic: { id: 't-vip', title: 'VIP Topic', is_free: false },
      initialVocabularies: [],
      allTopics: [{ id: 't-vip', title: 'VIP Topic', is_free: false }],
    })
  )
  assert.ok(practiceSsrHtml.includes('Đang kiểm tra quyền truy cập chủ đề VIP'))
  assert.ok(!practiceSsrHtml.includes('<iframe'))
  assert.ok(!practiceSsrHtml.includes('<video'))
})

test('Stage 4.4: TopicDetailView & VideoQuizModal never hang spinner on network error & guard invalid iframes', async () => {
  const globals = setupBrowserGlobals()
  const fake = createFakeSupabase()
  fake.state.networkErrorOnGetUser = new Error('Simulated network timeout')

  const toastErrors = []
  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    '@/lib/toast': { toast: { error: (m) => toastErrors.push(m), success() {} } },
    'next/navigation': {
      useRouter: () => ({ push() {}, replace() {} }),
      useSearchParams: () => new URLSearchParams(),
      usePathname: () => '/topics/t-vip',
    },
  })

  try {
    const TopicDetailView = harness.loader.load('@/app/components/TopicDetailView').default
    const vipView = harness.mount(TopicDetailView, {
      topicId: 't-vip',
      initialTopic: { id: 't-vip', title: 'Chủ đề VIP', is_free: false },
      initialVocabularies: [],
      otherTopics: [],
    })

    assert.ok(vipView.text().includes('Đang kiểm tra quyền truy cập'))
    await vipView.flush()

    assert.ok(!vipView.text().includes('Đang kiểm tra quyền truy cập...'))
    assert.ok(vipView.text().includes('Nội dung VIP'))
    assert.ok(toastErrors.length >= 1)
    vipView.unmount()

    const VideoQuizModal = harness.loader.load('@/app/components/VideoQuizModal').default
    const quizView = harness.mount(VideoQuizModal, {
      isOpen: true,
      onClose() {},
      topicTitle: 'Chủ đề test',
      vocabularies: [
        { id: 'v1', word: 'Xin chào', meaning: 'Hi', video_url: 'javascript:alert(1)' },
      ],
    })
    await quizView.flush()
    assert.equal(quizView.findAll((n) => n.type === 'iframe').length, 0)
    assert.ok(quizView.text().includes('Video câu hỏi không khả dụng'))
    quizView.unmount()
  } finally {
    globals.restore()
  }
})

test('Stage 4.5: PracticeView VIP sidebar sync, network error handling, empty VIP state (0 vocabs) & iframe guards', async () => {
  const globals = setupBrowserGlobals()
  const fake = createFakeSupabase({
    authUsers: [{ id: USER_VIP_ID, email: 'vip@handy.id.vn' }],
    profiles: [
      {
        id: USER_VIP_ID,
        email: 'vip@handy.id.vn',
        role: 'USER',
        is_premium: true,
        plan_type: '1y',
        vip_until: new Date(Date.now() + 86400000).toISOString(),
      },
    ],
    topics: [
      { id: 't-free', title: 'Miễn phí', is_free: true },
      { id: 't-vip-empty', title: 'VIP Rỗng', is_free: false },
    ],
    vocabularies: [],
    currentUser: { id: USER_VIP_ID, email: 'vip@handy.id.vn' },
  })

  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    'next/navigation': {
      useRouter: () => ({ push() {}, replace() {} }),
      useSearchParams: () => new URLSearchParams(),
      usePathname: () => '/practice/t-vip-empty',
    },
  })

  try {
    const PracticeView = harness.loader.load('@/app/components/PracticeView').default

    const emptyVipView = harness.mount(PracticeView, {
      topicId: 't-vip-empty',
      initialTopic: { id: 't-vip-empty', title: 'VIP Rỗng', is_free: false },
      initialVocabularies: [],
      allTopics: fake.state.topics,
    })
    await emptyVipView.flush()
    const emptyText = emptyVipView.text()
    assert.ok(emptyText.includes('Chủ đề này chưa có từ vựng để luyện tập'))
    assert.ok(!emptyText.includes('Thẻ 1/0'))
    assert.ok(emptyText.includes('Chưa có từ vựng'))
    const unlockedVipBadges = emptyVipView.findAll(
      (n) => n.type === 'span' && n.props?.title === 'Chủ đề VIP đã mở khóa'
    )
    assert.equal(unlockedVipBadges.length, 1)
    emptyVipView.unmount()

    const freeBadUrlView = harness.mount(PracticeView, {
      topicId: 't-free',
      initialTopic: { id: 't-free', title: 'Miễn phí', is_free: true },
      initialVocabularies: [
        { id: 'v-bad', word: 'Test No Video', meaning: 'Nghĩa', video_url: 'javascript:alert(1)' },
      ],
      allTopics: fake.state.topics,
    })
    await freeBadUrlView.flush()
    assert.equal(
      freeBadUrlView.findAll((n) => n.type === 'span' && n.props?.title === 'Chủ đề VIP đã mở khóa').length,
      1
    )

    const flipBtn = freeBadUrlView.findByText('Lật thẻ', 'button')[0]
    flipBtn.props.onClick()
    await freeBadUrlView.flush()
    assert.equal(freeBadUrlView.findAll((n) => n.type === 'iframe').length, 0)
    assert.ok(freeBadUrlView.text().includes('Chưa có video minh họa'))

    const quizModeBtn = freeBadUrlView.findByText('Chọn đáp án đúng', 'button')[0]
    quizModeBtn.props.onClick()
    await freeBadUrlView.flush()
    assert.equal(freeBadUrlView.findAll((n) => n.type === 'iframe').length, 0)
    assert.ok(freeBadUrlView.text().includes('Chưa có video minh họa'))
    freeBadUrlView.unmount()

    fake.state.networkErrorOnGetUser = new Error('Network error')
    const errView = harness.mount(PracticeView, {
      topicId: 't-vip-empty',
      initialTopic: { id: 't-vip-empty', title: 'VIP Rỗng', is_free: false },
      initialVocabularies: [],
      allTopics: fake.state.topics,
    })
    await errView.flush()
    assert.ok(!errView.text().includes('Đang kiểm tra quyền truy cập chủ đề VIP'))
    assert.ok(errView.text().includes('Nâng cấp VIP ngay'))
    errView.unmount()
  } finally {
    globals.restore()
  }
})

test('Stage 4.6: RoadmapSection reflects VIP unlock status dynamically and keeps non-VIP ADMIN locked', async () => {
  const globals = setupBrowserGlobals()
  const fake = createFakeSupabase({
    authUsers: [
      { id: USER_VIP_ID, email: 'vip@handy.id.vn' },
      { id: ADMIN_NO_VIP_ID, email: 'adminonly@handy.id.vn' },
    ],
    profiles: [
      {
        id: USER_VIP_ID,
        role: 'USER',
        is_premium: true,
        plan_type: 'custom',
        vip_until: new Date(Date.now() + 86400000).toISOString(),
      },
      {
        id: ADMIN_NO_VIP_ID,
        role: 'ADMIN',
        is_premium: false,
        plan_type: null,
        vip_until: null,
      },
    ],
    currentUser: null,
  })

  const sampleTopics = [
    { id: 't1', title: 'Chào hỏi', is_free: true },
    { id: 't2', title: 'Gia đình VIP', is_free: false },
  ]

  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: fake.supabase },
  })

  try {
    const RoadmapSection = harness.loader.load('@/app/components/landing/RoadmapSection').default
    const view = harness.mount(RoadmapSection, { initialTopics: sampleTopics })
    await view.flush()

    assert.ok(view.text().includes('Đang khóa'))
    assert.ok(view.text().includes('Mở khóa chủ đề'))
    assert.equal(view.findAll((n) => n.type === 'a' && n.props?.href === '/topics/t2').length, 0)

    fake.emitAuthChange('SIGNED_IN', { id: USER_VIP_ID, email: 'vip@handy.id.vn' }, 'vip-jwt')
    await view.flush()
    assert.ok(view.text().includes('Đã mở'))
    assert.ok(!view.text().includes('Đang khóa'))
    assert.equal(view.findAll((n) => n.type === 'a' && n.props?.href === '/topics/t2').length, 1)

    fake.emitAuthChange('SIGNED_IN', { id: ADMIN_NO_VIP_ID, email: 'adminonly@handy.id.vn' }, 'adm-jwt')
    await view.flush()
    assert.ok(view.text().includes('Đang khóa'))
    assert.equal(view.findAll((n) => n.type === 'a' && n.props?.href === '/topics/t2').length, 0)

    view.unmount()
  } finally {
    globals.restore()
  }
})
