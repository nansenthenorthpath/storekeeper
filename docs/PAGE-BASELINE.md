# Page baseline

Cross-cutting features every screen of STOREKEEPER should have, adapted from the checklist used on Lanefold. A page is not done until every row marked **have** or **now** holds for it, and every **step N** row is delivered with that step of the plan in `ARCHITECTURE.md` §17. Visual rules live in `STYLE.md`.

Status: **have** = already in the app, **now** = added with step 2, **step N** = scheduled with that delivery step, **skip** = deliberately not doing, with the reason.

## Provided by the app shell

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| 1 | Auth guard, return to the requested page after sign-in | now | path and query kept in router state |
| 2 | Session survives reload; a 401 signs out | have | token in `localStorage`. Lanefold used `sessionStorage`; not copied, because staff open documents in new tabs |
| 3 | Account name and sign out | have | sign out clears the query cache. E-mail and personal switches arrive with settings in step 8 |
| 4 | Skip link and main landmark | now | |
| 5 | Navigation from one definition | step 5 | needed once the phone counting screens add a second navigation |
| 6 | Remembered navigation state | skip | a three-item top bar has nothing to remember; revisit if a sidebar appears |
| 7 | Phone navigation | step 5 | with the storekeeper's phone screens |
| 8 | Language switch | step 8 | the brief asks for Ukrainian only; strings move to locale files with the style system, the switch comes last |
| 9 | Localised formats | have | dates and numbers through `uk-UA`; plurals move into the locale helper in step 4 |
| 10 | Theme and surface | step 4 | part of `STYLE.md` |
| 11 | Global keyboard shortcuts | step 8 | must not interfere with scanner input |
| 12 | Command palette | skip | product search and document filters cover the need; revisit on user demand |
| 13 | Shortcut sheet | step 8 | with 11 |
| 14 | Toasts | step 4 | part of `STYLE.md`; banners are used until then |
| 15 | Offline banner | now | |
| 16 | Notifications and unread badge | step 7 | brief rule 12 |
| 17 | Not found and forbidden inside the shell | have | wrong URL renders in the shell; a 403 renders as a translated error |
| 18 | Reduced motion and transparency | step 4 | nothing animates yet |
| 19 | Settings page | step 8 | |

## Every page

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| 20 | Document title per screen | now | `Документи · STOREKEEPER` |
| 21 | One `h1` per screen | have | visible; `STYLE.md` decides its size in step 4 |
| 22 | Loading state | have / step 4 | text state today, skeletons with the style system |
| 23 | Empty state with an action | have / step 4 | message today, action with the style system |
| 24 | Error state with retry, messages by error code | have | `QueryState`, `error-text.ts` |
| 25 | Filters and open record in the URL | have | |
| 26 | Works at 1440 px and 390 px | step 5 | with the phone screens |
| 27 | Accessibility: focus ring, labels, AA contrast | have / step 4 | inputs are labelled; axe checks come with the style system |
| 28 | Role-based controls | have | hidden in the UI and enforced by the API |
| 29 | Real copy | have | |

## Pages that change data

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| 30 | Optimistic updates with rollback | skip for stock | posting, approval and reversal wait for the server: showing stock as moved before the ledger agrees would be wrong. Allowed for notification read state in step 7 |
| 31 | Undo | skip for posted documents | the brief's only undo is a manager's reversal with a reason. Allowed for removing a draft line in step 4 |
| 32 | Conflict handling | have / step 4 | `version` and 409 today; choose-a-version dialog with draft autosave |
| 33 | Incoming changes never overwrite typing | step 4 | with autosave |
| 34 | Validation on client and server | have | Zod on the client, class-validator and database constraints on the server |
| 35 | Long lists stay fast | step 4 | TanStack Virtual for 500+ line documents |
| 36 | Background work with progress and a report | step 7 | invoice import |
| 37 | Typed API | have | generated from OpenAPI; CI fails on drift |

## Multi-user pages

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| 38 | Real-time updates | step 5 | inventory progress needs it |
| 39 | Presence | step 5 | "who is counting which cell" only |
| 40 | Reconnect and resync | step 5 | with 38 |
| 41 | Access changes apply live | step 5 | with 38 |

## Added for this app

| # | Feature | Status | Notes |
| --- | --- | --- | --- |
| 42 | Global error boundary | now | router error element with a reload button |
| 43 | Session expiry notice | now | the sign-in page says why, then returns to the same page |
| 44 | 429 and 5xx messages, retry for reads only | now | TanStack Query retries queries, never mutations |
| 45 | Leave-page guard for unsaved edits | now | document editor |
| 46 | Draft autosave | step 4 | server-side draft autosave from the brief replaces a `localStorage` copy |
| 47 | Version and support info | step 8 | |

## Definition of done for a new page

1. It renders inside `AppShell` and sets its title with `usePageTitle`.
2. It has loading, empty and error states, and keeps filters in the URL.
3. Errors are shown through `error-text.ts`; no raw server messages.
4. If it edits data: client and server validation, and a leave-page guard while dirty.
5. Controls a role cannot use are hidden, and the API refuses them.
6. It has unit tests for its rules and an e2e test for its API.
