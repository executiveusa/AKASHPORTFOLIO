/**
 * Council Orchestrator v3 — SYNTHIA™ as Chairman
 *
 * Uses the 3-stage Karpathy council engine:
 *   Stage 1 — Position: each sphere gives their independent take
 *   Stage 2 — Review:   each sphere reviews all others (anonymized)
 *   Stage 3 — Synthesis: SYNTHIA writes the final Memo
 *
 * POST /api/council/orchestrator  — start a meeting
 * GET  /api/council/orchestrator  — SSE stream of CouncilEvents + VoiceEvents
 *
 * Auth rules:
 *   POST initiatedBy='bienvenida'  → requireUser (any signed-in operator)
 *                                    agentIds forced ⊆ ['synthia','alex','cazadora']
 *   POST all other                 → requireAdmin
 *   GET restricted to the authenticated meeting owner.
 *
 * Voice integration (RUN-001 N3):
 *   sphere.signal events with a transcript trigger speakTurn(), which opens
 *   a Rime WS stream (or REST fallback) and publishes voice.* events on the
 *   same SSE channel. Turns are serialised per meeting so speakers don't overlap.
 *   voice.chunk events are NOT stored in the replay buffer (too large);
 *   voice.words / voice.done / voice.fallback ARE buffered for late subscribers.
 */

import { readSession, sessions } from '@/lib/council/sessions';
import { after, NextRequest, NextResponse } from 'next/server';
import {
  runCouncilMeeting,
  DEFAULT_BOARD_IDS,
  DEFAULT_CONSTRAINTS,
  type CouncilBrief,
  type SpherePosition,
  type SphereReview,
  type CouncilMemo,
} from '@/lib/council-engine';
import { SPHERE_FREQUENCY_MAP } from '@/shared/sphere-state';
import type { SphereAgentId, CouncilEvent, VoiceEvent, VoiceLang } from '@/shared/council-events';
import { requireAdmin, requireUser, toErrorResponse } from '@/lib/auth/guards';
import { speakTurn, releaseMeetingVoiceBudget } from '@/lib/voice/council-voice';
import {
  registerMeeting,
  noteSignal,
  noteVoice,
  closeMeeting,
} from '@/lib/council/registry';

export const maxDuration = 300;

// ── Spend-keyword detection ────────────────────────────────────────────────
// Only real spend/commit phrases: currency amounts or explicit action verbs.
const SPEND_PATTERN =
  /(\$\s?\d|\b\d[\d.,]*\s?(mxn|usd|eur|pesos|dólares|euros)\b|\b(pagar|comprar|invertir|firmar contrato|contratar a|transferir)\b)/i;

const BIENVENIDA_AGENTS: SphereAgentId[] = ['synthia', 'alex', 'cazadora'];

// ── Input sanitization ─────────────────────────────────────────────────────

