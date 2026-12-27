import {
  Activity, BookOpen, Briefcase, Building2, CalendarDays, Calendar as CalendarIcon,
  ClipboardCheck, ClipboardList, Cloud, Compass, Database, DoorOpen, FileCheck2,
  FileText, FlaskConical, FlaskRound, Gauge, GraduationCap, Handshake, HardHat, House,
  Inbox, LayoutDashboard, LayoutGrid, Lightbulb, Link2, Microscope, Network, Scale,
  ScanText, ServerCog, Settings2, Share2, ShieldCheck, SlidersHorizontal, Sparkles,
  Stamp, Ticket as TicketIcon, TrendingUp, UserCheck, UserCog, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  keywords?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export interface NavSection {
  id: string;
  label: string;
  icon: LucideIcon;
  /** One line under the area name in the side panel. */
  about: string;
  groups: NavGroup[];
}

/** The six areas of the side panel. Every page is in exactly one of them. */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'home',
    label: 'Home',
    icon: House,
    about: 'Your day and your most used pages.',
    groups: [
      {
        label: 'My day',
        items: [
          { path: '/', label: 'Dashboard', icon: LayoutDashboard, keywords: ['home', 'cockpit'] },
          { path: '/work', label: 'My Work', icon: Inbox, keywords: ['inbox', 'tasks', 'requests'] },
          { path: '/calendar', label: 'Calendar', icon: CalendarIcon, keywords: ['events', 'schedule', 'holidays'] },
          { path: '/ask', label: 'Ask SURYA', icon: Sparkles, keywords: ['ai', 'rag', 'chat', 'copilot'] },
          { path: '/me', label: 'My Profile', icon: UserCog, keywords: ['account', 'researcher'] },
        ],
      },
    ],
  },
  {
    id: 'people',
    label: 'People',
    icon: Users,
    about: 'Everyone who works here, and the posts.',
    groups: [
      {
        label: 'Manpower',
        items: [
          { path: '/divisions', label: 'Divisions', icon: Network, keywords: ['departments', 'groups', 'hod'] },
          { path: '/staff', label: 'Human Capital', icon: Users, keywords: ['scientists', 'employees', 'directory'] },
          { path: '/staff/project', label: 'Project Staff', icon: UserCog, keywords: ['contract', 'jrf', 'srf', 'pa'] },
          { path: '/staff/contract', label: 'Contract Staff', icon: HardHat, keywords: ['outsourced', 'manpower', 'security', 'cleaning', 'horticulture', 'contractor'] },
          { path: '/phd', label: 'PhD Tracker', icon: BookOpen, keywords: ['scholars', 'students', 'thesis'] },
          { path: '/staff/outside', label: 'Outside Experts', icon: Briefcase, keywords: ['outsourced', 'retired expert', 'consultant'] },
        ],
      },
      {
        label: 'Posts and hiring',
        items: [
          { path: '/staff/posts', label: 'Sanctioned Posts', icon: ClipboardList, keywords: ['vacancies', 'cadre'] },
          { path: '/staff/planning', label: 'Workforce Planning', icon: TrendingUp, keywords: ['retirement', 'forecast'] },
          { path: '/recruitment', label: 'Recruitment', icon: FileText, keywords: ['hiring', 'advertisements'] },
          { path: '/admin/acting', label: 'Acting Charges', icon: UserCheck, keywords: ['orders', 'charge'] },
        ],
      },
      {
        label: 'Performance',
        items: [
          { path: '/pms', label: 'Performance Mgmt', icon: ClipboardCheck, keywords: ['appraisal', 'awp', 'evaluation'] },
          { path: '/apar', label: 'Staff APAR (Grp I–III)', icon: FileCheck2, keywords: ['apar', 'acr', 'technical', 'support', 'group 1', 'group 2', 'group 3', 'marking'] },
        ],
      },
    ],
  },
  {
    id: 'research',
    label: 'Research',
    icon: FlaskConical,
    about: 'Projects, from idea to result.',
    groups: [
      {
        label: 'Projects',
        items: [
          { path: '/proposals', label: 'Proposals', icon: FileText, keywords: ['draft', 'funding'] },
          { path: '/projects', label: 'Projects', icon: Briefcase, keywords: ['grants', 'gap', 'mlp', 'csp'] },
          { path: '/reports', label: 'Progress Reports', icon: ClipboardCheck, keywords: ['quarterly', 'annual'] },
        ],
      },
      {
        label: 'Follow progress',
        items: [
          { path: '/portfolio', label: 'Project Portfolio', icon: Gauge, keywords: ['director', 'funding', 'overview'] },
          { path: '/rnd-monitor', label: 'R&D Monitor', icon: Activity, keywords: ['tracking', 'metrics'] },
        ],
      },
      {
        label: 'Support',
        items: [
          { path: '/facilities', label: 'Instruments', icon: FlaskRound, keywords: ['equipment', 'labs', 'facilities'] },
          { path: '/bd', label: 'Business Development', icon: TrendingUp, keywords: ['bd', 'industry', 'licensing', 'commercialization', 'consultancy', 'revenue'] },
          { path: '/partnerships', label: 'Partnerships', icon: Handshake, keywords: ['mou', 'tech transfer', 'industry'] },
          { path: '/publication-files', label: 'Publication Files', icon: FileText, keywords: ['papers', 'clearance'] },
        ],
      },
    ],
  },
  {
    id: 'discover',
    label: 'Discover',
    icon: Compass,
    about: 'Find people, papers and links.',
    groups: [
      {
        label: 'Search the institute',
        items: [
          { path: '/expertise', label: 'Expertise Finder', icon: GraduationCap, keywords: ['skills', 'domain', 'experts'] },
          { path: '/intelligence', label: 'Intelligence', icon: Microscope, keywords: ['publications', 'patents', 'ip', 'outputs'] },
          { path: '/explore', label: 'Explore Graph', icon: Share2, keywords: ['network', 'relations', 'connections'] },
          { path: '/lessons', label: 'Lessons Learned', icon: Lightbulb, keywords: ['closure', 'memory'] },
        ],
      },
      {
        label: 'Help',
        items: [
          { path: '/features', label: 'Features', icon: LayoutGrid, keywords: ['help', 'guide', 'what can surya do'] },
        ],
      },
    ],
  },
  {
    id: 'office',
    label: 'Office',
    icon: Building2,
    about: 'Daily office work and meetings.',
    groups: [
      {
        label: 'Requests',
        items: [
          { path: '/desk', label: 'Operations Desk', icon: Stamp, keywords: ['forms', 'letters', 'dak', 'leave', 'safety', 'bookings'] },
          { path: '/helpdesk', label: 'Helpdesk', icon: TicketIcon, keywords: ['tickets', 'support', 'issues'] },
          { path: '/rooms', label: 'Rooms & Bookings', icon: DoorOpen, keywords: ['conference', 'hall', 'booking', 'hospitality'] },
        ],
      },
      {
        label: 'Meetings and records',
        items: [
          { path: '/meetings', label: 'Meetings', icon: CalendarDays, keywords: ['general meeting', 'town hall', 'rsvp', 'invite'] },
          { path: '/committees', label: 'Committees', icon: Building2, keywords: ['meetings', 'minutes', 'actions'] },
          { path: '/verify', label: 'Verify Signature', icon: FileCheck2, keywords: ['qr', 'letter', 'minutes', 'authenticity'] },
        ],
      },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: ShieldCheck,
    about: 'Access, data and system settings.',
    groups: [
      {
        label: 'Access',
        items: [
          { path: '/admin/access-requests', label: 'Access Requests', icon: UserCheck, keywords: ['users', 'approvals'] },
          { path: '/admin/features', label: 'Feature Controls', icon: SlidersHorizontal, keywords: ['flags', 'grants', 'permissions'] },
        ],
      },
      {
        label: 'Data',
        items: [
          { path: '/data', label: 'Data Management', icon: Database, keywords: ['import', 'csv', 'excel'] },
          { path: '/data/links', label: 'People Links', icon: Link2, keywords: ['identity', 'authors'] },
          { path: '/irins-sync', label: 'IRINS Sync', icon: Cloud, keywords: ['orcid', 'vidwan'] },
          { path: '/admin/rag', label: 'RAG Ingestion', icon: ScanText, keywords: ['embeddings', 'documents', 'ocr'] },
        ],
      },
      {
        label: 'System',
        items: [
          { path: '/admin/platform', label: 'Control Plane', icon: ServerCog, keywords: ['health', 'audit', 'settings'] },
          { path: '/admin/rules', label: 'CSIR Rules', icon: Scale, keywords: ['policy', 'guidelines'] },
          { path: '/admin/holidays', label: 'Holidays', icon: CalendarDays, keywords: ['gazetted', 'rh'] },
          { path: '/admin/setup', label: 'Desks & Setup', icon: Settings2, keywords: ['desk officer', 'rooms', 'labs', 'scheme leader', 'no-dues'] },
        ],
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap(section => section.groups.flatMap(g => g.items));
