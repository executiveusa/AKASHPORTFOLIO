'use client';

/**
 * /spheres — Observatorio Council Dashboard
 *
 * Controls kept: start button, topic input, LangToggle.
 *
 * Removed (subtraction test):
 *   - Field/Roster tab switcher (no field value mapping)
 *   - Sidebar roster grid (decorative list, no physics data)
 *   - Sphere legend sidebar list (replaced by HUD readouts)
 *   - Custom inline lang toggle (replaced by LangToggle component)
 *   - "EN VIVO / DEMO" live badge (state is in HUD)
 *   - Active sphere tooltip chrome (now accessible via click and keyboard sr-only list — see SphereField.tsx)
 *
 * Tour anchors: data-tour="iniciar-consejo", "aprobaciones"
 * (aprobaciones is rendered by ApprovalCard inside SphereField)
 * Note: data-tour="mercados" may be absent if market data is not connected;
 * SpheresTour skips that step when the anchor element is not in the DOM.
 */

import { useMemoResult } from '@/lib/council/use-memo';
import { Suspense, useState } from 'react';
import dynamic from 'next/dynamic';
const SphereField = dynamic(() => import('@/components/SphereField').then(mod => mod.SphereField), {ssr:false});
import { LangToggle } from '@/components/LangToggle';
import { SpheresTour } from '@/components/tour/SpheresTour';
import { useCouncilLang } from '@/lib/council/selectors';
import { unlockAudio } from '@/lib/council/bus';

const copy = {
  es: {
    title:            'Observatorio del Consejo',
    topicPlaceholder: 'Tema de la reunión…',
    launching:        'Iniciando…',
    launch:           'Convocar Consejo',
    meetingError:     'Error al iniciar reunión',
  },
  en: {
    title:            'Council Observatory',
    topicPlaceholder: 'Meeting topic…',
    launching:        'Launching…',
    launch:           'Summon Council',
    meetingError:     'Error starting meeting',
  },
} as const;

