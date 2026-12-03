'use client'

import { useState, useEffect, useMemo, useCallback, useRef, use } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import {
  ArrowLeft,
  BookOpen,
  Plus,
  Edit3,
  Trash2,
  RotateCcw,
  Search,
  ExternalLink,
  Loader2,
  Video,
  Check,
  X,
  RefreshCw,
  FileSpreadsheet,
  Crown,
} from 'lucide-react'
import ImageDropzone from '@/app/components/ImageDropzone'
import ImportExcelModal from '@/app/components/ImportExcelModal'

interface Topic {
  id: string
  title: string
  description: string | null
  is_free: boolean
  is_deleted: boolean
  created_at: string
}

interface Vocabulary {
  id: string
  topic_id: string
  word: string
  meaning: string
  description: string | null
  video_url: string
  illustration_url?: string | null
  gesture_image_url?: string | null
  is_deleted: boolean
  created_at: string
}

export default function AdminTopicDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const router = useRouter()
  const resolvedParams = use(params)
  const topicId = resolvedParams.id

  const [checkingAuth, setCheckingAuth] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [topic, setTopic] = useState<Topic | null>(null)
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DELETED'>('ALL')

  // Modals state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false)
  const [editingVocab, setEditingVocab] = useState<Vocabulary | null>(null)
  const [editingTopic, setEditingTopic] = useState<Topic | null>(null)
  const [topicActionLoading, setTopicActionLoading] = useState(false)
  const [vocabActionId, setVocabActionId] = useState<string | null>(null)
  const [isAddFormOpen, setIsAddFormOpen] = useState(false)

  // Form states - New Vocabulary
  const [newVocab, setNewVocab] = useState({
    word: '',
    meaning: '',
    description: '',
    video_url: '',
  })

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<{
    text: string
    type: 'success' | 'error'
  } | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type })
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null)
      toastTimerRef.current = null
    }, 3500)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current)
      }
    }
  }, [])

  const getAdminAccessToken = useCallback(async (): Promise<string> => {
    const {
      data: { session },
    } = await supabase.auth.getSession()

    if (!session?.access_token) {
      throw new Error('Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại.')
    }

    return session.access_token
  }, [])

  // 1. Tải thông tin Topic và danh sách từ vựng thuộc Topic qua Server Admin API (bypass RLS)
  const fetchTopicAndVocabs = useCallback(async () => {
    try {
      setLoading(true)
      const token = await getAdminAccessToken()
      const headers = { Authorization: `Bearer ${token}` }

      const [topicRes, vocabsRes] = await Promise.all([
        fetch(`/api/admin/topics?id=${encodeURIComponent(topicId)}`, {
          cache: 'no-store',
          headers,
        }),
        fetch(`/api/admin/vocabularies?topicId=${encodeURIComponent(topicId)}`, {
          cache: 'no-store',
          headers,
        }),
      ])

      const [topicJson, vocabsJson] = (await Promise.all([
        topicRes.json().catch(() => ({})),
        vocabsRes.json().catch(() => ({})),
      ])) as [
        { data?: Topic | null; error?: string },
        { data?: Vocabulary[]; error?: string },
      ]

      if (!topicRes.ok) throw new Error(topicJson.error || 'Lỗi khi tải thông tin chủ đề')
      if (!vocabsRes.ok) throw new Error(vocabsJson.error || 'Lỗi khi tải danh sách từ vựng')

      setTopic(
        topicJson.data
          ? { ...topicJson.data, is_deleted: Boolean(topicJson.data.is_deleted) }
          : null
      )
      setVocabularies(
        (vocabsJson.data ?? []).map((v) => ({ ...v, is_deleted: Boolean(v.is_deleted) }))
      )
    } catch (err: unknown) {
      console.error('Lỗi khi tải dữ liệu chủ đề:', err)
      showToast(err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu chủ đề', 'error')
    } finally {
      setLoading(false)
    }
  }, [topicId, getAdminAccessToken, showToast])

  // 2. Xác thực quyền Admin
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
          .select('role')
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
          fetchTopicAndVocabs()
        }
      } catch (err) {
        console.error('Lỗi xác thực Admin:', err)
        router.push('/')
      }
    }

    verifyAdmin()

    return () => {
      isMounted = false
    }
  }, [router, fetchTopicAndVocabs])

  // 3. Cập nhật state ảnh trực tiếp (AJAX)
  const handleImageUpdate = (
    vocabId: string,
    imageType: 'illustration' | 'gesture',
    url: string | null
  ) => {
    const key = imageType === 'illustration' ? 'illustration_url' : 'gesture_image_url'
    setVocabularies((prev) =>
      prev.map((v) => (v.id === vocabId ? { ...v, [key]: url } : v))
    )
    setEditingVocab((prev) =>
      prev && prev.id === vocabId ? { ...prev, [key]: url } : prev
    )
  }

  const patchAdminVocab = async (payload: {
    id: string
    topic_id?: string
    word?: string
    meaning?: string
    description?: string | null
    video_url?: string
    is_deleted?: boolean
  }): Promise<Vocabulary> => {
    const token = await getAdminAccessToken()

    const res = await fetch('/api/admin/vocabularies', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    })

    const result = (await res.json().catch(() => ({}))) as { data?: Vocabulary; error?: string }
    if (!res.ok || !result.data) {
      throw new Error(result.error || 'Không thể cập nhật từ vựng')
    }

    return { ...result.data, is_deleted: Boolean(result.data.is_deleted) }
  }

  // 4. Thêm từ vựng mới qua Server Admin API (bypass RLS)
  const handleAddVocab = async (e: React.FormEvent) => {
    e.preventDefault()
    if (topic?.is_deleted) {
      showToast('Chủ đề này đã bị xóa', 'error')
      return
    }
    if (!newVocab.word.trim() || !newVocab.meaning.trim() || !newVocab.video_url.trim()) {
      showToast('Vui lòng nhập đầy đủ Từ vựng, Ý nghĩa và Link video!', 'error')
      return
    }

    try {
      setActionLoading(true)
      const token = await getAdminAccessToken()
      const res = await fetch('/api/admin/vocabularies', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          topic_id: topicId,
          word: newVocab.word.trim(),
          meaning: newVocab.meaning.trim(),
          description: newVocab.description.trim() || null,
          video_url: newVocab.video_url.trim(),
        }),
      })

      const result = (await res.json().catch(() => ({}))) as { data?: Vocabulary; error?: string }
      if (!res.ok || !result.data) {
        throw new Error(result.error || 'Lỗi khi thêm từ vựng')
      }

      const created: Vocabulary = { ...result.data, is_deleted: Boolean(result.data.is_deleted) }
      setVocabularies((prev) => [created, ...prev])
      setNewVocab({
        word: '',
        meaning: '',
        description: '',
        video_url: '',
      })
      setIsAddFormOpen(false)
      showToast(`Đã thêm từ vựng "${created.word}" thành công!`, 'success')
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi thêm từ vựng', 'error')
    } finally {
      setActionLoading(false)
    }
  }

  // 5. Cập nhật từ vựng (Edit) qua Server Admin API (bypass RLS)
  const handleUpdateVocab = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingVocab) return

    try {
      setActionLoading(true)
      const updated = await patchAdminVocab({
        id: editingVocab.id,
        word: editingVocab.word.trim(),
        meaning: editingVocab.meaning.trim(),
        description: editingVocab.description?.trim() || null,
        video_url: editingVocab.video_url.trim(),
      })

      setVocabularies((prev) =>
        prev.map((v) => (v.id === updated.id ? updated : v))
      )
      setEditingVocab(null)
      showToast(`Cập nhật từ "${updated.word}" thành công!`, 'success')
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi cập nhật từ vựng.', 'error')
    } finally {
      setActionLoading(false)
    }
  }

  // 6. Xóa mềm / Khôi phục từ vựng qua Server Admin API (bypass RLS)
  // Chỉ khôi phục được khi chủ đề đang hiển thị; nếu chủ đề đã bị xóa thì báo lỗi "Chủ đề này đã bị xóa"
  const handleToggleDelete = async (vocab: Vocabulary) => {
    const isTopicDeleted = !topic || Boolean(topic.is_deleted)
    const effectivelyDeleted = Boolean(vocab.is_deleted) || isTopicDeleted

    if (effectivelyDeleted && isTopicDeleted) {
      showToast('Chủ đề này đã bị xóa', 'error')
      return
    }

    const nextDeletedState = !Boolean(vocab.is_deleted)
    const actionName = nextDeletedState ? 'Xóa mềm' : 'Khôi phục'

    try {
      setVocabActionId(vocab.id)
      const updated = await patchAdminVocab({
        id: vocab.id,
        is_deleted: nextDeletedState,
      })

      setVocabularies((prev) =>
        prev.map((v) => (v.id === updated.id ? updated : v))
      )
      showToast(`${actionName} thành công từ "${updated.word}"!`, 'success')
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : `Lỗi khi ${actionName.toLowerCase()} từ vựng.`,
        'error'
      )
    } finally {
      setVocabActionId(null)
    }
  }

  // 7. Gọi API Admin cập nhật chủ đề (Sửa tên/mô tả/VIP hoặc Xóa mềm/Khôi phục)
  const patchAdminTopic = async (payload: {
    id: string
    title?: string
    description?: string | null
    is_free?: boolean
    is_deleted?: boolean
  }): Promise<Topic> => {
    const token = await getAdminAccessToken()

    const res = await fetch('/api/admin/topics', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    })

    const result = (await res.json().catch(() => ({}))) as { data?: Topic; error?: string }
    if (!res.ok || !result.data) {
      throw new Error(result.error || 'Không thể cập nhật chủ đề')
    }

    return { ...result.data, is_deleted: Boolean(result.data.is_deleted) }
  }

  const handleUpdateTopic = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTopic) return
    const trimmedTitle = editingTopic.title.trim()
    if (!trimmedTitle) {
      showToast('Vui lòng nhập tên chủ đề!', 'error')
      return
    }

    try {
      setTopicActionLoading(true)
      const updated = await patchAdminTopic({
        id: editingTopic.id,
        title: trimmedTitle,
        description: editingTopic.description?.trim() || null,
        is_free: editingTopic.is_free,
      })
      setTopic(updated)
      setEditingTopic(null)
      showToast(`Đã cập nhật chủ đề "${updated.title}" thành công!`, 'success')
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi cập nhật chủ đề.', 'error')
    } finally {
      setTopicActionLoading(false)
    }
  }

  const handleToggleTopicDelete = async () => {
    if (!topic) return
    const nextDeletedState = !topic.is_deleted
    const actionName = nextDeletedState ? 'Xóa mềm' : 'Khôi phục'

    if (nextDeletedState) {
      const topicActiveCount = vocabularies.filter((v) => !v.is_deleted).length
      const confirmed = window.confirm(
        `Bạn có chắc muốn xóa mềm chủ đề "${topic.title}"?\n` +
          (topicActiveCount > 0
            ? `Chủ đề này đang có ${topicActiveCount} từ vựng hiển thị — toàn bộ sẽ chuyển sang trạng thái đã xóa và tạm ẩn với học viên cho đến khi chủ đề được khôi phục.`
            : 'Chủ đề sẽ tạm ẩn với học viên và có thể khôi phục bất cứ lúc nào.')
      )
      if (!confirmed) return
    }

    try {
      setTopicActionLoading(true)
      const updated = await patchAdminTopic({
        id: topic.id,
        is_deleted: nextDeletedState,
      })
      setTopic(updated)
      showToast(`${actionName} thành công chủ đề "${updated.title}"!`, 'success')
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : `Lỗi khi ${actionName.toLowerCase()} chủ đề.`,
        'error'
      )
    } finally {
      setTopicActionLoading(false)
    }
  }

  const isTopicDeleted = Boolean(topic?.is_deleted)

  const activeVocabCount = useMemo(
    () => (isTopicDeleted ? 0 : vocabularies.filter((v) => !v.is_deleted).length),
    [vocabularies, isTopicDeleted]
  )

  const deletedVocabCount = useMemo(
    () => (isTopicDeleted ? vocabularies.length : vocabularies.filter((v) => v.is_deleted).length),
    [vocabularies, isTopicDeleted]
  )

  // Lọc từ vựng theo Search & Status (tính theo trạng thái hiệu lực gồm cả chủ đề cha)
  const filteredVocabularies = useMemo(() => {
    return vocabularies.filter((v) => {
      const matchQuery =
        v.word.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.meaning.toLowerCase().includes(searchQuery.toLowerCase())

      const effectivelyDeleted = Boolean(v.is_deleted) || isTopicDeleted
      const matchStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && !effectivelyDeleted) ||
        (statusFilter === 'DELETED' && effectivelyDeleted)

      return matchQuery && matchStatus
    })
  }, [vocabularies, searchQuery, statusFilter, isTopicDeleted])

  if (checkingAuth) {
    return (
      <div className="fixed inset-0 z-50 bg-gray-50 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-gray-800 animate-spin mb-3" />
        <p className="text-gray-500 font-semibold text-xs tracking-wide uppercase">
          Đang xác thực quyền quản trị...
        </p>
      </div>
    )
  }

  if (!authorized) return null

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 font-sans antialiased text-gray-900">
      {/* Toast thông báo nổi */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-lg shadow-lg border text-xs font-semibold ${
            toastMessage.type === 'success'
              ? 'bg-gray-900 text-white border-gray-800'
              : 'bg-rose-600 text-white border-rose-700'
          }`}
        >
          {toastMessage.type === 'success' ? (
            <Check className="w-4 h-4 text-emerald-400" />
          ) : (
            <X className="w-4 h-4 text-white" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Header điều hướng & Tiêu đề trang */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-200">
        <div>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-900 mb-2 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại Quản lý chung</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
              {topic ? topic.title : 'Quản Lý Từ Vựng Theo Chủ Đề'}
            </h1>
            {topic?.is_free ? (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                Miễn phí
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                <Crown className="w-3 h-3 text-amber-600" />
                <span>Khóa VIP</span>
              </span>
            )}
            {topic?.is_deleted && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                <span>Đã xóa mềm</span>
              </span>
            )}
          </div>

          {topic?.description && (
            <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-3xl">
              {topic.description}
            </p>
          )}
        </div>

        {/* Nút hành động chính */}
        <div className="flex flex-wrap items-center gap-2.5">
          {topic && (
            <>
              <button
                type="button"
                onClick={() => setEditingTopic({ ...topic })}
                disabled={topicActionLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold border border-gray-300 shadow-xs transition cursor-pointer disabled:opacity-50"
                title="Chỉnh sửa tên, mô tả hoặc trạng thái Miễn phí/VIP"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Sửa chủ đề</span>
              </button>

              <button
                type="button"
                onClick={handleToggleTopicDelete}
                disabled={topicActionLoading}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border shadow-xs transition cursor-pointer disabled:opacity-50 ${
                  topic.is_deleted
                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                    : 'bg-white hover:bg-rose-50 text-rose-600 border-gray-300 hover:border-rose-200'
                }`}
                title={topic.is_deleted ? 'Khôi phục chủ đề này' : 'Xóa mềm chủ đề này'}
              >
                {topicActionLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : topic.is_deleted ? (
                  <RotateCcw className="w-3.5 h-3.5" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{topic.is_deleted ? 'Khôi phục chủ đề' : 'Xóa mềm chủ đề'}</span>
              </button>
            </>
          )}

          <button
            onClick={fetchTopicAndVocabs}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold border border-gray-300 shadow-xs transition cursor-pointer disabled:opacity-50"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>

          {/* NÚT IMPORT EXCEL THEO YÊU CẦU */}
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer"
            title="Import hàng loạt từ vựng từ file Excel"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Import Excel</span>
          </button>

          <button
            onClick={() => setIsAddFormOpen(!isAddFormOpen)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isAddFormOpen ? 'Đóng form thêm' : 'Thêm từ vựng'}</span>
          </button>
        </div>
      </div>

      {/* Cảnh báo nếu chủ đề đang bị xóa mềm */}
      {topic?.is_deleted && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs font-medium text-rose-800">
            Chủ đề này hiện đang ở trạng thái <strong>Đã xóa mềm</strong> và đang bị ẩn khỏi toàn bộ giao diện học viên (trang chủ, danh sách chủ đề, luyện tập, kiểm tra và ô tìm kiếm).
          </p>
          <button
            type="button"
            onClick={handleToggleTopicDelete}
            disabled={topicActionLoading}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Khôi phục ngay</span>
          </button>
        </div>
      )}

      {/* Form thêm từ vựng nhanh (Collapsible) */}
      {isAddFormOpen && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <h2 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
              Thêm Từ Vựng Mới Vào Chủ Đề Này
            </h2>
            <button
              onClick={() => setIsAddFormOpen(false)}
              className="text-gray-400 hover:text-gray-600 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAddVocab} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Từ vựng (Word) *
                </label>
                <input
                  type="text"
                  value={newVocab.word}
                  onChange={(e) => setNewVocab({ ...newVocab, word: e.target.value })}
                  required
                  placeholder="VD: Xin chào, Cảm ơn..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Ý nghĩa (Meaning) *
                </label>
                <input
                  type="text"
                  value={newVocab.meaning}
                  onChange={(e) => setNewVocab({ ...newVocab, meaning: e.target.value })}
                  required
                  placeholder="VD: Chào hỏi khi gặp gỡ..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Link video YouTube *
                </label>
                <div className="relative">
                  <Video className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="url"
                    value={newVocab.video_url}
                    onChange={(e) => setNewVocab({ ...newVocab, video_url: e.target.value })}
                    required
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                Mô tả cử chỉ bàn tay (Tùy chọn)
              </label>
              <textarea
                rows={2}
                value={newVocab.description}
                onChange={(e) => setNewVocab({ ...newVocab, description: e.target.value })}
                placeholder="Hướng dẫn cách làm ký hiệu tay..."
                className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsAddFormOpen(false)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 bg-white hover:bg-gray-50 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={actionLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition disabled:opacity-50"
              >
                {actionLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Lưu từ vựng</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bảng Danh Sách Từ Vựng Của Topic Này */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Filter Toolbar */}
        <div className="p-4 border-b border-gray-200 bg-white flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm từ vựng hoặc nghĩa..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs focus:outline-none focus:ring-1 focus:ring-gray-900"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-gray-500 font-medium">Trạng thái:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DELETED')}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-xs font-medium text-gray-700 focus:outline-none focus:ring-1 focus:ring-gray-900"
            >
              <option value="ALL">Tất cả ({vocabularies.length})</option>
              <option value="ACTIVE">Đang hiển thị ({activeVocabCount})</option>
              <option value="DELETED">Đã xóa mềm ({deletedVocabCount})</option>
            </select>
          </div>
        </div>

        {/* Table */}
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[850px]">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                <th className="py-3 px-4">Từ vựng</th>
                <th className="py-3 px-4">Ý nghĩa</th>
                <th className="py-3 px-3 text-center">Ảnh Minh Họa</th>
                <th className="py-3 px-3 text-center">Ảnh Cử Chỉ</th>
                <th className="py-3 px-4">Video YouTube</th>
                <th className="py-3 px-4 text-center">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-gray-400">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-gray-600" />
                    <span>Đang tải danh sách từ vựng...</span>
                  </td>
                </tr>
              ) : filteredVocabularies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-gray-500">
                    <div className="max-w-xs mx-auto space-y-2">
                      <BookOpen className="w-6 h-6 mx-auto text-gray-400 mb-1" />
                      <p className="font-semibold text-gray-700">Chưa có từ vựng nào</p>
                      <p className="text-xs text-gray-400">
                        Bấm <strong>&quot;Import Excel&quot;</strong> để đưa hàng loạt từ vựng vào hoặc bấm <strong>&quot;Thêm từ vựng&quot;</strong>.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredVocabularies.map((vocab) => {
                  const effectivelyDeleted = Boolean(vocab.is_deleted) || isTopicDeleted
                  const isVocabBusy = vocabActionId === vocab.id

                  return (
                    <tr
                      key={vocab.id}
                      className={`hover:bg-gray-50/80 transition-colors ${
                        effectivelyDeleted ? 'bg-rose-50/30' : ''
                      }`}
                    >
                      {/* Từ vựng */}
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-semibold text-sm ${
                            effectivelyDeleted ? 'text-gray-500 line-through' : 'text-gray-900'
                          }`}
                        >
                          {vocab.word}
                        </span>
                        {vocab.description && (
                          <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1">
                            {vocab.description}
                          </p>
                        )}
                      </td>

                      {/* Ý nghĩa */}
                      <td className="py-3.5 px-4 text-gray-600">{vocab.meaning}</td>

                      {/* Kéo thả Ảnh Minh Họa */}
                      <td className="py-3 px-3 text-center align-middle">
                        <div className="flex justify-center">
                          <ImageDropzone
                            wordId={vocab.id}
                            imageType="illustration"
                            currentUrl={vocab.illustration_url}
                            onUploadSuccess={(url) => {
                              handleImageUpdate(vocab.id, 'illustration', url)
                              showToast(
                                url
                                  ? `Đã ghép ảnh minh họa cho "${vocab.word}"`
                                  : `Đã xóa ảnh minh họa của "${vocab.word}"`,
                                'success'
                              )
                            }}
                          />
                        </div>
                      </td>

                      {/* Kéo thả Ảnh Cử Chỉ */}
                      <td className="py-3 px-3 text-center align-middle">
                        <div className="flex justify-center">
                          <ImageDropzone
                            wordId={vocab.id}
                            imageType="gesture"
                            currentUrl={vocab.gesture_image_url}
                            onUploadSuccess={(url) => {
                              handleImageUpdate(vocab.id, 'gesture', url)
                              showToast(
                                url
                                  ? `Đã ghép ảnh cử chỉ cho "${vocab.word}"`
                                  : `Đã xóa ảnh cử chỉ của "${vocab.word}"`,
                                'success'
                              )
                            }}
                          />
                        </div>
                      </td>

                      {/* Link Video */}
                      <td className="py-3.5 px-4">
                        {vocab.video_url ? (
                          <a
                            href={vocab.video_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 hover:text-gray-900 hover:underline max-w-[160px] truncate"
                            title={vocab.video_url}
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                            <span className="truncate">{vocab.video_url}</span>
                          </a>
                        ) : (
                          <span className="text-gray-400 italic">Chưa có link</span>
                        )}
                      </td>

                      {/* Trạng thái */}
                      <td className="py-3.5 px-4 text-center">
                        {effectivelyDeleted ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-100 text-rose-800">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                              <span>Đã xóa mềm</span>
                            </span>
                            {isTopicDeleted && (
                              <span className="text-[10px] font-medium text-rose-600">
                                Chủ đề đã xóa
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-100 text-green-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-600" />
                            <span>Đang hiển thị</span>
                          </span>
                        )}
                      </td>

                      {/* Thao tác */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingVocab(vocab)}
                            disabled={isVocabBusy}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-gray-600 hover:text-gray-900 transition active:scale-95 cursor-pointer disabled:opacity-50"
                            title="Chỉnh sửa từ vựng"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleDelete(vocab)}
                            disabled={isVocabBusy}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition active:scale-95 border cursor-pointer disabled:opacity-50 ${
                              effectivelyDeleted
                                ? isTopicDeleted
                                  ? 'bg-gray-100 hover:bg-rose-50 text-gray-500 hover:text-rose-600 border-gray-200 hover:border-rose-200'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                : 'bg-white hover:bg-rose-50 text-rose-600 border-gray-200 hover:border-rose-200'
                            }`}
                            title={
                              effectivelyDeleted
                                ? isTopicDeleted
                                  ? 'Không thể khôi phục vì chủ đề này đã bị xóa'
                                  : 'Khôi phục từ vựng này'
                                : 'Xóa mềm từ vựng này'
                            }
                          >
                            {isVocabBusy ? (
                              <span className="inline-flex items-center gap-1">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Đang xử lý...</span>
                              </span>
                            ) : effectivelyDeleted ? (
                              <span className="inline-flex items-center gap-1">
                                <RotateCcw className="w-3 h-3" />
                                <span>Khôi phục</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <Trash2 className="w-3 h-3" />
                                <span>Xóa</span>
                              </span>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL IMPORT EXCEL */}
      <ImportExcelModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        topicId={topicId}
        topicTitle={topic?.title}
        onSuccess={(count) => {
          fetchTopicAndVocabs()
          showToast(`Đã import thành công ${count} từ vựng vào chủ đề!`, 'success')
        }}
        showToast={showToast}
      />

      {/* MODAL CHỈNH SỬA TỪ VỰNG */}
      {editingVocab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white w-full max-w-lg rounded-xl border border-gray-200 p-6 shadow-2xl relative">
            <button
              onClick={() => setEditingVocab(null)}
              className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center absolute top-5 right-5 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-100">
              <div className="w-9 h-9 rounded-lg bg-gray-100 text-gray-900 flex items-center justify-center font-bold">
                <Edit3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Chỉnh Sửa Từ Vựng</h3>
                <p className="text-xs text-gray-500">Cập nhật nội dung hoặc đổi link video thủ ngữ</p>
              </div>
            </div>

            <form onSubmit={handleUpdateVocab} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                    Từ vựng *
                  </label>
                  <input
                    type="text"
                    value={editingVocab.word}
                    onChange={(e) =>
                      setEditingVocab({ ...editingVocab, word: e.target.value })
                    }
                    required
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                    Ý nghĩa *
                  </label>
                  <input
                    type="text"
                    value={editingVocab.meaning}
                    onChange={(e) =>
                      setEditingVocab({ ...editingVocab, meaning: e.target.value })
                    }
                    required
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Link video URL (YouTube/MP4) *
                </label>
                <input
                  type="url"
                  value={editingVocab.video_url}
                  onChange={(e) =>
                    setEditingVocab({ ...editingVocab, video_url: e.target.value })
                  }
                  required
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Mô tả động tác thủ ngữ
                </label>
                <textarea
                  rows={2}
                  value={editingVocab.description || ''}
                  onChange={(e) =>
                    setEditingVocab({ ...editingVocab, description: e.target.value })
                  }
                  placeholder="Hướng dẫn cách làm ký hiệu tay..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                />
              </div>

              {/* Kéo thả ảnh trực quan trong modal */}
              <div className="pt-2 border-t border-gray-100">
                <span className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                  Hình ảnh trực quan
                </span>
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-center">
                    <span className="block text-[11px] font-semibold text-gray-700 mb-2">
                      Ảnh Minh Họa
                    </span>
                    <div className="flex justify-center">
                      <ImageDropzone
                        wordId={editingVocab.id}
                        imageType="illustration"
                        currentUrl={editingVocab.illustration_url}
                        onUploadSuccess={(url) => {
                          handleImageUpdate(editingVocab.id, 'illustration', url)
                        }}
                      />
                    </div>
                  </div>

                  <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-center">
                    <span className="block text-[11px] font-semibold text-gray-700 mb-2">
                      Ảnh Cử Chỉ
                    </span>
                    <div className="flex justify-center">
                      <ImageDropzone
                        wordId={editingVocab.id}
                        imageType="gesture"
                        currentUrl={editingVocab.gesture_image_url}
                        onUploadSuccess={(url) => {
                          handleImageUpdate(editingVocab.id, 'gesture', url)
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-2.5 justify-end pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingVocab(null)}
                  className="px-4 py-2 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold text-xs transition cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gray-900 hover:bg-black text-white font-semibold text-xs shadow-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {actionLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang cập nhật...</span>
                    </>
                  ) : (
                    'Lưu thay đổi'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CHỈNH SỬA CHỦ ĐỀ */}
      {editingTopic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setEditingTopic(null)}
        >
          <div
            className="bg-white w-full max-w-lg rounded-xl border border-gray-200 p-6 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setEditingTopic(null)}
              className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center absolute top-5 right-5 transition cursor-pointer"
              title="Đóng cửa sổ"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-100 pr-10">
              <div className="w-9 h-9 rounded-lg bg-gray-100 text-gray-900 flex items-center justify-center font-bold shrink-0">
                <Edit3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Chỉnh Sửa Chủ Đề</h3>
                <p className="text-xs text-gray-500">
                  Cập nhật tên chủ đề, mô tả hoặc quyền truy cập Miễn phí / VIP
                </p>
              </div>
            </div>

            <form onSubmit={handleUpdateTopic} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  Tên chủ đề (Title) *
                </label>
                <input
                  type="text"
                  value={editingTopic.title}
                  onChange={(e) =>
                    setEditingTopic({ ...editingTopic, title: e.target.value })
                  }
                  required
                  maxLength={200}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  Mô tả ngắn
                </label>
                <textarea
                  rows={3}
                  value={editingTopic.description || ''}
                  onChange={(e) =>
                    setEditingTopic({ ...editingTopic, description: e.target.value })
                  }
                  maxLength={1000}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                />
              </div>

              <div className="p-3.5 bg-gray-50 rounded-lg border border-gray-200">
                <label className="flex items-center gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editingTopic.is_free}
                    onChange={(e) =>
                      setEditingTopic({ ...editingTopic, is_free: e.target.checked })
                    }
                    className="w-4 h-4 rounded text-gray-900 focus:ring-gray-900 border-gray-300"
                  />
                  <div>
                    <span className="text-xs font-semibold text-gray-900 block">
                      Chủ đề miễn phí (Free)
                    </span>
                    <span className="text-[11px] text-gray-500 block">
                      Nếu bỏ chọn, chỉ người dùng VIP mới có thể truy cập
                    </span>
                  </div>
                </label>
              </div>

              <div className="flex gap-2.5 justify-end pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingTopic(null)}
                  className="px-4 py-2 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold text-xs transition cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={topicActionLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gray-900 hover:bg-black text-white font-semibold text-xs shadow-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {topicActionLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    'Lưu thay đổi'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
