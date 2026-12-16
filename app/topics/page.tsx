export const dynamic = 'force-dynamic'

import { supabase } from '@/lib/supabaseClient'
import { sortTopics } from '@/lib/utils'
import TopicsGrid, { Topic } from '@/app/components/TopicsGrid'

export default async function TopicsPage() {
  const { data: topics } = await supabase
    .from('topics')
    .select('id, title, description, is_free, created_at')
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })

  return (
    <div className="min-h-screen bg-white">
      <TopicsGrid initialTopics={sortTopics((topics as Topic[]) ?? [])} />
    </div>
  )
}
