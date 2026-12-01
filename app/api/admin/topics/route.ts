import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAdminRequest } from '@/lib/adminAuth'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_TITLE_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 1000

interface PatchTopicBody {
  id?: unknown
  title?: unknown
  description?: unknown
  is_free?: unknown
  is_deleted?: unknown
}

function safeRevalidateTopicPaths(topicId: string) {
  try {
    revalidatePath('/')
    revalidatePath('/topics')
    revalidatePath(`/topics/${topicId}`)
    revalidatePath('/practice')
    revalidatePath(`/practice/${topicId}`)
    revalidatePath('/quiz')
  } catch {
    // Bỏ qua khi chạy ngoài Next.js request lifecycle (ví dụ trong unit test)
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
