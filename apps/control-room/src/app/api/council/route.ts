import { createCouncilRecord } from '@/lib/council/create-record';
import { requireAdmin, toErrorResponse } from '@/lib/auth/guards';
/**
 * LLM Council API — KUPURI MEDIA™
 * POST /api/council       → Convene a council session
 * GET  /api/council       → Get recent sessions / specific session
 * PUT  /api/council       → Update meeting status
 */
import { NextRequest, NextResponse } from 'next/server';
import { supabaseClient } from '@/lib/supabase-client';

export const runtime = 'nodejs';

// POST: Initiate a new council meeting
export async function POST(req: NextRequest) {
  try { await requireAdmin(); } catch (e) { return toErrorResponse(e); }
  try {
    const body = await req.json();
    return await createCouncilRecord(body);
  } catch {
    return NextResponse.json({error:'Invalid request'}, {status:400});
  }
}

// GET: Fetch active council meetings or specific meeting
export async function GET(req: NextRequest) {
  try { await requireAdmin(); } catch (e) { return toErrorResponse(e); }
  try {
    const meetingId = req.nextUrl.searchParams.get('meetingId');

    if (meetingId) {
      try {
        const { data, error } = await supabaseClient
          .from('agent_meetings')
          .select('*')
          .eq('meeting_id', meetingId)
          .single();

        if (error) throw error;
        return NextResponse.json(data);
      } catch {
        return NextResponse.json({ error: 'Meeting not found' }, { status: 404 });
      }
    }

    try {
      const { data, error } = await supabaseClient
        .from('agent_meetings')
        .select('*')
        .eq('status', 'live')
        .order('created_at', { ascending: false })
        .limit(10);

      if (error) throw error;
      return NextResponse.json(data || []);
    } catch (err) {
      console.warn('Supabase query failed:', err);
      return NextResponse.json([]);
    }
  } catch (error) {
    console.error('Council GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch meetings' }, { status: 500 });
  }
}

// PUT: Update council meeting status
export async function PUT(req: NextRequest) {
  try { await requireAdmin(); } catch (e) { return toErrorResponse(e); }
  try {
    const body = await req.json();
    const { meetingId, status, decision } = body;

    if (!meetingId) {
      return NextResponse.json({ error: 'meetingId required' }, { status: 400 });
    }

    try {
      const { data, error } = await supabaseClient
        .from('agent_meetings')
        .update({
          status: status || 'completed',
          metadata: decision ? { decision } : {},
          updated_at: new Date().toISOString(),
        })
        .eq('meeting_id', meetingId)
        .select();

      if (error) throw error;
      return NextResponse.json(data?.[0] || { id: meetingId, status });
    } catch {
      return NextResponse.json({ error: 'Failed to update meeting' }, { status: 500 });
    }
  } catch (error) {
    console.error('Council PUT error:', error);
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}

