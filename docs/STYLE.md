# STOREKEEPER visual style system

How STOREKEEPER looks: colour, type, spacing, shape, depth, material, motion, component styling and states. Styles only; screen layout and navigation are decided per screen. Read with `ARCHITECTURE.md` §18 (frontend behaviour) — this file never overrides a behaviour rule there.

The method comes from task2 (one token file, one material primitive, one motion file, real states, strict contrast). The look is STOREKEEPER's own: an ink-blue ledger tool for warehouse staff, built for long shifts, scanners and dense tables.

## 0. Using this document when building UI

Before writing or changing any screen:

1. Read §1 (principles), §3 (roles), §8 (the component you are building) and §9 (states).
2. Use only primitives from `apps/web/src/shared/ui/` and tokens from `shared/styles/tokens.css`. If a primitive is missing, add it there first; a feature never defines a colour, radius, shadow or animation.
3. Decide every status colour through `shared/lib/status.ts` (§3.2). Never compare quantities to pick a colour inside a component.
4. Ship all four states (§9) and the accessibility rules (§10) in the same change.
5. Run the guards and checks in §13–14 before asking for review.

Interface text is English only; a unit test fails on Cyrillic in `apps/web/src`. References for the look: Apple Human Interface Guidelines (Materials, Typography, Layout, Motion) and Adopting Liquid Glass.

## 1. Principles

- **Calm surfaces, loud data.** Neutral backgrounds; colour is spent on meaning (stock level, document status, expiry, errors), never on decoration.
- **Every value is a token.** No raw hex, pixel radius or shadow in component styles. A theme change touches one file.
- **Three depths only.** Flat content, raised cards, floating layers.
- **One material, used sparingly.** Glass only on floating layers (toolbars, menus, sheets, toasts), at most four at once on desktop and three on a phone.
- **Motion explains, it does not decorate.** Springs from one file; everything respects reduced motion.
- **Numbers read like a ledger.** Quantities, prices, SKUs, barcodes, document numbers and dates use tabular figures and align.
- **Contrast is a hard rule.** WCAG AA for all text, in light and dark, checked by tests.
- **Scanning never waits for the UI.** No style, animation or toast may take focus from the scan target or delay the scan queue.

## 2. Tokens

File: `apps/web/src/shared/styles/tokens.css`. Components read tokens; they never define colours.

