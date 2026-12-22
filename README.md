# BU Dashboard

Private dashboard for one person wearing two hats at Boston University: PI of the Ling Lab, and director of the BBC PhD program (Dept. of Psychological & Brain Sciences).

It has two halves, switched at the top of the page: **Lab** and **Director**. They are deliberately kept separable — see "Separating the two halves" below.

## How it is put together

- `index.html` is the whole app and contains **no student data**. It unlocks with a director key (open it once as `.../#KEY`; the key is then remembered on that device and stripped from the URL).
- Data lives in a private Google Sheet, "BBC Director Dashboard (data)", written by a Google Apps Script web app (`ENDPOINT` in `index.html`). That script holds the key and the roster, so it is deliberately **not** in this repo.
- Live annual-report status and the submitted reviews are read from the BBC Progress Reports sheet by the same script.

## Menu

Two levels on each half: a section, then its pages. The model is `TABSETS` in `index.html`; a new page is one entry there plus one in `VIEWS`. Opening a section returns to the page last used in it, and sections can be dragged into another order.

### Director

| Section | Pages |
| --- | --- |
| **Today** | Today (open tasks from both halves, then the yearly rhythm), All tasks, Notes |
| **People** | Current students, Faculty, Committees, Committee load, Everyone, Dissertations |
| **Program** | At a glance, Annual report, APR survey, Learning outcomes, Offer authorization |
| **Funding** | One page per year, newest first, plus an all-years comparison |
| **Reference** | Student handbook, Program reference, Links, Sheets, Source data, Handoff, Settings |

- **Annual report.** One subtab per cycle. The current year has submission status and results; past years hold the program report and the student progress reports.
- **APR survey.** Read-only view of the Dec 2026 neuroscience program review survey (linglab.org/bbc_survey/apr.html): who has submitted, is drafting or hasn't started, with a copy-emails button for reminders, and the five response tables (lab members, undergrads, outcomes, awards, activities), filterable by faculty member. The survey keeps its own private Sheet; the backend's `apr` action reads it, and nothing is stored in this dashboard.

### Lab

| Section | Pages |
| --- | --- |
| **Today** | Today (task of the day, open tasks, yearly rhythm), All chores |
| **Research** | Studies, Analyses |
| **People** | Members and their roles, funding and projects |
| **Money** | Grants, Concur, Petty cash |
| **Admin** | Compliance (IRB protocols), Sheets, Shortcuts |

- **Studies.** Every folder on the lab's SCC project spaces: what it is, subjects, last activity, whether it has been published (matched by hand against the lab's publication list, with a link to the paper), and whether stimulus code and the rest of what a reanalysis needs are on file. Loaded into the store every Monday by a job on the lab's Mac mini (private LingLab repo, `scc-inventory/`), or by hand from `studies.json`, so no lab data lives in this page.
- **Analyses.** A menu of the lab's analysis pages, one icon tile each; a tile opens its page in a new tab. Only the menu (title, what the page is, its link) is kept in the store, written by the lab's Mac mini whenever an analysis is made or updated (private LingLab repo, `analyses/`). The pages themselves are private pages kept elsewhere and are shared, one at a time, from the page itself — never through this dashboard or its key.
- **Concur.** Open expense report as steps: questions to answer, charges with what is missing, a prompt for Claude, past reports. Details live only in the private Sheet.
- **Shortcuts.** Editable recipes for the recurring nonsense, each with steps, links and a prompt to hand to Claude.

## Nightly check and "Check my email now"

A Claude scheduled task reads email every night, updates the tasks, and saves one row of kind `desk` in the `history` collection: `{id:"desk-check", kind:"desk", checked, pick, why, since}`. The Today page shows `pick` as the task of the day and `checked` as the last check time; with no pick it shows the next task due. The button opens Claude with the request already typed (`claude.ai/new?q=`), so nothing secret sits in this page.

## Alerts on the Mac, iPhone and iPad

The **Alerts** card on Today turns on Web Push for the device you're on: Safari on the Mac, or on iPhone and iPad the Home Screen app (Share > Add to Home Screen, open it, enter the key once, then Turn on alerts). The hourly inbox task and the nightly desk check post short alerts through the Cloudflare Worker in `push/`; tapping one opens the dashboard or the Outlook drafts. The card also lists recent alerts and which devices get them. Details in `push/README.md`. `sw.js` only shows alerts and caches nothing.

