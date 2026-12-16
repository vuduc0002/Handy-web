/**
 * Chuyển đổi mọi định dạng link YouTube thành URL embed chuẩn.
 * Hỗ trợ: watch?v=ID, youtu.be/ID, youtube.com/shorts/ID, đã là embed.
 * Chặn các scheme nguy hiểm (javascript:, data:, vbscript:) và tránh nối lặp query params.
 */
export function getEmbedYoutubeUrl(url: string): string {
  if (!url) return ''
  const trimmed = url.trim()
  if (!trimmed) return ''

  // Chỉ cho phép đường dẫn tương đối bắt đầu bằng '/' hoặc URL http(s)://
  if (!trimmed.startsWith('/') && !/^https?:\/\//i.test(trimmed)) {
    return ''
  }

  try {
    // Đã là embed → kiểm tra bằng URL parser để không nối trùng autoplay & enablejsapi
    if (trimmed.includes('youtube.com/embed/') || trimmed.includes('youtube-nocookie.com/embed/')) {
      const parsed = new URL(trimmed)
      if (!parsed.searchParams.has('autoplay')) {
        parsed.searchParams.set('autoplay', '1')
      }
      if (!parsed.searchParams.has('enablejsapi')) {
        parsed.searchParams.set('enablejsapi', '1')
      }
      return parsed.toString()
    }

    // Lấy video ID từ các định dạng khác nhau
    let videoId: string | null = null

    // youtube.com/watch?v=ID hoặc youtube.com/watch?v=ID&list=...
    const watchMatch = trimmed.match(/[?&]v=([a-zA-Z0-9_-]{11})/)
    if (watchMatch) {
      videoId = watchMatch[1]
    }

    // youtu.be/ID
    if (!videoId) {
      const shortMatch = trimmed.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/)
      if (shortMatch) videoId = shortMatch[1]
    }

    // youtube.com/shorts/ID
    if (!videoId) {
      const shortsMatch = trimmed.match(/youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/)
      if (shortsMatch) videoId = shortsMatch[1]
    }

    if (videoId) {
      return `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0&enablejsapi=1`
    }

    // Không phải YouTube (VD: file .mp4 trên Supabase Storage) → trả về URL hợp lệ
    return trimmed
  } catch {
    return trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed) ? trimmed : ''
  }
}

export interface SortableTopic {
  id?: string | number
  title?: string | null
  created_at?: string | null
}

/**
 * Trích xuất số thứ tự từ tiêu đề chủ đề (VD: "Chủ đề 1: Bảng Chữ Cái" -> 1, "Chủ đề 04: Động vật" -> 4).
 */
export function extractTopicOrder(title?: string | null): number | null {
  if (!title) return null
  const trimmed = title.trim()
  if (!trimmed) return null

  const prefixedMatch = trimmed.match(
    /^(?:chủ\s*đề|chu\s*de|bài|bai|topic|lesson)\s*0*(\d+)\b/i
  )
  if (prefixedMatch) {
    const parsed = Number.parseInt(prefixedMatch[1], 10)
    if (Number.isFinite(parsed)) return parsed
  }

  const leadingNumberMatch = trimmed.match(/^0*(\d+)\s*[:.\-–—)]/)
  if (leadingNumberMatch) {
    const parsed = Number.parseInt(leadingNumberMatch[1], 10)
    if (Number.isFinite(parsed)) return parsed
  }

  return null
}

/**
 * Sắp xếp danh sách chủ đề theo thứ tự số (Chủ đề 1, 2, 3, 4, ...),
 * thay vì chỉ dựa vào created_at (dễ bị đảo thứ tự khi nhiều chủ đề trùng timestamp).
 */
export function sortTopics<T extends SortableTopic>(topics: readonly T[]): T[] {
  return [...topics].sort((a, b) => {
    const orderA = extractTopicOrder(a.title)
    const orderB = extractTopicOrder(b.title)

    if (orderA !== null && orderB !== null && orderA !== orderB) {
      return orderA - orderB
    }
    if (orderA !== null && orderB === null) return -1
    if (orderA === null && orderB !== null) return 1

    const timeA = a.created_at ? Date.parse(a.created_at) : Number.NaN
    const timeB = b.created_at ? Date.parse(b.created_at) : Number.NaN
    if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
      return timeA - timeB
    }

    const titleDiff = (a.title ?? '').localeCompare(b.title ?? '', 'vi', {
      numeric: true,
      sensitivity: 'base',
    })
    if (titleDiff !== 0) return titleDiff

    return String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })
}