```css
:root {
  --font-sans: 'Inter Variable', Inter, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-mono: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace;

  /* type scale: six sizes, three weights */
  --fs-12: 12px;  --fs-13: 13px;  --fs-14: 14px;
  --fs-16: 16px;  --fs-20: 20px;  --fs-24: 24px;
  --fw-regular: 400;  --fw-medium: 500;  --fw-semibold: 600;

  /* spacing: 4 px grid */
  --s-1: 4px;  --s-2: 8px;  --s-3: 12px;  --s-4: 16px;  --s-5: 20px;
  --s-6: 24px; --s-8: 32px; --s-10: 40px; --s-12: 48px;

  /* shape: concentric radii, outer > inner */
  --r-window: 24px;   /* top bar, sheets, dialogs, menus */
  --r-panel: 16px;    /* cards, count tiles */
  --r-control: 10px;  /* inputs, selects */
  --r-chip: 5px;      /* small tags */
  --r-pill: 999px;    /* status pills, segmented controls */

  /* sizes */
  --h-control: 32px;  --h-control-touch: 44px;  --h-row: 34px;

  --ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);
  --glass-blur: 20px;
  --glass-saturate: 1.4;

  color-scheme: light;
  --canvas: #eceff4;
  --surface: #fbfcfd;
  --surface-2: #f3f5f8;
  --surface-sunken: #e5e9ef;
  --line: rgb(22 32 54 / 0.1);
  --line-strong: rgb(22 32 54 / 0.2);
  --text-1: #141a26;
  --text-2: #3f4a5c;
  --text-3: #556071;
  --accent: #2f4fb4;
  --accent-strong: #233f96;
  --accent-ink: #ffffff;
  --accent-soft: rgb(47 79 180 / 0.12);

  /* status roles (see §3) */
  --ok: #17663f;       --ok-soft: rgb(23 102 63 / 0.12);
  --warn: #8a4b04;     --warn-soft: rgb(217 119 6 / 0.14);
  --danger: #b42318;   --danger-soft: rgb(180 35 24 / 0.1);
  --neutral: #44506a;  --neutral-soft: rgb(68 80 106 / 0.12);

  --selection: rgb(47 79 180 / 0.2);
  --skeleton-a: #e3e8ee;  --skeleton-b: #edf0f4;

  --e1: 0 1px 1px rgb(16 24 40 / 0.05), 0 0 0 1px var(--line);
  --e2: 0 6px 18px rgb(16 24 40 / 0.12), 0 0 0 1px var(--line);
  --e3: 0 18px 48px rgb(16 24 40 / 0.2), 0 0 0 1px var(--line);

  --glass-fill: rgb(248 250 252 / 0.72);
  --glass-fill-strong: rgb(248 250 252 / 0.88);
  --glass-highlight: rgb(255 255 255 / 0.65);
  --glass-edge: rgb(22 32 54 / 0.12);
  --glass-shadow: 0 10px 30px rgb(16 24 40 / 0.14);
  --solid-surface: #f5f7fa;
}

:root[data-theme='dark'] {
  color-scheme: dark;
  --canvas: #0c0f16;
  --surface: #131823;
  --surface-2: #181e2b;
  --surface-sunken: #0d1118;
  --line: rgb(220 228 245 / 0.09);
  --line-strong: rgb(220 228 245 / 0.18);
  --text-1: #e8ecf4;
  --text-2: #aab3c5;
  --text-3: #8d97aa;
  --accent: #7f9cff;
  --accent-strong: #a3b8ff;
  --accent-ink: #0a1230;
  --accent-soft: rgb(127 156 255 / 0.16);
  --ok: #5fd391;       --ok-soft: rgb(95 211 145 / 0.14);
  --warn: #f0a43a;     --warn-soft: rgb(240 164 58 / 0.16);
  --danger: #f4837a;   --danger-soft: rgb(244 131 122 / 0.14);
  --neutral: #a9b4cc;  --neutral-soft: rgb(169 180 204 / 0.14);
  --selection: rgb(127 156 255 / 0.28);
  --skeleton-a: #171d29;  --skeleton-b: #1d2433;
  --e1: 0 1px 1px rgb(0 0 0 / 0.4), 0 0 0 1px var(--line);
  --e2: 0 8px 22px rgb(0 0 0 / 0.5), 0 0 0 1px var(--line);
  --e3: 0 20px 56px rgb(0 0 0 / 0.65), 0 0 0 1px var(--line);
  --glass-fill: rgb(19 24 35 / 0.7);
  --glass-fill-strong: rgb(19 24 35 / 0.88);
  --glass-highlight: rgb(255 255 255 / 0.1);
  --glass-edge: rgb(220 228 245 / 0.14);
  --glass-shadow: 0 12px 36px rgb(0 0 0 / 0.5);
  --solid-surface: #141a25;
}
```

Status tokens are named by tone (`ok`, `warn`, `danger`, `neutral`), not by stock state, because the same four tones serve stock, expiry, documents and counts (§3.2).

Measured contrast (WCAG 2.x, all text tokens on canvas, surface and surface-2, pill text on its tint, accent-ink on accent, muted text on a selected row): light ≥ 5.12:1, dark ≥ 4.64:1. Re-measure after any token change (§14).

Never use pure `#000` or `#fff` for backgrounds or body text.

## 3. Colour roles

### 3.1 Base roles

| Role | Token | Use for | Never use for |
| --- | --- | --- | --- |
| Canvas | `--canvas` | app background | cards |
| Surface | `--surface`, `--surface-2` | cards, tables, inputs, document lines | page background |
| Text | `--text-1/2/3` | primary, secondary, muted (meta, hints, counts) | coloured labels |
| Accent | `--accent` | primary action, selection, focus ring, links | status, decoration, large fills |
| Ok | `--ok` | healthy state | unrelated success toasts |
| Warn | `--warn` | needs attention soon | generic emphasis |
| Danger | `--danger` | blocked, failed, destructive | emphasis |
| Neutral | `--neutral` | pending, in motion, informational | — |

### 3.2 Domain status map

All status colours are decided in `apps/web/src/shared/lib/status.ts`, which returns `{ tone, label }` (label from `shared/i18n/text.ts`). Components render a `Pill` with that result and nothing else.

