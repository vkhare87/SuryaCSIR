import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCESS_MAP, ALL_ROLES, VERIFIED, type AccessPath } from '../../constants/access';
import { JOBS } from '../../constants/jobs';
import type { Role } from '../../types';
import { accessPathOf, jobsFor, matchesJob, stepAt } from './jobGuide';

const roleCan = (r: Role) => (p: string) => (ACCESS_MAP[p as AccessPath] as Role[]).includes(r);
const job = (id: string) => JOBS.find(j => j.id === id)!;
const own = JOBS.flatMap(j => j.steps.filter(s => s.to).map(s => ({ j, s })));
const appSource = readFileSync('src/App.tsx', 'utf-8');

describe('the list of jobs', () => {
  it('every own step opens for every role of its job', () => {
    const refused = own.flatMap(({ j, s }) =>
      j.roles.filter(r => !roleCan(r)(accessPathOf(s.to!))).map(r => `${j.id} ${s.to} ${r}`));
    expect(refused).toEqual([]);
  });

  it('every address is a real route', () => {
    expect(own.filter(({ s }) => !appSource.includes(`path="${s.to!.split('?')[0]}"`)).map(({ s }) => s.to)).toEqual([]);
  });

  it('every ?tab= is a tab of that page', () => {
    const page: Record<string, string> = {
      '/desk': 'src/pages/desk/OperationsDesk.tsx',
      '/bd': 'src/pages/bd/BDWorkspace.tsx',
      '/staff/project': 'src/pages/ProjectStaffRoster.tsx',
    };
    for (const { s } of own.filter(o => o.s.to!.includes('?tab='))) {
      const [path, tab] = s.to!.split('?tab=');
      expect(readFileSync(page[path], 'utf-8')).toContain(`'${tab}'`);
    }
  });

  it('a step has a page or another person, never both and never none', () => {
    expect(JOBS.flatMap(j => j.steps).filter(s => Boolean(s.to) === Boolean(s.who))).toEqual([]);
  });

  it('job ids are unique', () => expect(new Set(JOBS.map(j => j.id)).size).toBe(JOBS.length));
});

describe('jobsFor', () => {
  it('every approved role has a job; people who wait for a role have none', () => {
    for (const r of ALL_ROLES) expect(jobsFor(r, roleCan(r)).length > 0, r).toBe(VERIFIED.includes(r));
    expect(jobsFor(null, () => true)).toEqual([]);
  });

  it('shows the jobs in order, with Book or ask for something last', () => {
    const ids = jobsFor('Scientist', roleCan('Scientist')).map(j => j.id);
    expect(ids).toEqual(['run-project', 'change-project', 'appraisal', 'paper', 'ask']);
  });

  it('Master Admin gets the jobs of HR, System, Finance and PME, each once', () => {
    const ids = jobsFor('MasterAdmin', () => true).map(j => j.id);
    expect(ids).toEqual(expect.arrayContaining(['appraisal-year', 'let-in', 'proposal-money', 'sanction', 'ask']));
    expect(ids).not.toContain('run-project');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('drops a job when none of its own steps can be opened', () => {
    expect(jobsFor('Scientist', p => p !== '/publication-files').map(j => j.id)).not.toContain('paper');
    expect(jobsFor('Scientist', p => p !== '/reports').map(j => j.id)).toContain('run-project');
  });
});

it('sends nobody to a wrong form or date', () => {
  const leave = job('ask').steps.find(s => s.title === 'Ask for leave')!;
  expect(leave.to).toBe('/helpdesk/new?key=leave'); // the leave form on the desk is for project staff
  expect(job('appraisal').steps.filter(s => s.help?.includes('15 May')).map(s => s.title)).toEqual(['Write the work plan', 'Write the report']);
  expect(job('let-in').steps[1].help).toContain('Link unambiguous names');
  expect(job('decide').steps.map(s => s.to)).toEqual(expect.arrayContaining(['/projects', '/apar']));
  expect(job('instrument').steps.map(s => s.title)).toContain('Report a fault');
});

it('finds a job by everyday words', () => {
  expect(JOBS.filter(j => matchesJob(j, ' Money ')).map(j => j.id)).toContain('change-project');
  expect(JOBS.filter(j => matchesJob(j, 'leave')).map(j => j.id)).toContain('ask');
  expect(matchesJob(job('ask'), '')).toBe(true);
});

it('knows the access path of an address', () => {
  expect(accessPathOf('/proposals/new')).toBe('/proposals');
  expect(accessPathOf('/pms/reports/new')).toBe('/pms/reports/new');
  expect(accessPathOf('/desk?tab=leave')).toBe('/desk');
  expect(accessPathOf('/')).toBe('/');
});

it('knows which step a page belongs to', () => {
  expect(stepAt(job('run-project'), 0, '/proposals/123/edit')).toBe(0);
  expect(stepAt(job('run-project'), 0, '/reports/new')).toBe(3);
  expect(stepAt(job('run-project'), 0, '/projects/P1')).toBe(2);
  expect(stepAt(job('run-project'), 4, '/projects/P1')).toBe(4); // the step the user opened wins
  expect(stepAt(job('run-project'), 0, '/calendar')).toBeNull();
  expect(stepAt(job('run-project'), 0, '/scientist')).toBeNull();
  expect(stepAt(job('appraisal'), 0, '/pms/reports/123/edit')).toBe(2);
  expect(stepAt(job('appraisal'), 4, '/pms/reports/123/edit')).toBe(2); // a better fit beats the opened step
  expect(stepAt(job('appraisal'), 2, '/pms/reports/123')).toBe(4); // reading, not writing
  expect(stepAt(job('excel'), 0, '/data/links')).toBe(1);
  expect(stepAt(job('thesis'), 1, '/student')).toBe(0);
});
