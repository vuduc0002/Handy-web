import test from 'node:test'
import assert from 'node:assert/strict'
import { createFakeSupabase } from './helpers/fake-supabase.mjs'
import { createComponentHarness, extractText, setupBrowserGlobals } from './helpers/react-harness.mjs'

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ADMIN_NO_VIP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

test('Stage 3.1: Header search never selects video_url/description, blocks VIP clicks, syncs on route/focus & guards empty/XSS iframe', async () => {
  const globals = setupBrowserGlobals()

  const fake = createFakeSupabase({
    authUsers: [
      { id: USER_ID, email: 'learner@handy.id.vn' },
      { id: ADMIN_NO_VIP_ID, email: 'adminonly@handy.id.vn' },
    ],
    profiles: [
      {
        id: USER_ID,
        email: 'learner@handy.id.vn',
        role: 'USER',
        is_premium: false,
        vip_until: null,
        plan_type: null,
      },
      {
        id: ADMIN_NO_VIP_ID,
        email: 'adminonly@handy.id.vn',
        role: 'ADMIN',
        is_premium: false,
        vip_until: null,
        plan_type: null,
      },
    ],
    topics: [
      { id: 't-free', title: 'Chào hỏi', is_free: true },
      { id: 't-vip', title: 'Gia đình VIP', is_free: false },
    ],
    vocabularies: [
      {
        id: 'v-free-yt',
        word: 'Xin chào',
        meaning: 'Chào hỏi',
        description: 'Vẫy tay nhẹ',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        topic_id: 't-free',
        is_deleted: false,
      },
      {
        id: 'v-free-badurl',
        word: 'Cảm ơn trống',
        meaning: 'Không có video / XSS',
        description: 'Mô tả test',
        video_url: 'javascript:alert(1)',
        topic_id: 't-free',
        is_deleted: false,
      },
      {
        id: 'v-vip-secret',
        word: 'Bố mẹ VIP',
        meaning: 'Thành viên gia đình',
        description: 'Bí mật VIP description',
        video_url: 'https://www.youtube.com/watch?v=secretVIP99',
        topic_id: 't-vip',
        is_deleted: false,
      },
    ],
    currentUser: null,
  })

  let currentPathname = '/checkout'
  const pushedRoutes = []
  const harness = createComponentHarness({
    '@/lib/supabaseClient': { supabase: fake.supabase },
    'next/navigation': {
      useRouter: () => ({
        push: (u) => pushedRoutes.push(u),
        replace: (u) => pushedRoutes.push(u),
        refresh() {},
      }),
      usePathname: () => currentPathname,
      useSearchParams: () => new URLSearchParams(),
    },
  })

  try {
    const Header = harness.loader.load('@/app/components/Header').default
    const view = harness.mount(Header)
    await view.flush()

    // 0) Khi chưa đăng nhập: nút Đăng ký trỏ đúng /login?mode=register
    const registerLinks = view.findAll(
      (n) => n.type === 'a' && extractText(n).includes('Đăng ký')
    )
    assert.ok(registerLinks.length > 0)
    assert.equal(registerLinks[0].props.href, '/login?mode=register')

    // Đăng nhập tài khoản học viên thường (chưa VIP)
    fake.emitAuthChange('SIGNED_IN', { id: USER_ID, email: 'learner@handy.id.vn' }, 'user-jwt')
    await view.flush()

    // 1) Gõ tìm kiếm từ vựng -> query dropdown KHÔNG ĐƯỢC chứa video_url hay description
    fake.state.queryLogs.length = 0
    const searchInput = view.findAll(
      (n) => n.type === 'input' && String(n.props?.placeholder || '').includes('Tìm kiếm từ vựng')
    )[0]
    searchInput.props.onChange({ target: { value: 'VIP' } })
    await view.flush(360)

    const vocabSearchQueries = fake.state.queryLogs.filter(
      (q) => q.table === 'vocabularies' && q.type === 'select'
    )
    assert.equal(vocabSearchQueries.length, 1)
    const cols = vocabSearchQueries[0].selectClause
    assert.ok(!cols.includes('video_url'), `Header search leaked video_url in select: ${cols}`)
    assert.ok(!cols.includes('description'), `Header search leaked description in select: ${cols}`)

    // Bấm vào từ VIP khi chưa VIP -> chuyển /pricing và KHÔNG tải detail video_url
    const vipResultBtn = view.findByText('Bố mẹ VIP', 'button')[0]
    await vipResultBtn.props.onClick()
    await view.flush()
    assert.deepEqual(pushedRoutes, ['/pricing'])
    assert.equal(
      fake.state.queryLogs.filter((q) => q.table === 'vocabularies').length,
      1,
      'Must NOT query video details for locked VIP word'
    )
    assert.equal(view.findAll((n) => n.type === 'iframe').length, 0)

    // 2) User vừa thanh toán thành công trên /checkout rồi điều hướng nội bộ về '/'
    //    Header KHÔNG được dính profileCache cũ mà phải tự cập nhật trạng thái VIP!
    fake.state.profiles[0].is_premium = true
    fake.state.profiles[0].plan_type = '3m'
    fake.state.profiles[0].vip_until = new Date(Date.now() + 86400000).toISOString()

    currentPathname = '/'
    view.rerender({})
    await view.flush()

    searchInput.props.onChange({ target: { value: 'VIP' } })
    await view.flush(360)
    const unlockedVipBtn = view.findByText('Bố mẹ VIP', 'button')[0]
    assert.ok(extractText(unlockedVipBtn).includes('Xem video'))
    assert.ok(!extractText(unlockedVipBtn).includes('VIP Bố mẹ'))

    // Bấm vào từ VIP sau khi đã có VIP -> tải detail video_url & mở modal iframe YouTube
    await unlockedVipBtn.props.onClick()
    await view.flush()
    const iframesAfterVip = view.findAll((n) => n.type === 'iframe')
    assert.equal(iframesAfterVip.length, 1)
    assert.equal(
      iframesAfterVip[0].props.src,
      'https://www.youtube.com/embed/secretVIP99?autoplay=1&rel=0&enablejsapi=1'
    )

    const closeBtn = view.findByText('Đóng', 'button')[0]
    closeBtn.props.onClick()
    await view.flush()

    // 3) Kiểm tra bảo vệ <iframe> khi video_url là 'javascript:alert(1)' -> KHÔNG render <iframe>!
    searchInput.props.onChange({ target: { value: 'trống' } })
    await view.flush(360)
    const badUrlBtn = view.findByText('Cảm ơn trống', 'button')[0]
    await badUrlBtn.props.onClick()
    await view.flush()
    assert.equal(view.findAll((n) => n.type === 'iframe').length, 0)
    assert.ok(view.text().includes('Chưa có video minh họa cho từ này'))

    const closeBtn2 = view.findByText('Đóng', 'button')[0]
    closeBtn2.props.onClick()
    await view.flush()

    // 4) Kiểm tra visibilitychange sync: nếu user bị hạ cấp VIP ở tab khác rồi quay lại tab -> khóa lại VIP
    fake.state.profiles[0].is_premium = false
    fake.state.profiles[0].vip_until = null
    globals.triggerVisibilityChange('visible')
    await view.flush()

    searchInput.props.onChange({ target: { value: 'Bố mẹ' } })
    await view.flush(360)
    const lockedAgainBtn = view.findByText('Bố mẹ VIP', 'button')[0]
    assert.ok(extractText(lockedAgainBtn).includes('VIP'))
    assert.ok(!extractText(lockedAgainBtn).includes('Xem video'))

    // 5) Tài khoản ADMIN nhưng is_premium === false -> vẫn bị khóa từ vựng VIP trên Header Search
    fake.emitAuthChange(
      'SIGNED_IN',
      { id: ADMIN_NO_VIP_ID, email: 'adminonly@handy.id.vn' },
      'admin-jwt'
    )
    await view.flush()
    searchInput.props.onChange({ target: { value: 'Bố mẹ' } })
    await view.flush(360)
    const adminLockedBtn = view.findByText('Bố mẹ VIP', 'button')[0]
    assert.ok(extractText(adminLockedBtn).includes('VIP'))
    assert.ok(!extractText(adminLockedBtn).includes('Xem video'))

    view.unmount()
  } finally {
    globals.restore()
  }
})