| Subject | Value | Tone | Label (uk) |
| --- | --- | --- | --- |
| Stock (`stockStatus`) | `available ≤ 0` | danger | Out of stock |
| | `belowMin` from the API (`on_hand < min_qty`, kept by the ledger trigger) | warn | Low |
| | otherwise | ok | In stock |
| | in transit to this warehouse > 0 (extra pill) | neutral | In transit |
| | reserved > 0 (extra pill) | neutral | Reserved |
| Expiry (`expiryStatus`, dates in the warehouse time zone) | expired | danger | Expired |
| | expires within the warning window (setting, default 30 days) | warn | Expiring |
| | otherwise | — | no pill |
| Document (`documentStatus`) | DRAFT | neutral | Draft |
| | RESERVED | neutral | Reserved |
| | PENDING_APPROVAL | warn | Awaiting approval |
| | IN_TRANSIT | neutral | In transit |
| | POSTED | ok | Posted |
| | CANCELLED | neutral, text struck through | Reversed |
| Cell | blocked by admin | danger | Blocked |
| | count hold | warn | Count hold |
| Count line | matches | ok | Matches |
| | discrepancy | warn | Discrepancy |

The "low" boundary is the ledger's, not a UI choice: the UI never recomputes `belowMin`. Status always appears as a tinted pill: `-soft` background, full-strength text, no border. Never rely on colour alone: every pill has a word, and the danger and warn pills also carry a 12 px icon.

## 4. Typography

Self-host Inter Variable (`@fontsource-variable/inter`); no font CDN.

| Size | Weight | Use |
| --- | --- | --- |
| 24 | 600 | the one big number of a screen (stock value, open documents) |
| 20 | 600 | page, dialog and sheet titles |
| 16 | 600 | section titles, product name in its detail view |
| 14 | 400 / 500 | body, inputs, table cells, document lines |
| 13 | 500 | buttons, labels, tabs; SKUs, barcodes, document and cell codes in mono |
| 12 | 500 / 600 | meta, pill text, column headers, hints |

- Line height 1.45 for body, 1.2 for headings and numbers.
- `font-variant-numeric: tabular-nums` (class `.num`) on every quantity, price, amount, SKU, barcode, document number, cell code and date. Right-align numbers in tables.
- Quantities and money are formatted only through `shared/lib/quantity.ts` (`uk-UA`), with the unit after the number in `--text-3`.
- Letter spacing: -0.01em on 20 and 24 px, 0.02em on 12 px uppercase column headers, nothing elsewhere.
- No more than three sizes on one card.

## 5. Spacing, shape and depth

- Spacing comes only from `--s-*`. Inside a component 4–12 px; between components 16–24 px.
- Radii are concentric: `--r-control` inside `--r-panel` inside `--r-window`.
- Depth:
  - **Flat:** table rows, document lines, list items, content inside cards.
  - **Raised** (`--e1`, hover `--e2`): cards, count tiles, inputs on focus.
  - **Floating** (`--e3` or glass): dialogs, sheets, menus, toasts, product search results, the command palette.
- Separators are `1px solid var(--line)`; prefer spacing over lines.

## 6. Material (glass)

One primitive renders glass (`shared/styles/glass.css` + `shared/ui/Glass.tsx`); nothing else may use `backdrop-filter`.

```css
.glass {
  position: relative;
  isolation: isolate;
  background: var(--glass-fill);
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  box-shadow: var(--glass-shadow), inset 0 0 0 1px var(--glass-edge), inset 0 1px 0 var(--glass-highlight);
}
:root[data-surface='frosted'] .glass { background: var(--glass-fill-strong); }
:root[data-surface='solid'] .glass { background: var(--solid-surface); backdrop-filter: none; box-shadow: var(--e2); }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .glass { background: var(--solid-surface); backdrop-filter: none; box-shadow: var(--e2); }
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass { background: var(--solid-surface); box-shadow: var(--e2); }
}
```

- Glass only on floating layers. Never on cards, table rows, document lines or count tiles (Apple HIG, Materials: no Liquid Glass in the content layer).
- Surfaces that carry text over scrolling content (top bar, menus, dialogs, toasts) add `.glass-strong`, the more opaque fill.
- The sticky top bar is always one of the budget's surfaces. At most two toasts exist at a time and a phone shows only the newest, so bar + menu or dialog + toasts stays within budget.
- An element with `backdrop-filter` is a backdrop root: glass nested inside it cannot blur the page. The top bar therefore draws its material as a sibling layer behind its content.
- Budget: at most 4 visible glass surfaces on desktop, 3 on a phone.
- User setting with three levels (glass, frosted, solid), stored in `localStorage` as `storekeeper.surface`, applied as `data-surface` on `<html>`. Phones used on the warehouse floor default to solid.
- Text on glass must pass AA against the darkest and lightest content that can scroll under it; when in doubt use `--glass-fill-strong`.

