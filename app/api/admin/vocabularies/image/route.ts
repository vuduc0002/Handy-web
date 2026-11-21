import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { verifyAdminRequest } from '@/lib/adminAuth'

export const dynamic = 'force-dynamic'

const BUCKET_NAME = 'handy-images'
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024 // 5MB
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/**
 * Kiểm tra chữ ký nhị phân (magic bytes) ở phần đầu buffer để xác thực định dạng ảnh thực tế,
 * tránh trường hợp đổi đuôi file hoặc giả mạo header Content-Type.
 */
function detectImageTypeFromBuffer(
  buffer: Buffer
): { mime: string; ext: string } | null {
  if (buffer.length < 12) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' }
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }

  // GIF: GIF87a hoặc GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('ascii')
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
    return { mime: 'image/gif', ext: 'gif' }
  }

  // WEBP: RIFF....WEBP
  const riffHeader = buffer.subarray(0, 4).toString('ascii')
  const webpHeader = buffer.subarray(8, 12).toString('ascii')
  if (riffHeader === 'RIFF' && webpHeader === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' }
  }

  return null
}

// Helper đảm bảo bucket handy-images tồn tại
async function ensureBucket() {
  try {
    const { data: buckets } = await supabaseAdmin.storage.listBuckets()
    const found = buckets?.some((b) => b.name === BUCKET_NAME)
    if (!found) {
      await supabaseAdmin.storage.createBucket(BUCKET_NAME, {
        public: true,
        fileSizeLimit: MAX_FILE_SIZE_BYTES,
        allowedMimeTypes: Object.keys(ALLOWED_MIME_EXT),
      })
    }
  } catch (err) {
    console.error('[Storage] Lỗi khi kiểm tra/tạo bucket:', err)
  }
}

// ============================================================================
// POST: Tải ảnh lên bucket và cập nhật vào bảng vocabularies
// Bảo vệ: Chỉ Admin được phép gọi
// ============================================================================
export async function POST(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    const formData = await req.formData()
    const file = formData.get('file') as File | null
    const wordId = formData.get('wordId') as string | null
    const imageType = formData.get('imageType') as 'illustration' | 'gesture' | null

    if (!file || !wordId || !imageType) {
      return NextResponse.json(
        { error: 'Thiếu thông tin file, wordId hoặc imageType' },
        { status: 400 }
      )
    }

    if (!UUID_REGEX.test(wordId)) {
      return NextResponse.json(
        { error: 'Định dạng wordId không hợp lệ' },
        { status: 400 }
      )
    }

    if (!['illustration', 'gesture'].includes(imageType)) {
      return NextResponse.json(
        { error: 'imageType chỉ được phép là illustration hoặc gesture' },
        { status: 400 }
      )
    }

    if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'Kích thước ảnh không hợp lệ hoặc vượt quá giới hạn tối đa 5MB' },
        { status: 400 }
      )
    }

    if (file.type && !ALLOWED_MIME_EXT[file.type.toLowerCase()]) {
      return NextResponse.json(
        { error: 'Chỉ chấp nhận định dạng ảnh JPG, PNG, WEBP hoặc GIF' },
        { status: 400 }
      )
    }

    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    if (buffer.length <= 0 || buffer.length > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'Kích thước ảnh không hợp lệ hoặc vượt quá giới hạn tối đa 5MB' },
        { status: 400 }
      )
    }

    const detected = detectImageTypeFromBuffer(buffer)
    if (!detected) {
      return NextResponse.json(
        { error: 'Nội dung tệp không phải hình ảnh hợp lệ (chỉ hỗ trợ JPG, PNG, WEBP, GIF)' },
        { status: 400 }
      )
    }

    await ensureBucket()

    // Tự sinh tên file an toàn tại server (không nhận fileName tùy ý từ client để chống Path Traversal)
    const safeFileName = `word_${wordId}_${imageType}-${Date.now()}.${detected.ext}`

    const { error: uploadError } = await supabaseAdmin.storage
      .from(BUCKET_NAME)
      .upload(safeFileName, buffer, {
        contentType: detected.mime,
        cacheControl: '3600',
        upsert: true,
      })

    if (uploadError) {
      console.error('[Storage Upload Error]:', uploadError)
      return NextResponse.json(
        { error: 'Không thể tải ảnh lên kho lưu trữ' },
        { status: 500 }
      )
    }

    const { data: urlData } = supabaseAdmin.storage
      .from(BUCKET_NAME)
      .getPublicUrl(safeFileName)

    const publicUrl = urlData.publicUrl

    const updateColumn =
      imageType === 'illustration' ? 'illustration_url' : 'gesture_image_url'

    const { data: updatedRows, error: dbError } = await supabaseAdmin
      .from('vocabularies')
      .update({ [updateColumn]: publicUrl })
      .eq('id', wordId)
      .select('id')

    if (dbError || !updatedRows || updatedRows.length === 0) {
      await supabaseAdmin.storage.from(BUCKET_NAME).remove([safeFileName]).catch(() => {})
      if (!dbError) {
        return NextResponse.json(
          { error: 'Không tìm thấy từ vựng cần gắn ảnh' },
          { status: 404 }
        )
      }
      console.error('[Database Update Error]:', dbError)
      return NextResponse.json(
        { error: 'Không thể cập nhật đường dẫn ảnh vào cơ sở dữ liệu' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      publicUrl,
      fileName: safeFileName,
    })
  } catch (err: unknown) {
    console.error('[API Upload Exception]:', err)
    return NextResponse.json(
      { error: 'Lỗi không xác định khi tải ảnh' },
      { status: 500 }
    )
  }
}

