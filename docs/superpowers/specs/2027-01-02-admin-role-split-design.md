# Split the MasterAdmin work: HR Admin, IT Admin, MasterAdmin

Date: 2027-01-02. Approved by the owner in chat on 2027-01-02.

## Why

MasterAdmin is one person. They see all 47 menu pages, and every open task of Finance, PME, BD, HR and the Director reaches them. The owner wants HR and IT people to do the daily work. MasterAdmin keeps every feature and every role, and steps in only when nobody else can.

## What the owner decided

- Three roles: HR Admin, IT Admin, and MasterAdmin with every feature and role.
- A task reaches MasterAdmin **only if nobody else has the role** for it.

## Goals

1. **IT Admin** is the present `SystemAdmin` with a new label. The code name stays.
2. **HR Admin** keeps its pages and also gets the holiday list.
3. **Role guard.** Only a MasterAdmin gives or removes `Director`, `HRAdmin`, `FinanceAdmin`, `SystemAdmin` and `MasterAdmin`. Today a SystemAdmin can make themselves MasterAdmin. The last MasterAdmin cannot be removed.
4. **MasterAdmin holds `HRAdmin` and `SystemAdmin`** as well, given automatically. They use the role switch that exists, with the HR or IT menu and home page.
5. **Tasks and reminders** go to the holders of the role, and to MasterAdmin only when the role is not covered.
6. **Short MasterAdmin home**: "My Actions", "Roles not given", and "Work as HR Admin / IT Admin / Everything". The number cards, charts, division table and health card leave the page.
7. `BD` can be given on the role screens. Today the database function refuses it.

## The "covered" rule

A role is covered when at least one person holds it who:
- has signed in at least once (`user_profiles.last_seen_at`), and
- is not a leaver (`staff.archived_on` is empty), and
- does not hold `HRAdmin` or `SystemAdmin` only because they are MasterAdmin.

Real holders always get their tasks, covered or not. MasterAdmin gets them too while the role is not covered. An acting Director counts for the time of the charge.

My call: the sign-in condition. All 103 staff have new logins that many have not used. Without it, tasks would go only to people who never open SURYA.

## Non-goals

- No change to what MasterAdmin may open or do. Only what is *sent* to them changes.
- No new role, and no rename of `SystemAdmin` in code or database.
- IT Admin keeps its present data rights, such as staff import. Narrowing them is a different task.
- The entry pay level stays MasterAdmin only.
- CSIR rules, Feature Controls, secret keys and scheme leaders stay MasterAdmin work.
- The metric digest stays as it is. It is a summary, not a task.

## Would be a failure

- A task that reaches nobody.
- A locked system: no MasterAdmin left.
- MasterAdmin loses a function. Password reset is only on the page that gets shorter, so it moves to Access & Roles.

## Approaches

1. **Use the role switch that exists (chosen).** MasterAdmin gets the two extra roles. The menu, the home page and the page guards work already. Cost: code that looks for HR or IT people must not count MasterAdmin.
2. **A "view as" menu filter in the browser.** No database rows, but a second kind of role switch next to the first one.
3. **A new `ITAdmin` role beside `SystemAdmin`.** It would touch about 100 database rules and give the same result as a new label.

## Known limits

- If the HR Admin is away but has signed in before, HR tasks do not reach MasterAdmin. They switch to HR Admin to look.
- Removing the MasterAdmin role from a person does not by itself say if they stay HR or IT Admin. The screen takes off all three together, and the two can be ticked again.
- An access request for a guarded role stays open until a MasterAdmin approves it.
