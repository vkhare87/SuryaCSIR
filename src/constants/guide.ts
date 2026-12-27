import type { Role } from '../types';
import { ACCESS_MAP, type AccessPath } from './access';
import { ALL_NAV_ITEMS, NAV_SECTIONS, type NavItem } from './navigation';

// Plain-words help text for the public Role Guide (/guide) and the Features
// page (/features). Who may open what is never written here: both pages read
// ACCESS_MAP. The Record types make a new page or role fail the build until it
// has a text.

export const FEATURE_GUIDE: Record<AccessPath, string> = {
  '/':                        'Your home page. It shows what needs your attention today.',
  '/ask':                     'Ask a question in plain words. SURYA answers from institute records and documents, and shows the source.',
  '/work':                    'Requests to check or update a record, and the ones you sent to others.',
  '/me':                      'Your research profile: projects, papers, patents and students. You can print a CV from it.',
  '/calendar':                'Holidays, meetings, events and due dates in one calendar.',
  '/features':                'This list of everything SURYA can do.',
  '/intelligence':            'Papers, patents and projects seen together, to find strong themes and links between divisions.',
  '/explore':                 'A picture of how people, projects and divisions are connected.',
  '/staff':                   'The list of permanent staff, with a page for each person.',
  '/staff/analytics':         'Charts about staff: numbers, age, grade and division.',
  '/staff/project':           'People hired for projects, with their contract dates and tenure limits.',
  '/staff/contract':          'People supplied by a contractor: security, cleaning, office help and more, with the division each one works in.',
  '/staff/outside':           'Orders for outsourced staff and retired experts, with reminders before they end.',
  '/staff/posts':             'Every sanctioned post, and whether it is filled or vacant.',
  '/staff/planning':          'Coming retirements and vacancies, so that you can plan early.',
  '/expertise':               'Find who can work on a topic, for a team or a committee.',
  '/publication-files':       'Clearance of a paper before it goes to a journal: checks, approval and co-author consent.',
  '/admin/acting':            'Give a person the charge of a post for fixed dates.',
  '/phd':                     'PhD scholars and their steps, from registration to thesis.',
  '/divisions':               'Each division: its head, everyone who works there, its projects and its scorecard.',
  '/recruitment':             'Vacancy advertisements, posts and applicants, step by step.',
  '/projects':                'The full file of each project: money, milestones, staff, changes and closure.',
  '/proposals':               'Write a project proposal, check for similar work, and send it for review.',
  '/reports':                 'Progress reports of projects, and their reviews.',
  '/reports/new':             'Write a progress report for your project.',
  '/facilities':              'Laboratory instruments, their maintenance and their logbooks.',
  '/bd':                      'Business development hub: MoUs, licensing, technologies, outside collaborations and CSIR BD rules.',
  '/partnerships':            'MoUs and technology transfers, with their end dates.',
  '/rnd-monitor':             'Follow research work from the first idea to the reports.',
  '/portfolio':               'All active projects in one table, to see which ones need help.',
  '/lessons':                 'What closed projects learned, so that new teams can use it.',
  '/committees':              'Committees, their meetings, minutes and action items.',
  '/committees/monitor':      'Shows which committees are on time and which are late.',
  '/rooms':                   'Book meeting rooms, vehicles and the guest house.',
  '/desk':                    'Book an instrument, ask for leave or a letter, and find official forms.',
  '/meetings':                'Meetings you are invited to. Reply if you will come.',
  '/verify':                  'Check that a signed letter or record is real.',
  '/helpdesk':                'Report a problem. It goes to the right office, and you can follow it.',
  '/pms':                     'The yearly appraisal: reports, evaluation and final result.',
  '/apar':                    'Annual appraisal (APAR) for Group I, II and III technical and support staff, with live filled PDF download for signing and 2-tier Reporting / Reviewing Officer marking.',
  '/apar/admin':              'HR register to map Reporting and Reviewing Officers, verify Part I, track 30-day marking windows, and manually forward overdue APARs.',
  '/pms/cycles':              'Open and close the appraisal year.',
  '/pms/evaluation-committees': 'Set up the committees that evaluate the reports.',
  '/pms/reports/new':         'Write your own appraisal report. SURYA can fill it from your records.',
  '/pms/assign':              'Send each report to its evaluators.',
  '/pms/committee':           'Reports that wait for a final score from the Empowered Committee.',
  '/pms/audit':               'A record of who did what in the appraisal.',
  '/pms/awp':                 'Write your work plan for the year.',
  '/pms/awp/inbox':           'Work plans that wait for your review.',
  '/pms/awp/import':          'Bring in old or scanned work plans.',
  '/pms/awp/register':        'The list of all work plans and their status.',
  '/admin/access-requests':   'Approve new users and give them roles.',
  '/admin/features':          'Switch a feature on or off, or give one person extra access.',
  '/data':                    'Upload Excel or CSV files, clean the data and correct records.',
  '/data/links':              'Match names in old records to the right person.',
  '/admin/rules':             'CSIR limits and rules, with the dates they apply from.',
  '/irins-sync':              'Bring in papers and citations from IRINS and Vidwan.',
  '/admin/rag':               'Shows which documents Ask SURYA can read, and which ones failed.',
  '/admin/platform':          'Health of the system, its services and its settings.',
  '/admin/holidays':          'Keep the list of institute holidays.',
  '/admin/setup':             'Set up desk officers, rooms, labs and scheme leaders.',
};

