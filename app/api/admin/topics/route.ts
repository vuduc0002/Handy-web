import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAdminRequest } from '@/lib/adminAuth'
import { sortTopics } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_TITLE_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 1000

interface CreateTopicBody {
  title?: unknown
  description?: unknown
  is_free?: unknown
}

interface PatchTopicBody {
  id?: unknown
  title?: unknown
  description?: unknown
  is_free?: unknown
  is_deleted?: unknown
}

function safeRevalidateTopicPaths(topicId?: string) {
  try {
    revalidatePath('/')
    revalidatePath('/topics')
    if (topicId) {
      revalidatePath(`/topics/${topicId}`)
      revalidatePath(`/practice/${topicId}`)
    }
    revalidatePath('/practice')
    revalidatePath('/quiz')
  } catch {
    // Bỏ qua khi chạy ngoài Next.js request lifecycle (ví dụ trong unit test)
  }
}

/**
 * GET: Lấy danh sách toàn bộ chủ đề (hoặc 1 chủ đề theo ?id=...) cho Admin, bypass RLS
 * Bảo vệ: Yêu cầu xác thực Admin JWT
 */
export async function GET(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    const idParam = req.nextUrl.searchParams.get('id')?.trim()

    if (idParam) {
      if (!UUID_REGEX.test(idParam)) {
        return NextResponse.json(
          { error: 'Thiếu id chủ đề hợp lệ (UUID)' },
          { status: 400 }
        )
      }

      const { data, error } = await supabaseAdmin
        .from('topics')
        .select('*')
        .eq('id', idParam)
        .maybeSingle()

      if (error) {
        console.error('Error fetching topic:', error)
        return NextResponse.json(
          { error: 'Không thể tải thông tin chủ đề' },
          { status: 500 }
        )
      }

      return NextResponse.json({
        data: data ? { ...data, is_deleted: Boolean(data.is_deleted) } : null,
      })
    }

    const { data, error } = await supabaseAdmin
      .from('topics')
      .select('*')
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error fetching topics:', error)
      return NextResponse.json(
        { error: 'Không thể tải danh sách chủ đề' },
        { status: 500 }
      )
    }

    const normalized = sortTopics(
      (data ?? []).map((t) => ({
        ...t,
        is_deleted: Boolean(t.is_deleted),
      }))
    )

    return NextResponse.json({ data: normalized })
  } catch (err) {
    console.error('API Error:', err)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}

/**
 * POST: Tạo chủ đề mới (bypass RLS qua supabaseAdmin)
 * Bảo vệ: Yêu cầu xác thực Admin JWT
 */
export async function POST(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: CreateTopicBody
    try {
      body = (await req.json()) as CreateTopicBody
    } catch {
      return NextResponse.json(
        { error: 'Payload JSON không hợp lệ' },
        { status: 400 }
      )
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'Payload JSON không hợp lệ' },
        { status: 400 }
      )
    }

    const { title, description, is_free } = body

    if (typeof title !== 'string' || !title.trim()) {
      return NextResponse.json(
        { error: 'Tên chủ đề không được để trống' },
        { status: 400 }
      )
    }

    const trimmedTitle = title.trim()
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      return NextResponse.json(
        { error: `Tên chủ đề không được vượt quá ${MAX_TITLE_LENGTH} ký tự` },
        { status: 400 }
      )
    }

    let normalizedDescription: string | null = null
    if (description !== undefined && description !== null) {
      if (typeof description !== 'string') {
        return NextResponse.json(
          { error: 'Mô tả chủ đề không hợp lệ' },
          { status: 400 }
        )
      }
      const trimmedDesc = description.trim()
      if (trimmedDesc.length > MAX_DESCRIPTION_LENGTH) {
        return NextResponse.json(
          { error: `Mô tả chủ đề không được vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự` },
          { status: 400 }
        )
      }
      normalizedDescription = trimmedDesc || null
    }

    const normalizedIsFree = is_free === undefined ? true : is_free
    if (typeof normalizedIsFree !== 'boolean') {
      return NextResponse.json(
        { error: 'Trường is_free phải là kiểu boolean' },
        { status: 400 }
      )
    }

    const { data, error } = await supabaseAdmin
      .from('topics')
      .insert({
        title: trimmedTitle,
        description: normalizedDescription,
        is_free: normalizedIsFree,
      })
      .select()
      .single()

    if (error || !data) {
      console.error('Error creating topic:', error)
      return NextResponse.json(
        { error: 'Không thể thêm chủ đề mới' },
        { status: 500 }
      )
    }

    safeRevalidateTopicPaths(data.id)

    return NextResponse.json(
      {
        success: true,
        data: { ...data, is_deleted: Boolean(data.is_deleted) },
      },
      { status: 201 }
    )
  } catch (err) {
    console.error('API Error:', err)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}

