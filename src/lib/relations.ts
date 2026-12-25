import { refersToStaff } from '../utils/analytics';
import type { StaffMember, ProjectInfo, ProjectStaff, DivisionInfo } from '../types';

/** Central client-side joins over the already-loaded useData() arrays.
 *  One source of truth for hover peeks, related-entity rails, and the graph. */

export { refersToStaff };

export function divisionOfStaff(member: StaffMember, divisions: DivisionInfo[]): DivisionInfo | undefined {
  return divisions.find(d => d.divCode === member.Division);
}

/** ProjectNo is shared by work packages; it decides only when the row has no project link. */
export function onProject(ps: ProjectStaff, p: ProjectInfo): boolean {
  return ps.projectId ? ps.projectId === p.ProjectID : ps.ProjectNo === p.ProjectNo;
}

/** Projects a staff member leads (PI) or is a team member of. */
export function projectsForStaff(
  member: StaffMember,
  projects: ProjectInfo[],
  projectStaff: ProjectStaff[],
): ProjectInfo[] {
  const led = projects.filter(p => refersToStaff(p.piStaffId, p.PrincipalInvestigator, member));
  const seats = projectStaff.filter(ps => refersToStaff(ps.staffId, ps.StaffName, member));
  const onTeam = projects.filter(p => seats.some(ps => onProject(ps, p)));
  return [...new Set([...led, ...onTeam])];
}

/** Staff on a project: the PI plus the project_staff members. */
export function teamForProject(
  project: ProjectInfo,
  staff: StaffMember[],
  projectStaff: ProjectStaff[],
): StaffMember[] {
  const seats = projectStaff.filter(ps => onProject(ps, project));
  return staff.filter(s =>
    refersToStaff(project.piStaffId, project.PrincipalInvestigator, s)
    || seats.some(ps => refersToStaff(ps.staffId, ps.StaffName, s)));
}

export interface GraphNode { id: string; name: string; kind: 'staff' | 'project' | 'division'; val: number; }
export interface GraphLink { source: string; target: string; }
export interface GraphData { nodes: GraphNode[]; links: GraphLink[]; }

/** Build a force-graph dataset: staff↔division (works-in), staff↔project (leads/member-of). */
export function buildGraph(
  staff: StaffMember[],
  projects: ProjectInfo[],
  projectStaff: ProjectStaff[],
  divisions: DivisionInfo[],
  kinds: { staff: boolean; project: boolean; division: boolean },
): GraphData {
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  const deg = new Map<string, number>();
  const bump = (id: string) => deg.set(id, (deg.get(id) ?? 0) + 1);

  const sid = (s: StaffMember) => `s:${s.ID}`;
  const did = (d: string) => `d:${d}`;
  const pid = (p: ProjectInfo) => `p:${p.ProjectID}`;
  const has = new Set<string>();
  const add = (id: string, name: string, kind: GraphNode['kind']) => {
    if (has.has(id)) return; has.add(id);
    nodes.push({ id, name, kind, val: 1 });
  };

  if (kinds.division) divisions.forEach(d => add(did(d.divCode), d.divName || d.divCode, 'division'));
  if (kinds.staff) staff.forEach(s => add(sid(s), s.Name || s.ID, 'staff'));
  if (kinds.project) projects.forEach(p => add(pid(p), p.ProjectName || p.ProjectNo, 'project'));

  if (kinds.staff && kinds.division) {
    staff.forEach(s => {
      if (s.Division && has.has(did(s.Division))) {
        links.push({ source: sid(s), target: did(s.Division) }); bump(sid(s)); bump(did(s.Division));
      }
    });
  }
  if (kinds.staff && kinds.project) {
    // ponytail: O(staff × (projects + seats)), about 126 × 200 today; index by staff id if it grows past a few thousand.
    staff.forEach(s => {
      for (const p of projectsForStaff(s, projects, projectStaff)) {
        if (!has.has(pid(p))) continue;
        links.push({ source: sid(s), target: pid(p) });
        bump(sid(s));
        bump(pid(p));
      }
    });
  }

  nodes.forEach(n => { n.val = 1 + (deg.get(n.id) ?? 0); });
  return { nodes, links };
}