## 7. Motion

Library: `motion` (`motion/react`). One file, `apps/web/src/shared/ui/motion.ts`:

```ts
export const springs = {
  snappy: { type: 'spring', stiffness: 520, damping: 40, mass: 0.9 }, // presses, toggles, pills
  soft: { type: 'spring', stiffness: 320, damping: 34, mass: 1 },     // sheets, panels, toasts
  gentle: { type: 'spring', stiffness: 170, damping: 26, mass: 1 },   // large layout changes
} as const;
export const fades = {
  quick: { duration: 0.12, ease: [0.2, 0.8, 0.2, 1] },
  base: { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] },
} as const;
export const press = { scale: 0.97 } as const;
export const materialize = {
  initial: { opacity: 0, scale: 0.96, filter: 'blur(6px)' },
  animate: { opacity: 1, scale: 1, filter: 'blur(0px)' },
  exit: { opacity: 0, scale: 0.97, filter: 'blur(4px)' },
} as const;
export const flash = { duration: 0.6 } as const;
export const shake = { x: [0, -6, 6, -4, 4, 0], transition: { duration: 0.32 } } as const;
```

- Entering layers slide 24–48 px with a fade (`soft`) and leave faster than they arrive.
- **Accepted scan:** the affected line's quantity flashes its background (`--accent-soft`, 600 ms). A new line appears without layout jumps of the rows above it. Never shake.
- **Refused scan** (unknown barcode, product not allowed): 320 ms horizontal shake of the search field plus a toast. Neither takes focus.
- **Stock change from the server** (refetch after posting): the quantity cell flashes; no count-up animation in tables (it hurts reading at 500 lines).
- Animations on virtualised rows are limited to background flashes; no enter/exit transitions on rows.
- Wrap the app in `<MotionConfig reducedMotion="user">` and add a `@media (prefers-reduced-motion: reduce)` block in `base.css` that removes keyframe animations.

## 8. Component styles

**Buttons.** Height `--h-control` (`--h-control-touch` on phones), capsule (`--r-pill`), 13 px / 500.
- Primary: `--accent` background, `--accent-ink` text, hover `--accent-strong`, press `scale(0.97)`. One primary per view ("Post" in the document editor).
- Secondary: `--fill`, hover `--fill-hover` ("Save draft").
- Ghost: transparent, hover `color-mix(in srgb, var(--text-1) 7%, transparent)`.
- Destructive: `--danger` text on `--danger-soft`; solid red only inside a confirm dialog (deleting a draft, cancelling a document, write-off).
- Busy: a 14 px spinner replaces the label's leading space; width does not change.
- Icon buttons are square (32 or 22 px) and always have an accessible name ("Delete line").

**Inputs and selects.** Height `--h-control`, `--surface`, `inset 0 0 0 1px var(--line-strong)`, focus 2 px solid `--accent` outline. Placeholder in `--text-3`. Invalid: inset `--danger` line, `aria-invalid`, and the message below in 12 px `--danger` with `role="alert"` only when it appears after an action.
- Selects use `appearance: none` with a custom 12 px chevron and `padding-right: calc(var(--s-3) + 22px)`.
- Quantity inputs: tabular, right-aligned, unit suffix in `--text-3`, `inputmode="decimal"` for weight units and `"numeric"` for pieces.
- Every input has an accessible name; in document lines it includes the line number ("Quantity, line 3").

**Product search / scan field.** Full-width input with a leading 16 px barcode icon. Results in a floating list (`--e3`, `--r-panel`) with SKU in mono `--text-3`, name 14 / 500, unit and "lot tracked" in 12 px `--text-3`. The field keeps focus after every scan.

**Status pills.** `--r-pill`, 12 px / 600, padding `1px 7px`, `-soft` background, strong text, optional 8 px dot or 12 px icon in the same colour.

