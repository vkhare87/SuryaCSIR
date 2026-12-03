import { useEffect, useState } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { answerDecisionQuestion, listOpenQuestionsForMe, type OpenQuestion } from '../../../lib/home/stage3Api';

/** Questions an approver asked me about something I submitted (decision_ask → decision_answer). */
export function QuestionsForMeBlock() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [questions, setQuestions] = useState<OpenQuestion[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!userId) return;
    let live = true;
    listOpenQuestionsForMe(userId)
      .then((rows) => { if (live) setQuestions(rows); })
      .catch((e) => console.error('Failed to load questions for me', e));
    return () => { live = false; };
  }, [userId]);

  if (questions.length === 0) return null;

  const send = async (id: string) => {
    const text = (drafts[id] ?? '').trim();
    if (!text) return;
    setBusyId(id);
    setErr('');
    try {
      await answerDecisionQuestion(id, text);
      setQuestions((prev) => prev.filter((q) => q.id !== id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not send the answer');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-label="Questions for you" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <MessageCircleQuestion size={13} /> Questions for you
        <span className="font-mono tabular-nums text-text">({questions.length})</span>
      </h2>
      {err && <p className="text-xs text-error-crimson">{err}</p>}
      <ul className="space-y-3">
        {questions.map((q) => (
          <li key={q.id} className="space-y-1.5">
            <p className="text-xs text-text">{q.question}</p>
            <textarea
              aria-label="Your answer"
              rows={2}
              value={drafts[q.id] ?? ''}
              onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))}
              className="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs text-text"
            />
            <button
              type="button"
              disabled={busyId === q.id || !(drafts[q.id] ?? '').trim()}
              onClick={() => void send(q.id)}
              className="px-2.5 py-1 rounded-lg border border-border text-xs text-text hover:bg-surface-hover disabled:opacity-50"
            >
              Send answer
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
