/* Shared Studio primitives (Sprint 4). Native <dialog> for modal confirmation, popover menus,
   radio-group segmented controls and ARIA tabs. See docs/architecture/graphen-studio/sprint-04/design.md. */
import {useEffect, useId, useRef, useState, type ReactNode} from 'react';

/* ---------- Formatting ---------- */
const relative = new Intl.RelativeTimeFormat('en', {numeric: 'auto'});
const absolute = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short'});
export function formatRelative(value: string | number | Date, now = Date.now()): string {
  const date = new Date(value);
  const seconds = Math.round((date.getTime() - now) / 1000);
  if (!Number.isFinite(seconds)) return String(value);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 3600], ['day', 86400], ['week', 604800], ['month', 2629800], ['year', 31557600]];
  let unit: Intl.RelativeTimeFormatUnit = 'minute', size = 60;
  for (const [name, length] of units) if (abs >= length) { unit = name; size = length; }
  return relative.format(Math.round(seconds / size), unit);
}
export function RelativeTime({value}: {value?: string | null}) {
  if (!value) return <span className="muted">—</span>;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return <span>{value}</span>;
  return <time dateTime={date.toISOString()} title={absolute.format(date)}>{formatRelative(date)}</time>;
}
export const formatNumber = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('en');
export const shortId = (value: string, size = 10) => value.length > size + 2 ? value.slice(0, size) + '…' : value;

/* ---------- Simple display ---------- */
export function StatusBadge({state, children}: {state: string; children?: ReactNode}) {
  return <span className="badge" data-state={state}>{children ?? state}</span>;
}
export function Kpis({items, label}: {items: {label: string; value: ReactNode; hint?: ReactNode}[]; label?: string}) {
  return <dl className="kpis" aria-label={label}>{items.map(item =>
    <div key={item.label}><dt className="kpi-label">{item.label}</dt><dd className="kpi-value" style={{margin: 0}}>{item.value}</dd>{item.hint && <dd className="kpi-hint" style={{margin: 0}}>{item.hint}</dd>}</div>)}</dl>;
}
export function EmptyState({title, children, action}: {title: string; children?: ReactNode; action?: ReactNode}) {
  return <div className="empty"><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}
export function BarList({items, label, color}: {items: {name: string; count: number; color?: string; onSelect?: () => void}[]; label: string; color?: string}) {
  const max = Math.max(1, ...items.map(item => item.count));
  return <ul className="bar-list" aria-label={label}>{items.map(item => <li key={item.name} className={item.onSelect ? 'selectable' : undefined}>
    {item.onSelect ? <button type="button" className="bar-target truncate" onClick={item.onSelect}>{item.name}</button> : <span className="truncate">{item.name}</span>}
    <span className="num muted">{item.count.toLocaleString('en')}</span>
    <span className="bar" aria-hidden="true"><span style={{inlineSize: `${(item.count / max) * 100}%`, ['--bar-color' as string]: item.color ?? color}}/></span>
  </li>)}</ul>;
}

/* ---------- Segmented control (native radios: arrow keys and form semantics for free) ---------- */
export function Segmented<T extends string>({label, value, options, onChange, disabled}: {label: string; value: T; options: {value: T; label: string}[]; onChange: (value: T) => void; disabled?: boolean}) {
  const name = useId();
  return <fieldset className="segmented" aria-label={label} disabled={disabled}>
    {options.map(option => <label key={option.value}>
      <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)}/>
      <span>{option.label}</span>
    </label>)}
  </fieldset>;
}

