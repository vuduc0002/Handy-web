export const dynamic = 'force-dynamic';

import { supabase } from '@/lib/supabaseClient';
import { sortTopics } from '@/lib/utils';
import TopicDetailView, { Topic, Vocabulary } from '@/app/components/TopicDetailView';

export default async function TopicDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let topic: Topic | null = null;
  let vocabularies: Vocabulary[] = [];
  let otherTopics: Topic[] = [];

  try {
    const { data: topicData, error } = await supabase
      .from('topics')
      .select('*')
      .eq('id', id)
      .eq('is_deleted', false)
      .maybeSingle();

    if (!error && topicData) {
      topic = topicData;

      // Bảo mật Paywall VIP: Chỉ nạp sẵn vocabularies trên Server cho chủ đề Miễn phí (is_free = true).
      // Với chủ đề VIP, Client Component sẽ xác thực isVipProfile trước khi tải từ vựng,
      // ngăn chặn rò rỉ video_url trả phí trong HTML/RSC payload.
      if (topicData.is_free) {
        const { data: vocabulariesData } = await supabase
          .from('vocabularies')
          .select('*')
          .eq('topic_id', id)
          .eq('is_deleted', false)
          .order('created_at', { ascending: true });

        vocabularies = vocabulariesData ?? [];
      }
    }

    const { data: otherTopicsData } = await supabase
      .from('topics')
      .select('*')
      .neq('id', id)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true });

    otherTopics = sortTopics((otherTopicsData as Topic[]) ?? []).slice(0, 3);
  } catch (err) {
    console.error('Lỗi khi tải thông tin chủ đề:', err);
  }

  return (
    <TopicDetailView
      topicId={id}
      initialTopic={topic}
      initialVocabularies={vocabularies}
      otherTopics={otherTopics}
    />
  );
}
