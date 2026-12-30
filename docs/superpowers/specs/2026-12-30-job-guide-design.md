# Job guide: design

Date: 2026-12-30 · Status: waits for the owner's approval

## Why

SURYA has 61 controlled pages. The menu shows 20 to a Scientist and 38 to the
Director. More tools sit inside page tabs (Business Development has 9 tabs,
Operations Desk has 6). Help today explains one page at a time. Nothing tells a
user which pages make up one job, in which order, and who acts next.

The owner wants the app itself to show the way, so that a user knows which
feature to use and where. No real user has tried the app yet, so the first jobs
are our choice, starting with the Scientist path from proposal to closed project.
We read the audience as staff who get no training (our reading, not yet confirmed).

## Goals

1. A new user finds the right page for a common job from the home page, without knowing its name.
2. Each job shows its steps in order, who does each step, and a button that opens the page or tab.
3. On a page, the user can see which step it is and what comes next.
4. It works on day one with no records, and on a phone.

## Non-goals

- No live status ("your proposal waits for Finance"). This is option B, a possible later layer.
- No pop-up tours, videos or progress ticks.
- No screen for admins to edit the texts. They live in code, like the page texts.
- No Hindi version now.
- No database change.

## What would make it a failure

- A button that leads to a refused page.
- A step that does not match how the app works.
- A guide that gets in the way of a daily user.

## Approaches

| Way | Good | Bad |
|---|---|---|
| **A. Job guide (picked)** | Works with no records. One list feeds every place. | Shows the usual path, not where your own record is. |
| B. Live tracker | Shows exactly where you are. | Own rules for each job. Empty for a new user. Repeats waiting work on the home page. |
| Pop-up tour | Quick to add. | People close it, and then the help is gone. Dropped. |

The owner picked A on 2026-12-30.

## What the user sees

### 1. Home card: "What do you want to do?"

At the top of the home page. It shows up to four jobs of the active role, then "See all".

```
What do you want to do?                                   [Hide]
[Run a research project] [Do my yearly appraisal]
[Send a paper to a journal] [Book or ask for something]   See all
```

"Hide" folds it to one line ("What do you want to do? Show"). The browser
remembers this for that user.

### 2. The page "How do I…?"

The present Features page gets this new name and two tabs: **Jobs** (opens
first) and **All pages** (what it shows today). The address stays `/features`.
In the menu it moves from Discover to Home, under "My day". So it is on the
first list that each user sees, also in the phone menu.

One job looks like this:

```
Run a research project
From the first idea to a closed project.

 1  Write the proposal              You                        [Open]
    Fill the five parts. Upload the signed copy. Send it.
 2  Wait for the review             PME, Finance, Director
    If it comes back, correct it and send it again.
 3  Keep the project file           You                        [Open]
    Open your project. Use Plan & Tasks for milestones.
 4  Send progress reports           You                        [Open]
 5  Close the project               You                        [Open]
    Open your project. Use the Closure tab.
```

Each job has its own address (`/features?job=run-project`), so it can be sent in a message.

### 3. The line at the top of a page

```
Run a research project · Step 1 of 5 · Next: Wait for the review (PME, Finance, Director)   [All steps] [x]
```

- It shows only after the user opens a step from a job. A daily user who goes
  through the menu never sees it.
- It stays while the user is on a page of that job, and changes step with the page.
- It ends when the user presses x, picks another job, changes role, signs out or closes the tab.
- On a page that is not in the job, it is not shown. It comes back when the user returns.
- A page belongs to a step when both have the same access path. So `/proposals/123/edit` belongs to the step "Write the proposal" (`/proposals/new`).
- When two steps share one page, it shows the step that the user opened. If the user opened neither, it shows the first.
- A page reload keeps it.

### 4. Search

The search box (Ctrl+K) also finds jobs, by title and by everyday words. "leave"
finds "Ask for leave"; "money" finds "Ask for more time or money".

## Rules

- The active role decides the jobs. A second role shows its jobs after a role change.
- A step has an Open button only if it is the user's own step and the user may
  open the page. The check is the present one (`canAccess`), so Feature Controls apply.
- A step of another person shows who acts, with no button.
- If a page of the user's own step is switched off, the step says "Switched off by the administrator."
- If the user can open none of the own steps of a job, the job is not listed.
- The guide only shows links. It gives no access. The database rules stay the real gate.
- A step cannot open "your" project, because the guide does not read records.
  It opens the project list, and the text names the tab to use.
- Pages that need a computer keep their present message on a phone.
- Guest and people who wait for a role get no jobs. Their home page already
  shows how to ask for access. They see "All pages" only.
- The Empowered Committee has no home page of its own (it starts at `/pms`), so
  it gets the page, the line and search, but not the home card.

## The jobs

First version. "You" is the reader. Other names show who acts.

