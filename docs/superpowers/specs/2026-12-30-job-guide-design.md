# Job guide: design

Date: 2026-12-30 · Status: approved by the owner, with the mock `docs/superpowers/mockups/job-guide-mock.html`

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

1. A new user finds the right page for a common job from any page, without knowing its name.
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

The owner picked A on 2026-12-30. The first mock put a card on the home page and a line on
each page. The owner refused both, because they take space from the home page. The guide
now opens from a SURYA symbol next to the bell, in a floating panel.

## What the user sees

### 1. The symbol

The SURYA symbol sits in the top bar, just left of the notification bell. On a
wide screen it also has the words "How do I…?". On a narrow screen it is the symbol only.

Nothing is added to the home page or to any other page.

On a phone, the top left button that opens the menu is a SURYA symbol today. It
becomes the normal menu sign (three lines), so that there are not two equal symbols.

### 2. The floating panel

A click opens a panel over the page. It shows a search box ("What do you want
to do?"), the jobs of the active role, and a link at the bottom: "See every page
of SURYA" (the present Features page, not changed).

A click on a job shows its steps in the same panel:

```
‹ All jobs
Run a research project
From the first idea to a closed project.

 1  Write the proposal                        You are here
    Fill the five parts. Upload the signed copy. Send it.
    You
 2  Wait for the review
    If it comes back, correct it and send it again.
    PME, Finance, Director
 3  Keep the project file                          [Open]
    Open your project. Use the Plan & Tasks tab for milestones.
    You
```

- "Open" goes to the page and closes the panel, so it does not cover the work.
- A click outside, the x and the Escape key also close it.

### 3. The step number

After the user opens a step, the symbol shows a small "1/5". A click opens the
panel again at the same job.

- A daily user who never opens a step never sees the number.
- The number shows on the pages of that job and changes with the page. On other
  pages it is hidden. It comes back when the user returns.
- A page belongs to a step when its address starts with the address of the step
  (without `/new`). So `/proposals/123/edit` belongs to "Write the proposal" (`/proposals/new`).
- The step with the longest matching address counts. If two steps match equally,
  the step that the user opened counts, and then the first one.
- It ends when the user goes back to "All jobs", changes role or closes the tab. Another person who signs in on the same tab never sees it.
- A page reload keeps it.
- Jobs whose steps have no order show no number.

### 4. Search

The search box in the top bar (Ctrl+K) also finds jobs, by title and by everyday
words. "money" finds "Ask for more time or money". A click opens the panel at that job.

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
- Guest and people who wait for a role get no jobs and no symbol. Their home page
  already shows how to ask for access.
- In Focus Mode the top bar is hidden, so the symbol is hidden too.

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

`→` means the steps are in order (numbers). `·` means pick any (dots, and no step number).
"Get ready for the thesis" and "Book or ask for something" are also pick-any jobs.

Master Admin sees the jobs of HR Admin, System Admin, Finance Admin and PME.

`src/constants/jobs.ts` holds the exact texts and the order. The code review corrected some steps after this table was written. "Book or ask for something" is last.

## A mistake found on the way

The role guide on the sign-in page says that an HOD and a Division Head approve
proposals. The app does not do this: the review goes to PME, BD, Finance, the
committee and the Director. This work corrects that text.

## For the builder

- One list of jobs, `src/constants/jobs.ts`. The panel and search read it. No text about a job lives anywhere else.
- The access path of a step comes from its address (longest match in `ACCESS_MAP`), not from a second field.
- Use the present parts and DESIGN.md tokens.
- The home pages, the Features page and the menu list do not change.
- The build plan is `docs/superpowers/plans/2026-12-30-job-guide.md`.

## Checks

- Each own step of each job can be opened by each role of the job. A later access change that breaks a step fails the test.
- Each address is a real route, and each `?tab=` is a real tab.
- Each role except Guest and Pending has at least one job.
- By hand: walk each job on the practice site, on a computer and a phone width. Correct any step text that does not match the screen.
