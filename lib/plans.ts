import type { PlanType } from './types'

export interface VipPlanConfig {
  id: PlanType
  label: string
  badge: string
  duration: string
  price: number
  priceDisplay: string
  amountDisplay: string
  code: string
  savings?: string
  highlight?: boolean
  features: string[]
}

export const PLANS: VipPlanConfig[] = [
  {
    id: '3m',
    label: 'Gói Standard (3 tháng)',
    badge: 'GÓI STANDARD (3 THÁNG)',
    duration: '3 tháng',
    price: 49000,
    priceDisplay: '49.000đ',
    amountDisplay: '49.000 VNĐ',
    code: 'HD3M',
    features: [
      'Mở khóa toàn bộ chủ đề',
      'Luyện tập không giới hạn',
      'Truy cập video HD',
    ],
  },
  {
    id: '6m',
    label: 'Gói Plus (6 tháng)',
    badge: 'GÓI PLUS (6 THÁNG)',
    duration: '6 tháng',
    price: 99000,
    priceDisplay: '99.000đ',
    amountDisplay: '99.000 VNĐ',
    code: 'HD6M',
    features: [
      'Mở khóa toàn bộ chủ đề',
      'Luyện tập không giới hạn',
      'Truy cập video HD',
      'Ưu tiên hỗ trợ',
    ],
  },
  {
    id: '1y',
    label: 'Gói Pro (1 năm)',
    badge: 'GÓI PRO (1 NĂM)',
    duration: '1 năm',
    price: 149000,
    priceDisplay: '149.000đ',
    amountDisplay: '149.000 VNĐ',
    code: 'HD1Y',
    savings: 'Tiết kiệm 49.000đ',
    highlight: true,
    features: [
      'Mở khóa toàn bộ chủ đề',
      'Luyện tập không giới hạn',
      'Truy cập video HD',
      'Ưu tiên hỗ trợ',
      'Nội dung mới sớm nhất',
    ],
  },
  {
    id: 'lifetime',
    label: 'Gói Premium (Trọn đời)',
    badge: 'GÓI PREMIUM (TRỌN ĐỜI)',
    duration: 'Trọn đời',
    price: 269000,
    priceDisplay: '269.000đ',
    amountDisplay: '269.000 VNĐ',
    code: 'HDLIFETIME',
    savings: 'Không cần gia hạn',
    features: [
      'Mở khóa toàn bộ chủ đề',
      'Luyện tập không giới hạn',
      'Truy cập video HD',
      'Ưu tiên hỗ trợ',
      'Nội dung mới sớm nhất',
      'Cập nhật vĩnh viễn',
    ],
  },
]

export const PLAN_PRICES: Record<PlanType, number> = {
  '3m': 49000,
  '6m': 99000,
  '1y': 149000,
  lifetime: 269000,
}

export const MIN_PLAN_PRICE = PLAN_PRICES['3m']