**Phone (≤ 720 px).** Navigation is a floating glass tab bar at the bottom (icon + label) and the top row is not glass. Tables with the `cards` class become stacked rows; the documents list is a compact list where the whole row opens the document. Create actions collapse into one "New document" button and filters into a "Filters" button with the number of active filters. Every list has a row limit (10 by default, or 20 / 50 / 100). Documents over 60 lines render only the rows near the viewport. Row heights are measured, because stacked rows on phones have variable height.

**Data tables** (stock, documents, document lines). Rows `--h-row`, 14 px, header 12 px / 600 uppercase `--text-3` with sticky position, hover row `--surface-2`, selected row `--accent-soft`, numbers right-aligned and tabular. Fixed row height so virtualisation stays exact. Keyboard focus: the same 2 px accent outline.
- **Line with a posting error:** row background `--danger-soft`, the message under the product name in 12 px `--danger` with an icon ("Not enough: need 999, available 25"). No red border around the row.
- **Expandable rows** (lots under a stock row): chevron ghost button with an accessible name, child rows indented by `--s-6` on `--surface-2`.

**Document header.** Type and number as the page title (20 / 600; number in mono), status pill next to it, meta line (date in the warehouse time zone, author, posting time) in 12 px `--text-3`.

**Stock meter.** 3 px bar, `--r-pill`, track `--surface-sunken`, fill from `stockStatus` tone. Shown only where a minimum is set.

**Count tile** (phone inventory, step 5). `--surface`, `--r-panel`, padding 12, `--e1`, hover/press `--e2`. Cell code in mono 16 / 600, product name 14 / 500 (two lines max), counted quantity 24 / 600 tabular, count line pill. No glass, no gradient, no coloured border stripe.

**Dialogs, sheets, panels.** `ConfirmDialog` on a native `<dialog>` with `showModal()`; never `window.confirm`. Strong glass, `--r-window`, title 20 / 600, body 14, `--scrim` backdrop. Focus starts on the safe choice, Escape cancels, focus returns to the opener. On phones it sits at the bottom as a sheet with stacked buttons.

**Toasts.** Strong glass, `--r-window`, 14 px, bottom right (bottom centre on phones, above the scan field). Durations: 4.5 s, errors 6 s, with an undo 8 s. Identical messages are suppressed for 4 s. Errors show a 16 px warning icon in `--danger`. Toasts are `role="status"` (errors `role="alert"`), never take focus and never cover the primary action. No coloured side stripe, no countdown bar.

**Banners vs toasts.** A failure the user must fix before continuing (a posting refused with failing lines, a stale version) is a banner pinned above the form and stays until resolved. Anything transient (unknown barcode, saved draft, network blip) is a toast.

**Keyboard hints.** Quiet 12 px `--text-3` text shown on hover or focus of the item (Ctrl+Enter to post, Alt+N for a new line). No boxed keycaps in navigation.

**Avatars.** Initials on a tinted circle, hue derived from the user id: `oklch(0.9 0.05 hue)` background, `oklch(0.36 0.07 hue)` text; lighter text in dark mode. No warehouse or role colours.

## 9. States

Every screen and data block has all four:

- **Loading:** skeleton blocks shaped like the content (table skeletons keep `--h-row`), animated between `--skeleton-a` and `--skeleton-b` over 1.4 s. A spinner only inside a pressed button.
- **Empty:** one sentence saying what will appear and one primary action. For example: "No documents yet. Create a receipt or a shipment." / "No stock matches this filter. Скиньте фільтр." No illustrations.
- **Error:** what failed in plain words and a "Try again" button; the rest of the screen keeps working. API errors are rendered through `shared/api-client/error-text.ts`, never the raw server message.
- **Offline:** a quiet banner in `--surface-2` saying data is read-only until the connection returns. Post, save and delete are disabled with the reason in their tooltip. Scans still add lines to an unsaved draft locally.

## 10. Accessibility

- Text contrast ≥ 4.5:1 (3:1 for 18 px+ or 14 px semibold) in both themes, including muted text on the canvas and pill text on its tint. In task2 the muted grey and amber pill failed AA first; here they are measured (§2) and tested (§14).
- A focusable element never contains another focusable element.
- Focus ring: `2px solid var(--accent)` with 2 px offset on every interactive element, via `:focus-visible`.
- Touch targets ≥ 44 × 44 px on phones.
- Respect `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast: more` and the OS light/dark setting by default.
- Interface text is English only; shared labels live in `shared/i18n/text.ts`. Layouts survive 30 % longer strings without clipping.
- The scan field and per-line errors are announced: added lines through a polite live region ("Added: Tea 500 g, line 3"), posting errors through the banner's `role="alert"`.

