'use client'

import { useState, useRef } from 'react'
import { Upload, X, Loader2, Image as ImageIcon, Eye } from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'

interface ImageDropzoneProps {
  wordId: string
  imageType: 'illustration' | 'gesture'
  currentUrl?: string | null
  onUploadSuccess?: (url: string | null) => void
  label?: string
  className?: string
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
])

export default function ImageDropzone({
  wordId,
  imageType,
  currentUrl = null,
  onUploadSuccess,
  label,
  className = '',
}: ImageDropzoneProps) {
  const [localOverrideUrl, setLocalOverrideUrl] = useState<string | null | undefined>(undefined)
  const [prevPropUrl, setPrevPropUrl] = useState<string | null>(currentUrl ?? null)
  const [isLoading, setIsLoading] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [showPreviewModal, setShowPreviewModal] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Đồng bộ khi prop currentUrl từ parent thay đổi mà không dùng useEffect
  const normalizedCurrentUrl = currentUrl ?? null
  if (normalizedCurrentUrl !== prevPropUrl) {
    setPrevPropUrl(normalizedCurrentUrl)
    setLocalOverrideUrl(undefined)
  }

  const imageUrl = localOverrideUrl !== undefined ? localOverrideUrl : normalizedCurrentUrl

  // Xử lý upload file (100% đi qua API Server để kiểm tra Admin JWT & magic bytes)
  const handleUpload = async (file: File) => {
    if (file.type && !ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
      alert('Vui lòng chỉ chọn tệp hình ảnh hợp lệ (PNG, JPG, JPEG, WEBP, GIF)')
      return
    }

    if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
      alert('Kích thước ảnh không hợp lệ hoặc vượt quá 5MB')
      return
    }

    setIsLoading(true)

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) {
        throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
      }

      const formData = new FormData()
      formData.append('file', file)
      formData.append('wordId', wordId)
      formData.append('imageType', imageType)

      const res = await fetch('/api/admin/vocabularies/image', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Lỗi khi tải ảnh lên máy chủ')
      }

      const finalPublicUrl: string | null = data.publicUrl ?? null
      setLocalOverrideUrl(finalPublicUrl)
      if (onUploadSuccess) {
        onUploadSuccess(finalPublicUrl)
      }
    } catch (err: unknown) {
      console.error('Lỗi upload ảnh:', err)
      alert(err instanceof Error ? err.message : 'Lỗi khi tải ảnh lên')
    } finally {
      setIsLoading(false)
      setIsDragging(false)
    }
  }

  // Xử lý xóa ảnh qua API Server
  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!imageUrl || isLoading) return

    const typeText = imageType === 'illustration' ? 'minh họa' : 'cử chỉ'
    const confirmed = window.confirm(
      `Bạn có chắc chắn muốn xóa ảnh ${typeText} này không?`
    )
    if (!confirmed) return

    setIsLoading(true)

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) {
        throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.')
      }

      const res = await fetch('/api/admin/vocabularies/image', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ wordId, imageType, imageUrl }),
      })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || 'Lỗi khi xóa ảnh trên máy chủ')
      }

      setLocalOverrideUrl(null)
      if (onUploadSuccess) {
        onUploadSuccess(null)
      }
    } catch (err: unknown) {
      console.error('Lỗi khi xóa ảnh:', err)
      alert(err instanceof Error ? err.message : 'Lỗi khi xóa ảnh')
    } finally {
      setIsLoading(false)
    }
  }

  // Drag & Drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isLoading) setIsDragging(true)
  }

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isLoading) setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)

    if (isLoading) return
    const droppedFile = e.dataTransfer.files?.[0]
    if (droppedFile) {
      handleUpload(droppedFile)
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0]
    if (selectedFile) {
      handleUpload(selectedFile)
    }
    e.target.value = ''
  }

  const openFilePicker = () => {
    if (!isLoading) {
      fileInputRef.current?.click()
    }
  }

  return (
    <>
      <div
        className={`relative group inline-block select-none ${className}`}
        onDragOver={handleDragOver}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={handleFileChange}
          disabled={isLoading}
        />

        {/* Trạng thái 1: Đang có ảnh (Hiển thị thumbnail) */}
        {imageUrl ? (
          <div className="relative w-16 h-16 sm:w-18 sm:h-18 rounded-lg overflow-hidden border border-gray-200 bg-gray-100 shadow-2xs group/thumb">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt={label || imageType || 'Ảnh thu nhỏ'}
              width={72}
              height={72}
              className="w-full h-full object-cover"
              loading="lazy"
            />

            {/* Lớp phủ hành động khi hover */}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setShowPreviewModal(true)
                }}
                className="w-6 h-6 rounded bg-white/90 hover:bg-white text-gray-800 flex items-center justify-center shadow-xs transition cursor-pointer"
                title="Xem ảnh phóng to"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={openFilePicker}
                className="w-6 h-6 rounded bg-white/90 hover:bg-white text-gray-800 flex items-center justify-center shadow-xs transition cursor-pointer"
                title="Thay đổi ảnh khác"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Nút X xóa ảnh (góc trên bên phải) */}
            <button
              type="button"
              onClick={handleDelete}
              disabled={isLoading}
              className="absolute -top-1 -right-1 w-5 h-5 bg-rose-600 hover:bg-rose-700 text-white rounded-full flex items-center justify-center shadow-xs transition active:scale-90 cursor-pointer z-10"
              title="Xóa ảnh này"
            >
              <X className="w-3 h-3 stroke-[2.5]" />
            </button>
          </div>
        ) : (
          /* Trạng thái 2: Chưa có ảnh (Khung nét đứt kéo thả) */
          <div
            onClick={openFilePicker}
            className={`w-16 h-16 sm:w-18 sm:h-18 rounded-lg border-2 border-dashed flex flex-col items-center justify-center p-1 text-center cursor-pointer transition-all ${
              isDragging
                ? 'border-indigo-600 bg-indigo-50/70 text-indigo-700 scale-102'
                : 'border-gray-300 hover:border-gray-500 bg-gray-50/80 hover:bg-gray-100/80 text-gray-400 hover:text-gray-600'
            }`}
            title="Nhấp hoặc kéo thả file ảnh vào đây"
          >
            <Upload className={`w-4 h-4 mb-0.5 ${isDragging ? 'text-indigo-600' : 'text-gray-400'}`} />
            <span className="text-[9px] font-medium leading-tight line-clamp-2">
              Kéo thả ảnh
            </span>
          </div>
        )}

        {/* Trạng thái đang tải (Loading Spinner) */}
        {isLoading && (
          <div className="absolute inset-0 z-20 bg-white/80 rounded-lg flex flex-col items-center justify-center">
            <Loader2 className="w-5 h-5 text-gray-900 animate-spin" />
            <span className="text-[8px] font-bold text-gray-600 mt-1 uppercase tracking-tight">
              Đang lưu...
            </span>
          </div>
        )}
      </div>

      {/* Modal xem trước ảnh phóng to */}
      {showPreviewModal && imageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setShowPreviewModal(false)}
        >
          <div
            className="bg-white rounded-xl max-w-lg w-full p-4 relative shadow-2xl border border-gray-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-gray-700" />
                <span className="text-xs font-bold text-gray-900">
                  {imageType === 'illustration' ? 'Ảnh Minh Họa' : 'Ảnh Cử Chỉ Thủ Ngữ'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="w-7 h-7 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg overflow-hidden bg-gray-50 flex items-center justify-center max-h-[70vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="Xem trước ảnh phóng to"
                width={600}
                height={450}
                className="max-h-[65vh] w-auto object-contain rounded-lg"
              />
            </div>

            <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
              <span className="font-mono text-[11px] truncate max-w-[280px]">
                {imageUrl}
              </span>
              <button
                type="button"
                onClick={openFilePicker}
                className="px-3 py-1.5 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-semibold shadow-xs cursor-pointer"
              >
                Đổi ảnh khác
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
