-- Hỗ trợ xóa mềm (soft-delete) cho bảng chủ đề (topics)
-- Chạy file này trên Supabase SQL Editor trước khi sử dụng tính năng xóa mềm chủ đề.
ALTER TABLE public.topics
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false;

-- Index tối ưu truy vấn lọc chủ đề đang hoạt động (is_deleted = false) theo thứ tự tạo
CREATE INDEX IF NOT EXISTS idx_topics_is_deleted_created_at
  ON public.topics (is_deleted, created_at);
