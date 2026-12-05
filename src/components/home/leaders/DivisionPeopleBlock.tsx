import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { addDaysIso } from '../../../lib/home/roleHomesApi';
import {
  fetchEndingContracts, fetchVacantPosts, type EndingContract, type VacantPost,
} from '../../../lib/home/leadersApi';
import type { Project, StaffMember } from '../../../types';

interface Props { divisions: string[]; projects: Project[]; staff: StaffMember[]; todayIso: string }

/** People exceptions: contracts ending in 90 days, vacant posts, scientists leading more than 4 active projects. */
export function DivisionPeopleBlock({ divisions, projects, staff, todayIso }: Props) {
  const [ending, setEnding] = useState<EndingContract[]>([]);
  const [vacant, setVacant] = useState<VacantPost[]>([]);

  const projectKey = projects.map((p) => p.ProjectID).join(',');
  const divKey = divisions.join(',');
  useEffect(() => {
    fetchEndingContracts(projectKey ? projectKey.split(',') : [], todayIso, addDaysIso(todayIso, 90)).then(setEnding, () => setEnding([]));
    (divKey ? fetchVacantPosts(divKey.split(',')) : Promise.resolve([])).then(setVacant, () => setVacant([]));
  }, [projectKey, divKey, todayIso]);

  const overloaded = useMemo(() => {
    const load = new Map<string, number>();
    for (const p of projects) if (p.ProjectStatus === 'Active' && p.piStaffId) load.set(p.piStaffId, (load.get(p.piStaffId) ?? 0) + 1);
    return staff.filter((s) => (load.get(s.ID) ?? 0) > 4).map((s) => ({ s, n: load.get(s.ID) ?? 0 }));
  }, [projects, staff]);

  const none = ending.length === 0 && vacant.length === 0 && overloaded.length === 0;
  return (
    <section aria-label="People" className="rounded-xl border border-border bg-surface p-4 space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <Users size={13} /> People · {staff.length}
        </h2>
        <Link to="/staff" className="text-xs text-text-muted hover:text-text hover:underline">Directory</Link>
      </div>
      {none ? (
        <p className="text-xs text-text-muted">No contracts ending, no vacant posts, no one overloaded.</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {ending.map((e) => (
            <li key={e.id} className="flex justify-between gap-2">
              <span className="truncate text-text">{e.person?.name ?? 'Project staff'} · contract ends</span>
              <span className="font-mono text-turmeric shrink-0">{e.to_on}</span>
            </li>
          ))}
          {vacant.map((v) => (
            <li key={v.id} className="flex justify-between gap-2">
              <span className="truncate text-text">{v.designation} post · {v.state.toLowerCase()}</span>
              <span className="font-mono text-text-muted shrink-0">{v.post_code}</span>
            </li>
          ))}
          {overloaded.map(({ s, n }) => (
            <li key={s.ID} className="flex justify-between gap-2">
              <span className="truncate text-text">{s.Name} · leads {n} active projects</span>
              <span className="font-mono text-danger shrink-0">overload</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