## 11. Reject in review

- purple or blue-to-pink gradients, glowing orbs, mesh backgrounds;
- glass on cards, tables or document lines;
- icons inside coloured circles, emoji as icons;
- a coloured left stripe on cards, rows or toasts, countdown bars on toasts;
- uniform radius and shadow on everything;
- hero headers on every page, three equal feature cards, dashboards of fake metrics;
- "Welcome!", exclamation marks, placeholder copy ("Lorem", "Product 1", "John Doe", example.com);
- pure black or pure white surfaces;
- colour-coding by role or warehouse.

## 12. How to build it

Target layout in `apps/web/src/shared/`:

```
styles/tokens.css   §2
styles/base.css     reset, body font, :focus-visible, .num, reduced-motion block
styles/glass.css    §6
styles/ui.css       buttons, inputs, selects, tables, banners and states as classes (.btn, .field, .table-wrap, .banner, .state, .skeleton)
ui/                 Pill, Glass, Toast (+ useToast), QueryState (skeleton, empty, error), AppearanceMenu;
                    components are added only where there is behaviour, not for what a class can do
ui/motion.ts        §7
lib/status.ts       stockStatus, expiryStatus, documentStatus, cellStatus, countLineStatus
lib/preferences.ts  theme and surface in localStorage (storekeeper.theme / .surface)
i18n/text.ts        shared labels
```

Order:

1. Tokens, base, glass; import once in `main.tsx`, tokens first. Replace `shared/styles.css` piece by piece; delete it when empty.
2. `status.ts` with its unit tests (§14) before any pill exists.
3. Primitives, each reading tokens only. Replace `ErrorBanner` and `QueryState` with `Banner`, `ErrorState`, `EmptyState` and `Skeleton`.
4. `ThemeProvider` sets `data-theme` and `data-surface` on `<html>` from preferences, defaulting to the system setting; theme and surface switches live in the user menu.
5. Guards from §14 (unit) before the second restyled screen.
6. Restyle existing screens in this order: document editor, documents list, stock, admin, login. Feature components may add layout but no new colours, radii, shadows or animations.

The style system lands as its own issue and branch (`feat/<n>-style-system`), with one commit per numbered step above.

## 13. How to audit it

Run before each release and after any visual change.

```bash
cd apps/web/src
# raw colours outside the token file (should print nothing)
grep -rnE "#[0-9a-fA-F]{3,8}\b|rgb\(" --include='*.css' --include='*.tsx' --include='*.ts' . | grep -v "styles/tokens.css"
# backdrop-filter outside the glass file (should print nothing)
grep -rn "backdrop-filter" . | grep -v "styles/glass.css"
# placeholder and generic copy (should print nothing)
grep -rniE "lorem|ipsum|john doe|example\.com|coming soon" .
# status colour decided outside status.ts (should print nothing)
grep -rnE "var\(--(ok|warn|danger|neutral)" --include='*.tsx' . | grep -v "shared/ui/Pill"
```

Manual matrix: each screen at 1440 px and 390 px, light and dark.

| Check | Pass when |
| --- | --- |
| Tokens only | no one-off colour, radius or shadow in the inspector |
| Depth | only flat, raised and floating; glass only on floating layers |
| Glass budget | ≤ 4 on desktop, ≤ 3 on phone |
| Numbers | quantities, prices, codes and dates tabular; numbers right-aligned |
| Status | every coloured status has a word, and danger/warn an icon |
| States | loading, empty, error, offline exist and read well |
| Scanning | ten fast scans keep focus in the field; refused scan shakes and toasts without stealing focus |
| Text fit | nothing clipped or overlapping; select arrows clear of text |
| Reject list | nothing from §11 |
| Motion | animations stop with reduced motion on |

Record findings in `docs/audit/<date>.md` (screen, viewport, theme, issue, fix) and close them before release.

## 14. How to test it

### Unit (Vitest, runs in `pnpm test`)

