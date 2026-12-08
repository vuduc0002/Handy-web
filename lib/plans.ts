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
    price: 69000,
    priceDisplay: '69.000đ',
    amountDisplay: '69.000 VNĐ',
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
    price: 119000,
    priceDisplay: '119.000đ',
    amountDisplay: '119.000 VNĐ',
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
    label: 'Gói Pro (12 tháng)',
    badge: 'GÓI PRO (12 THÁNG)',
    duration: '12 tháng',
    price: 259000,
    priceDisplay: '259.000đ',
    amountDisplay: '259.000 VNĐ',
    code: 'HD1Y',
    savings: 'Tiết kiệm 17.000đ',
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
    label: 'Gói Premium (Trọn Đời)',
    badge: 'GÓI PREMIUM (TRỌN ĐỜI)',
    duration: 'Trọn Đời',
    price: 699000,
    priceDisplay: '699.000đ',
    amountDisplay: '699.000 VNĐ',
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
  '3m': 69000,
  '6m': 119000,
  '1y': 259000,
  lifetime: 699000,
}

export const MIN_PLAN_PRICE = PLAN_PRICES['3m']
