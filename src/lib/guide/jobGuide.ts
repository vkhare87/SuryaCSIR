import { ACCESS_MAP, type AccessPath } from '../../constants/access';
import { JOBS, type Job } from '../../constants/jobs';
import { ROLE_ROUTES } from '../../constants/roleRoutes';
import type { Role } from '../../types';

const PATHS = Object.keys(ACCESS_MAP) as AccessPath[];
// EmpoweredCommittee starts at /pms, which is a page of its own.
const HOMES = new Set(['/', ...Object.values(ROLE_ROUTES).filter(p => p !== '/pms')]);
const MASTER_ACTS_AS: Role[] = ['HRAdmin', 'SystemAdmin', 'FinanceAdmin', 'PME'];

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The ACCESS_MAP page that guards an address: the longest one that fits. */
export function accessPathOf(to: string): AccessPath {
  const pathname = to.split('?')[0];
  return PATHS.filter(p => p !== '/' && under(pathname, p)).sort((a, b) => b.length - a.length)[0] ?? '/';
}

/** The jobs of a role, without the jobs in which the user can open nothing. */
export function jobsFor(role: Role | null, canAccess: (path: string) => boolean): Job[] {
  if (!role) return [];
  const as = role === 'MasterAdmin' ? MASTER_ACTS_AS : [role];
  return JOBS.filter(j => j.roles.some(r => as.includes(r))
    && j.steps.some(s => s.to && canAccess(accessPathOf(s.to))));
}

export function matchesJob(job: Job, query: string): boolean {
  return `${job.title} ${job.about} ${job.words}`.toLowerCase().includes(query.trim().toLowerCase());
}

/**
 * Index of the step this page belongs to, or null. The step the user opened
 * wins when the page fits it; else the longest matching address, then the first.
 */
export function stepAt(job: Job, opened: number, pathname: string): number | null {
  const fit = job.steps.map(({ to }) => {
    if (!to) return 0;
    const prefix = to.split('?')[0].replace(/\/new$/, '');
    return (prefix === '/' ? HOMES.has(pathname) : under(pathname, prefix)) ? prefix.length : 0;
  });
  if (fit[opened]) return opened;
  const best = Math.max(...fit);
  return best ? fit.indexOf(best) : null;
}
