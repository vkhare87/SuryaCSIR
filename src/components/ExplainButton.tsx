import { Sparkles } from 'lucide-react';
import { useCopilot } from '../contexts/CopilotContext';
import { explainQuestion, type ExplainContext } from '../lib/ask/explain';

/** 7.2: small "Explain" button on a KPI card. Opens the Ask SURYA drawer with the number's context. */
export function ExplainButton(props: ExplainContext) {
  const copilot = useCopilot();
  if (!copilot) return null;
  return (
    <button
      type="button"
      onClick={() => copilot.openCopilot({ entity: null, question: explainQuestion(props) })}
      title={`Explain ${props.metric}`}
      aria-label={`Explain ${props.metric}`}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-muted hover:text-text hover:bg-surface-hover"
    >
      <Sparkles size={11} className="text-terracotta" /> Explain
    </button>
  );
}
