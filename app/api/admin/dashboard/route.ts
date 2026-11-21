import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAdminRequest } from '@/lib/adminAuth'
import type { ProfilePlanType } from '@/lib/types'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VALID_PLANS: ProfilePlanType[] = ['3m', '6m', '1y', 'lifetime', 'custom']

// ============================================================================
// GET: Lấy toàn bộ dữ liệu dashboard (profiles + transactions)
// Bảo vệ: Chỉ Admin mới được gọi endpoint này
// ============================================================================
export async function GET(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    const [
      { data: profiles, error: profilesError },
      { data: transactions, error: transactionsError },
    ] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('id, email, role, is_premium, vip_until, plan_type, created_at')
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('transactions')
        .select('*')
        .order('created_at', { ascending: false }),
    ])

    if (profilesError) {
      console.error('[Admin API] Lỗi khi lấy profiles:', profilesError)
      return Response.json({ error: 'Không thể tải danh sách người dùng' }, { status: 500 })
    }

    if (transactionsError) {
      console.error('[Admin API] Lỗi khi lấy transactions:', transactionsError)
      return Response.json({ error: 'Không thể tải danh sách giao dịch' }, { status: 500 })
    }

    const userMap = new Map<string, string>()
    ;(profiles || []).forEach((p) => {
      if (p.id && p.email) userMap.set(p.id, p.email)
    })

    const formattedTransactions = (transactions || []).map((tx) => ({
      ...tx,
      user_email: userMap.get(tx.user_id) || 'Khách vãng lai / Ẩn danh',
    }))

    return Response.json({
      profiles: profiles || [],
      transactions: formattedTransactions || [],
    })
  } catch (err: unknown) {
    console.error('[Admin API] Lỗi hệ thống:', err)
    return Response.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}

// ============================================================================
// PATCH: Cấp hoặc Hủy VIP thủ công cho người dùng
// Bảo vệ: Chỉ Admin mới được gọi endpoint này (bypass RLS qua supabaseAdmin)
// ============================================================================
export async function PATCH(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: {
      userId?: string
      is_premium?: boolean
      vip_until?: string | null
      plan_type?: string | null
    }
    try {
      body = (await req.json()) as {
        userId?: string
        is_premium?: boolean
        vip_until?: string | null
        plan_type?: string | null
      }
    } catch {
      return Response.json({ error: 'Payload JSON không hợp lệ' }, { status: 400 })
    }

    const { userId, is_premium, vip_until, plan_type } = body

    if (!userId || !UUID_REGEX.test(userId) || typeof is_premium !== 'boolean') {
      return Response.json(
        { error: 'Thiếu userId hợp lệ hoặc trạng thái is_premium không hợp lệ' },
        { status: 400 }
      )
    }

    const updatePayload: {
      is_premium: boolean
      vip_until?: string | null
      plan_type?: ProfilePlanType | null
    } = { is_premium }

    if (!is_premium) {
      updatePayload.vip_until = null
      updatePayload.plan_type = null
    } else {
      if (!plan_type || !VALID_PLANS.includes(plan_type as ProfilePlanType)) {
        return Response.json(
          { error: 'Gói plan_type không hợp lệ hoặc bị thiếu khi kích hoạt VIP' },
          { status: 400 }
        )
      }
      updatePayload.plan_type = plan_type as ProfilePlanType

      if (updatePayload.plan_type === 'lifetime') {
        updatePayload.vip_until = null
      } else {
        if (!vip_until || isNaN(new Date(vip_until).getTime())) {
          return Response.json(
            { error: 'Gói VIP có thời hạn phải kèm ngày hết hạn vip_until hợp lệ' },
            { status: 400 }
          )
        }
        updatePayload.vip_until = vip_until
      }
    }

    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update(updatePayload)
      .eq('id', userId)
      .select('id, email, role, is_premium, vip_until, plan_type, created_at')
      .single()

    if (error) {
      if (error.code === 'PGRST116') {
        return Response.json({ error: 'Không tìm thấy người dùng cần cập nhật' }, { status: 404 })
      }
      console.error('[Admin API] Lỗi khi cập nhật VIP thủ công:', error)
      return Response.json({ error: 'Không thể cập nhật trạng thái VIP' }, { status: 500 })
    }

    return Response.json({
      success: true,
      message: `Đã ${is_premium ? 'kích hoạt' : 'hủy'} VIP thành công cho người dùng.`,
      profile: data,
    })
  } catch (err: unknown) {
    console.error('[Admin API] Lỗi ngoại lệ khi cấp VIP thủ công:', err)
    return Response.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}
