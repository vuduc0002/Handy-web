'use client'

import React from 'react'
import { Calendar, Layers, Loader2 } from 'lucide-react'
import type { PilotPlanItem } from '../pilotData'
import { PILOT_OVERVIEW } from '../pilotData'

interface PilotBreakdownCardProps {
  plans: PilotPlanItem[]
  loading?: boolean
}

function formatCurrencyVND(val: number): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)
}

export default function PilotBreakdownCard({
  plans,
  loading = false,
}: PilotBreakdownCardProps) {
  const totalRevenue = PILOT_OVERVIEW.totalRevenue

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs flex flex-col justify-between h-full">
      {/* Header Thẻ */}
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-gray-900">
              Chi tiết gói & mốc Pilot
            </h2>
            <p className="text-xs text-gray-500">
              Doanh thu từng gói web ({PILOT_OVERVIEW.periodLabel})
            </p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex-1 min-h-[240px] flex flex-col items-center justify-center text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin mb-2 text-gray-600" />
          <span className="text-xs">Đang tải chi tiết gói Pilot...</span>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between gap-4">
          {/* Danh sách chi tiết 4 gói */}
          <div className="space-y-3">
            {plans.map((plan) => {
              const revenueShare =
                totalRevenue > 0 ? Math.round((plan.revenue / totalRevenue) * 100) : 0
              return (
                <div key={plan.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: plan.color }}
                      />
                      <span className="font-semibold text-gray-800 truncate">
                        {plan.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono">
                      <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                        {plan.count} gói
                      </span>
                      <span className="font-bold text-gray-900 min-w-[78px] text-right">
                        {formatCurrencyVND(plan.revenue)}
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${revenueShare}%`,
                        backgroundColor: plan.color,
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>

          {/* Tóm tắt các mốc thời gian Pilot */}
          <div className="pt-3 border-t border-gray-100 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              <Calendar className="w-3.5 h-3.5" />
              <span>Các mốc thời gian Pilot</span>
            </div>

            <div className="rounded-lg bg-gray-50 border border-gray-100 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-600">Toàn pilot ({PILOT_OVERVIEW.periodLabel})</span>
                <span className="font-mono font-bold text-gray-900">
                  {formatCurrencyVND(PILOT_OVERVIEW.totalRevenue)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-600">30 ngày cuối ({PILOT_OVERVIEW.last30DaysLabel})</span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatCurrencyVND(PILOT_OVERVIEW.revenue30DaysTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-600">7 ngày cuối ({PILOT_OVERVIEW.last7DaysLabel})</span>
                <span className="font-mono font-bold text-[#1E4FA8]">
                  {PILOT_OVERVIEW.newWebBuyers7Days} gói web mới
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
