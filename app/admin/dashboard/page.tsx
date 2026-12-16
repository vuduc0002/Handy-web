'use client'

import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import {
  Users,
  Percent,
  DollarSign,
  Download,
  Loader2,
  RefreshCw,
  AlertTriangle,
  TrendingUp,
  PieChart as PieChartIcon,
  Clock,
  Calendar,
} from 'lucide-react'
import UserAcquisitionChart from './components/UserAcquisitionChart'
import PilotBreakdownCard from './components/PilotBreakdownCard'
import {
  PILOT_OVERVIEW,
  PILOT_PLAN_BREAKDOWN,
  PILOT_REVENUE_30_DAYS,
  PILOT_GROWTH_7_DAYS,
  type PilotRevenueDay,
} from './pilotData'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts'

const emptySubscribe = () => () => {}

function formatCurrencyVND(val: number): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)
}

/**
 * Chống CSV Formula Injection (escape dấu ngoặc kép và chặn ký tự đầu dòng =, +, -, @, \t, \r)
 */
function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value)
  const escaped = raw.replace(/"/g, '""')
  if (/^[=+\-@\t\r]/.test(escaped)) {
    return `"'${escaped}"`
  }
  return `"${escaped}"`
}

function CustomDashboardAreaTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: PilotRevenueDay }>
}) {
  if (active && payload && payload.length) {
    const item = payload[0].payload
    return (
      <div className="bg-gray-900 text-white px-3 py-2 rounded-md shadow-md text-xs border border-gray-800 space-y-0.5">
        <p className="text-gray-400 font-medium">Ngày {item.fullDate}</p>
        <p className="text-emerald-400 font-bold text-sm font-mono">
          {formatCurrencyVND(item.revenue)}
        </p>
        <p className="text-[11px] text-gray-300">
          {item.orders > 0
            ? `${item.orders} gói mới${item.planNote ? ` (${item.planNote})` : ''}`
            : 'Chưa phát sinh gói mới'}
        </p>
      </div>
    )
  }
  return null
}

function CustomDashboardPieTooltip({
  active,
  payload,
  totalPlans,
}: {
  active?: boolean
  payload?: Array<{
    name?: string
    value?: number
    payload?: { revenue?: number; count?: number }
  }>
  totalPlans: number
}) {
  if (active && payload && payload.length) {
    const item = payload[0]
    const count = Number(item.value ?? 0)
    const revenue = Number(item.payload?.revenue ?? 0)
    const pct = totalPlans > 0 ? ((count / totalPlans) * 100).toFixed(1) : '0'
    return (
      <div className="bg-gray-900 text-white px-3 py-2 rounded-md shadow-md text-xs border border-gray-800 space-y-0.5">
        <p className="text-gray-300 font-medium">{item.name}</p>
        <p className="text-amber-400 font-bold text-sm font-mono">
          {count} gói ({pct}%)
        </p>
        <p className="text-emerald-400 font-mono text-[11px]">
          {formatCurrencyVND(revenue)}
        </p>
      </div>
    )
  }
  return null
}

