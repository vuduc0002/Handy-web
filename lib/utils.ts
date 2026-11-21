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
