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
 * Index of the step this page belongs to, or null: the longest matching address.
 * On a tie the step the user opened wins, then the first. A step at /new is a
 * writing step: it fits a /new or /edit page better than a page to read.
 */
export function stepAt(job: Job, opened: number, pathname: string): number | null {
  const fit = job.steps.map(({ to }) => {
    if (!to) return 0;
    const prefix = to.split('?')[0].replace(/\/new$/, '');
    if (!(prefix === '/' ? HOMES.has(pathname) : under(pathname, prefix))) return 0;
    if (!to.split('?')[0].endsWith('/new')) return prefix.length;
    return prefix.length + (/\/(new|edit)$/.test(pathname) ? 0.5 : -0.5);
  });
  const best = Math.max(...fit);
  if (!best) return null;
  return fit[opened] === best ? opened : fit.indexOf(best);
}
