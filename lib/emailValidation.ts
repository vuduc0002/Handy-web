export interface EmailValidationResult {
  valid: boolean
  normalizedEmail: string
  error?: string
  suggestedEmail?: string
}

export interface TranslatedAuthError {
  text: string
  isUnconfirmed?: boolean
  isRateLimited?: boolean
}

const COMMON_DOMAIN_TYPOS: Record<string, string> = {
  // Gmail
  'gmai.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gimail.com': 'gmail.com',
  'gmali.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmaiil.com': 'gmail.com',
  'gmaul.com': 'gmail.com',
  'gmeil.com': 'gmail.com',
  'gmil.com': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.c': 'gmail.com',
  'gmail.vn': 'gmail.com',
  'gmail.com.vn': 'gmail.com',
  'gmai.vn': 'gmail.com',
  // Yahoo
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.cm': 'yahoo.com',
  // Outlook / Hotmail / iCloud
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'hotmai.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'iclod.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'icloud.con': 'icloud.com',
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

/**
 * Kiểm tra định dạng và phát hiện lỗi gõ nhầm phổ biến trước khi gửi email xác thực
 * để tránh gửi thư tới địa chỉ không tồn tại (gây hard bounce & ảnh hưởng uy tín SMTP).
 */
export function validateRegistrationEmail(rawEmail: string): EmailValidationResult {
  const normalizedEmail = normalizeEmail(rawEmail)

  if (!normalizedEmail) {
    return {
      valid: false,
      normalizedEmail,
      error: 'Vui lòng nhập địa chỉ email của bạn.',
    }
  }

  if (/\s/.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error: 'Địa chỉ email không được chứa khoảng trắng.',
    }
  }

  const atParts = normalizedEmail.split('@')
  if (atParts.length !== 2 || !BASIC_EMAIL_REGEX.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      error: 'Địa chỉ email chưa đúng định dạng (ví dụ: tenban@gmail.com).',
    }
  }

  const [localPart, domainPart] = atParts

  const suggestedDomain = COMMON_DOMAIN_TYPOS[domainPart]
  if (suggestedDomain) {
    const suggestedEmail = `${localPart}@${suggestedDomain}`
    return {
      valid: false,
      normalizedEmail,
      suggestedEmail,
      error: `Đuôi email "@${domainPart}" có vẻ bị gõ nhầm. Ý bạn là ${suggestedEmail}?`,
    }
  }

  // Google quy định tên tài khoản @gmail.com bắt buộc 6–30 ký tự (chữ cái, số, dấu chấm)
  if (domainPart === 'gmail.com' || domainPart === 'googlemail.com') {
    const baseLocal = localPart.split('+')[0]
    if (
      baseLocal.startsWith('.') ||
      baseLocal.endsWith('.') ||
      baseLocal.includes('..') ||
      /[^a-z0-9.]/i.test(baseLocal)
    ) {
      return {
        valid: false,
        normalizedEmail,
        error:
          'Tên tài khoản Gmail chỉ được gồm chữ cái không dấu, số và dấu chấm (không đứng đầu/cuối hoặc liền nhau).',
      }
    }

    if (baseLocal.length < 6 || baseLocal.length > 30) {
      return {
        valid: false,
        normalizedEmail,
        error: `Địa chỉ "${normalizedEmail}" không hợp lệ vì Google quy định tên Gmail phải từ 6 đến 30 ký tự. Vui lòng kiểm tra lại xem bạn có nhập thiếu ký tự không.`,
      }
    }
  }

  return {
    valid: true,
    normalizedEmail,
  }
}

/**
 * Chuyển thông báo lỗi Supabase Auth sang tiếng Việt rõ ràng để người dùng biết cách xử lý.
 */
export function translateAuthError(rawMessage: string): TranslatedAuthError {
  const lower = rawMessage.toLowerCase()

  if (lower.includes('email not confirmed')) {
    return {
      text: 'Email này chưa được xác nhận. Vui lòng mở hộp thư (kiểm tra cả mục Thư rác / Spam) để bấm link kích hoạt, hoặc bấm nút "Gửi lại email xác nhận" bên dưới.',
      isUnconfirmed: true,
    }
  }

  if (lower.includes('invalid login credentials')) {
    return {
      text: 'Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.',
    }
  }

  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return {
      text: 'Email này đã được đăng ký tài khoản HANDY trước đó. Vui lòng chuyển sang Đăng nhập hoặc dùng Quên mật khẩu.',
    }
  }

  if (
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('for security purposes, you can only request this after')
  ) {
    const secMatch = rawMessage.match(/(\d+)\s*seconds?/i)
    const waitHint = secMatch ? `${secMatch[1]} giây` : 'khoảng 60 giây'
    return {
      text: `Bạn vừa yêu cầu gửi email gần đây hoặc hệ thống đang giới hạn tốc độ gửi. Vui lòng đợi ${waitHint} rồi thử lại.`,
      isRateLimited: true,
    }
  }

  if (
    lower.includes('error sending confirmation') ||
    lower.includes('error sending recovery') ||
    lower.includes('unexpected_failure')
  ) {
    return {
      text: 'Hệ thống gửi email xác nhận đang tạm gián đoạn. Vui lòng thử lại sau 1–2 phút hoặc liên hệ hỗ trợ HANDY.',
    }
  }

  if (lower.includes('password should be at least')) {
    return {
      text: 'Mật khẩu cần có ít nhất 6 ký tự.',
    }
  }

  if (lower.includes('invalid email') || (lower.includes('email address') && lower.includes('invalid'))) {
    return {
      text: 'Địa chỉ email không hợp lệ. Vui lòng kiểm tra kỹ lại địa chỉ email của bạn.',
    }
  }

  return { text: rawMessage }
}