/** Strip potential prompt injection and XSS payloads from user-supplied strings. */
const INJECTION_PATTERN =
  /(<script|<\/script|javascript:|data:|vbscript:|on\w+=|<iframe|<object|\{\{|\}\}|```)/gi;

function sanitize(value: string, maxLen = 4000): string {
  return value.replace(INJECTION_PATTERN, '').slice(0, maxLen);
}

function sanitizeBrief(brief: CouncilBrief): CouncilBrief {
  return {
    ...brief,
    situation: sanitize(brief.situation),
    stakes: sanitize(brief.stakes),
    constraints: sanitize(brief.constraints),
    key_questions: brief.key_questions.map(q => sanitize(q, 500)).slice(0, 6),
    context_docs: brief.context_docs ? sanitize(brief.context_docs, 8000) : undefined,
  };
}

// ---------------------------------------------------------------------------
// POST — start a new council meeting
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  let body: {
    brief?: Partial<CouncilBrief>;
    /** Legacy: plain topic string (backward compat) */
    topic?: string;
    agentIds?: SphereAgentId[];
    initiatedBy?: string;
    /** Voice synthesis language. Default 'es'. Applied to speakTurn calls only. */
    lang?: VoiceLang;
    /** Enable voice synthesis. Default true. Set false for text-only mode. */
    voice?: boolean;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body || typeof (body.brief?.situation ?? body.topic) !== 'string' ||
      (body.agentIds !== undefined && !Array.isArray(body.agentIds)) ||
      (body.brief && (['stakes','constraints','context_docs'].some(key =>
        typeof (body.brief?.[key as keyof CouncilBrief] ?? '') !== 'string') ||
        (body.brief.key_questions !== undefined && (!Array.isArray(body.brief.key_questions) ||
          !body.brief.key_questions.every(q => typeof q === 'string')))))) {
    return NextResponse.json({error:'Invalid brief'}, {status:400});
  }
  const isBienvenida = body.initiatedBy === 'bienvenida';
  let session;
  try { session = isBienvenida ? await requireUser() : await requireAdmin(); }
  catch (e) { return toErrorResponse(e); }
  const owner = session.user.email!.toLowerCase();

  // ── Build CouncilBrief from input ──────────────────────────────────────────
  let rawBrief: CouncilBrief;

  if (body.brief?.situation?.trim()) {
    rawBrief = {
      id:            crypto.randomUUID(),
      situation:     body.brief.situation,
      stakes:        body.brief.stakes ?? '',
      constraints:   body.brief.constraints ?? 'Sin restricciones definidas',
      key_questions: body.brief.key_questions ?? [],
      context_docs:  body.brief.context_docs,
      initiatedBy:   body.brief.initiatedBy ?? body.initiatedBy ?? 'user',
      requestedAt:   body.brief.requestedAt ?? new Date().toISOString(),
    };
  } else if (typeof body.topic === 'string' && body.topic.trim()) {
    rawBrief = {
      id:            crypto.randomUUID(),
      situation:     body.topic,
      stakes:        '',
      constraints:   'Sin restricciones definidas',
      key_questions: [],
      initiatedBy:   body.initiatedBy ?? 'user',
      requestedAt:   new Date().toISOString(),
    };
  } else {
    return NextResponse.json(
      { error: 'brief.situation or topic is required' },
      { status: 400 },
    );
  }

  const brief = sanitizeBrief(rawBrief);

  // Voice config for this meeting
  const meetingLang: VoiceLang = body.lang ?? 'es';
  const voiceEnabled: boolean  = body.voice !== false; // default true

  // For bienvenida: force agentIds ⊆ BIENVENIDA_AGENTS; drop others.
  // For normal meetings: filter synthia/la-vigilante as chairman/guardian.
  let boardIds: SphereAgentId[];
  if (isBienvenida) {
    const requested = body.agentIds ?? BIENVENIDA_AGENTS;
    boardIds = requested.filter(
      (id): id is SphereAgentId => BIENVENIDA_AGENTS.includes(id as SphereAgentId),
    );
    if (boardIds.length === 0) boardIds = [...BIENVENIDA_AGENTS];
  } else {
    boardIds = DEFAULT_BOARD_IDS.filter(id => !body.agentIds || body.agentIds.includes(id));
  }
  boardIds = [...new Set(boardIds)];
  if (!boardIds.length || !brief.situation.trim()) return NextResponse.json({error:'Invalid council'}, {status:400});
  try {
    const {error} = await sessions().insert({id: brief.id, owner_email: owner, topic: brief.situation});
    if (error) throw error;
  } catch {
    return NextResponse.json({error:'Meeting storage unavailable'}, {status:503});
  }
  after(async () => {
    const beginT = Date.now();
    registerMeeting(brief.id, brief.situation.slice(0, 120), boardIds, beginT);
    emitEvent(brief.id, {
      t: beginT,
      type: 'meeting.begin',
      meetingId: brief.id,
      title: brief.situation.slice(0, 80),
      goal: brief.key_questions[0] ?? brief.situation.slice(0, 120),
    } satisfies CouncilEvent);

    boardIds.forEach((agentId, idx) => {
      const info = SPHERE_FREQUENCY_MAP[agentId];
      emitEvent(brief.id, {
        t: Date.now(),
        type: 'node.spawn',
        meetingId: brief.id,
        agentId,
        displayName: info?.displayName ?? agentId,
        color: info?.baseColor ?? '#888888',
        seatId: idx,
      } satisfies CouncilEvent);
    });
    await runCouncilMeeting(brief, {
    boardIds,
    constraints: {...DEFAULT_CONSTRAINTS, maxDurationMs: 240000},
    onEvent: ({ stage, sphereId, data }) =>
      mapToCouncilEvent(brief.id, stage, sphereId, data, meetingLang, voiceEnabled),
  })
    .then(async memo => {
      const decisions = [memo.recommendation, ...memo.nextActions.map(a => a.owner + ': ' + a.action)].filter(Boolean);
      if (!decisions.length) throw new Error('Empty synthesis');
      const acceptVotes = memo.boardStances?.filter((s: { vote: string }) => s.vote === 'accept').length ?? 0;
      const total = Math.max(memo.boardStances?.length ?? 1, 1);
      const coherence = acceptVotes / total;

      // ── Approval gate (autonomy guardrail) ─────────────────────────────────
      // Gate sanity:
      // - confidence: use memo.confidence only if it is a number; otherwise use
      //   coherence but only when boardStances exists AND has ≥ 3 votes.
      // - spend pattern: only real spend/commit phrases (currency amounts or verbs).
      // - bienvenida meetings: never require approval (welcome council is informational).
      // - risk_level: 'high' when spend pattern matched; otherwise 'medium'.
      const memoRecord = memo as unknown as Record<string, unknown>;
      const memoConfidence: number =
        typeof memoRecord.confidence === 'number'
          ? memoRecord.confidence as number
          : (memo.boardStances && memo.boardStances.length >= 3)
            ? coherence
            : 1; // assume confident if not enough data (skip the gate)

      const decisionsText = decisions.join(' ');
      const spendMatched = SPEND_PATTERN.test(decisionsText);
      const needsApproval =
        !isBienvenida &&
        (memoConfidence < 0.85 || spendMatched);

      // ── EMIT approval.required BEFORE meeting.end ───────────────────────────
      // Emit synchronously so it is buffered before the meeting.end closes the stream.
      // Review is stored on the owner-scoped meeting.
      if (needsApproval) {
        const reason = memoConfidence < 0.85
          ? `El consejo alcanzó confianza ${Math.round(memoConfidence * 100)}% (umbral 85%); el operador debe revisar antes de ejecutar.`
          : `Una o más decisiones implican una acción de gasto o compromiso que requiere autorización del operador.`;
        const t = Date.now();

        // Emit approval.required and sphere.signal synchronously (before meeting.end)
        emitEvent(brief.id, {
          t,
          type: 'approval.required',
          meetingId: brief.id,
          id: brief.id,
          reason,
          agentId: 'la-vigilante',
        });
        emitEvent(brief.id, {
          t: t + 1,
          type: 'sphere.signal',
          meetingId: brief.id,
          agentId: 'la-vigilante',
          kind: 'ASSERT',
          amplitude: 1.0,
          durationMs: 5000,
          carrierHz: 0,
          transcript: reason,
        } satisfies CouncilEvent);

      }

      // ── Close meeting and emit meeting.end ────────────────────────────────
      const {error} = await sessions().update({
        status:'ready', decisions, coherence, approval_required: needsApproval,
        closed_at: new Date().toISOString(),
      }).eq('id', brief.id).eq('owner_email', owner).select('id').single();
      if (error) throw error;
      closeMeeting(brief.id, coherence, decisions);
      emitEvent(brief.id, {
        t: Date.now(),
        type: 'meeting.end',
        meetingId: brief.id,
        artifactRef: `/api/council/memo?briefId=${brief.id}`,
        decisions,
      } satisfies CouncilEvent);

    })
    .catch(async () => {
      closeMeeting(brief.id, undefined, []);
      emitEvent(brief.id, {t:Date.now(), type:'meeting.end', meetingId:brief.id,
        artifactRef:'', decisions:[]} satisfies CouncilEvent);
      const {error} = await sessions().update({status:'failed', closed_at:new Date().toISOString()})
        .eq('id',brief.id).eq('owner_email',owner).eq('status','running');
      if (error) console.error('[council] Could not persist failure');
    });
  });
  return NextResponse.json({meetingId:brief.id, briefId:brief.id, status:'started', agentCount:boardIds.length});
}

// ---------------------------------------------------------------------------
// GET — SSE stream for a meeting
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  const meetingId =
    req.nextUrl.searchParams.get('meetingId') ??
    req.nextUrl.searchParams.get('briefId');

  if (!meetingId) {
    return NextResponse.json(
      { error: 'meetingId or briefId is required' },
      { status: 400 },
    );
  }

  let session;
  try { session = await requireUser(); } catch (e) { return toErrorResponse(e); }
  try {
    const row = await readSession(session.user.email!, meetingId);
    if (!row) return NextResponse.json({error:'Not found'}, {status:404});
    if (row.status !== 'running') return new NextResponse(null, {status:204});
  } catch {
    return NextResponse.json({error:'Storage unavailable'}, {status:503});
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const cleanup = subscribeMeeting(meetingId, (event: CouncilEvent | VoiceEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        if (event.type === 'meeting.end') {
          cleanup();
          // Delay close ~750 ms so late-buffered events (approval.required) flush
          // to the client before the stream terminates.
          setTimeout(() => {
            try { controller.close(); } catch { /* already closed */ }
          }, 750);
        }
      });

      req.signal.addEventListener('abort', () => {
        cleanup();
        controller.close();
      });
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type':  'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection':    'keep-alive',
    },
  });
}

// ---------------------------------------------------------------------------
// Map internal council-engine onEvent callbacks → typed CouncilEvents,
// then enqueue a voice turn for sphere.signal events that carry a transcript.
// lang is threaded from POST body into all speakTurn calls.
// ---------------------------------------------------------------------------

function mapToCouncilEvent(
  meetingId: string,
  stage: string,
  sphereId: SphereAgentId | undefined,
  data: unknown,
  lang: VoiceLang = 'es',
  voiceEnabled = true,
): void {
  if (!sphereId) return;

  const info = SPHERE_FREQUENCY_MAP[sphereId];
  const hz = info?.frequency_hz ?? 0.5;

  if (stage === 'position') {
    const pos = data as SpherePosition;
    const transcript = pos.recommendation ?? pos.stance;
    const posT = Date.now();
    noteSignal(meetingId, sphereId, 'ASSERT', posT, transcript);
    emitEvent(meetingId, {
      t: posT,
      type: 'sphere.signal',
      meetingId,
      agentId: sphereId,
      kind: 'ASSERT',
      amplitude: Math.max(0, Math.min(1, pos.confidence ?? 0.7)),
      durationMs: 3000,
      carrierHz: hz,
      transcript,
    } satisfies CouncilEvent);

    if (voiceEnabled && transcript) {
      enqueueVoiceTurn(meetingId, sphereId, transcript, lang);
    }
    return;
  }

  if (stage === 'review') {
    const rev = data as SphereReview;
    const transcript = (rev.topInsight && rev.topInsight.trim().length > 0) ? rev.topInsight : undefined;
    const revT = Date.now();
    noteSignal(meetingId, sphereId, 'REFLECT', revT, transcript ?? '');
    emitEvent(meetingId, {
      t: revT,
      type: 'sphere.signal',
      meetingId,
      agentId: sphereId,
      kind: 'REFLECT',
      amplitude: 0.6,
      durationMs: 2500,
      carrierHz: hz,
      transcript,
    } satisfies CouncilEvent);

    if (voiceEnabled && transcript) {
      enqueueVoiceTurn(meetingId, sphereId, transcript, lang);
    }
    return;
  }

  if (stage === 'synthesis' && sphereId === 'synthia') {
    const d = data as Record<string, unknown>;
    if (d.started) {
      emitEvent(meetingId, {
        t: Date.now(),
        type: 'meeting.focus',
        meetingId,
        speakerId: 'synthia',
        intensity: 1.0,
      } satisfies CouncilEvent);
    } else {
      const memo = data as CouncilMemo;
      const acceptVotes = memo.boardStances?.filter(s => s.vote === 'accept').length ?? 0;
      const total = Math.max(memo.boardStances?.length ?? 1, 1);
      emitEvent(meetingId, {
        t: Date.now(),
        type: 'meeting.closing',
        meetingId,
        coherence: acceptVotes / total,
      } satisfies CouncilEvent);
    }
  }
}

// ---------------------------------------------------------------------------
// Voice turn queue — one sequential Promise chain per meeting
// Ensures speakers don't overlap within the same meeting.
// ---------------------------------------------------------------------------

const voiceQueues = new Map<string, Promise<void>>();

function stripMarkdown(t: string): string {
  return t
    .replace(/\*\*([^*]+)\*\*/g, '$1') // **bold**
    .replace(/\*([^*]+)\*/g, '$1')     // *italic*
    .replace(/`([^`]+)`/g, '$1')       // `code`
    .replace(/#{1,6}\s*/g, '')         // headings
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // [link](url)
}

function enqueueVoiceTurn(
  meetingId: string,
  agentId: SphereAgentId,
  transcript: string,
  lang: VoiceLang,
): void {
  const cleanTranscript = stripMarkdown(transcript);
  const prior = voiceQueues.get(meetingId) ?? Promise.resolve();
  const next = prior
    .then(() =>
      speakTurn(meetingId, agentId, cleanTranscript, lang, (voiceEv: VoiceEvent) => {
        // voice.chunk is large — publish to subscribers but skip the replay buffer.
        // voice.words / voice.done / voice.fallback go into the buffer for late subscribers.
        const skipBuffer = voiceEv.type === 'voice.chunk';
        if (voiceEv.type === 'voice.done') noteVoice(meetingId, agentId);
        emitEvent(meetingId, voiceEv, { skipBuffer });
      }),
    )
    .catch((err: unknown) => {
      console.error(`[orchestrator] speakTurn error for ${agentId} in ${meetingId}:`, err);
    });
  voiceQueues.set(meetingId, next);
}

// ---------------------------------------------------------------------------
// In-memory pub/sub + event buffer for SSE
// Buffer replays events to late-connecting subscribers (race-condition safe)
// ---------------------------------------------------------------------------

type AnySSEEvent = CouncilEvent | VoiceEvent;
type EventListener = (event: AnySSEEvent) => void;
const listeners   = new Map<string, Set<EventListener>>();
const eventBuffer = new Map<string, Array<{ event: AnySSEEvent; ts: number }>>();

const BUFFER_MAX    = 200;
const BUFFER_TTL_MS = 15 * 60 * 1000;

function emitEvent(
  meetingId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  event: any,
  opts?: { skipBuffer?: boolean },
): void {
  if (!opts?.skipBuffer) {
    if (!eventBuffer.has(meetingId)) eventBuffer.set(meetingId, []);
    const buf = eventBuffer.get(meetingId)!;
    buf.push({ event, ts: Date.now() });
    if (buf.length > BUFFER_MAX) buf.shift();
  }

  if (event.type === 'meeting.end') {
    setTimeout(() => {
      eventBuffer.delete(meetingId);
      voiceQueues.delete(meetingId);
      releaseMeetingVoiceBudget(meetingId);
    }, BUFFER_TTL_MS);
  }

  const subs = listeners.get(meetingId);
  if (subs) {
    for (const fn of subs) {
      try { fn(event); } catch { /* ignore listener errors */ }
    }
  }
}

function subscribeMeeting(meetingId: string, listener: EventListener): () => void {
  if (!listeners.has(meetingId)) listeners.set(meetingId, new Set());
  listeners.get(meetingId)!.add(listener);

  // Replay buffered events for late subscribers (e.g. page refresh mid-meeting)
  const buf = eventBuffer.get(meetingId) ?? [];
  Promise.resolve().then(() => {
    for (const { event } of buf) {
      try { listener(event); } catch { /* ignore */ }
    }
  });

  return () => {
    listeners.get(meetingId)?.delete(listener);
    if (listeners.get(meetingId)?.size === 0) listeners.delete(meetingId);
  };
}
