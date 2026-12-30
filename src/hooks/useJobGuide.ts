import { useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { Job } from '../constants/jobs';
import { useAuth } from '../contexts/AuthContext';
import { useFeatureControls } from '../contexts/FeatureControlContext';
import { jobsFor, stepAt } from '../lib/guide/jobGuide';

const STORAGE_KEY = 'surya_job_guide';

interface Saved {
  userId?: string;
  role: string | null;
  jobId: string;
  /** Step the user opened from the panel. */
  opened: number | null;
}

export interface JobGuideState {
  jobs: Job[];
  job: Job | null;
  /** Step of the present page; null until the user opens a step, and on other pages. */
  step: number | null;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** null goes back to the list. Forgets the opened step. */
  showJob: (id: string | null) => void;
  /** Records the step and closes the panel. The caller navigates. */
  startStep: (index: number) => void;
}

function readSaved(): Saved | null {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Saved | null; } catch { return null; }
}

function writeSaved(saved: Saved | null) {
  try {
    if (saved) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* storage off: the guide forgets on reload */ }
}

/** The job guide of this browser tab. Another user or role never sees the saved job. */
export function useJobGuide(): JobGuideState {
  const { user, role } = useAuth();
  const { canAccess } = useFeatureControls();
  const { pathname } = useLocation();
  const [saved, setSaved] = useState<Saved | null>(readSaved);
  const [open, setOpen] = useState(false);
  const userId = user?.id;

  const jobs = useMemo(() => jobsFor(role, canAccess), [role, canAccess]);
  const mine = saved && saved.userId === userId && saved.role === role ? saved : null;
  const job = jobs.find(j => j.id === mine?.jobId) ?? null;
  const step = job && typeof mine?.opened === 'number' ? stepAt(job, mine.opened, pathname) : null;

  const save = useCallback((next: Saved | null) => { setSaved(next); writeSaved(next); }, []);
  const showJob = useCallback(
    (id: string | null) => save(id ? { userId, role, jobId: id, opened: null } : null),
    [save, userId, role],
  );
  const startStep = (index: number) => {
    if (job) save({ userId, role, jobId: job.id, opened: index });
    setOpen(false);
  };

  return { jobs, job, step, open, setOpen, showJob, startStep };
}