## Hiding rows and columns

Every table carries a **Hide rows or columns** control above it. In hiding mode each row
gets a checkbox and each column header gets one; unticking either takes it out of view.
Clicking anywhere on a row toggles it, so you don't have to aim at the box.

A hide is a **view preference, never a delete**. Nothing leaves the store, and the bar above
the table always says how many rows or columns are hidden with a one-click "show them".
Hides are saved to the backend as a single `prefs` row per branch (`prefs-dir`, `prefs-lab`)
in the `history` collection, keyed by table and tagged with `branch`, so they follow you
across devices and split with the two halves like everything else.

Rows are keyed by the text of their first column, so a hide survives sorting and filtering
but not a rename of that first field — rename a student and their row reappears.

## Separating the two halves

The point is that the director half can be handed to the next program director without dragging the lab half along, and vice versa.

- **Every stored row carries a `branch` tag** — `"dir"` or `"lab"`. Nothing is shared between them; a check of the two exports finds zero overlapping ids.
- **Reference → Handoff** exports either half as a single JSON file, with per-collection counts shown before you download.
- **The lab code is one block** in `index.html`, between the banners `LAB BRANCH — SELF-CONTAINED` and `END LAB BRANCH`. Delete that block, drop the `lab` entry from `TABSETS` and the lab keys from `VIEWS`, and the director half runs untouched.
- **Each half keeps its own section order** under its own localStorage key, so neither inherits the other's layout.

To hand the director side over: download the director half, fork the repo, have the new director stand up their own Apps Script with their own key and sheet, import the JSON collection by collection, and delete the lab block. Your copy keeps working and they never see your lab data.

## Storage

The Apps Script keeps one "Store" sheet with the columns Collection, Id, Updated, JSON.

- Live collections, loaded on every visit: `students`, `tasks`, `notes`, `config`
- Archive collections, loaded only when an archive view is opened: `history`, `records`, `alumni`, `funding`
- Lab rows live in `history` under `kind` of `lab`, `recipe` or `cash`, all tagged `branch: "lab"`; the Studies catalogue is `kind: "lab"`, `type: "study"`, replaced wholesale at each refresh, with your notes kept apart as `type: "studynote"`; the Analyses menu is `kind: "lab"`, `type: "analysis"`

Backend actions: `load`, `put`, `del`, `bulk`, `report`, `reviews`, `archive`, `apr` (read-only, the APR survey's Sheet).

## Accessibility

Tabs and subtabs are real tablists with arrow/Home/End keys and roving tabindex. Every table sorts by clicking **or** keyboard-activating a column header. There is a skip link, a `<main>` landmark, a polite live region for save status, and dialogs are labelled and manage focus.

## Archive provenance

The archive was built from the director's own files, with university IDs, emails, addresses and phone numbers stripped:

- Program annual reports, cycles 2023 and 2025
- Student progress reports: 2011-12, 2022-23, 2023-24, 2024-25
- Milestones reports: June 2017 and April 2018
- Funding: PBS AY 24-25, Summer 2026 projections, FY 26-27 obligations, and a Jan 2013 BBC/GPN support snapshot
- Program documents: 2014 strategic plan, April 2014 meeting agenda

Alumni career outcomes gathered by web search carry a confidence flag; anything marked *unconfirmed* or *unverified* should be checked before it is used in a report.

## Today

Both halves open on Today: open tasks from Lab and Director together, each with a prompt to give to Claude, and the yearly rhythm (rows of kind `rhythm` in the private Sheet).

## On the horizon

The Today page lists open tasks and dated events together, by importance or by date. The nightly check
reads email and calendars and saves one history row, `kind: "horizon"`, `id: "horizon"`:
`items` are events (`title, date, end, time, imp, why, link`) and `rank` is importance per task id.
`imp` is 1 (matters most), 2 (should get done) or 3 (good to know). The arrows on a row change it by hand;
that is saved in `id: "horizon-mine"`, always wins, and the nightly check never writes to it.