export default function SpheresPage() {
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const [topic, setTopic]         = useState('');
  const [isLaunching, setIsLaunching] = useState(false);
  const [error, setError]         = useState<string | null>(null);
  const [lang]                    = useCouncilLang();
  const t = copy[lang as 'es' | 'en'] ?? copy.es;

  const {result, unavailable, review} = useMemoResult(meetingId ?? 'latest');
  const [saving,setSaving] = useState(false);
  const pending = !!result?.approvalRequired && !result.review;
  const busy = saving || pending || isLaunching || (!unavailable && (result?.status === 'running' || (!!meetingId && !result)));
  const es = lang === 'es';
  async function record(decision:'approved' | 'rejected') {
    if (!result || saving) return;
    setSaving(true);
    setError(null);
    try { await review(result.meetingId,decision); }
    catch { setError(es ? 'No se pudo guardar. Recarga la página.' : 'Could not save. Reload this page.'); }
    finally { setSaving(false); }
  }

  const launchMeeting = async () => {
    if (busy || !topic.trim()) return;
    setIsLaunching(true);
    setError(null);
    try {
      const res = await fetch('/api/council/orchestrator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim(), lang }),
      });
      if (res.status === 401) { location.assign('/auth/signin?callbackUrl=/spheres'); return; }
      if (res.status === 403) throw new Error(es ? 'Se requiere permiso de administración.' : 'Admin access required.');
      if (!res.ok) throw new Error(t.meetingError);
      const data = (await res.json()) as { meetingId?: string };
      if (data.meetingId) setMeetingId(data.meetingId);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.meetingError);
    } finally {
      setIsLaunching(false);
    }
  };

  return (
    <main
      className="flex flex-col min-h-[calc(100dvh-54px)]"
      style={{ background: '#07080c', color: '#fff' }}
    >
      {/* Top bar — LangToggle top-right, topic input + start button */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10, flexWrap: 'wrap',
          padding: '10px 16px',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          background: 'rgba(7,8,12,0.9)',
          flexShrink: 0,
          zIndex: 20,
        }}
      >
        <span className="hidden sm:inline"
          style={{
            fontFamily: 'var(--font-plex-mono), ui-monospace, monospace',
            fontSize: 11,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            color: 'rgba(255,255,255,0.5)',
            flexShrink: 0,
          }}
        >
          {t.title}
        </span>

        {/* Topic input */}
        <input
          aria-label={t.topicPlaceholder}
          maxLength={4000}
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') launchMeeting(); }}
          placeholder={t.topicPlaceholder}
          style={{
            flex: 1,
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 5,
            padding: '6px 10px',
            color: '#fff',
            fontSize: 12,
            fontFamily: 'var(--font-plex-sans), system-ui, sans-serif',
            outline: 'none',
          }}
        />

        {/* Start button */}
        <button
          data-tour="iniciar-consejo"
          onClick={() => { unlockAudio(); launchMeeting(); }}
          disabled={busy || !topic.trim()}
          style={{
            padding: '6px 14px',
            background: 'transparent',
            border: '1px solid rgba(232,233,238,0.35)',
            borderRadius: 5,
            color: '#e8e9ee',
            fontFamily: 'var(--font-plex-mono), ui-monospace, monospace',
            fontSize: 11,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            cursor: busy || !topic.trim() ? 'not-allowed' : 'pointer',
            flexShrink: 0,
            opacity: busy || !topic.trim() ? 0.4 : 1,
          }}
        >
          {isLaunching ? t.launching : t.launch}
        </button>

        {/* LangToggle — top-right */}
        <LangToggle />
      </header>

      {error && (
        <p
          style={{
            margin: 0,
            padding: '4px 16px',
            background: 'rgba(239,68,68,0.15)',
            color: '#f87171',
            fontSize: 11,
            fontFamily: 'var(--font-plex-mono), ui-monospace, monospace',
          }}
        >
          {error}
        </p>
      )}

      {(result || unavailable) && (
        <section aria-live="polite" className="px-4 py-3 max-h-[36dvh] overflow-auto text-sm border-b border-white/15">
          {unavailable ? (es ? 'No se pudo recuperar la reunión. Recarga para volver a intentar.' : 'Could not read meeting. Reload to retry.') :
            result && <>
              <h2 className="font-medium break-words">{result.topic}</h2>
              {result.status === 'running' && <p>{es ? 'El consejo está deliberando…' : 'Council in progress…'}</p>}
              {result.status === 'failed' && <p>{es ? 'La reunión terminó sin una decisión válida.' : 'Meeting ended without a valid decision.'}</p>}
              {result.status === 'ready' && <>
                <p className="text-amber-300">{result.review
                  ? (result.review === 'approved' ? (es ? 'Aprobada · Sin ejecutar' : 'Approved · No action taken') : (es ? 'Rechazada' : 'Rejected'))
                  : pending
                  ? (es ? 'Requiere aprobación · Sin ejecutar' : 'Approval required · No action taken')
                  : (es ? 'Recomendación guardada · Sin ejecutar' : 'Saved recommendation · No action taken')}</p>
                <ul className="list-disc pl-5 break-words">{result.decisions.map((line, i) => <li key={i}>{line}</li>)}</ul>
                {pending && <div className="flex gap-3 pt-3" data-tour="aprobaciones">
                  <button disabled={saving} onClick={() => record('approved')} className="border px-3 py-2 rounded">{es ? 'Aprobar propuesta' : 'Approve proposal'}</button>
                  <button disabled={saving} onClick={() => record('rejected')} className="border px-3 py-2 rounded">{es ? 'Rechazar' : 'Reject'}</button>
                </div>}
              </>}
            </>}
        </section>
      )}
      {/* Full-screen field */}
      <div className="flex-1 relative min-h-[440px]">
        <SphereField saved={{pending, coherence: result?.coherence ?? null}} meetingId={!unavailable && result?.status === 'running' ? result.meetingId : undefined} className="absolute inset-0" />
      </div>

      {/* Tour overlay (shown when ?tour=1) */}
      <Suspense>
        <SpheresTour lang={lang as 'es' | 'en'} />
      </Suspense>
    </main>
  );
}
