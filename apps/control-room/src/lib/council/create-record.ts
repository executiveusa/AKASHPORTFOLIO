import 'server-only';
import { NextResponse } from 'next/server';
import { supabaseClient } from '@/lib/supabase-client';

interface CouncilMeeting {
  id: string;
  topic: string;
  status: 'pending' | 'live' | 'completed';
  participants: string[];
  decisions: string[];
  createdAt: string;
  updatedAt: string;
}

// Only call after the entry point has authenticated its own caller.
export async function createCouncilRecord(body: {topic: string; participants?: string[]; context?: unknown}) {
    const { topic, participants, context } = body;

    if (!topic) {
      return NextResponse.json({ error: 'topic required' }, { status: 400 });
    }

    const meeting: CouncilMeeting = {
      id: `council-${Date.now()}`,
      topic,
      status: 'live',
      participants: participants || [
        'advisor-economic',
        'advisor-cultural',
        'advisor-tech',
        'advisor-social',
        'ivette-primary',
      ],
      decisions: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      const { error } = await supabaseClient
        .from('agent_meetings')
        .insert([{
          meeting_id: meeting.id,
          topic: meeting.topic,
          status: meeting.status,
          participants: meeting.participants,
          metadata: { context },
          created_at: meeting.createdAt,
        }]);

      if (error) throw error;
    } catch {
      return NextResponse.json({error:'Meeting storage unavailable'}, {status:503});
    }
    return NextResponse.json(meeting, {status:201});
}