export default function AdminDashboardPage() {
  const router = useRouter()
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [loading, setLoading] = useState(false)
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )

  // Hiệu ứng làm mới nhẹ cho dữ liệu tĩnh giai đoạn Pilot
  const handleRefresh = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current)
    }
    setLoading(true)
    refreshTimerRef.current = setTimeout(() => {
      setLoading(false)
      refreshTimerRef.current = null
    }, 350)
  }, [])

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current)
      }
    }
  }, [])

  // Xác thực quyền ADMIN
  useEffect(() => {
    let isMounted = true

    const verifyAdmin = async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user) {
          alert('Bạn không có quyền truy cập trang này')
          router.push('/')
          return
        }

        const { data: profile } = await supabase
          .from('profiles')
          .select('role, email')
          .eq('id', user.id)
          .maybeSingle()

        if (!profile || profile.role !== 'ADMIN') {
          alert('Bạn không có quyền truy cập trang này')
          router.push('/')
          return
        }

        if (isMounted) {
          setAuthorized(true)
          setCheckingAuth(false)
        }
      } catch (err) {
        console.error('Lỗi xác thực Admin:', err)
        alert('Bạn không có quyền truy cập trang này')
        router.push('/')
      }
    }

    verifyAdmin()

    return () => {
      isMounted = false
    }
  }, [router])

  // Xuất báo cáo tổng hợp giai đoạn Pilot ra CSV
  const handleExportCSV = () => {
    const lines: string[][] = [
      ['Hạng mục báo cáo Pilot (19/10–27/11/2026)', 'Giá trị', 'Ghi chú'],
      ['Tổng doanh thu toàn pilot', String(PILOT_OVERVIEW.totalRevenue), `Giai đoạn ${PILOT_OVERVIEW.periodLabel}`],
      ['Tổng người dùng mua gói web', `${PILOT_OVERVIEW.totalWebBuyers} người`, 'Tổng số gói web đã bán'],
      ['Tỷ lệ chuyển đổi VIP', PILOT_OVERVIEW.vipConversionRateLabel, 'Dữ liệu giai đoạn Pilot'],
      ['VIP sắp hết hạn', `${PILOT_OVERVIEW.vipExpiringSoonCount} tài khoản`, 'Trong 30 ngày tới'],
      ['Doanh thu 30 ngày cuối pilot', String(PILOT_OVERVIEW.revenue30DaysTotal), `Giai đoạn ${PILOT_OVERVIEW.last30DaysLabel}`],
      ['Tăng trưởng người dùng mới (7 ngày)', `${PILOT_OVERVIEW.newWebBuyers7Days} người dùng mua gói web`, `Giai đoạn ${PILOT_OVERVIEW.last7DaysLabel}`],
      ['', '', ''],
      ['Cơ cấu gói cước VIP', 'Số gói', 'Doanh thu (VND)'],
      ...PILOT_PLAN_BREAKDOWN.map((plan) => [
        plan.name,
        `${plan.count} gói`,
        String(plan.revenue),
      ]),
      ['', '', ''],
      ['Tăng trưởng 7 ngày cuối pilot (21/11–27/11/2026)', 'Gói web mới', 'Doanh thu ngày (VND)'],
      ...PILOT_GROWTH_7_DAYS.map((day) => {
        const revDay = PILOT_REVENUE_30_DAYS.find((r) => r.dateKey === day.dateKey)
        return [day.shortDate, String(day.count), String(revDay?.revenue ?? 0)]
      }),
    ]

    const csvContent =
      '\uFEFF' +
      lines.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(',')).join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute('download', 'Bao_Cao_Thong_Ke_Pilot_HANDY_2026.csv')
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  if (checkingAuth) {
    return (
      <div className="fixed inset-0 z-50 bg-gray-50 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-gray-800 animate-spin mb-3" />
        <p className="text-gray-500 font-medium text-xs uppercase tracking-wide">
          Đang xác thực quyền quản trị viên...
        </p>
      </div>
    )
  }

  if (!authorized) return null

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans antialiased">
      {/* Main Container - Compact & High Performance */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Page Heading & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-gray-200">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
                Bảng điều khiển & Doanh thu
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-[#1E4FA8] border border-blue-200">
                <Calendar className="w-3 h-3" />
                Pilot {PILOT_OVERVIEW.periodLabel}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Thống kê doanh thu toàn pilot, tỷ trọng 4 gói web và tăng trưởng người dùng mới
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-300 rounded-lg shadow-2xs transition active:scale-95 disabled:opacity-50 cursor-pointer"
              title="Làm mới dữ liệu"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-gray-500' : 'text-gray-600'}`}
              />
              <span>Làm mới</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold shadow-xs transition active:scale-95 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất dữ liệu CSV</span>
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* HÀNG 1: THẺ TÓM TẮT (4 CỘT)                                               */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Tổng Doanh Thu */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Tổng Doanh Thu
              </span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 font-mono">
                {loading ? '...' : formatCurrencyVND(PILOT_OVERVIEW.totalRevenue)}
              </p>
              <p className="text-xs text-gray-500 font-medium mt-1">
                Toàn pilot ({PILOT_OVERVIEW.periodLabel})
              </p>
            </div>
          </div>

          {/* Card 2: Tổng Người Dùng Mua Gói Web */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Người Dùng Mua Gói Web
              </span>
              <div className="w-8 h-8 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-600">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight font-mono">
                {loading ? '...' : `${PILOT_OVERVIEW.totalWebBuyers} người`}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                +{PILOT_OVERVIEW.newWebBuyers7Days} người dùng trong 7 ngày cuối pilot
              </p>
            </div>
          </div>

          {/* Card 3: Tỷ Lệ Chuyển Đổi VIP */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                Tỷ Lệ Chuyển Đổi VIP
              </span>
              <div className="w-8 h-8 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-600">
                <Percent className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <p className="text-lg sm:text-xl font-bold text-gray-700 tracking-tight leading-snug">
                {loading ? '...' : PILOT_OVERVIEW.vipConversionRateLabel}
              </p>
              <p className="text-xs text-gray-500 mt-1.5">
                Giai đoạn pilot hiện ghi nhận {PILOT_OVERVIEW.totalWebBuyers} người mua gói
              </p>
            </div>
          </div>

          {/* Card 4: VIP Sắp Hết Hạn */}
          <div className="bg-white rounded-xl border border-amber-300 p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-900 uppercase tracking-wider">
                VIP Sắp Hết Hạn
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
            </div>
            <div className="mt-3">
              <p className="text-2xl sm:text-3xl font-bold text-amber-900 tracking-tight font-mono">
                {loading ? '...' : `${PILOT_OVERVIEW.vipExpiringSoonCount} tài khoản`}
              </p>
              <div className="flex items-center gap-1.5 text-xs text-amber-700 font-medium mt-1">
                <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>Trong 30 ngày tới cần gia hạn</span>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* HÀNG 2: BIỂU ĐỒ DOANH THU 30 NGÀY & TỶ TRỌNG GÓI VIP (RECHARTS)           */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Cột trái (chiếm 2/3): Doanh thu 30 ngày qua */}
          <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  <h2 className="text-base font-bold text-gray-900">
                    Doanh thu 30 ngày qua
                  </h2>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Doanh thu 30 ngày cuối pilot ({PILOT_OVERVIEW.last30DaysLabel})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <span className="text-xs font-bold font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                  {formatCurrencyVND(PILOT_OVERVIEW.revenue30DaysTotal)}
                </span>
                <span className="text-xs font-semibold text-gray-600 bg-gray-100 px-2.5 py-0.5 rounded-md">
                  {PILOT_OVERVIEW.last30DaysLabel}
                </span>
              </div>
            </div>

            <div className="h-72 w-full">
              {!mounted || loading ? (
                <div className="h-full flex flex-col items-center justify-center text-gray-400">
                  <Loader2 className="w-6 h-6 animate-spin mb-2 text-gray-600" />
                  <span className="text-xs">Đang tải biểu đồ...</span>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={PILOT_REVENUE_30_DAYS}
                    margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
                    <XAxis
                      dataKey="displayDate"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: '#6B7280', fontSize: 11 }}
                      interval={3}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: '#6B7280', fontSize: 11 }}
                      tickFormatter={(v) =>
                        v >= 1000000
                          ? `${(v / 1000000).toFixed(1)}M`
                          : v >= 1000
                          ? `${(v / 1000).toFixed(0)}k`
                          : `${v}`
                      }
                    />
                    <Tooltip content={<CustomDashboardAreaTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#059669"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#revenueGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Cột phải (chiếm 1/3): Tỷ trọng gói cước VIP */}
          <div className="lg:col-span-1 bg-white rounded-xl border border-gray-200 p-5 shadow-xs flex flex-col">
            <div className="mb-4">
              <div className="flex items-center gap-2">
                <PieChartIcon className="w-4 h-4 text-indigo-600" />
                <h2 className="text-base font-bold text-gray-900">
                  Tỷ trọng gói cước VIP
                </h2>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Cơ cấu {PILOT_OVERVIEW.totalWebBuyers} gói web toàn pilot ({PILOT_OVERVIEW.periodLabel})
              </p>
            </div>

            <div className="h-72 w-full flex-1">
              {!mounted || loading ? (
                <div className="h-full flex flex-col items-center justify-center text-gray-400">
                  <Loader2 className="w-6 h-6 animate-spin mb-2 text-gray-600" />
                  <span className="text-xs">Đang tải phân bổ gói...</span>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={PILOT_PLAN_BREAKDOWN}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="45%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {PILOT_PLAN_BREAKDOWN.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <CustomDashboardPieTooltip
                          totalPlans={PILOT_OVERVIEW.totalWebBuyers}
                        />
                      }
                    />
                    <Legend
                      verticalAlign="bottom"
                      height={44}
                      iconType="circle"
                      iconSize={8}
                      formatter={(val, entry: { payload?: { count?: number } }) => (
                        <span className="text-[11px] font-medium text-gray-700 ml-1">
                          {val} ({entry?.payload?.count ?? 0})
                        </span>
                      )}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* HÀNG 3: TĂNG TRƯỞNG 7 NGÀY CUỐI & CHI TIẾT GÓI / MỐC PILOT                */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Cột trái (chiếm 2/3): Biểu đồ tăng trưởng người dùng mới (7 ngày cuối pilot) */}
          <div className="lg:col-span-2">
            <UserAcquisitionChart data={PILOT_GROWTH_7_DAYS} loading={loading} />
          </div>

          {/* Cột phải (chiếm 1/3): Chi tiết doanh thu theo 4 gói & các mốc Pilot */}
          <div className="lg:col-span-1">
            <PilotBreakdownCard plans={PILOT_PLAN_BREAKDOWN} loading={loading} />
          </div>
        </div>
      </main>
    </div>
  )
}
