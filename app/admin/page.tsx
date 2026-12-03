'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import {
  BookOpen,
  Plus,
  Edit3,
  Trash2,
  RotateCcw,
  Search,
  Filter,
  CheckCircle2,
  X,
  ExternalLink,
  Loader2,
  Layers,
  Video,
  Check,
  RefreshCw,
  QrCode,
  Download,
  Copy,
  FileSpreadsheet,
} from 'lucide-react'
import { QRCodeCanvas } from 'qrcode.react'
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

export default function AdminPage() {
  const router = useRouter()
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [topics, setTopics] = useState<Topic[]>([])
  const [vocabularies, setVocabularies] = useState<Vocabulary[]>([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'vocab' | 'topics'>('vocab')

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTopicFilter, setSelectedTopicFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DELETED'>('ALL')
  const [topicSearchQuery, setTopicSearchQuery] = useState('')
  const [topicStatusFilter, setTopicStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DELETED'>('ALL')
  const [topicActionId, setTopicActionId] = useState<string | null>(null)
  const [vocabActionId, setVocabActionId] = useState<string | null>(null)

  // Form states - New Topic
  const [newTopic, setNewTopic] = useState({
    title: '',
    description: '',
    is_free: true,
  })

  // Form states - New Vocabulary
  const [newVocab, setNewVocab] = useState({
    topic_id: '',
    word: '',
    meaning: '',
    description: '',
    video_url: '',
  })

  // Edit Modal state
  const [editingVocab, setEditingVocab] = useState<Vocabulary | null>(null)
  const [editingTopic, setEditingTopic] = useState<Topic | null>(null)

  // QR Code Modal state
  const [selectedQrTopic, setSelectedQrTopic] = useState<Topic | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)

  // Import Excel Modal state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false)

  // Notification feedback
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null)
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

  // Helper tính link chi tiết của chủ đề (luôn trỏ về domain thật để in QR sách không bị dính localhost)
  const getTopicUrl = (topicId: string) => {
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://handy.id.vn').replace(/\/+$/, '')
    return `${baseUrl}/topics/${topicId}`
  }

  // Tải xuống mã QR dưới dạng ảnh PNG để in sách
  const handleDownloadQr = () => {
    if (!selectedQrTopic) return
    const canvas = document.getElementById(`qr-code-canvas-${selectedQrTopic.id}`) as HTMLCanvasElement
    if (!canvas) {
      showToast('Không tìm thấy khung mã QR để tải xuống', 'error')
      return
    }

    try {
      const pngUrl = canvas.toDataURL('image/png')
      const downloadLink = document.createElement('a')
      downloadLink.href = pngUrl
      const safeTitle = selectedQrTopic.title
        .replace(/[^a-zA-Z0-9_\u00C0-\u1EF9]/g, '_')
        .slice(0, 30)
      downloadLink.download = `QR_${safeTitle}_${selectedQrTopic.id.slice(0, 8)}.png`
      document.body.appendChild(downloadLink)
      downloadLink.click()
      document.body.removeChild(downloadLink)
      showToast(`Đã tải xuống mã QR cho "${selectedQrTopic.title}"!`, 'success')
    } catch (err) {
      console.error('Lỗi khi tải mã QR:', err)
      showToast('Không thể tạo file ảnh mã QR', 'error')
    }
  }

  // Sao chép liên kết vào clipboard
  const handleCopyTopicUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedLink(true)
      showToast('Đã sao chép liên kết vào bộ nhớ tạm!', 'success')
      setTimeout(() => setCopiedLink(false), 2500)
    } catch {
      showToast('Không thể sao chép liên kết', 'error')
    }
  }

  // Cập nhật URL ảnh trực tiếp trong state sau khi upload / xóa bằng AJAX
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

  // Load tất cả topics và vocabularies qua Server Admin API (bypass RLS để luôn thấy cả mục đã xóa mềm)
  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      const token = await getAdminAccessToken()
      const headers = { Authorization: `Bearer ${token}` }

      const [topicsRes, vocabsRes] = await Promise.all([
        fetch('/api/admin/topics', { cache: 'no-store', headers }),
        fetch('/api/admin/vocabularies', { cache: 'no-store', headers }),
      ])

      const [topicsJson, vocabsJson] = (await Promise.all([
        topicsRes.json().catch(() => ({})),
        vocabsRes.json().catch(() => ({})),
      ])) as [
        { data?: Topic[]; error?: string },
        { data?: Vocabulary[]; error?: string },
      ]

      if (!topicsRes.ok) {
        throw new Error(topicsJson.error || 'Lỗi khi tải danh sách chủ đề.')
      }
      if (!vocabsRes.ok) {
        throw new Error(vocabsJson.error || 'Lỗi khi tải danh sách từ vựng.')
      }

      const topicList: Topic[] = (topicsJson.data ?? []).map((t) => ({
        ...t,
        is_deleted: Boolean(t.is_deleted),
      }))
      const vocabList: Vocabulary[] = (vocabsJson.data ?? []).map((v) => ({
        ...v,
        is_deleted: Boolean(v.is_deleted),
      }))

      setTopics(topicList)
      setVocabularies(vocabList)

      // Set default topic_id cho form nếu chưa chọn (ưu tiên chủ đề đang hiển thị)
      const firstActiveTopic = topicList.find((t) => !t.is_deleted)
      if (firstActiveTopic) {
        setNewVocab((prev) =>
          prev.topic_id && topicList.some((t) => t.id === prev.topic_id && !t.is_deleted)
            ? prev
            : { ...prev, topic_id: firstActiveTopic.id }
        )
      } else {
        setNewVocab((prev) => ({ ...prev, topic_id: '' }))
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi tải dữ liệu.', 'error')
    } finally {
      setLoading(false)
    }
  }, [getAdminAccessToken, showToast])

  // Bảo vệ route: Kiểm tra đăng nhập và role === 'ADMIN'
  useEffect(() => {
    let isMounted = true

    const verifyAdmin = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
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
          fetchData()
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
  }, [router, fetchData])

  // Map thông tin topic theo id để tra cứu nhanh cả tên và trạng thái xóa mềm
  const topicByIdMap = useMemo(() => {
    const map = new Map<string, Topic>()
    topics.forEach((t) => map.set(t.id, t))
    return map
  }, [topics])

  // Kiểm tra chủ đề cha của từ vựng có đang ở trạng thái đã xóa mềm hay không
  const isVocabTopicDeleted = useCallback(
    (vocab: Vocabulary) => {
      const parentTopic = topicByIdMap.get(vocab.topic_id)
      return !parentTopic || Boolean(parentTopic.is_deleted)
    },
    [topicByIdMap]
  )

  // Trạng thái xóa mềm hiệu lực của từ vựng: tự từ bị xóa HOẶC chủ đề cha đã bị xóa
  const isVocabEffectivelyDeleted = useCallback(
    (vocab: Vocabulary) => Boolean(vocab.is_deleted) || isVocabTopicDeleted(vocab),
    [isVocabTopicDeleted]
  )

  const activeVocabCount = useMemo(
    () => vocabularies.filter((v) => !isVocabEffectivelyDeleted(v)).length,
    [vocabularies, isVocabEffectivelyDeleted]
  )

  const deletedVocabCount = useMemo(
    () => vocabularies.filter((v) => isVocabEffectivelyDeleted(v)).length,
    [vocabularies, isVocabEffectivelyDeleted]
  )

  // Thêm Topic mới qua Server Admin API
  const handleAddTopic = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTopic.title.trim()) {
      showToast('Vui lòng nhập tiêu đề chủ đề!', 'error')
      return
    }

    try {
      setActionLoading(true)
      const token = await getAdminAccessToken()
      const res = await fetch('/api/admin/topics', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: newTopic.title.trim(),
          description: newTopic.description.trim() || null,
          is_free: newTopic.is_free,
        }),
      })

      const result = (await res.json().catch(() => ({}))) as { data?: Topic; error?: string }
      if (!res.ok || !result.data) {
        throw new Error(result.error || 'Không thể thêm chủ đề mới.')
      }

      const created: Topic = { ...result.data, is_deleted: Boolean(result.data.is_deleted) }
      setTopics((prev) => [...prev, created])
      setNewVocab((prev) => (prev.topic_id ? prev : { ...prev, topic_id: created.id }))
      setNewTopic({ title: '', description: '', is_free: true })
      showToast(`Đã thêm chủ đề "${created.title}" thành công!`, 'success')
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Không thể thêm chủ đề mới.',
        'error'
      )
    } finally {
      setActionLoading(false)
    }
  }

  // Helper gọi PATCH /api/admin/topics có đính kèm Admin Bearer JWT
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

  // Helper gọi PATCH /api/admin/vocabularies có đính kèm Admin Bearer JWT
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

  // Cập nhật thông tin Chủ đề (Tên, Mô tả, Miễn phí / VIP)
  const handleUpdateTopic = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTopic) return
    const trimmedTitle = editingTopic.title.trim()
    if (!trimmedTitle) {
      showToast('Vui lòng nhập tên chủ đề!', 'error')
      return
    }

    try {
      setActionLoading(true)
      const updated = await patchAdminTopic({
        id: editingTopic.id,
        title: trimmedTitle,
        description: editingTopic.description?.trim() || null,
        is_free: editingTopic.is_free,
      })

      setTopics((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
      setSelectedQrTopic((prev) => (prev && prev.id === updated.id ? updated : prev))
      setEditingTopic(null)
      showToast(`Đã cập nhật chủ đề "${updated.title}" thành công!`, 'success')
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi cập nhật chủ đề.', 'error')
    } finally {
      setActionLoading(false)
    }
  }

  // Xóa mềm / Khôi phục Chủ đề (Đổi trạng thái is_deleted)
  const handleToggleTopicDelete = async (topic: Topic) => {
    const nextDeletedState = !topic.is_deleted
    const actionName = nextDeletedState ? 'Xóa mềm' : 'Khôi phục'

    if (nextDeletedState) {
      const topicActiveVocabCount = vocabularies.filter(
        (v) => v.topic_id === topic.id && !v.is_deleted
      ).length
      const confirmed = window.confirm(
        `Bạn có chắc muốn xóa mềm chủ đề "${topic.title}"?\n` +
          (topicActiveVocabCount > 0
            ? `Chủ đề này đang có ${topicActiveVocabCount} từ vựng hiển thị — toàn bộ sẽ chuyển sang trạng thái đã xóa và tạm ẩn với học viên cho đến khi chủ đề được khôi phục.`
            : 'Chủ đề sẽ tạm ẩn với học viên và có thể khôi phục bất cứ lúc nào.')
      )
      if (!confirmed) return
    }

    try {
      setTopicActionId(topic.id)
      const updated = await patchAdminTopic({
        id: topic.id,
        is_deleted: nextDeletedState,
      })

      setTopics((prev) => {
        const nextTopics = prev.map((t) => (t.id === updated.id ? updated : t))
        if (nextDeletedState && newVocab.topic_id === updated.id) {
          const fallbackTopic = nextTopics.find((t) => !t.is_deleted)
          setNewVocab((curr) => ({ ...curr, topic_id: fallbackTopic?.id || '' }))
        }
        return nextTopics
      })
      setSelectedQrTopic((prev) => (prev && prev.id === updated.id ? updated : prev))
      showToast(`${actionName} thành công chủ đề "${updated.title}"!`, 'success')
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : `Lỗi khi ${actionName.toLowerCase()} chủ đề.`,
        'error'
      )
    } finally {
      setTopicActionId(null)
    }
  }

  // Thêm Vocabulary mới qua Server Admin API (bypass RLS)
  const handleAddVocab = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newVocab.topic_id) {
      showToast('Vui lòng chọn một chủ đề!', 'error')
      return
    }
    if (topicByIdMap.get(newVocab.topic_id)?.is_deleted) {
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
          topic_id: newVocab.topic_id,
          word: newVocab.word.trim(),
          meaning: newVocab.meaning.trim(),
          description: newVocab.description.trim() || null,
          video_url: newVocab.video_url.trim(),
        }),
      })

      const result = (await res.json().catch(() => ({}))) as { data?: Vocabulary; error?: string }
      if (!res.ok || !result.data) {
        throw new Error(result.error || 'Không thể thêm từ vựng mới.')
      }

      const created: Vocabulary = { ...result.data, is_deleted: Boolean(result.data.is_deleted) }
      setVocabularies((prev) => [created, ...prev])
      setNewVocab({
        topic_id: newVocab.topic_id,
        word: '',
        meaning: '',
        description: '',
        video_url: '',
      })
      showToast(`Đã thêm từ vựng "${created.word}" thành công!`, 'success')
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Không thể thêm từ vựng mới.',
        'error'
      )
    } finally {
      setActionLoading(false)
    }
  }

  // Cập nhật từ vựng (Edit) qua Server Admin API (bypass RLS)
  const handleUpdateVocab = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingVocab) return

    try {
      setActionLoading(true)
      const updated = await patchAdminVocab({
        id: editingVocab.id,
        topic_id: editingVocab.topic_id,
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

  // Xóa mềm / Khôi phục từ vựng qua Server Admin API (bypass RLS)
  // Quy tắc: Chỉ khôi phục được từ đã xóa thuộc chủ đề đang hiển thị;
  // nếu chủ đề đã bị xóa thì từ vựng ở trạng thái đã xóa và không thể khôi phục.
  const handleToggleDelete = async (vocab: Vocabulary) => {
    const topicDeleted = isVocabTopicDeleted(vocab)
    const effectivelyDeleted = Boolean(vocab.is_deleted) || topicDeleted

    if (effectivelyDeleted && topicDeleted) {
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

  // Lọc danh sách từ vựng theo Search, Topic, Status (tính theo trạng thái hiệu lực gồm cả chủ đề cha)
  const filteredVocabularies = useMemo(() => {
    return vocabularies.filter((v) => {
      // 1. Lọc theo từ khóa
      const matchQuery =
        v.word.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.meaning.toLowerCase().includes(searchQuery.toLowerCase())

      // 2. Lọc theo chủ đề
      const matchTopic =
        selectedTopicFilter === 'ALL' || v.topic_id === selectedTopicFilter

      // 3. Lọc theo trạng thái xóa mềm hiệu lực
      const effectivelyDeleted = isVocabEffectivelyDeleted(v)
      const matchStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && !effectivelyDeleted) ||
        (statusFilter === 'DELETED' && effectivelyDeleted)

      return matchQuery && matchTopic && matchStatus
    })
  }, [vocabularies, searchQuery, selectedTopicFilter, statusFilter, isVocabEffectivelyDeleted])

  // Danh sách chủ đề đang hoạt động & danh sách chủ đề sau khi lọc (Tab Chủ đề)
  const activeTopics = useMemo(() => topics.filter((t) => !t.is_deleted), [topics])
  const deletedTopicsCount = useMemo(
    () => topics.filter((t) => t.is_deleted).length,
    [topics]
  )
  const filteredTopics = useMemo(() => {
    const q = topicSearchQuery.trim().toLowerCase()
    return topics.filter((t) => {
      const matchQuery =
        !q ||
        t.title.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q)
      const matchStatus =
        topicStatusFilter === 'ALL' ||
        (topicStatusFilter === 'ACTIVE' && !t.is_deleted) ||
        (topicStatusFilter === 'DELETED' && t.is_deleted)
      return matchQuery && matchStatus
    })
  }, [topics, topicSearchQuery, topicStatusFilter])

  if (checkingAuth) {
    return (
      <div className="fixed inset-0 z-50 bg-gray-50 flex flex-col items-center justify-center">
        <Loader2 className="w-8 h-8 text-gray-800 animate-spin mb-3" />
        <p className="text-gray-500 font-medium text-sm">
          Đang xác thực quyền quản trị viên...
        </p>
      </div>
    )
  }

  if (!authorized) {
    return null
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 font-sans antialiased text-gray-900">
      {/* Toast thông báo nổi phong cách SaaS */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-lg shadow-lg border text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 ${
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

      {/* Page Heading & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-gray-200/60">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
            Quản lý Nội dung & Bài học
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            Quản trị danh mục chủ đề học tập và kho từ vựng ngôn ngữ ký hiệu
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-gray-700 bg-white hover:bg-gray-50 border border-gray-300 rounded-lg shadow-2xs transition active:scale-95 disabled:opacity-50 cursor-pointer"
            title="Làm mới dữ liệu"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-gray-500' : 'text-gray-600'}`} />
            <span>Làm mới</span>
          </button>

          <button
            onClick={() => setIsImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition active:scale-95 cursor-pointer"
            title="Import hàng loạt từ vựng từ file Excel"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Import Excel</span>
          </button>

          {/* Tab Selector */}
          <div className="inline-flex rounded-lg bg-gray-100 p-1 border border-gray-200">
            <button
              onClick={() => setActiveTab('vocab')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-150 ${
                activeTab === 'vocab'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Từ vựng ({vocabularies.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('topics')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-150 ${
                activeTab === 'topics'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Chủ đề ({activeTopics.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. OVERVIEW METRICS CARDS (Style: Vercel / Stripe Data-driven)             */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Tổng chủ đề */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm hover:border-gray-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Tổng Chủ Đề
            </span>
            <div className="w-8 h-8 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-500">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
              {loading ? '...' : activeTopics.length}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {deletedTopicsCount > 0
                ? `Đang hiển thị (${deletedTopicsCount} đã xóa mềm)`
                : 'Chủ đề học tập trên hệ thống'}
            </p>
          </div>
        </div>

        {/* Card 2: Tổng từ vựng */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm hover:border-gray-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Tổng Từ Vựng
            </span>
            <div className="w-8 h-8 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-500">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
              {loading ? '...' : vocabularies.length}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Định dạng video và cử chỉ tay
            </p>
          </div>
        </div>

        {/* Card 3: Đang hiển thị */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm hover:border-gray-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Đang Hiển Thị
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-3xl font-bold text-emerald-600 tracking-tight">
              {loading ? '...' : activeVocabCount}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Người dùng có thể truy cập
            </p>
          </div>
        </div>

        {/* Card 4: Đã xóa mềm */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm hover:border-gray-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Đã Ẩn / Xóa Mềm
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
              <Trash2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-3xl font-bold text-rose-600 tracking-tight">
              {loading ? '...' : deletedVocabCount}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Từ xóa riêng & từ thuộc chủ đề đã xóa
            </p>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: QUẢN LÝ TỪ VỰNG                                                    */}
      {/* ========================================================================= */}
      {activeTab === 'vocab' && (
        <div className="space-y-6">
          {/* Form Thêm Từ Vựng Mới */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-gray-100">
              <div>
                <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
                  Thêm Từ Vựng Mới
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Nhập thông tin từ và đường dẫn video thủ ngữ (YouTube hoặc file MP4)
                </p>
              </div>
            </div>

            <form onSubmit={handleAddVocab} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Chọn Topic */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Chủ đề thuộc về *
                  </label>
                  <select
                    value={newVocab.topic_id}
                    onChange={(e) => setNewVocab({ ...newVocab, topic_id: e.target.value })}
                    required
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900"
                  >
                    {activeTopics.length === 0 && (
                      <option value="">Chưa có chủ đề đang hoạt động</option>
                    )}
                    {activeTopics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} {t.is_free ? '(Miễn phí)' : '(Khóa VIP)'}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Từ vựng */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Từ vựng (Word) *
                  </label>
                  <input
                    type="text"
                    value={newVocab.word}
                    onChange={(e) => setNewVocab({ ...newVocab, word: e.target.value })}
                    required
                    placeholder="VD: Cảm ơn, Xin chào..."
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
                  />
                </div>

                {/* Nghĩa của từ */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Ý nghĩa (Meaning) *
                  </label>
                  <input
                    type="text"
                    value={newVocab.meaning}
                    onChange={(e) => setNewVocab({ ...newVocab, meaning: e.target.value })}
                    required
                    placeholder="VD: Bày tỏ sự biết ơn..."
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Link video */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Link video thủ ngữ (YouTube/MP4) *
                  </label>
                  <div className="relative">
                    <Video className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="url"
                      value={newVocab.video_url}
                      onChange={(e) => setNewVocab({ ...newVocab, video_url: e.target.value })}
                      required
                      placeholder="https://www.youtube.com/embed/... hoặc https://youtu.be/..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
                    />
                  </div>
                </div>

                {/* Hướng dẫn thao tác tay */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Mô tả cử chỉ bàn tay (Tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={newVocab.description}
                    onChange={(e) => setNewVocab({ ...newVocab, description: e.target.value })}
                    placeholder="VD: Đưa tay phải lên ngang trán và vẫy nhẹ..."
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white font-semibold text-xs shadow-sm transition active:scale-95 disabled:opacity-50"
                >
                  {actionLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm từ vựng vào bài</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Bảng Danh Sách Từ Vựng */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            {/* Filter Toolbar */}
            <div className="p-4 border-b border-gray-200 bg-white flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              {/* Search */}
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo từ vựng hoặc nghĩa..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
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

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-gray-500 font-medium">
                  <Filter className="w-3.5 h-3.5 text-gray-400" />
                  <span className="hidden sm:inline">Lọc:</span>
                </div>

                <select
                  value={selectedTopicFilter}
                  onChange={(e) => setSelectedTopicFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-xs font-medium text-gray-700 focus:outline-none focus:ring-1 focus:ring-gray-900"
                >
                  <option value="ALL">Tất cả chủ đề</option>
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}{t.is_deleted ? ' (Đã xóa mềm)' : ''}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DELETED')}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-xs font-medium text-gray-700 focus:outline-none focus:ring-1 focus:ring-gray-900"
                >
                  <option value="ALL">Mọi trạng thái ({vocabularies.length})</option>
                  <option value="ACTIVE">Đang hiển thị ({activeVocabCount})</option>
                  <option value="DELETED">Đã xóa mềm ({deletedVocabCount})</option>
                </select>
              </div>
            </div>

            {/* Table */}
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[900px]">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Từ vựng</th>
                    <th className="py-3 px-4">Ý nghĩa</th>
                    <th className="py-3 px-4">Chủ đề</th>
                    <th className="py-3 px-3 text-center">Ảnh Minh Họa</th>
                    <th className="py-3 px-3 text-center">Ảnh Cử Chỉ</th>
                    <th className="py-3 px-4">Video</th>
                    <th className="py-3 px-4 text-center">Trạng thái</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="py-16 text-center text-gray-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-gray-600" />
                        <span>Đang tải danh sách từ vựng...</span>
                      </td>
                    </tr>
                  ) : filteredVocabularies.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-16 text-center text-gray-500">
                        <div className="max-w-xs mx-auto space-y-1">
                          <BookOpen className="w-6 h-6 mx-auto text-gray-400 mb-2" />
                          <p className="font-semibold text-gray-700">Không tìm thấy từ vựng nào</p>
                          <p className="text-xs text-gray-400">
                            Thử tìm kiếm với từ khóa khác hoặc thêm từ vựng mới.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredVocabularies.map((vocab) => {
                      const parentTopic = topicByIdMap.get(vocab.topic_id)
                      const topicTitle = parentTopic?.title || 'Chủ đề không xác định'
                      const topicDeleted = !parentTopic || Boolean(parentTopic.is_deleted)
                      const effectivelyDeleted = Boolean(vocab.is_deleted) || topicDeleted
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

                          {/* Nghĩa */}
                          <td className="py-3.5 px-4 text-gray-600">
                            {vocab.meaning}
                          </td>

                          {/* Chủ đề */}
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-medium border line-clamp-1 max-w-[180px] ${
                                topicDeleted
                                  ? 'bg-rose-50 text-rose-700 border-rose-200 line-through'
                                  : 'bg-gray-100 text-gray-700 border-gray-200'
                              }`}
                              title={topicDeleted ? `${topicTitle} (Chủ đề đã bị xóa)` : topicTitle}
                            >
                              {topicTitle}
                            </span>
                          </td>

                          {/* Cột Kéo Thả: Ảnh Minh Họa */}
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

                          {/* Cột Kéo Thả: Ảnh Cử Chỉ */}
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

                          {/* Video */}
                          <td className="py-3.5 px-4">
                            <a
                              href={vocab.video_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 hover:text-gray-900 hover:underline max-w-[140px] truncate"
                              title={vocab.video_url}
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                              <span className="truncate">{vocab.video_url}</span>
                            </a>
                          </td>

                          {/* Trạng thái */}
                          <td className="py-3.5 px-4 text-center">
                            {effectivelyDeleted ? (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-100 text-rose-800">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                                  <span>Đã xóa mềm</span>
                                </span>
                                {topicDeleted && (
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
                                    ? topicDeleted
                                      ? 'bg-gray-100 hover:bg-rose-50 text-gray-500 hover:text-rose-600 border-gray-200 hover:border-rose-200'
                                      : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                    : 'bg-white hover:bg-rose-50 text-rose-600 border-gray-200 hover:border-rose-200'
                                }`}
                                title={
                                  effectivelyDeleted
                                    ? topicDeleted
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
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: QUẢN LÝ CHỦ ĐỀ (TOPICS)                                            */}
      {/* ========================================================================= */}
      {activeTab === 'topics' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Form Thêm Chủ Đề */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-gray-200 p-6 shadow-sm h-fit">
            <div className="pb-4 mb-5 border-b border-gray-100">
              <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
                Thêm Chủ Đề Mới
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Tạo chủ đề bài học mới cho hệ thống
              </p>
            </div>

            <form onSubmit={handleAddTopic} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  Tên chủ đề (Title) *
                </label>
                <input
                  type="text"
                  value={newTopic.title}
                  onChange={(e) => setNewTopic({ ...newTopic, title: e.target.value })}
                  required
                  placeholder="VD: Chủ đề 4: Động vật quen thuộc"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                  Mô tả ngắn
                </label>
                <textarea
                  rows={3}
                  value={newTopic.description}
                  onChange={(e) => setNewTopic({ ...newTopic, description: e.target.value })}
                  placeholder="VD: Nhận biết ký hiệu các con vật quen thuộc quanh em..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
                />
              </div>

              <div className="p-3.5 bg-gray-50 rounded-lg border border-gray-200">
                <label className="flex items-center gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newTopic.is_free}
                    onChange={(e) => setNewTopic({ ...newTopic, is_free: e.target.checked })}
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

              <button
                type="submit"
                disabled={actionLoading}
                className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white font-semibold text-xs shadow-sm transition active:scale-95 disabled:opacity-50"
              >
                {actionLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tạo chủ đề</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Danh Sách Chủ Đề Hiện Có */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200 p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
                  Danh sách các chủ đề hiện có
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Hiển thị {filteredTopics.length} / {topics.length} chủ đề ({activeTopics.length} đang mở
                  {deletedTopicsCount > 0 ? `, ${deletedTopicsCount} đã xóa mềm` : ''})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={topicSearchQuery}
                    onChange={(e) => setTopicSearchQuery(e.target.value)}
                    placeholder="Tìm tên chủ đề..."
                    className="w-44 pl-8 pr-7 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs focus:outline-none focus:ring-1 focus:ring-gray-900 placeholder-gray-400"
                  />
                  {topicSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setTopicSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      aria-label="Xóa từ khóa tìm chủ đề"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <select
                  value={topicStatusFilter}
                  onChange={(e) =>
                    setTopicStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DELETED')
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 text-xs font-medium text-gray-700 focus:outline-none focus:ring-1 focus:ring-gray-900"
                >
                  <option value="ALL">Mọi trạng thái</option>
                  <option value="ACTIVE">Đang hiển thị</option>
                  <option value="DELETED">Đã xóa mềm</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              {filteredTopics.length === 0 ? (
                <div className="py-12 text-center text-gray-500">
                  <Layers className="w-6 h-6 mx-auto text-gray-400 mb-2" />
                  <p className="text-xs font-semibold text-gray-700">Không tìm thấy chủ đề nào</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm.
                  </p>
                </div>
              ) : (
                filteredTopics.map((t) => {
                  const totalInTopic = vocabularies.filter((v) => v.topic_id === t.id).length
                  const count = vocabularies.filter(
                    (v) => v.topic_id === t.id && !v.is_deleted
                  ).length
                  const isBusy = topicActionId === t.id

                  return (
                    <div
                      key={t.id}
                      className={`p-4 rounded-lg border transition flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                        t.is_deleted
                          ? 'border-rose-200 bg-rose-50/40'
                          : 'border-gray-200 hover:border-gray-300 bg-white hover:bg-gray-50/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h4
                            className={`font-semibold text-sm ${
                              t.is_deleted ? 'text-gray-500 line-through' : 'text-gray-900'
                            }`}
                          >
                            {t.title}
                          </h4>
                          {t.is_free ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              Miễn phí
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                              Khóa VIP
                            </span>
                          )}
                          {t.is_deleted && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                              Đã xóa mềm
                            </span>
                          )}
                        </div>
                        {t.description && (
                          <p className="text-xs text-gray-500 line-clamp-2">{t.description}</p>
                        )}
                        <p className="text-xs font-medium text-gray-600 mt-2">
                          {t.is_deleted
                            ? `${totalInTopic} từ vựng (đang ở trạng thái đã xóa theo chủ đề)`
                            : `${count} từ vựng đang hiển thị${
                                totalInTopic > count
                                  ? ` (${totalInTopic - count} đã xóa mềm)`
                                  : ''
                              }`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingTopic({ ...t })}
                          disabled={isBusy}
                          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-gray-700 hover:text-gray-900 text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer border border-gray-300 disabled:opacity-50"
                          title="Chỉnh sửa tên, mô tả hoặc trạng thái Miễn phí/VIP"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Sửa</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleTopicDelete(t)}
                          disabled={isBusy}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer border disabled:opacity-50 ${
                            t.is_deleted
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                              : 'bg-white hover:bg-rose-50 text-rose-600 border-gray-300 hover:border-rose-200'
                          }`}
                          title={t.is_deleted ? 'Khôi phục chủ đề này' : 'Xóa mềm chủ đề này'}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : t.is_deleted ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>{t.is_deleted ? 'Khôi phục' : 'Xóa mềm'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedQrTopic(t)}
                          className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer shadow-xs border border-gray-200"
                          title="Tạo và tải mã QR để in vào sách"
                        >
                          <QrCode className="w-3.5 h-3.5 text-gray-700" />
                          <span>Mã QR</span>
                        </button>

                        <Link
                          href={`/admin/topics/${t.id}`}
                          className="px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-semibold transition inline-flex items-center gap-1.5 shadow-xs"
                          title="Quản lý từ vựng & Import Excel của chủ đề này"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Quản lý ({count})</span>
                        </Link>

                        {!t.is_deleted && (
                          <Link
                            href={`/topics/${t.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-medium transition inline-flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-gray-400" />
                            <span>Xem bài</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* POPUP / MODAL CHỈNH SỬA TỪ VỰNG (Enterprise SaaS Modal)                    */}
      {/* ========================================================================= */}
      {editingVocab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-lg rounded-xl border border-gray-200 p-6 shadow-2xl relative">
            <button
              onClick={() => setEditingVocab(null)}
              className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center absolute top-5 right-5 transition"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-100">
              <div className="w-9 h-9 rounded-lg bg-gray-100 text-gray-900 flex items-center justify-center font-bold">
                <Edit3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  Chỉnh Sửa Từ Vựng
                </h3>
                <p className="text-xs text-gray-500">Cập nhật nội dung hoặc đổi link video thủ ngữ</p>
              </div>
            </div>

            <form onSubmit={handleUpdateVocab} className="space-y-4">
              {/* Chọn chủ đề */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Chủ đề
                </label>
                <select
                  value={editingVocab.topic_id}
                  onChange={(e) =>
                    setEditingVocab({ ...editingVocab, topic_id: e.target.value })
                  }
                  required
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900"
                >
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}{t.is_deleted ? ' (Đã xóa mềm)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Từ vựng & Nghĩa */}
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

              {/* Link video */}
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

              {/* Mô tả ký hiệu */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Mô tả động tác thủ ngữ
                </label>
                <textarea
                  rows={3}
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
                  Hình ảnh trực quan (Kéo thả hoặc nhấp để chọn)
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

              {/* Action buttons */}
              <div className="flex gap-2.5 justify-end pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingVocab(null)}
                  className="px-4 py-2 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold text-xs transition"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white font-semibold text-xs shadow-sm transition active:scale-95 disabled:opacity-50"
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
      {/* ========================================================================= */}
      {/* POPUP / MODAL MÃ QR SÁCH & CHỦ ĐỀ                                         */}
      {/* ========================================================================= */}
      {selectedQrTopic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setSelectedQrTopic(null)}
        >
          <div
            className="bg-white w-full max-w-md rounded-xl border border-gray-200 p-6 shadow-xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Nút đóng Modal */}
            <button
              type="button"
              onClick={() => setSelectedQrTopic(null)}
              className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center absolute top-5 right-5 transition cursor-pointer"
              title="Đóng cửa sổ"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Modal Header */}
            <div className="flex items-center gap-3 mb-5 pb-3 border-b border-gray-100 pr-10">
              <div className="w-9 h-9 rounded-lg bg-gray-900 text-white flex items-center justify-center font-bold shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  Mã QR Sách / Chủ Đề
                </h3>
                <p className="text-xs text-gray-500 line-clamp-1">
                  {selectedQrTopic.title}
                </p>
              </div>
            </div>

            {/* Modal Body */}
            <div className="space-y-4 text-center">
              {/* QR Code Canvas Box */}
              <div className="inline-block p-4 bg-white rounded-xl border border-gray-200 shadow-xs mx-auto">
                <QRCodeCanvas
                  id={`qr-code-canvas-${selectedQrTopic.id}`}
                  value={getTopicUrl(selectedQrTopic.id)}
                  size={220}
                  level="H"
                  marginSize={2}
                />
              </div>

              {/* Thông tin chủ đề & Trạng thái */}
              <div>
                <div className="flex items-center justify-center gap-2 mb-1">
                  <h4 className="font-bold text-gray-900 text-sm">
                    {selectedQrTopic.title}
                  </h4>
                  {selectedQrTopic.is_free ? (
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Miễn phí
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                      Khóa VIP
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  Học viên quét mã này bằng điện thoại để vào thẳng bài học trên ứng dụng Handy.
                </p>
              </div>

              {/* Ô liên kết kèm nút sao chép */}
              <div className="text-left">
                <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
                  Đường dẫn liên kết (Topic URL)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={getTopicUrl(selectedQrTopic.id)}
                    className="flex-1 px-3 py-2 rounded-lg bg-gray-50 border border-gray-300 text-gray-800 text-xs font-mono select-all focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyTopicUrl(getTopicUrl(selectedQrTopic.id))}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-semibold shadow-xs transition cursor-pointer shrink-0"
                    title="Sao chép đường link"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Đã chép</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-gray-500" />
                        <span>Sao chép</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="mt-6 pt-4 border-t border-gray-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedQrTopic(null)}
                className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 bg-white hover:bg-gray-100 text-xs font-semibold transition cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handleDownloadQr}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải xuống mã QR (.PNG)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* POPUP / MODAL CHỈNH SỬA CHỦ ĐỀ                                            */}
      {/* ========================================================================= */}
      {editingTopic && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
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
                <h3 className="text-base font-bold text-gray-900">
                  Chỉnh Sửa Chủ Đề
                </h3>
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
                  placeholder="VD: Chủ đề 4: Động vật quen thuộc"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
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
                  placeholder="Mô tả nội dung bài học của chủ đề..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900 placeholder-gray-400"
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
                  disabled={actionLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white font-semibold text-xs shadow-sm transition active:scale-95 disabled:opacity-50 cursor-pointer"
                >
                  {actionLoading ? (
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

      {/* MODAL IMPORT EXCEL */}
      <ImportExcelModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        topicId={
          selectedTopicFilter !== 'ALL' &&
          activeTopics.some((t) => t.id === selectedTopicFilter)
            ? selectedTopicFilter
            : undefined
        }
        topics={activeTopics}
        onSuccess={(count) => {
          fetchData()
          showToast(`Đã import thành công ${count} từ vựng!`, 'success')
        }}
        showToast={showToast}
      />
    </div>
  )
}
