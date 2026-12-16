export const dynamic = 'force-dynamic'

import { Suspense } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { sortTopics } from '@/lib/utils'
import PracticeView, { Vocabulary } from '@/app/components/PracticeView'

export default async function PracticeGeneralPage({
  searchParams,
}: {
  searchParams: Promise<{ topicId?: string; man?: string }>
}) {
  const { topicId } = await searchParams

  // Lấy tất cả topics đang hoạt động
  const { data: allTopics } = await supabase
    .from('topics')
    .select('id, title, description, is_free, created_at')
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })

  const topicsList = sortTopics(allTopics ?? [])

  // Chọn topic: ưu tiên topicId nếu có, ngược lại ưu tiên topic miễn phí đầu tiên
  const currentTopic = topicId
    ? topicsList.find((t) => t.id === topicId) ||
      topicsList.find((t) => t.is_free) ||
      topicsList[0] ||
      null
    : topicsList.find((t) => t.is_free) || topicsList[0] || null

  let vocabularies: Vocabulary[] = []
  // Bảo mật Paywall VIP: Chỉ fetch vocabularies ở Server nếu topic miễn phí (is_free = true)
  if (currentTopic && currentTopic.is_free) {
    const { data: vocabulariesData } = await supabase
      .from('vocabularies')
      .select('id, word, meaning, description, video_url')
      .eq('topic_id', currentTopic.id)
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
        topicId={currentTopic?.id}
        initialTopic={currentTopic}
        initialVocabularies={vocabularies}
        allTopics={topicsList}
      />
    </Suspense>
  )
}