/**
 * PATCH: Cập nhật thông tin chủ đề (title, description, is_free) hoặc xóa mềm / khôi phục (is_deleted)
 * Bảo vệ: Yêu cầu xác thực Admin JWT
 */
export async function PATCH(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: PatchTopicBody
    try {
      body = (await req.json()) as PatchTopicBody
    } catch {
      return NextResponse.json(
        { error: 'Payload JSON không hợp lệ' },
        { status: 400 }
      )
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'Payload JSON không hợp lệ' },
        { status: 400 }
      )
    }

    const { id, title, description, is_free, is_deleted } = body

    if (!id || typeof id !== 'string' || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: 'Thiếu id chủ đề hợp lệ (UUID)' },
        { status: 400 }
      )
    }

    const updatePayload: {
      title?: string
      description?: string | null
      is_free?: boolean
      is_deleted?: boolean
    } = {}

    if (title !== undefined) {
      if (typeof title !== 'string') {
        return NextResponse.json(
          { error: 'Tên chủ đề phải là chuỗi ký tự hợp lệ' },
          { status: 400 }
        )
      }
      const trimmedTitle = title.trim()
      if (!trimmedTitle) {
        return NextResponse.json(
          { error: 'Tên chủ đề không được để trống' },
          { status: 400 }
        )
      }
      if (trimmedTitle.length > MAX_TITLE_LENGTH) {
        return NextResponse.json(
          { error: `Tên chủ đề không được vượt quá ${MAX_TITLE_LENGTH} ký tự` },
          { status: 400 }
        )
      }
      updatePayload.title = trimmedTitle
    }

    if (description !== undefined) {
      if (description === null) {
        updatePayload.description = null
      } else if (typeof description === 'string') {
        const trimmedDesc = description.trim()
        if (trimmedDesc.length > MAX_DESCRIPTION_LENGTH) {
          return NextResponse.json(
            { error: `Mô tả chủ đề không được vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự` },
            { status: 400 }
          )
        }
        updatePayload.description = trimmedDesc || null
      } else {
        return NextResponse.json(
          { error: 'Mô tả chủ đề không hợp lệ' },
          { status: 400 }
        )
      }
    }

    if (is_free !== undefined) {
      if (typeof is_free !== 'boolean') {
        return NextResponse.json(
          { error: 'Trường is_free phải là kiểu boolean' },
          { status: 400 }
        )
      }
      updatePayload.is_free = is_free
    }

    if (is_deleted !== undefined) {
      if (typeof is_deleted !== 'boolean') {
        return NextResponse.json(
          { error: 'Trường is_deleted phải là kiểu boolean' },
          { status: 400 }
        )
      }
      updatePayload.is_deleted = is_deleted
    }

    if (Object.keys(updatePayload).length === 0) {
      return NextResponse.json(
        { error: 'Cần cung cấp ít nhất một trường cần cập nhật (title, description, is_free, is_deleted)' },
        { status: 400 }
      )
    }

    const { data, error } = await supabaseAdmin
      .from('topics')
      .update(updatePayload)
      .eq('id', id)
      .select()

    if (error) {
      console.error('Error updating topic:', error)
      const pgCode = (error as { code?: string }).code
      if (pgCode === '42703' || error.message?.includes('is_deleted')) {
        return NextResponse.json(
          {
            error:
              'Cơ sở dữ liệu chưa có cột is_deleted cho bảng topics. Vui lòng chạy migration supabase/migrations/003_topics_soft_delete.sql trên Supabase SQL Editor.',
          },
          { status: 500 }
        )
      }
      return NextResponse.json(
        { error: 'Không thể cập nhật chủ đề' },
        { status: 500 }
      )
    }

    if (!data || data.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy chủ đề cần cập nhật' },
        { status: 404 }
      )
    }

    safeRevalidateTopicPaths(id)

    return NextResponse.json({ success: true, data: data[0] })
  } catch (err) {
    console.error('API Error:', err)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}