export interface RoleGuideEntry {
  summary: string;
  /** Left out for admin roles: the guide is public, so they get the summary only. */
  jobs?: string[];
}

// Guest and DefaultUser share the Guest entry.
export const ROLE_GUIDE: Record<Exclude<Role, 'DefaultUser'>, RoleGuideEntry> = {
  Scientist: {
    summary: 'You do research and lead projects.',
    jobs: [
      'Write a project proposal and send it for review.',
      'Keep your project file up to date: money, milestones and changes.',
      'Write progress reports for your projects.',
      'Write your yearly work plan and your appraisal report.',
      'Ask for clearance before you send a paper to a journal.',
      'Follow the progress of your PhD students.',
    ],
  },
  Student: {
    summary: 'You study for a PhD at the institute.',
    jobs: [
      'See the steps to your thesis and what comes next.',
      'Book time on an instrument.',
      'Find forms and ask for letters.',
      'Send a private grievance if something is wrong.',
    ],
  },
  ProjectStaff: {
    summary: 'You work on a project for a fixed time.',
    jobs: [
      'See when your contract ends and how much of the CSIR time limit you have used.',
      'Write work reports and send them to your project leader.',
      'Ask for leave.',
      'Ask for an experience letter or a pay letter.',
    ],
  },
  Technician: {
    summary: 'You run and look after laboratory instruments.',
    jobs: [
      'See the instruments in your charge and their bookings.',
      'Fill in the usage logbook.',
      'Report a fault, and record calibration.',
      'Open a file for a paper that you are an author of.',
      'Fill in your yearly APAR, download a signed PDF copy, and follow its review.',
    ],
  },
  HOD: {
    summary: 'You lead a group and approve its work.',
    jobs: [
      'See everything that waits for your decision in one list.',
      'Approve proposals, progress reports and papers.',
      'Review the work plans of your staff.',
      'See the staff, projects, students and instruments of your own division.',
      'Do your own research work too: proposals, reports and appraisal.',
    ],
  },
  DivisionHead: {
    summary: 'You lead a division and approve its work.',
    jobs: [
      'See everything that waits for your decision in one list.',
      'Approve proposals, progress reports and papers.',
      'Review the work plans of your staff.',
      'See the staff, projects, students and instruments of your own division.',
      'Plan for retirements and vacant posts.',
    ],
  },
  Director: {
    summary: 'You lead the institute.',
    jobs: [
      'See which divisions and projects need your attention.',
      'Take the decisions that wait for you.',
      'See staff, posts, projects and research results of the whole institute.',
      'Give a person the charge of a post for fixed dates.',
      'See which committees are late.',
    ],
  },
  EmpoweredCommittee: {
    summary: 'You give the final appraisal score.',
    jobs: [
      'See the reports that wait for a final score.',
      'Read each report with its evaluation.',
      'Record the final score of the committee.',
    ],
  },
  PME: {
    summary: 'You follow every project from proposal to closure.',
    jobs: [
      'Check new proposals and record sanction orders.',
      'Record money received and money spent.',
      'Follow milestones, reviews and late reports.',
      'Process project changes and closures.',
      'Check the rules before a project hires a person.',
    ],
  },
  BD: {
    summary: 'You manage external partnerships, technology transfer, IP commercialization and commercial project intake.',
    jobs: [
      'Track MoUs, NDAs and renewal deadlines.',
      'Manage technology readiness and outside collaboration threads.',
      'Record licensing, consultancy and technology transfer agreements.',
      'Maintain CSIR project schemes and category codes with justification.',
      'Monitor IP portfolio and commercial revenue-sharing rules.',
    ],
  },
  HRAdmin: { summary: 'You keep staff records and run recruitment and the appraisal year. Sign in to see your tools.' },
  FinanceAdmin: { summary: 'You follow the money of projects and proposals. Sign in to see your tools.' },
  SystemAdmin: { summary: 'You look after user accounts and keep SURYA running. Sign in to see your tools.' },
  MasterAdmin: { summary: 'You decide who can use what in SURYA. Sign in to see your tools.' },
  Guest: {
    summary: 'You can sign in, but the administrator did not give you a role yet.',
    jobs: [
      'Sign in. SURYA shows the page to request access.',
      'Choose the role you need, and write why you need it.',
      'Wait for the administrator to approve it.',
      'Use the Helpdesk if you need help.',
    ],
  },
};

/** The menu entry a page belongs to: its own, or its parent's (/pms/awp → /pms). */
function navItemFor(path: AccessPath): NavItem | undefined {
  return ALL_NAV_ITEMS.find(i => i.path === path)
    ?? ALL_NAV_ITEMS.find(i => i.path !== '/' && path.startsWith(`${i.path}/`));
}

const PATHS = (Object.keys(ACCESS_MAP) as AccessPath[]).filter(p => p !== '/features');

/** Every page, grouped like the side menu. */
export const FEATURE_SECTIONS = NAV_SECTIONS.map(section => ({
  id: section.id,
  label: section.label,
  features: PATHS.flatMap(path => {
    const item = navItemFor(path);
    return item && section.groups.some(g => g.items.includes(item)) ? [{ path, icon: item.icon }] : [];
  }),
}));