- **Glass guard:** read every CSS file under `src/` and fail if `backdrop-filter` appears outside `glass.css`.
- **Token guard:** fail if a CSS or TSX file outside `tokens.css` contains a raw hex or `rgb(`.
- **Contrast guard:** parse `tokens.css` for both themes and assert ≥ 4.5:1 for the pairs listed in §2 (text tokens on canvas/surface/surface-2, each pill text on its tint composited over surface, accent-ink on accent).
- **Status:** `stockStatus` returns danger at `available` 0 and below, warn when `belowMin`, ok otherwise; `expiryStatus` at yesterday, today, the window edge and beyond, in a time zone other than the machine's; `documentStatus` covers every `DocumentStatus` value (exhaustive switch).
- **Toast rules:** identical message within 4 s shown once; error 6 s; undo 8 s; toasts never move focus.

### Playwright (browser)

- Package `apps/web/e2e`, projects desktop 1440 × 900 and phone 390 × 844.
- Runs against the Compose stack started under a separate project name and ports (`docker compose -p storekeeper-e2e`) with its own seeded database, never the development one.
- `signIn(page, role)` calls `POST /api/auth/demo-login` and stores the token, so specs do not depend on the login form (one spec covers the form itself).

```ts
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn } from './support';

const pages = { STOREKEEPER: ['/documents', '/documents/new?type=SHIPMENT', '/stock'], MANAGER: ['/stock', '/documents'], ADMIN: ['/admin'] } as const;

for (const theme of ['light', 'dark'] as const) {
  test(`no serious accessibility issues in ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('storekeeper.theme', t), theme);
    for (const [role, paths] of Object.entries(pages)) {
      await signIn(page, role as keyof typeof pages);
      for (const path of paths) {
        await page.goto(path);
        await expect(page.getByRole('main')).toBeVisible();
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map((v) => `${role} ${path}: ${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
      }
    }
  });
}

test('glass stays within the budget', async ({ page, isMobile }) => {
  await signIn(page, 'STOREKEEPER');
  await page.goto('/documents/new?type=SHIPMENT');
  expect(await page.locator('.glass:visible').count()).toBeLessThanOrEqual(isMobile ? 3 : 4);
});

test('solid surface and reduced motion are respected', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  await signIn(page, 'STOREKEEPER');
  await page.goto('/documents');
  const filters = await page.locator('*').evaluateAll((els) => els.map((el) => getComputedStyle(el).backdropFilter));
  expect(filters.every((f) => f === 'none' || f === '')).toBe(true);
});
```


**Visual snapshots.** Document editor with lines and a failing line, documents list, stock table with expanded lots: `toHaveScreenshot` in light and dark, masking dates and user names, `maxDiffPixelRatio: 0.02`, `animations: 'disabled'`. Commit references; update only on purpose after reviewing the diff. Generate them on the same machine type (CI image) that checks them.

**Copy and layout.** One spec visits every screen and fails on the §13 placeholder list; one checks no element overflows horizontally at 390 px.

Lessons from task2 that keep these stable:
- Register `addInitScript` for theme in the test that needs them; a later one wins on reload, so register overrides after defaults.
- Wait for the option you will act on (`await expect(option).toBeVisible()`) before pressing Enter.
- Type scans with `page.keyboard.type(code, { delay: 5 })` followed by Enter to mimic a scanner; never use `fill` for the scan field.
- Pick elements by role and accessible name inside the region you mean (`page.getByRole('row', { name: /SKU-00002/ }).getByRole('textbox', { name: /Quantity/ })`), not globally.

### End to end (UI over real API and database)

- **Stock status follows the ledger.** Through the API: set `minQty` 10 for a product, post a receipt of 12. The stock row shows "In stock" with the ok tone. Post a shipment of 5 → 7 < 10 → "Low" with the warn tone. Ship the remaining 7 → "Out of stock" with the danger tone.
- **Posting refusal is shown where it is fixed.** Post a shipment of more than is available: the banner reads the localized summary, the failing line has `--danger-soft` background and the requested/available message, other lines and the form values are unchanged, stock is unchanged.
- **Scanning.** Type ten barcodes back to back into the scan field: ten scans are applied in order (repeats increment), focus stays in the field, an unknown code produces a toast and a shake and the next scan still works.
- **Preferences persist.** Switch to dark and solid, reload: `data-theme="dark"`, `data-surface="solid"` on `<html>`, no `backdrop-filter` on any element.
- **Loading, empty, error.** Intercept `/api/stock` to delay, return an empty page, then fail: expect the skeleton, the empty message with its action, then the error state with "Try again".

Unit tests run on every commit; Playwright and end-to-end on every pull request; the §13 audit before each release.
