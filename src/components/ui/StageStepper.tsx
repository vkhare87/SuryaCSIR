import clsx from 'clsx';
import { Check } from 'lucide-react';

export interface StepperStep {
  key: string;
  label: string;
  state: 'done' | 'current' | 'upcoming';
}

/**
 * Guided horizontal stage stepper for multi-step institutional workflows.
 */
export function StageStepper({ steps, className }: { steps: StepperStep[]; className?: string }) {
  return (
    <nav aria-label="Workflow progress" className={clsx('overflow-x-auto', className)}>
      <ol className="flex items-center gap-2 min-w-max">
        {steps.map((step, idx) => (
          <li
            key={step.key}
            aria-current={step.state === 'current' ? 'step' : undefined}
            className={clsx(
              'inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
              step.state === 'done' && 'bg-archive-green/15 text-archive-green border-archive-green/30',
              step.state === 'current' && 'bg-terracotta text-ivory border-terracotta',
              step.state === 'upcoming' && 'bg-surface-hover text-text-muted border-border',
            )}
          >
            <span className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-mono tabular-nums bg-background/20">
              {step.state === 'done' ? <Check size={11} aria-hidden="true" /> : idx + 1}
            </span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