// ============================================================================
// DELETE: Xóa ảnh vật lý trên bucket và set NULL trong bảng vocabularies
// Bảo vệ: Chỉ Admin được phép gọi
// ============================================================================
export async function DELETE(req: NextRequest) {
  const { error: authError } = await verifyAdminRequest(req)
  if (authError) return authError

  try {
    let body: {
      wordId?: string
      imageType?: 'illustration' | 'gesture'
      imageUrl?: string | null
    }
    try {
      body = (await req.json()) as {
        wordId?: string
        imageType?: 'illustration' | 'gesture'
        imageUrl?: string | null
      }
    } catch {
      return NextResponse.json({ error: 'Payload JSON không hợp lệ' }, { status: 400 })
    }

    const { wordId, imageType, imageUrl } = body

    if (!wordId || !UUID_REGEX.test(wordId) || !imageType) {
      return NextResponse.json(
        { error: 'Thiếu thông tin wordId hợp lệ hoặc imageType' },
        { status: 400 }
      )
    }

    if (!['illustration', 'gesture'].includes(imageType)) {
      return NextResponse.json(
        { error: 'imageType không hợp lệ' },
        { status: 400 }
      )
    }

    const updateColumn =
      imageType === 'illustration' ? 'illustration_url' : 'gesture_image_url'

    const { data: updatedRows, error: dbError } = await supabaseAdmin
      .from('vocabularies')
      .update({ [updateColumn]: null })
      .eq('id', wordId)
      .select('id')

    if (dbError) {
      console.error('[Database Delete Error]:', dbError)
      return NextResponse.json(
        { error: 'Không thể gỡ ảnh trong cơ sở dữ liệu' },
        { status: 500 }
      )
    }

    if (!updatedRows || updatedRows.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy từ vựng cần xóa ảnh' },
        { status: 404 }
      )
    }

    if (imageUrl) {
      try {
        const parts = imageUrl.split(`/${BUCKET_NAME}/`)
        const filePath = parts.length > 1 ? decodeURIComponent(parts[1]) : null
        // Chống xóa file ngoài phạm vi hoặc path traversal
        if (
          filePath &&
          !filePath.includes('..') &&
          !filePath.includes('/') &&
          filePath.startsWith('word_')
        ) {
          await supabaseAdmin.storage.from(BUCKET_NAME).remove([filePath])
        }
      } catch (removeErr) {
        console.warn('[Storage Remove Warning]:', removeErr)
      }
    }

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    console.error('[API Delete Exception]:', err)
    return NextResponse.json(
      { error: 'Lỗi không xác định khi xóa ảnh' },
      { status: 500 }
    )
  }
}
