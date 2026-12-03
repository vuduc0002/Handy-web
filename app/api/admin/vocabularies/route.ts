import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAdminRequest } from '@/lib/adminAuth'
import { getEmbedYoutubeUrl } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_WORD_LENGTH = 200
const MAX_MEANING_LENGTH = 500
const MAX_DESCRIPTION_LENGTH = 2000
const MAX_VIDEO_URL_LENGTH = 1000
const MAX_BATCH_ITEMS = 500
const BATCH_INSERT_SIZE = 50

const TOPIC_DELETED_ERROR = 'Chủ đề này đã bị xóa'

interface CreateVocabItem {
  topic_id?: unknown
  word?: unknown
  meaning?: unknown
  description?: unknown
  video_url?: unknown
}

interface CreateVocabBody extends CreateVocabItem {
  items?: unknown
}

interface PatchVocabBody {
  id?: unknown
  topic_id?: unknown
  word?: unknown
  meaning?: unknown
  description?: unknown
  video_url?: unknown
  is_deleted?: unknown
}

function safeRevalidateVocabPaths(topicIds: (string | null | undefined)[]) {
  try {
    revalidatePath('/')
    revalidatePath('/topics')
    revalidatePath('/practice')
    revalidatePath('/quiz')
    const uniqueIds = new Set(topicIds.filter((id): id is string => Boolean(id)))
    for (const topicId of uniqueIds) {
      revalidatePath(`/topics/${topicId}`)
      revalidatePath(`/practice/${topicId}`)
    }
  } catch {
    // Bỏ qua khi chạy ngoài Next.js request lifecycle (ví dụ trong unit test)
  }
}

async function fetchTopicDeletionState(
  topicId: string
): Promise<{ exists: boolean; isDeleted: boolean; error: unknown | null }> {
  const { data, error } = await supabaseAdmin
    .from('topics')
    .select('id, is_deleted')
    .eq('id', topicId)
    .maybeSingle()

  if (error) {
    const pgCode = (error as { code?: string }).code
    if (pgCode === '42703' || (error as { message?: string }).message?.includes('is_deleted')) {
      const fallback = await supabaseAdmin
        .from('topics')
        .select('id')
        .eq('id', topicId)
        .maybeSingle()

      if (fallback.error) {
        return { exists: false, isDeleted: false, error: fallback.error }
      }
      return { exists: Boolean(fallback.data), isDeleted: false, error: null }
    }
    return { exists: false, isDeleted: false, error }
  }

  if (!data) {
    return { exists: false, isDeleted: false, error: null }
  }

  return { exists: true, isDeleted: Boolean(data.is_deleted), error: null }
}

/**
 * GET: Lấy danh sách toàn bộ từ vựng (hoặc lọc theo ?topicId=...) cho Admin, bypass RLS
 * Bảo vệ: Yêu cầu xác thực Admin JWT
 */
