import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAdminRequest } from '@/lib/adminAuth'
import type { SupportStatus } from '@/lib/types'

export const dynamic = 'force-dynamic'

const VALID_STATUSES: SupportStatus[] = ['pending', 'in_progress', 'resolved']
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * GET: Lấy danh sách toàn bộ support_requests cho Admin
 * Bảo vệ: Yêu cầu xác thực Admin JWT
 */
export async function GET(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    const { data, error } = await supabaseAdmin
      .from('support_requests')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error fetching support requests:', error)
      return NextResponse.json({ error: 'Không thể tải danh sách yêu cầu hỗ trợ' }, { status: 500 })
    }

    return NextResponse.json({ data: data || [] })
  } catch (err) {
    console.error('API Error:', err)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}

/**
 * PATCH: Cập nhật trạng thái của support_request
 * Bảo vệ: Yêu cầu xác thực Admin JWT
 */
export async function PATCH(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: { id?: string; status?: SupportStatus }
    try {
      body = (await req.json()) as { id?: string; status?: SupportStatus }
    } catch {
      return NextResponse.json(
        { error: 'Payload JSON không hợp lệ' },
        { status: 400 }
      )
    }

    const { id, status } = body

    if (
      !id ||
      typeof id !== 'string' ||
      !UUID_REGEX.test(id) ||
      !status ||
      !VALID_STATUSES.includes(status)
    ) {
      return NextResponse.json(
        { error: 'Thiếu id hợp lệ hoặc trạng thái status không hợp lệ' },
        { status: 400 }
      )
    }

    const now = new Date().toISOString()
    const { data, error } = await supabaseAdmin
      .from('support_requests')
      .update({ status, updated_at: now })
      .eq('id', id)
      .select()

    if (error) {
      console.error('Error updating support request:', error)
      return NextResponse.json({ error: 'Không thể cập nhật trạng thái yêu cầu' }, { status: 500 })
    }

    if (!data || data.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy yêu cầu hỗ trợ cần cập nhật' },
        { status: 404 }
      )
    }

    return NextResponse.json({ success: true, data: data[0] })
  } catch (err) {
    console.error('API Error:', err)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}
