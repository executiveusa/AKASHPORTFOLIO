import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, requireUser, toErrorResponse } from '@/lib/auth/guards';
import { readSession, sessions } from '@/lib/council/sessions';

export async function GET(req: NextRequest) {
  let session;
  try { session = await requireUser(); } catch (e) { return toErrorResponse(e); }
  const params = req.nextUrl.searchParams;
  const id = params.get('briefId') ?? params.get('meetingId');
  if (!id && params.get('latest') !== '1') {
    return NextResponse.json({error: 'Meeting ID required'}, {status: 400});
  }
  try {
    const memo = await readSession(session.user.email!, id || undefined);
    return memo ? NextResponse.json(memo, {headers: {'Cache-Control': 'private, no-store'}})
      : NextResponse.json({error: 'Not found'}, {status: 404});
  } catch {
    return NextResponse.json({error: 'Storage unavailable'}, {status: 503});
  }
}

// Record one owner decision. This endpoint never executes the proposal.
export async function POST(req: NextRequest) {
  let session;
  try { session = await requireAdmin(); } catch (e) { return toErrorResponse(e); }
  const body = await req.json().catch(() => null);
  if (typeof body?.meetingId !== 'string' || !['approved','rejected'].includes(body.decision)) {
    return NextResponse.json({error:'Invalid review'}, {status:400});
  }
  try {
    const {data,error} = await sessions()
      .update({review:body.decision, reviewed_at:new Date().toISOString()})
      .eq('owner_email',session.user.email!.toLowerCase()).eq('id',body.meetingId)
      .eq('status','ready').eq('approval_required',true).is('review',null)
      .select('review').maybeSingle();
    if (error) throw error;
    return data ? NextResponse.json(data) : NextResponse.json({error:'Not pending'}, {status:409});
  } catch {
    return NextResponse.json({error:'Storage unavailable'}, {status:503});
  }
}
