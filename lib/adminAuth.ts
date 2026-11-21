import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

/**
 * Xác thực danh tính và quyền Admin (role === 'ADMIN') tại Server cho mọi endpoint /api/admin/*.
 */
export async function verifyAdminRequest(
  req: NextRequest
): Promise<{ error: Response | null; userId?: string }> {
  const authHeader = req.headers.get('authorization')
  const token = authHeader?.replace(/^Bearer\s+/i, '').trim()

  if (!token) {
    return {
      error: Response.json(
        { error: 'Unauthorized: Thiếu Authorization header' },
        { status: 401 }
      ),
    }
  }

  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(token)

  if (authError || !user) {
    return {
      error: Response.json(
        { error: 'Unauthorized: Token không hợp lệ hoặc đã hết hạn' },
        { status: 401 }
      ),
    }
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profileError || !profile || profile.role !== 'ADMIN') {
    return {
      error: Response.json(
        { error: 'Forbidden: Bạn không có quyền Admin để thực hiện thao tác này' },
        { status: 403 }
      ),
    }
  }

  return { error: null, userId: user.id }
}