| Job | Roles | Steps |
|---|---|---|
| **Run a research project** | Scientist, HOD, Division Head | Write the proposal `/proposals/new` → review (PME, Finance, committee, Director; the track decides) → keep the project file `/projects` → send progress reports `/reports` → close the project `/projects` |
| Ask for more time or money | Scientist, HOD, Division Head | Open your project, Changes tab `/projects` → PME and approvers decide → see the new dates or budget `/projects` |
| Do my yearly appraisal | Scientist, HOD, Division Head | Write the work plan `/pms/awp` → officers approve → write the report `/pms/reports/new` → committees score → read the result, answer within 15 days `/pms` |
| Send a paper to a journal | Scientist, Technician, HOD, Division Head | Open a file and record the checks `/publication-files` → HoD or Director clears → co-authors consent → mark it sent, then published `/publication-files` |
| Clear the work of my division | HOD, Division Head | Work plans `/pms/awp/inbox` · progress reports `/reports` · papers `/publication-files` · staff APAR `/apar` |
| Plan for people who leave | HOD, Division Head | See who leaves `/staff/planning` → check the posts `/staff/posts` → HR Admin starts recruitment |
| See how the institute is doing | Director | Projects that are behind `/portfolio` · divisions `/divisions` · late committees `/committees/monitor` |
| Take the decisions that wait for me | Director | Proposals `/proposals` · work plans `/pms/awp/inbox` · papers `/publication-files` |
| Do my yearly APAR | Technician | Fill the form `/apar` → reporting officer marks → reviewing officer marks → read the result `/apar` |
| Look after an instrument | Technician | Open the instrument, fill the logbook `/facilities` · see the slots `/desk?tab=instruments` |
| Get ready for the thesis | Student | See your steps on the home page `/` → book an instrument `/desk?tab=instruments` → ask for a letter `/desk?tab=leave` |
| Report my work and keep my contract | Project Staff | See your dates on the home page `/` → send a work report `/` → project leader reviews |
| Take a proposal to a running project | PME | Check it `/proposals` → other reviewers act → record the sanction `/proposals` → record the first money `/projects` |
| Follow running projects | PME | Find what is late `/portfolio` → record reviews and money `/projects` → decide changes and closures `/projects` |
| Hire a person on a project | PME, HR Admin | Check the rules and record it, `/staff/project?tab=engagements` |
| Bring in an industry project | BD | Add the client `/bd?tab=clients` → follow the deal `/bd?tab=pipeline` → make the MoU `/bd?tab=mous` → scientist writes the proposal → check it `/proposals` |
| License a technology | BD | List it `/bd?tab=technologies` → check the patent `/bd?tab=ip` → record the licence and money `/bd?tab=revenue` |
| Run the appraisal year | HR Admin | Open the year `/pms/cycles` → set up committees `/pms/evaluation-committees` → staff write reports → assign them `/pms/assign` → committees score → check the log `/pms/audit` |
| Run the staff APAR | HR Admin | Set the officers and follow the dates `/apar/admin` |
| Fill a vacant post | HR Admin | Check the post `/staff/posts` → make the advert and move it step by step `/recruitment` |
| Update records from Excel | HR Admin, System Admin | Upload and clean the file `/data` → match the names `/data/links` |
| Check proposal money | Finance Admin | Check the budget `/proposals` → follow spending `/projects` · `/portfolio` |
| Let a new person in | System Admin | Approve the request `/admin/access-requests` → match the login to the person `/data/links` |
| Give the final appraisal score | Empowered Committee | Read and score `/pms/committee` → the scientist may object |
| Book or ask for something | all approved roles | Leave or a letter `/desk?tab=leave` · instrument `/desk?tab=instruments` · forms `/desk` · anything else `/helpdesk/new` |

`→` means the steps are in order (numbers). `·` means pick any (dots, and the
line says the job name only, with no step number).

Master Admin sees the jobs of HR Admin, System Admin, Finance Admin and PME, in groups. The home card shows the first job of the first three groups.

The home card shows the first four jobs in the order of the table for that role.
"Book or ask for something" always takes the fourth place.

## A mistake found on the way

The role guide on the sign-in page says that an HOD and a Division Head approve
proposals. The app does not do this: the review goes to PME, BD, Finance, the
committee and the Director. This work corrects that text.

## For the builder

- One new list, `src/constants/jobs.ts`, next to `guide.ts`. The home card, the
  page, the line and search all read it. No text about a job lives anywhere else.
- A step holds its text, who acts (empty means the reader) and an optional address.
  The access path comes from the address (longest match in `ACCESS_MAP`), not from a second field.
- Home card: in `src/pages/Dashboard.tsx`, inside `withActions`, so all home pages get it once.
- Line: in `src/components/layout/Layout.tsx`, above the page. Not in Focus Mode.
- Use the present parts (`Card`, `Tabs`, `Button`) and DESIGN.md tokens. Terracotta only for the active step.
- `StageStepper` stays for live progress in forms. The guide does not use its tick marks, because it does not know what is done.
- Menu name changes in `navigation.ts` and `FEATURE_LABELS`. Regenerate `role_features.md` if its test asks for it. Update `FEATURES.md`.
- The public role guide (`/guide`) keeps its short texts.

## Checks

- Test: each own step of each job can be opened by each role of the job. A future access change that breaks a step fails the build.
- Test: each address in the list matches a real route, and each `?tab=` is a real tab.
- Test: each role except Guest and Pending has at least one job.
- Test: the line shows after a step is opened, not from the menu, and x ends it.
- By hand: walk each job on the practice site, on a computer and a phone width, and correct any step text that does not match the screen.

## Order of work

1. The list, the page and search, with the Scientist jobs.
2. The home card and the line.
3. The jobs of the other roles.

## Calls made without asking

- The Features page is renamed, not joined by a second help page.
- The line shows only after the user starts a job.
- "Hide" is kept in the browser, not in the database.
