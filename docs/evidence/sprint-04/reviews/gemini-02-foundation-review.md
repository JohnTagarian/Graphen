# Gemini 4 Neon (High) via Orca — foundation review (style.css, ui/index.tsx, App.tsx)

2026-12-12 · read-only reviewer

### 1. Top 5 Problems (Ranked by User Impact)

**1. `Menu` popover loses its anchor outside Chromium invokers + invisible keyboard focus**
[ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L167-L176), [style.css](../../../../studio/frontend/src/style.css#L355-L363)
When `supportsInvoker` is false, `togglePopover()` is called with no `source`, so `position-area` with `inset: auto` has no implicit anchor and pins the menu to viewport `(0,0)`. `.menu-fallback` also lacks offsets (`inset-block-start: 100%; inset-inline-end: 0`) and clips inside `.table-scroll`. Worse, `.menu-items > :is(button,a):focus-visible` sets `outline: none` over `#f1f4f8` (~1.1:1 contrast).
```tsx
// ui/index.tsx — bind explicit CSS anchor + pass source on toggle
const anchor = `--m-${id.replace(/:/g, '')}`;
<button style={{anchorName: anchor} as React.CSSProperties}
  onClick={() => !native ? setOpen(v => !v) : !supportsInvoker && (popover.current as any)?.togglePopover({source: triggerRef.current})} ... />
<div style={native ? ({positionAnchor: anchor} as React.CSSProperties) : undefined} ... />
```
```css
/* style.css */
.menu-items > :is(button, a):focus-visible { background: var(--accent-tint); outline: 2px solid var(--accent); outline-offset: -2px; }
.menu-fallback { position: absolute; inset-block-start: calc(100% + 4px); inset-inline-end: 0; z-index: 20; }
```

**2. `ConfirmDialog` breaks `autoFocus`, allows Escape while `busy`, and duplicates `<h1>`**
[ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L89-L128)
`{open && children}` commits *before* `useEffect` calls `dialog.showModal()`, so React's `autoFocus` on `Cancel` silently fails on a closed `<dialog>`; `showModal()` then focuses the type-to-confirm `<input>` instead. Also, pressing Escape closes a `busy` dialog, and `<h1 id={id}>` violates single-`<h1>` hierarchy ([App.tsx](../../../../studio/frontend/src/App.tsx#L182) already renders `<h1>`).
```tsx
// ui/index.tsx — Dialog: prevent cancel when busy + focus after showModal
useEffect(() => {
  const d = ref.current; if (!d) return;
  const onCancel = (e: Event) => { if (busyRef.current) e.preventDefault(); };
  d.addEventListener('cancel', onCancel);
  return () => d.removeEventListener('cancel', onCancel);
}, []);
// After dialog.showModal():
dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
// In ConfirmDialog: use <h2 id={id}> and data-autofocus on Cancel.
```

**3. WCAG AA contrast failures where `--faint` (`3.06:1`) is used on text**
[style.css](../../../../studio/frontend/src/style.css#L39), [style.css](../../../../studio/frontend/src/style.css#L165), [style.css](../../../../studio/frontend/src/style.css#L201), [style.css](../../../../studio/frontend/src/style.css#L333)
`--faint: #8a94a6` is documented as "decorative only," yet styles `11px` `.nav-section`, `11px` `.tabs-list .count`, and `input::placeholder`.
```css
.nav-section, .tabs-list .count, input::placeholder, textarea::placeholder { color: var(--muted); }
```

**4. Layout traps in `.tab-panel`, `.split`, and `.kpis`**
[style.css](../../../../studio/frontend/src/style.css#L228), [style.css](../../../../studio/frontend/src/style.css#L254-L256), [style.css](../../../../studio/frontend/src/style.css#L328-L334)
- `.tab-panel` ([ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L80)) has no CSS; inside `.pane` (flex column), panels won't scroll independently under `.tabs-list`.
- `.split` hardcodes 3 tracks (`320px 1fr auto`), awkward for 2-pane master + right-drawer views.
- `.kpis` draws `border-inline-end` on children, leaving dangling right borders and missing row dividers when KPIs wrap.
```css
.tabs-list { flex: none; }
.tab-panel { min-block-size: 0; flex: 1; overflow: auto; }
.split { grid-template-columns: var(--split-cols, 320px minmax(0, 1fr)); }
.kpis { gap: 1px; background: var(--border); }
.kpis > * { border: 0; background: var(--surface); }
```

**5. Tiny `BarList` hit targets + mobile hides worker/workspace status**
[ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L41-L45), [style.css](../../../../studio/frontend/src/style.css#L371), [App.tsx](../../../../studio/frontend/src/App.tsx#L93)
`BarList` puts `onSelect` on a `minBlockSize: 0` text button (~16px tall, failing WCAG 2.5.8 24px targets) while leaving count and bar unclickable. On `<48rem`, `.sidebar-footer { display: none }` hides workspace name and worker state, and `.nav-toggle` lacks `aria-expanded`.
```tsx
// ui/index.tsx — wrap the whole BarList row when onSelect is provided
<button type="button" className="bar-row" onClick={item.onSelect}>…</button>
```
```css
.bar-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 8px; inline-size: 100%; min-block-size: 32px; padding: 4px 6px; border: 0; text-align: start; background: transparent; }
```

---

### 2. Tokens & Visual Polish (Avoiding Generic "AI SaaS" Look & Improving Scanability)

- **Tailwind-default palette + Space Grotesk overuse:** `#4f46e5` (`indigo-600`) + `#0f172a` (`slate-900`) + `Space Grotesk` on every heading (`h1–h4`, [style.css](../../../../studio/frontend/src/style.css#L99)) reads as boilerplate AI UI, and geometric `Space Grotesk` reduces scanability at `13–15px`. **Change:** keep `Space Grotesk` strictly for `.brand`, `h1`, and `.kpi-value`; set `h2, h3, h4 { font-family: var(--font-body); }`. Shift `--accent` slightly deeper (`#3b42d6`, hover `#2f35b8`) to step off default Tailwind indigo.
- **Weak surface contrast:** `--bg: #f6f7f9`, `--surface-2: #f8f9fb`, and `--surface: #ffffff` sit within 2% lightness, so rails and sticky table headers blur into content panes. **Change:** deepen `--surface-2` to `#f2f4f8` and `--hover` to `#eaeef5`.
- **Excess vertical chrome:** `--topbar-height: 52px` ([style.css](../../../../studio/frontend/src/style.css#L75)) + `48px` `.toolbar` burns `100px` before data. **Change:** tighten `.topbar` to `44px` with `h1` and muted description inline (`flex-direction: row; align-items: baseline; gap: 10px`).
- **Auto-primary submit footgun:** `button[type="submit"]:not(.secondary)` ([style.css](../../../../studio/frontend/src/style.css#L135)) will paint inline search/filter submits solid indigo; require explicit `.primary`.
- **Notice spacing & severity:** When `.notices` has a banner above `.workbench`, there is no bottom margin ([style.css](../../../../studio/frontend/src/style.css#L217)), and `error` in [App.tsx](../../../../studio/frontend/src/App.tsx#L191) uses amber `.banner` instead of `.banner.danger`.

---

### 3. Overlay & Widget Behaviour Risks (`Dialog` / `Menu` / `Tabs`)

- **`Menu` → `Dialog` focus loss:** Clicking a menu item calls `hide()` *before* `item.onSelect()` opens a `Dialog` ([ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L182)). Because the item is hidden before `showModal()` snapshots focus, closing the dialog drops focus to `<body>`. **Fix:** capture the invoking element (or menu trigger) and restore focus on dialog close.
- **`Menu` inside `Dialog` / drawer:** Native `popover="auto"` stacks cleanly above `<dialog>` in the top layer and Escape dismisses the popover first, **but** `.menu-fallback` (`z-index: 20`) renders behind the modal top layer and clips inside `.drawer-body { overflow: auto }`.
- **`Menu` fallback & label gaps:** Non-popover fallback (`hidden={!open}`) has no Escape key or outside-click dismiss, and doesn't return focus to `#triggerId`. Passing an icon-only `trigger` sets `aria-label={undefined}` ([ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L170)); require `aria-label` whenever `trigger` is not plain text.
- **`Tabs` ARIA & selector fragility:** [ui/index.tsx](../../../../studio/frontend/src/ui/index.tsx#L75-L80) omits `aria-controls={`${base}-panel`}` on each tab and `id={`${base}-panel`}` (+ `tabIndex={0}`) on the panel. Also replace `[data-tab="${id}"]` with a ref map or `CSS.escape(id)`.
