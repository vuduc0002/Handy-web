'use client'

import React, { useMemo } from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import { UserPlus, TrendingUp, Loader2, Users } from 'lucide-react'
import type { PilotGrowthDay } from '../pilotData'
import { PILOT_OVERVIEW } from '../pilotData'

interface UserAcquisitionChartProps {
  data: PilotGrowthDay[]
  loading?: boolean
}

function CustomAcquisitionBarTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: PilotGrowthDay }>
}) {
  if (active && payload && payload.length) {
    const item = payload[0].payload
    return (
      <div className="bg-gray-900 text-white px-3.5 py-2.5 rounded-lg shadow-xl text-xs border border-gray-800 space-y-1">
        <p className="text-gray-400 font-semibold border-b border-gray-800 pb-1">
          {item.displayDate}
        </p>
        <div className="flex items-center justify-between gap-4">
          <span className="text-gray-300">Gói web mới:</span>
          <span className="font-mono font-bold text-[#7FAAFF] text-sm">
            +{item.count} gói
          </span>
        </div>
      </div>
    )
  }
  return null
}

export default function UserAcquisitionChart({
  data,
  loading = false,
}: UserAcquisitionChartProps) {
  const totalNewUsers7Days = useMemo(() => {
    return data.reduce((sum, item) => sum + item.count, 0)
  }, [data])

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs flex flex-col justify-between h-full">
      {/* Header Thẻ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1E4FA8]">
              <UserPlus className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-gray-900">
              Tăng trưởng người dùng mới
            </h2>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Số người dùng mua gói web mới trong 7 ngày cuối pilot ({PILOT_OVERVIEW.last7DaysLabel})
          </p>
        </div>

        {/* Badge thống kê nhanh */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-[#1E4FA8] text-xs font-semibold">
            <Users className="w-3.5 h-3.5" />
            <span>+{totalNewUsers7Days} người dùng mua gói web (7 ngày)</span>
          </span>
        </div>
      </div>

      {/* Vùng vẽ biểu đồ Bar Chart */}
      <div className="h-64 sm:h-72 w-full my-2">
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center text-gray-400">
            <Loader2 className="w-6 h-6 animate-spin mb-2 text-gray-600" />
            <span className="text-xs">Đang tải biểu đồ tăng trưởng...</span>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              margin={{ top: 15, right: 10, left: -20, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
              <XAxis
                dataKey="shortDate"
                tickLine={false}
                axisLine={false}
                tick={{ fill: '#6B7280', fontSize: 11, fontWeight: 600 }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fill: '#6B7280', fontSize: 11 }}
                allowDecimals={false}
                domain={[0, 3]}
              />
              <Tooltip content={<CustomAcquisitionBarTooltip />} />
              <Bar
                dataKey="count"
                fill="#1E4FA8"
                radius={[6, 6, 0, 0]}
                barSize={32}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Footer ý nghĩa kinh doanh */}
      <div className="pt-3 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
        <span className="flex items-center gap-1 text-gray-600">
          <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
          <span>Tổng cộng {totalNewUsers7Days} gói web mới trong 7 ngày cuối pilot</span>
        </span>
        <span className="font-semibold text-gray-700">
          Pilot {PILOT_OVERVIEW.last7DaysLabel}
        </span>
      </div>
    </div>
  )
}