/* ---------- Tabs (selection follows focus; roving tabindex) ---------- */
export type Tab = {id: string; label: ReactNode; count?: number};
export function Tabs({label, tabs, selected, onSelect, children}: {label: string; tabs: Tab[]; selected: string; onSelect: (id: string) => void; children: ReactNode}) {
  const base = useId();
  const list = useRef<HTMLDivElement>(null);
  function key(event: React.KeyboardEvent) {
    const index = tabs.findIndex(tab => tab.id === selected);
    const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length :
      event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    onSelect(tabs[next].id);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(tabs[next].id)}"]`)?.focus());
  }
  return <>
    <div className="tabs-list" role="tablist" aria-label={label} ref={list} onKeyDown={key}>
      {tabs.map(tab => <button key={tab.id} type="button" role="tab" id={`${base}-${tab.id}`} data-tab={tab.id} aria-controls={`${base}-panel`}
        aria-selected={tab.id === selected} tabIndex={tab.id === selected ? 0 : -1} onClick={() => onSelect(tab.id)}>
        {tab.label}{tab.count != null && <span className="count">{tab.count.toLocaleString('en')}</span>}
      </button>)}
    </div>
    <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-${selected}`} className="tab-panel" tabIndex={0}>{children}</div>
  </>;
}

/* ---------- Modal dialog (native <dialog>, showModal) ---------- */
/** Native modal dialog. Children mount only while open; the element marked `data-autofocus` is focused after showModal()
 *  (React's autoFocus runs before the dialog opens, so it cannot be used here). `preventClose` blocks Escape, e.g. while busy. */
export function Dialog({open, onClose, labelledBy, className, preventClose, children}: {open: boolean; onClose: () => void; labelledBy: string; className?: string; preventClose?: boolean; children: ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const locked = useRef(preventClose);
  locked.current = preventClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open');
    }
  }, [open]);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const closed = () => close.current();
    const cancel = (event: Event) => { if (locked.current) event.preventDefault(); };
    dialog.addEventListener('close', closed);
    dialog.addEventListener('cancel', cancel);
    return () => { dialog.removeEventListener('close', closed); dialog.removeEventListener('cancel', cancel); };
  }, []);
  return <dialog ref={ref} className={className} aria-labelledby={labelledBy} {...({closedby: 'closerequest'} as object)}>{open && children}</dialog>;
}

/** Destructive or consequential confirmation. Cancel is focused first; type-to-confirm when `confirmText` is set. */
export function ConfirmDialog({open, title, children, confirmLabel, tone = 'primary', confirmText, busy, error, onConfirm, onCancel}: {
  open: boolean; title: string; children?: ReactNode; confirmLabel: string; tone?: 'primary' | 'danger'; confirmText?: string;
  busy?: boolean; error?: string; onConfirm: () => void; onCancel: () => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState('');
  useEffect(() => { if (!open) setTyped(''); }, [open]);
  const blocked = !!confirmText && typed !== confirmText;
  return <Dialog open={open} onClose={onCancel} labelledBy={id} preventClose={busy}>
    <div className="dialog-body">
      <h2 id={id}>{title}</h2>
      {children}
      {confirmText && <label><span>Type <code>{confirmText}</code> to confirm</span>
        <input value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" spellCheck={false} data-autofocus=""/></label>}
      {error && <p role="alert" style={{margin: 0}}>{error}</p>}
    </div>
    <div className="dialog-actions">
      <button type="button" {...(confirmText ? {} : {'data-autofocus': ''})} onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="button" className={tone} disabled={busy || blocked} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button>
    </div>
  </Dialog>;
}

/* ---------- Popup action menu (popover + invoker command; arrow-key fallback) ---------- */
export type MenuItem = {label: string; onSelect?: () => void; href?: string; danger?: boolean; disabled?: boolean; separatorBefore?: boolean};
const hasPopover = () => typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';
export function Menu({label, items, trigger, className = 'icon-btn sm ghost'}: {label: string; items: MenuItem[]; trigger?: ReactNode; className?: string}) {
  const id = useId();
  const menuId = `${id}-menu`, triggerId = `${id}-trigger`;
  const popover = useRef<HTMLDivElement>(null);
  const enter = useRef(false);
  const [open, setOpen] = useState(false);
  const native = hasPopover();
  const anchor = `--menu-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (native || !open) return;
    const outside = (event: PointerEvent) => { if (!(event.target as Element).closest?.('.menu-anchor')?.contains(triggerRef.current)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [native, open]);
  useEffect(() => {
    const element = popover.current;
    if (!element || !native) return;
    const toggled = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === 'open';
      setOpen(isOpen);
      if (isOpen && enter.current) element.querySelector<HTMLElement>('button:not(:disabled),a')?.focus();
      enter.current = false;
    };
    element.addEventListener('toggle', toggled);
    return () => element.removeEventListener('toggle', toggled);
  }, [native]);
  function hide() { if (native && popover.current?.matches(':popover-open')) popover.current.hidePopover(); setOpen(false); }
  function triggerKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (['Enter', ' ', 'ArrowDown'].includes(event.key)) enter.current = true;
    if (event.key === 'ArrowDown') { event.preventDefault(); if (!open) event.currentTarget.click(); else popover.current?.querySelector<HTMLElement>('button:not(:disabled),a')?.focus(); }
  }
  function itemsKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const elements = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),a')];
    const current = elements.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? elements.length - 1 : (current + (event.key === 'ArrowUp' ? -1 : 1) + elements.length) % elements.length;
    event.preventDefault();
    elements[next]?.focus();
  }
  const invoker = native ? {commandfor: menuId, command: 'toggle-popover'} : {};
  const supportsInvoker = typeof HTMLButtonElement !== 'undefined' && 'commandForElement' in HTMLButtonElement.prototype;
  return <span className="menu-anchor">
    <button id={triggerId} ref={triggerRef} type="button" className={className} aria-label={label} aria-haspopup="menu" aria-expanded={open}
      {...(invoker as object)} onKeyDown={triggerKey} style={{anchorName: anchor} as React.CSSProperties}
      onClick={() => {
        if (!native) setOpen(value => !value);
        else if (!supportsInvoker) {
          try { (popover.current as HTMLElement & {togglePopover(options?: {source?: HTMLElement}): boolean}).togglePopover({source: triggerRef.current ?? undefined}); }
          catch { popover.current?.togglePopover(); }
        }
      }}>
      {trigger ?? <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>}
    </button>
    <div id={menuId} ref={popover} className={native ? 'menu' : 'menu menu-fallback'} {...(native ? {popover: 'auto'} : {hidden: !open})}
      style={native ? {positionAnchor: anchor} as React.CSSProperties : undefined}>
      <div className="menu-items" role="menu" aria-labelledby={triggerId} onKeyDown={itemsKey}>
        {items.map(item => [
          item.separatorBefore ? <hr key={item.label + '-sep'} aria-hidden="true"/> : null,
          item.href
            ? <a key={item.label} role="menuitem" href={item.href} onClick={hide}>{item.label}</a>
            : <button key={item.label} type="button" role="menuitem" className={item.danger ? 'danger-item' : undefined} disabled={item.disabled}
                onClick={() => { hide(); item.onSelect?.(); }}>{item.label}</button>,
        ])}
      </div>
    </div>
  </span>;
}

export {SuggestInput, filterSuggestions, type Suggestion, type SuggestInputProps} from './suggest';
