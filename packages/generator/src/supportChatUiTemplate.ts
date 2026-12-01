export const SUPPORT_CHAT_WIDGET_TSX = String.raw`import React, { useEffect, useId, useRef, useState } from 'react';

interface CitationItem {
  id: string;
  title: string;
  section: string;
  category: string;
  source: string;
  excerpt: string;
}

interface HumanSupportInfo {
  channel: string;
  hours: string;
  message: string;
}

interface SupportChatApiResponse {
  ok?: boolean;
  status?: string;
  answer?: string;
  citations?: CitationItem[];
  fallbackHumanSupport?: boolean;
  humanSupport?: HumanSupportInfo;
}

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: CitationItem[];
  humanSupport?: HumanSupportInfo;
}

export const SupportChatWidget: React.FC<{
  storeName: string;
  primaryColor?: string;
  endpoint?: string;
}> = ({
  storeName,
  primaryColor = '#2563EB',
  endpoint = '/api/support-chat',
}) => {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask about ' + storeName + ' shipping, returns, payment methods, or general store help.',
    },
  ]);

  const panelId = useId();
  const headingId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const appendEntry = (entry: ChatEntry) => {
    setEntries((prev) => [...prev.slice(-19), entry]);
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || busy) return;

    appendEntry({
      id: 'u_' + Date.now().toString(36),
      role: 'user',
      text: trimmed,
    });
    setQuestion('');
    setBusy(true);

    try {
      const response = await fetch('/api/support-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        appendEntry({
          id: 'a_' + Date.now().toString(36),
          role: 'assistant',
          text: 'Live support chat requires the full-stack store server and is unavailable in static preview mode.',
          humanSupport: {
            channel: 'Store Support Team',
            hours: 'Mon-Fri 09:00-17:00',
            message: 'Please run the full-stack server or contact Store Support Team directly.',
          },
        });
        return;
      }

      const data = (await response.json()) as SupportChatApiResponse;
      if (!response.ok && response.status !== 400 && response.status !== 429 && response.status !== 503) {
        appendEntry({
          id: 'a_' + Date.now().toString(36),
          role: 'assistant',
          text: 'Support chat is currently unavailable. Please contact our human support team.',
          humanSupport: {
            channel: 'Store Support Team',
            hours: 'Mon-Fri 09:00-17:00',
            message: 'Reach Store Support Team during Mon-Fri 09:00-17:00.',
          },
        });
        return;
      }

      appendEntry({
        id: 'a_' + Date.now().toString(36),
        role: 'assistant',
        text: String(data.answer || 'Support chat is currently unavailable.'),
        citations: Array.isArray(data.citations) ? data.citations : undefined,
        humanSupport: data.fallbackHumanSupport && data.humanSupport ? data.humanSupport : undefined,
      });
    } catch {
      appendEntry({
        id: 'a_' + Date.now().toString(36),
        role: 'assistant',
        text: 'Could not reach the support chat service. Static exports do not include a live backend.',
        humanSupport: {
          channel: 'Store Support Team',
          hours: 'Mon-Fri 09:00-17:00',
          message: 'Please contact Store Support Team during Mon-Fri 09:00-17:00.',
        },
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tf-support-chat fixed bottom-4 left-4 z-40 flex flex-col items-start gap-2 font-sans">
      {open && (
        <section
          id={panelId}
          role="region"
          aria-labelledby={headingId}
          aria-busy={busy}
          className="w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-2xl overflow-hidden flex flex-col"
        >
          <div
            className="px-4 py-3 text-white flex items-center justify-between gap-2"
            style={{ backgroundColor: primaryColor }}
          >
            <div>
              <h2 id={headingId} className="text-sm font-bold leading-tight">
                {storeName} Support
              </h2>
              <p className="text-[11px] opacity-90">Grounded in store policies &amp; help docs</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                launcherRef.current?.focus();
              }}
              aria-label="Close support chat"
              className="px-2 py-1 rounded-md text-xs font-semibold bg-black/20 hover:bg-black/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              Close
            </button>
          </div>

          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            className="p-3 max-h-80 overflow-y-auto flex flex-col gap-2.5 bg-slate-50 text-xs"
          >
            {entries.map((entry) => (
              <div
                key={entry.id}
                className={
                  entry.role === 'user'
                    ? 'self-end max-w-[85%] rounded-xl px-3 py-2 bg-slate-900 text-white'
                    : 'self-start max-w-[92%] rounded-xl px-3 py-2 bg-white border border-slate-200 text-slate-900 flex flex-col gap-1.5'
                }
              >
                <p className="whitespace-pre-wrap leading-relaxed">{entry.text}</p>
                {entry.citations && entry.citations.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-200 flex flex-col gap-1" aria-label="Verified citations">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Sources
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {entry.citations.map((cit) => (
                        <span
                          key={cit.id}
                          title={cit.excerpt}
                          className="inline-block rounded bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] text-slate-700"
                        >
                          {cit.title} ({cit.section})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {entry.humanSupport && (
                  <div className="mt-1 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-2 text-[11px] text-amber-950">
                    <div className="font-semibold">Human Support: {entry.humanSupport.channel}</div>
                    <div>Hours: {entry.humanSupport.hours}</div>
                    <div>{entry.humanSupport.message}</div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={onSubmit} className="p-2.5 border-t border-slate-200 bg-white flex gap-2 items-center">
            <label htmlFor={inputId} className="sr-only">
              Ask a store support question
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              maxLength={500}
              required
              disabled={busy}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask about shipping, returns, payments..."
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
            />
            <button
              type="submit"
              disabled={busy || !question.trim()}
              style={{ backgroundColor: primaryColor, color: '#ffffff' }}
              className="px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              {busy ? 'Sending...' : 'Send'}
            </button>
          </form>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? 'Hide store support chat' : 'Open store support chat'}
        onClick={() => setOpen((prev) => !prev)}
        style={{ backgroundColor: primaryColor, color: '#ffffff' }}
        className="px-4 py-2.5 rounded-full shadow-lg text-xs font-semibold border border-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
      >
        {open ? 'Close Support' : 'Store Support'}
      </button>
    </div>
  );
};
`;
