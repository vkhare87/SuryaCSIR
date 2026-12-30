import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronLeft, X } from 'lucide-react';
import type { Job } from '../../constants/jobs';
import { useFeatureControls } from '../../contexts/FeatureControlContext';
import type { JobGuideState } from '../../hooks/useJobGuide';
import { accessPathOf, matchesJob } from '../../lib/guide/jobGuide';
import { SuryaMark } from '../ui/SuryaMark';

function JobList({ jobs, onPick }: { jobs: Job[]; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const found = jobs.filter(j => matchesJob(j, query));
  return (
    <>
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="What do you want to do?"
        aria-label="What do you want to do?"
        className="w-full px-3 py-2 mb-2 bg-surface border border-border rounded-lg text-sm text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40"
      />
      {found.length === 0 && <p className="px-2 py-3 text-sm text-text-muted">Nothing found. Try "leave" or "paper".</p>}
      <ul className="-mx-2">
        {found.map(j => (
          <li key={j.id}>
            <button type="button" onClick={() => onPick(j.id)} className="w-full text-left px-2 py-2 rounded-lg hover:bg-surface-hover transition-colors">
              <span className="block text-sm font-semibold text-text">{j.title}</span>
              <span className="block text-xs text-text-muted">{j.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

interface StepsProps {
  job: Job;
  step: number | null;
  onStart: (index: number) => void;
  onBack: () => void;
}

function Steps({ job, step, onStart, onBack }: StepsProps) {
  const { pathname, search } = useLocation();
  const { canAccess } = useFeatureControls();
  return (
    <>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-0.5 text-xs font-medium text-terracotta hover:underline">
        <ChevronLeft size={14} aria-hidden="true" /> All jobs
      </button>
      <h3 className="mt-1 text-lg font-[500] font-serif text-text">{job.title}</h3>
      <p className="text-sm text-text-muted">{job.about}{job.pickAny && ' Pick any of these.'}</p>
      <ol className="mt-2 -mx-2">
        {job.steps.map((s, i) => {
          const here = i === step;
          return (
            <li
              key={s.title}
              aria-current={here ? 'step' : undefined}
              className={clsx('flex items-start gap-3 px-2 py-3', here ? 'rounded-lg bg-surface-hover' : 'border-t border-border first:border-t-0')}
            >
              <span
                aria-hidden="true"
                className={clsx(
                  'h-6 w-6 shrink-0 rounded-full border inline-flex items-center justify-center text-xs font-mono tabular-nums',
                  here ? 'bg-terracotta border-terracotta text-ivory' : s.who ? 'border-border text-text-muted' : 'border-terracotta/60 text-terracotta',
                )}
              >
                {job.pickAny ? '•' : i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-text">{s.title}</p>
                {s.help && <p className="text-xs text-text-muted">{s.help}</p>}
                <p className={clsx('text-xs mt-0.5', s.who ? 'text-text-muted' : 'font-medium text-text')}>{s.who ?? 'You'}</p>
              </div>
              {s.to && (!canAccess(accessPathOf(s.to)) ? (
                <span className="w-24 shrink-0 text-xs text-text-muted">Switched off by the administrator.</span>
              ) : (
                <div className="shrink-0 flex flex-col items-end gap-1.5">
                  {here && <span className="text-xs font-semibold text-terracotta">You are here</span>}
                  {!(here && s.to === pathname + search) && <Link
                  to={s.to}
                  onClick={() => onStart(i)}
                  aria-label={`Open: ${s.title}`}
                  className="px-3 py-1.5 rounded-lg bg-terracotta text-ivory text-sm font-medium hover:bg-terracotta-hover transition-colors"
                >
                  Open
                </Link>}
                </div>
              ))}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** SURYA symbol in the top bar: opens the jobs of the role, step by step, in a floating panel. */
export function JobGuide({ guide }: { guide: JobGuideState }) {
  const { jobs, job, step, open, setOpen, showJob, startStep } = guide;
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);

  // On a phone the search box would bring up the keyboard over the panel.
  const jobId = job?.id;
  useEffect(() => {
    if (!open) return;
    const box = window.innerWidth >= 768 ? panel.current?.querySelector('input') : null;
    (box ?? panel.current)?.focus();
  }, [open, jobId]);

  if (jobs.length === 0) return null;
  const numbered = job && step !== null && !job.pickAny && job.steps.length > 1;

  return (
    // The panel is placed against this box, and on a phone against the header:
    // the header's backdrop-filter would catch a `fixed` panel anyway.
    <div className="md:relative" ref={wrap}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={`How do I…?${numbered ? `, step ${step + 1} of ${job.steps.length}` : ''}`}
        title="How do I…?"
        className={clsx(
          'relative inline-flex items-center gap-1.5 p-1 xl:pr-2.5 rounded-lg border text-xs font-medium text-text whitespace-nowrap transition-colors',
          open ? 'border-terracotta/60' : 'border-border hover:border-terracotta/60',
        )}
      >
        <SuryaMark alt="" className="h-7 w-7 rounded-md p-0.5" />
        <span className="hidden xl:inline">How do I…?</span>
        {numbered && (
          <span className="absolute -top-1.5 -right-2 px-1.5 py-0.5 rounded-full bg-terracotta text-ivory font-mono tabular-nums text-[10px] font-semibold leading-none">
            {step + 1}/{job.steps.length}
          </span>
        )}
      </button>

      {open && (
        <section
          ref={panel}
          role="dialog"
          aria-label="How do I…?"
          tabIndex={-1}
          className="absolute z-50 inset-x-2 top-full mt-2 md:inset-x-auto md:right-0 md:w-[390px] max-h-[calc(100dvh-13.5rem)] md:max-h-[calc(100dvh-10rem)] flex flex-col overflow-hidden rounded-2xl border border-border bg-surface-raised shadow-[var(--shadow-e4)] outline-none"
        >
          <header className="shrink-0 flex items-center gap-2.5 px-4 py-3 border-b border-border">
            <SuryaMark alt="" className="h-7 w-7 rounded-md p-0.5" />
            <h2 className="flex-1 text-lg font-[500] font-serif text-text">How do I…?</h2>
            <button type="button" onClick={() => { setOpen(false); button.current?.focus(); }} aria-label="Close" className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-hover">
              <X size={16} />
            </button>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
            {job
              ? <Steps job={job} step={step} onStart={startStep} onBack={() => showJob(null)} />
              : <JobList jobs={jobs} onPick={showJob} />}
          </div>
          <footer className="shrink-0 px-4 py-2.5 border-t border-border">
            <Link to="/features" onClick={() => setOpen(false)} className="text-xs font-medium text-terracotta hover:underline">
              See every page of SURYA
            </Link>
          </footer>
        </section>
      )}
    </div>
  );
}
