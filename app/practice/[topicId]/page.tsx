export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { sortTopics } from '@/lib/utils'
import PracticeView, { Vocabulary } from '@/app/components/PracticeView'

export default async function PracticeByTopicPage({
  params,
}: {
  params: Promise<{ topicId: string }>
}) {
  const { topicId } = await params

  // Lấy tất cả topics đang hoạt động cho sidebar
  const { data: allTopics } = await supabase
    .from('topics')
    .select('id, title, description, is_free, created_at')
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })

  const sortedTopics = sortTopics(allTopics ?? [])

  // Lấy thông tin topic hiện tại (chỉ chấp nhận topic chưa bị xóa mềm)
  const { data: topicData } = await supabase
    .from('topics')
    .select('id, title, description, is_free')
    .eq('id', topicId)
    .eq('is_deleted', false)
    .maybeSingle()

  if (!topicData) {
    redirect('/practice')
  }

  // Bảo mật Paywall VIP: Chỉ nạp sẵn vocabularies trên Server nếu là chủ đề miễn phí (is_free = true)
  let vocabularies: Vocabulary[] = []
  if (topicData?.is_free) {
    const { data: vocabulariesData } = await supabase
      .from('vocabularies')
      .select('id, word, meaning, description, video_url')
      .eq('topic_id', topicId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })

    vocabularies = (vocabulariesData as Vocabulary[]) ?? []
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-[#1A8CFF] border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <PracticeView
        topicId={topicId}
        initialTopic={topicData ?? null}
        initialVocabularies={vocabularies}
        allTopics={sortedTopics}
      />
    </Suspense>
  )
}