export async function GET(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    const topicIdParam = req.nextUrl.searchParams.get('topicId')?.trim()

    if (topicIdParam && !UUID_REGEX.test(topicIdParam)) {
      return NextResponse.json(
        { error: 'Thiếu topicId hợp lệ (UUID)' },
        { status: 400 }
      )
    }

    let query = supabaseAdmin.from('vocabularies').select('*')
    if (topicIdParam) {
      query = query.eq('topic_id', topicIdParam)
    }

    const { data, error } = await query.order('created_at', { ascending: false })

    if (error) {
      console.error('Error fetching vocabularies:', error)
      return NextResponse.json(
        { error: 'Không thể tải danh sách từ vựng' },
        { status: 500 }
      )
    }

    const normalized = (data ?? []).map((v) => ({
      ...v,
      is_deleted: Boolean(v.is_deleted),
    }))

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
 * POST: Thêm mới 1 từ vựng hoặc import hàng loạt ({ topic_id, items: [...] })
 * Bảo vệ: Yêu cầu xác thực Admin JWT, bypass RLS qua supabaseAdmin
 */
export async function POST(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: CreateVocabBody
    try {
      body = (await req.json()) as CreateVocabBody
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

    // Chế độ import hàng loạt (Excel)
    if (body.items !== undefined) {
      if (!Array.isArray(body.items) || body.items.length === 0) {
        return NextResponse.json(
          { error: 'Danh sách từ vựng import không hợp lệ hoặc đang trống' },
          { status: 400 }
        )
      }

      if (body.items.length > MAX_BATCH_ITEMS) {
        return NextResponse.json(
          { error: `Mỗi lần chỉ được import tối đa ${MAX_BATCH_ITEMS} từ vựng` },
          { status: 400 }
        )
      }

      const batchTopicId = body.topic_id
      if (!batchTopicId || typeof batchTopicId !== 'string' || !UUID_REGEX.test(batchTopicId)) {
        return NextResponse.json(
          { error: 'Thiếu topic_id hợp lệ (UUID)' },
          { status: 400 }
        )
      }

      const topicState = await fetchTopicDeletionState(batchTopicId)
      if (topicState.error) {
        console.error('Error checking topic for batch insert:', topicState.error)
        return NextResponse.json(
          { error: 'Không thể kiểm tra thông tin chủ đề' },
          { status: 500 }
        )
      }
      if (!topicState.exists) {
        return NextResponse.json(
          { error: 'Không tìm thấy chủ đề đích' },
          { status: 404 }
        )
      }
      if (topicState.isDeleted) {
        return NextResponse.json(
          { error: TOPIC_DELETED_ERROR },
          { status: 409 }
        )
      }

      const rowsToInsert: {
        topic_id: string
        word: string
        meaning: string
        description: string | null
        video_url: string
        is_deleted: boolean
      }[] = []

      for (const rawItem of body.items) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
          return NextResponse.json(
            { error: 'Một dòng dữ liệu import không hợp lệ' },
            { status: 400 }
          )
        }
        const item = rawItem as CreateVocabItem
        const word = typeof item.word === 'string' ? item.word.trim() : ''
        if (!word || word.length > MAX_WORD_LENGTH) {
          return NextResponse.json(
            { error: `Từ vựng không được để trống và tối đa ${MAX_WORD_LENGTH} ký tự` },
            { status: 400 }
          )
        }

        const rawMeaning = typeof item.meaning === 'string' ? item.meaning.trim() : ''
        const meaning = rawMeaning || word
        if (meaning.length > MAX_MEANING_LENGTH) {
          return NextResponse.json(
            { error: `Ý nghĩa không được vượt quá ${MAX_MEANING_LENGTH} ký tự` },
            { status: 400 }
          )
        }

        const rawDesc = typeof item.description === 'string' ? item.description.trim() : ''
        if (rawDesc.length > MAX_DESCRIPTION_LENGTH) {
          return NextResponse.json(
            { error: `Mô tả không được vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự` },
            { status: 400 }
          )
        }

        const rawUrl = typeof item.video_url === 'string' ? item.video_url.trim() : ''
        if (rawUrl.length > MAX_VIDEO_URL_LENGTH) {
          return NextResponse.json(
            { error: `Đường dẫn video không được vượt quá ${MAX_VIDEO_URL_LENGTH} ký tự` },
            { status: 400 }
          )
        }

        rowsToInsert.push({
          topic_id: batchTopicId,
          word,
          meaning,
          description: rawDesc || null,
          video_url: rawUrl ? getEmbedYoutubeUrl(rawUrl) : '',
          is_deleted: false,
        })
      }

      let totalInserted = 0
      for (let i = 0; i < rowsToInsert.length; i += BATCH_INSERT_SIZE) {
        const batch = rowsToInsert.slice(i, i + BATCH_INSERT_SIZE)
        const { data, error } = await supabaseAdmin
          .from('vocabularies')
          .insert(batch)
          .select('id')

        if (error) {
          console.error('Error batch inserting vocabularies:', error)
          return NextResponse.json(
            { error: 'Không thể lưu danh sách từ vựng import vào cơ sở dữ liệu' },
            { status: 500 }
          )
        }
        totalInserted += data ? data.length : batch.length
      }

      safeRevalidateVocabPaths([batchTopicId])

      return NextResponse.json(
        { success: true, count: totalInserted },
        { status: 201 }
      )
    }

    // Chế độ thêm 1 từ vựng đơn lẻ
    const { topic_id, word, meaning, description, video_url } = body

    if (!topic_id || typeof topic_id !== 'string' || !UUID_REGEX.test(topic_id)) {
      return NextResponse.json(
        { error: 'Thiếu topic_id hợp lệ (UUID)' },
        { status: 400 }
      )
    }

    if (typeof word !== 'string' || !word.trim()) {
      return NextResponse.json(
        { error: 'Từ vựng không được để trống' },
        { status: 400 }
      )
    }
    const trimmedWord = word.trim()
    if (trimmedWord.length > MAX_WORD_LENGTH) {
      return NextResponse.json(
        { error: `Từ vựng không được vượt quá ${MAX_WORD_LENGTH} ký tự` },
        { status: 400 }
      )
    }

    if (typeof meaning !== 'string' || !meaning.trim()) {
      return NextResponse.json(
        { error: 'Ý nghĩa từ vựng không được để trống' },
        { status: 400 }
      )
    }
    const trimmedMeaning = meaning.trim()
    if (trimmedMeaning.length > MAX_MEANING_LENGTH) {
      return NextResponse.json(
        { error: `Ý nghĩa không được vượt quá ${MAX_MEANING_LENGTH} ký tự` },
        { status: 400 }
      )
    }

    if (typeof video_url !== 'string' || !video_url.trim()) {
      return NextResponse.json(
        { error: 'Đường dẫn video không được để trống' },
        { status: 400 }
      )
    }
    const trimmedVideoUrl = video_url.trim()
    if (trimmedVideoUrl.length > MAX_VIDEO_URL_LENGTH) {
      return NextResponse.json(
        { error: `Đường dẫn video không được vượt quá ${MAX_VIDEO_URL_LENGTH} ký tự` },
        { status: 400 }
      )
    }

    let normalizedDesc: string | null = null
    if (description !== undefined && description !== null) {
      if (typeof description !== 'string') {
        return NextResponse.json(
          { error: 'Mô tả cử chỉ không hợp lệ' },
          { status: 400 }
        )
      }
      const trimmedDesc = description.trim()
      if (trimmedDesc.length > MAX_DESCRIPTION_LENGTH) {
        return NextResponse.json(
          { error: `Mô tả không được vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự` },
          { status: 400 }
        )
      }
      normalizedDesc = trimmedDesc || null
    }

    const topicState = await fetchTopicDeletionState(topic_id)
    if (topicState.error) {
      console.error('Error checking topic for vocab creation:', topicState.error)
      return NextResponse.json(
        { error: 'Không thể kiểm tra thông tin chủ đề' },
        { status: 500 }
      )
    }
    if (!topicState.exists) {
      return NextResponse.json(
        { error: 'Không tìm thấy chủ đề đích' },
        { status: 404 }
      )
    }
    if (topicState.isDeleted) {
      return NextResponse.json(
        { error: TOPIC_DELETED_ERROR },
        { status: 409 }
      )
    }

    const formattedUrl = getEmbedYoutubeUrl(trimmedVideoUrl)
    const { data, error } = await supabaseAdmin
      .from('vocabularies')
      .insert({
        topic_id,
        word: trimmedWord,
        meaning: trimmedMeaning,
        description: normalizedDesc,
        video_url: formattedUrl,
        is_deleted: false,
      })
      .select()
      .single()

    if (error || !data) {
      console.error('Error creating vocabulary:', error)
      return NextResponse.json(
        { error: 'Không thể thêm từ vựng mới' },
        { status: 500 }
      )
    }

    safeRevalidateVocabPaths([topic_id])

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
 * PATCH: Cập nhật thông tin từ vựng hoặc xóa mềm / khôi phục (is_deleted)
 * Quy tắc nghiệp vụ:
 * - Chỉ được khôi phục từ vựng (is_deleted: false) khi chủ đề cha đang hiển thị (topics.is_deleted === false).
 * - Nếu chủ đề cha đã bị xóa mềm, từ chối với HTTP 409 và thông báo "Chủ đề này đã bị xóa".
 * Bảo vệ: Yêu cầu xác thực Admin JWT, bypass RLS qua supabaseAdmin
 */
export async function PATCH(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: PatchVocabBody
    try {
      body = (await req.json()) as PatchVocabBody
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

    const { id, topic_id, word, meaning, description, video_url, is_deleted } = body

    if (!id || typeof id !== 'string' || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: 'Thiếu id từ vựng hợp lệ (UUID)' },
        { status: 400 }
      )
    }

    const updatePayload: {
      topic_id?: string
      word?: string
      meaning?: string
      description?: string | null
      video_url?: string
      is_deleted?: boolean
    } = {}

    if (topic_id !== undefined) {
      if (typeof topic_id !== 'string' || !UUID_REGEX.test(topic_id)) {
        return NextResponse.json(
          { error: 'Trường topic_id phải là UUID hợp lệ' },
          { status: 400 }
        )
      }
      updatePayload.topic_id = topic_id
    }

    if (word !== undefined) {
      if (typeof word !== 'string') {
        return NextResponse.json(
          { error: 'Từ vựng phải là chuỗi ký tự hợp lệ' },
          { status: 400 }
        )
      }
      const trimmedWord = word.trim()
      if (!trimmedWord) {
        return NextResponse.json(
          { error: 'Từ vựng không được để trống' },
          { status: 400 }
        )
      }
      if (trimmedWord.length > MAX_WORD_LENGTH) {
        return NextResponse.json(
          { error: `Từ vựng không được vượt quá ${MAX_WORD_LENGTH} ký tự` },
          { status: 400 }
        )
      }
      updatePayload.word = trimmedWord
    }

    if (meaning !== undefined) {
      if (typeof meaning !== 'string') {
        return NextResponse.json(
          { error: 'Ý nghĩa phải là chuỗi ký tự hợp lệ' },
          { status: 400 }
        )
      }
      const trimmedMeaning = meaning.trim()
      if (!trimmedMeaning) {
        return NextResponse.json(
          { error: 'Ý nghĩa từ vựng không được để trống' },
          { status: 400 }
        )
      }
      if (trimmedMeaning.length > MAX_MEANING_LENGTH) {
        return NextResponse.json(
          { error: `Ý nghĩa không được vượt quá ${MAX_MEANING_LENGTH} ký tự` },
          { status: 400 }
        )
      }
      updatePayload.meaning = trimmedMeaning
    }

    if (description !== undefined) {
      if (description === null) {
        updatePayload.description = null
      } else if (typeof description === 'string') {
        const trimmedDesc = description.trim()
        if (trimmedDesc.length > MAX_DESCRIPTION_LENGTH) {
          return NextResponse.json(
            { error: `Mô tả không được vượt quá ${MAX_DESCRIPTION_LENGTH} ký tự` },
            { status: 400 }
          )
        }
        updatePayload.description = trimmedDesc || null
      } else {
        return NextResponse.json(
          { error: 'Mô tả cử chỉ không hợp lệ' },
          { status: 400 }
        )
      }
    }

    if (video_url !== undefined) {
      if (typeof video_url !== 'string') {
        return NextResponse.json(
          { error: 'Đường dẫn video phải là chuỗi ký tự hợp lệ' },
          { status: 400 }
        )
      }
      const trimmedUrl = video_url.trim()
      if (!trimmedUrl) {
        return NextResponse.json(
          { error: 'Đường dẫn video không được để trống' },
          { status: 400 }
        )
      }
      if (trimmedUrl.length > MAX_VIDEO_URL_LENGTH) {
        return NextResponse.json(
          { error: `Đường dẫn video không được vượt quá ${MAX_VIDEO_URL_LENGTH} ký tự` },
          { status: 400 }
        )
      }
      updatePayload.video_url = getEmbedYoutubeUrl(trimmedUrl)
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
        {
          error:
            'Cần cung cấp ít nhất một trường cần cập nhật (topic_id, word, meaning, description, video_url, is_deleted)',
        },
        { status: 400 }
      )
    }

    // Lấy bản ghi hiện tại để biết topic_id (và xác nhận bản ghi tồn tại)
    const { data: existingVocab, error: fetchError } = await supabaseAdmin
      .from('vocabularies')
      .select('id, topic_id, is_deleted')
      .eq('id', id)
      .maybeSingle()

    if (fetchError) {
      console.error('Error fetching existing vocabulary:', fetchError)
      return NextResponse.json(
        { error: 'Không thể kiểm tra từ vựng cần cập nhật' },
        { status: 500 }
      )
    }

    if (!existingVocab) {
      return NextResponse.json(
        { error: 'Không tìm thấy từ vựng cần cập nhật' },
        { status: 404 }
      )
    }

    const targetTopicId = updatePayload.topic_id ?? existingVocab.topic_id

    // Nếu khôi phục từ vựng (is_deleted: false) -> bắt buộc chủ đề cha phải đang hiển thị
    if (updatePayload.is_deleted === false) {
      const topicState = await fetchTopicDeletionState(targetTopicId)
      if (topicState.error) {
        console.error('Error verifying parent topic state:', topicState.error)
        return NextResponse.json(
          { error: 'Không thể kiểm tra trạng thái chủ đề của từ vựng' },
          { status: 500 }
        )
      }

      if (!topicState.exists || topicState.isDeleted) {
        return NextResponse.json(
          { error: TOPIC_DELETED_ERROR },
          { status: 409 }
        )
      }
    } else if (updatePayload.topic_id !== undefined) {
      const topicState = await fetchTopicDeletionState(updatePayload.topic_id)
      if (topicState.error) {
        console.error('Error verifying target topic:', topicState.error)
        return NextResponse.json(
          { error: 'Không thể kiểm tra chủ đề đích' },
          { status: 500 }
        )
      }
      if (!topicState.exists) {
        return NextResponse.json(
          { error: 'Không tìm thấy chủ đề đích' },
          { status: 404 }
        )
      }
    }

    const { data, error } = await supabaseAdmin
      .from('vocabularies')
      .update(updatePayload)
      .eq('id', id)
      .select()

    if (error) {
      console.error('Error updating vocabulary:', error)
      return NextResponse.json(
        { error: 'Không thể cập nhật từ vựng' },
        { status: 500 }
      )
    }

    if (!data || data.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy từ vựng cần cập nhật' },
        { status: 404 }
      )
    }

    safeRevalidateVocabPaths([existingVocab.topic_id, data[0].topic_id])

    return NextResponse.json({
      success: true,
      data: { ...data[0], is_deleted: Boolean(data[0].is_deleted) },
    })
  } catch (err) {
    console.error('API Error:', err)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}
