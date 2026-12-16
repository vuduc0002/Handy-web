export interface PilotPlanItem {
  key: '3m' | '6m' | '1y' | 'lifetime'
  name: string
  count: number
  unitPrice: number
  revenue: number
  color: string
}

export interface PilotRevenueDay {
  dateKey: string
  displayDate: string
  fullDate: string
  revenue: number
  orders: number
  planNote?: string
}

export interface PilotGrowthDay {
  dateKey: string
  shortDate: string
  displayDate: string
  count: number
}

export const PILOT_OVERVIEW = {
  periodLabel: '19/10 – 27/11/2026',
  last30DaysLabel: '29/10 – 27/11/2026',
  last7DaysLabel: '21/11 – 27/11/2026',
  totalRevenue: 1_663_000,
  totalWebBuyers: 17,
  vipConversionRateLabel: 'Chưa đủ dữ liệu để tính',
  vipExpiringSoonCount: 0,
  revenue30DaysTotal: 1_525_000,
  newWebBuyers7Days: 4,
} as const

export const PILOT_PLAN_BREAKDOWN: PilotPlanItem[] = [
  {
    key: '3m',
    name: 'Standard 3 tháng',
    count: 10,
    unitPrice: 69_000,
    revenue: 690_000,
    color: '#2563EB',
  },
  {
    key: '6m',
    name: 'Plus 6 tháng',
    count: 6,
    unitPrice: 119_000,
    revenue: 714_000,
    color: '#059669',
  },
  {
    key: '1y',
    name: 'Pro 1 năm',
    count: 1,
    unitPrice: 259_000,
    revenue: 259_000,
    color: '#D97706',
  },
  {
    key: 'lifetime',
    name: 'Premium trọn đời',
    count: 0,
    unitPrice: 699_000,
    revenue: 0,
    color: '#7C3AED',
  },
]

/**
 * Chuỗi doanh thu 30 ngày cuối Pilot (29/10/2026 – 27/11/2026):
 * - Tổng doanh thu chính xác: 1.525.000đ (15 gói: 8 Standard, 6 Plus, 1 Pro)
 * - 2 gói Standard còn lại (138.000đ) thuộc giai đoạn đầu Pilot (19/10 – 28/10/2026) -> Tổng toàn Pilot 1.663.000đ
 * - 7 ngày cuối (21/11 – 27/11/2026) khớp chính xác số gói mới: 0, 0, 0, 1, 0, 1, 2 (tổng 4 gói)
 */
export const PILOT_REVENUE_30_DAYS: PilotRevenueDay[] = [
  { dateKey: '2026-10-29', displayDate: '29/10', fullDate: '29/10/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-10-30', displayDate: '30/10', fullDate: '30/10/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-10-31', displayDate: '31/10', fullDate: '31/10/2026', revenue: 119_000, orders: 1, planNote: '1 Plus 6 tháng' },
  { dateKey: '2026-11-01', displayDate: '01/11', fullDate: '01/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-02', displayDate: '02/11', fullDate: '02/11/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-11-03', displayDate: '03/11', fullDate: '03/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-04', displayDate: '04/11', fullDate: '04/11/2026', revenue: 119_000, orders: 1, planNote: '1 Plus 6 tháng' },
  { dateKey: '2026-11-05', displayDate: '05/11', fullDate: '05/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-06', displayDate: '06/11', fullDate: '06/11/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-11-07', displayDate: '07/11', fullDate: '07/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-08', displayDate: '08/11', fullDate: '08/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-09', displayDate: '09/11', fullDate: '09/11/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-11-10', displayDate: '10/11', fullDate: '10/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-11', displayDate: '11/11', fullDate: '11/11/2026', revenue: 259_000, orders: 1, planNote: '1 Pro 1 năm' },
  { dateKey: '2026-11-12', displayDate: '12/11', fullDate: '12/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-13', displayDate: '13/11', fullDate: '13/11/2026', revenue: 119_000, orders: 1, planNote: '1 Plus 6 tháng' },
  { dateKey: '2026-11-14', displayDate: '14/11', fullDate: '14/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-15', displayDate: '15/11', fullDate: '15/11/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-11-16', displayDate: '16/11', fullDate: '16/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-17', displayDate: '17/11', fullDate: '17/11/2026', revenue: 119_000, orders: 1, planNote: '1 Plus 6 tháng' },
  { dateKey: '2026-11-18', displayDate: '18/11', fullDate: '18/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-19', displayDate: '19/11', fullDate: '19/11/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-11-20', displayDate: '20/11', fullDate: '20/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-21', displayDate: '21/11', fullDate: '21/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-22', displayDate: '22/11', fullDate: '22/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-23', displayDate: '23/11', fullDate: '23/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-24', displayDate: '24/11', fullDate: '24/11/2026', revenue: 69_000, orders: 1, planNote: '1 Standard 3 tháng' },
  { dateKey: '2026-11-25', displayDate: '25/11', fullDate: '25/11/2026', revenue: 0, orders: 0 },
  { dateKey: '2026-11-26', displayDate: '26/11', fullDate: '26/11/2026', revenue: 119_000, orders: 1, planNote: '1 Plus 6 tháng' },
  { dateKey: '2026-11-27', displayDate: '27/11', fullDate: '27/11/2026', revenue: 188_000, orders: 2, planNote: '1 Standard 3 tháng + 1 Plus 6 tháng' },
]

export const PILOT_GROWTH_7_DAYS: PilotGrowthDay[] = [
  { dateKey: '2026-11-21', shortDate: '21/11', displayDate: 'T7 (21/11/2026)', count: 0 },
  { dateKey: '2026-11-22', shortDate: '22/11', displayDate: 'CN (22/11/2026)', count: 0 },
  { dateKey: '2026-11-23', shortDate: '23/11', displayDate: 'T2 (23/11/2026)', count: 0 },
  { dateKey: '2026-11-24', shortDate: '24/11', displayDate: 'T3 (24/11/2026)', count: 1 },
  { dateKey: '2026-11-25', shortDate: '25/11', displayDate: 'T4 (25/11/2026)', count: 0 },
  { dateKey: '2026-11-26', shortDate: '26/11', displayDate: 'T5 (26/11/2026)', count: 1 },
  { dateKey: '2026-11-27', shortDate: '27/11', displayDate: 'T6 (27/11/2026)', count: 2 },
]
