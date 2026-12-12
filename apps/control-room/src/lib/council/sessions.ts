import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-client';

export function sessions() {
  if (!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Storage unavailable');
  return supabaseAdmin.from('observatory_sessions');
}

export async function readSession(owner: string, id?: string) {
  const query = sessions()
    .select('id,topic,status,started_at,closed_at,decisions,coherence,approval_required,review')
    .eq('owner_email', owner.toLowerCase());
  const {data, error} = await (id ? query.eq('id', id) :
    query.order('started_at', {ascending: false}).limit(1)).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const expired = data.status === 'running' && Date.now() - Date.parse(data.started_at) > 310000;
  return {meetingId: data.id, topic: data.topic, status: expired ? 'failed' : data.status,
    decisions: data.decisions, closedAt: data.closed_at, coherence: data.coherence,
    approvalRequired: data.approval_required, review: data.review};
}
