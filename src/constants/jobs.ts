import type { Role } from '../types';
import { VERIFIED } from './access';

// The jobs of the job guide (SURYA symbol in the top bar) and of the search box.
// Jobs show in this order. A step never gives access: the guide checks canAccess.

export interface JobStep {
  title: string;
  help?: string;
  /** Who acts. Left out when it is the reader. */
  who?: string;
  /** Page of the reader's own step; may hold ?tab=. Never set together with `who`. */
  to?: string;
}

export interface Job {
  id: string;
  title: string;
  about: string;
  /** Everyday words for search. */
  words: string;
  roles: Role[];
  /** The steps have no order: dots, and no step number. */
  pickAny?: boolean;
  steps: JobStep[];
}

const HEADS: Role[] = ['HOD', 'DivisionHead'];
const LEADS: Role[] = ['Scientist', ...HEADS];

export const JOBS: Job[] = [
  {
    id: 'clear-work', title: 'Clear the work of my division', about: 'The main things that need your yes.',
    words: 'approve decision review inbox', roles: HEADS, pickAny: true,
    steps: [
      { title: 'See everything that waits', to: '/work' },
      { title: 'Work plans', to: '/pms/awp/inbox' },
      { title: 'Progress reports', to: '/reports' },
      { title: 'Papers', to: '/publication-files' },
      { title: 'Staff APAR', to: '/apar' },
      { title: 'Leave and letters of project staff', to: '/desk?tab=leave' },
    ],
  },
  {
    id: 'leavers', title: 'Plan for people who leave', about: 'See retirements early and fill the posts.',
    words: 'retirement vacancy', roles: HEADS,
    steps: [
      { title: 'See who leaves', to: '/staff/planning' },
      { title: 'Check the posts', to: '/staff/posts' },
      { title: 'Start recruitment', who: 'HR Admin' },
    ],
  },
  {
    id: 'run-project', title: 'Run a research project', about: 'From the first idea to a closed project.',
    words: 'proposal start new report closure funding', roles: LEADS,
    steps: [
      { title: 'Write the proposal', help: 'Fill the five parts. Upload the signed copy. Send it.', to: '/proposals/new' },
      { title: 'Wait for the review', help: 'If it comes back, correct it and send it again.', who: 'PME or BD, Finance, committee, Director' },
      { title: 'Keep the project file', help: 'Open your project. Use the Plan & Tasks tab for milestones.', to: '/projects' },
      { title: 'Send progress reports', help: 'Write one for each due date.', to: '/reports' },
      { title: 'Close the project', help: 'Open your project. Use the Closure tab.', to: '/projects' },
    ],
  },
  {
    id: 'change-project', title: 'Ask for more time or money', about: 'Change the dates or the budget of a project.',
    words: 'extension budget overrun change', roles: LEADS,
    steps: [
      { title: 'Ask for the change', help: 'Open your project. Use the Changes tab.', to: '/projects' },
      { title: 'Wait for the decision', who: 'PME and the approvers' },
      { title: 'See the new dates or budget', to: '/projects' },
    ],
  },
  {
    id: 'appraisal', title: 'Do my yearly appraisal', about: 'From the work plan to the final result.',
    words: 'pms awp work plan report score', roles: LEADS,
    steps: [
      { title: 'Write the work plan', help: 'This is the plan for the new year. Send it by 15 May.', to: '/pms/awp' },
      { title: 'Wait for approval', who: 'Your officers' },
      { title: 'Write the report', help: 'This is about the last year. Send it by 15 May too. Do not wait for the plan. SURYA can fill it from your records.', to: '/pms/reports/new' },
      { title: 'Wait for the score', who: 'The committees' },
      { title: 'Read the result', help: 'You can answer within 15 days.', to: '/pms/reports' },
    ],
  },
  {
    id: 'paper', title: 'Send a paper to a journal', about: 'Get the paper cleared before you send it.',
    words: 'publication manuscript journal', roles: [...LEADS, 'Technician'],
    steps: [
      { title: 'Open a file for the paper', help: 'Add all the authors. Send it for the ethics check.', to: '/publication-files' },
      { title: 'Wait for clearance', help: 'The paper gets a number.', who: 'HOD or Director' },
      { title: 'Get consent', help: 'Each author of the institute must agree.', who: 'Your co-authors' },
      { title: 'Record that you sent it', help: 'Later, record acceptance and publication.', to: '/publication-files' },
    ],
  },
  {
    id: 'my-apar', title: 'Do my yearly APAR', about: 'From your form to the final result.',
    words: 'apar appraisal marks', roles: ['Technician'],
    steps: [
      { title: 'Fill the form', to: '/apar' },
      { title: 'Wait for the first marks', who: 'Your Reporting Officer' },
      { title: 'Wait for the second marks', who: 'Your Reviewing Officer' },
      { title: 'Read the result', help: 'You can object within 4 weeks.', to: '/apar' },
    ],
  },
  {
    id: 'instrument', title: 'Look after an instrument', about: 'Logbook, faults and bookings.',
    words: 'equipment logbook fault calibration', roles: ['Technician'], pickAny: true,
    steps: [
      { title: 'Fill the logbook', help: 'Open the instrument.', to: '/facilities' },
      { title: 'Report a fault', help: 'Use the button on your home page.', to: '/' },
      { title: 'See the bookings', to: '/desk?tab=instruments' },
    ],
  },
  {
    id: 'decide', title: 'Take the decisions that wait for me', about: 'The main things that need your yes.',
    words: 'approve sign', roles: ['Director'], pickAny: true,
    steps: [
      { title: 'Proposals', to: '/proposals' },
      { title: 'Work plans', to: '/pms/awp/inbox' },
      { title: 'Papers', to: '/publication-files' },
      { title: 'Project changes and closures', help: 'Open the project. Use the Changes and Closure tabs.', to: '/projects' },
      { title: 'Staff APAR', to: '/apar' },
    ],
  },
  {
    id: 'institute', title: 'See how the institute is doing', about: 'Find what is late or weak.',
    words: 'overview late monitor', roles: ['Director'], pickAny: true,
    steps: [
      { title: 'Projects that are behind', to: '/portfolio' },
      { title: 'Divisions', to: '/divisions' },
      { title: 'Late committees', to: '/committees/monitor' },
    ],
  },
  {
    id: 'thesis', title: 'Get ready for the thesis', about: 'Your steps, and the help you can ask for.',
    words: 'phd milestone', roles: ['Student'], pickAny: true,
    steps: [
      { title: 'See your steps', help: 'They are on your home page.', to: '/' },
      { title: 'Book an instrument', to: '/desk?tab=instruments' },
      { title: 'Ask for a letter', to: '/desk?tab=leave' },
    ],
  },
  {
    id: 'my-contract', title: 'Report my work', about: 'Your dates, your work reports and their review.',
    words: 'contract work report tenure', roles: ['ProjectStaff'],
    steps: [
      { title: 'See your contract dates', help: 'They are on your home page.', to: '/' },
      { title: 'Send a work report', help: 'Use the form on your home page.', to: '/' },
      { title: 'Wait for the review', help: 'If it comes back, correct it and send it again.', who: 'Your project leader' },
    ],
  },
  {
    id: 'sanction', title: 'Take a proposal to a running project', about: 'From the first check to the first money.',
    words: 'sanction vetting funds receipt', roles: ['PME'],
    steps: [
      { title: 'Check the proposal', help: 'Open it. Approve it or send it back.', to: '/proposals' },
      { title: 'Wait for the other reviewers', who: 'Finance, committee, Director' },
      { title: 'Record the sanction order', help: 'This makes the project file.', to: '/proposals' },
      { title: 'Record the first money', help: 'Open the project. Use the Funds tab.', to: '/projects' },
    ],
  },
  {
    id: 'follow', title: 'Follow running projects', about: 'Find what is late, and act on it.',
    words: 'late overdue monitor', roles: ['PME'],
    steps: [
      { title: 'Find what is late', to: '/portfolio' },
      { title: 'Record reviews and money', help: 'Use the Monitoring and Funds tabs.', to: '/projects' },
      { title: 'Decide changes and closures', help: 'Use the Changes and Closure tabs.', to: '/projects' },
    ],
  },
  {
    id: 'hire', title: 'Hire a person on a project', about: 'Check the CSIR rules, then record it.',
    words: 'jrf srf staff engagement', roles: ['PME', 'HRAdmin'],
    steps: [{ title: 'Check the rules and record it', to: '/staff/project?tab=engagements' }],
  },
  {
    id: 'industry', title: 'Bring in an industry project', about: 'From the first contact to the proposal.',
    words: 'client sponsor mou deal consultancy', roles: ['BD'],
    steps: [
      { title: 'Add the client', to: '/bd?tab=clients' },
      { title: 'Follow the deal', to: '/bd?tab=pipeline' },
      { title: 'Make the MoU', to: '/bd?tab=mous' },
      { title: 'Write the proposal', who: 'The scientist' },
      { title: 'Check the proposal', to: '/proposals' },
    ],
  },
  {
    id: 'licence', title: 'License a technology', about: 'From the technology list to the income.',
    words: 'patent transfer revenue ip', roles: ['BD'],
    steps: [
      { title: 'List the technology', to: '/bd?tab=technologies' },
      { title: 'Check the patent', to: '/bd?tab=ip' },
      { title: 'Record the licence and the money', to: '/bd?tab=revenue' },
    ],
  },
  {
    id: 'appraisal-year', title: 'Run the appraisal year', about: 'Open the year and move the reports on.',
    words: 'pms cycle committee', roles: ['HRAdmin'],
    steps: [
      { title: 'Open the year', to: '/pms/cycles' },
      { title: 'Set up the committees', to: '/pms/evaluation-committees' },
      { title: 'Write the reports', who: 'The scientists' },
      { title: 'Send each report to a committee', to: '/pms/assign' },
      { title: 'Give the scores', who: 'The committees' },
      { title: 'Check the log', to: '/pms/audit' },
    ],
  },
  {
    id: 'apar-year', title: 'Run the staff APAR', about: 'Officers, dates and late forms.',
    words: 'apar reporting reviewing', roles: ['HRAdmin'],
    steps: [{ title: 'Set the officers and follow the dates', to: '/apar/admin' }],
  },
  {
    id: 'fill-post', title: 'Fill a vacant post', about: 'From the vacant post to the offer.',
    words: 'recruitment advert vacancy', roles: ['HRAdmin'],
    steps: [
      { title: 'Check the post', to: '/staff/posts' },
      { title: 'Make the advert and move it on', to: '/recruitment' },
    ],
  },
  {
    id: 'excel', title: 'Update records from Excel', about: 'Upload, clean and link.',
    words: 'import csv data', roles: ['HRAdmin', 'SystemAdmin'],
    steps: [
      { title: 'Upload and clean the file', to: '/data' },
      { title: 'Match the names', to: '/data/links' },
    ],
  },
  {
    id: 'proposal-money', title: 'Check proposal and project money', about: 'Budgets, and what is spent.',
    words: 'finance vetting budget', roles: ['FinanceAdmin'],
    steps: [
      { title: 'Check the budget of a proposal', to: '/proposals' },
      { title: 'Follow the spending', to: '/portfolio' },
    ],
  },
  {
    id: 'let-in', title: 'Let a new person in', about: 'Give a role and link the person.',
    words: 'user login access role', roles: ['SystemAdmin'],
    steps: [
      { title: 'Approve the request', to: '/admin/access-requests' },
      { title: 'Match the login to the person', help: 'Press "Link unambiguous names". The login must use the same email as the staff record.', to: '/data/links' },
    ],
  },
  {
    id: 'final-score', title: 'Give the final appraisal score', about: 'Read each report and record the score.',
    words: 'empowered committee pms', roles: ['EmpoweredCommittee'],
    steps: [{ title: 'Read the report and give the score', to: '/pms/committee' }],
  },
  {
    id: 'ask', title: 'Book or ask for something', about: 'Leave, letters, instruments and forms.',
    words: 'leave letter instrument booking form certificate help', roles: VERIFIED, pickAny: true,
    steps: [
      { title: 'Ask for leave', help: 'Your request goes to HR.', to: '/helpdesk/new?key=leave' },
      { title: 'Ask for a letter', to: '/desk?tab=leave' },
      { title: 'Book an instrument', to: '/desk?tab=instruments' },
      { title: 'Find a form', to: '/desk' },
      { title: 'Ask for anything else', help: 'It goes to the right office.', to: '/helpdesk/new' },
    ],
  },
];
