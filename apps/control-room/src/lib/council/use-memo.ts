'use client';

import {useEffect, useState} from 'react';

type Meeting = {
  meetingId: string;
  topic: string;
  status: 'running' | 'ready' | 'failed';
  decisions: string[];
  approvalRequired: boolean;
  coherence: number | null;
  review: 'approved' | 'rejected' | null;
};

export function useMemoResult(id: string | null) {
  const [result, setResult] = useState<Meeting | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    let key = id;
    setUnavailable(false);
    async function poll() {
      try {
        const query = key === 'latest' ? 'latest=1' : 'briefId=' + encodeURIComponent(key);
        const response = await fetch('/api/council/memo?' + query, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (response.status === 404 && key === 'latest') return;
        if (!response.ok) throw new Error('Unavailable');
        const row: Meeting = await response.json();
        if (controller.signal.aborted) return;
        if (key !== 'latest' && row.meetingId !== key) throw new Error('Wrong meeting');
        key = row.meetingId;
        setResult(row);
        retries = 0;
        if (row.status !== 'running') return;
      } catch {
        if (controller.signal.aborted) return;
        if (++retries >= 3) { setUnavailable(true); return; }
      }
      timer = setTimeout(poll, 2500);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id]);
  async function review(meetingId:string, decision:'approved' | 'rejected') {
    const response = await fetch('/api/council/memo', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({meetingId, decision}),
    });
    if (!response.ok || (await response.json()).review !== decision) throw new Error('Review unavailable');
    setResult(current => current?.meetingId === meetingId ? {...current, review:decision} : current);
  }
  return {review, result: id === 'latest' || result?.meetingId === id ? result : null, unavailable};
}
