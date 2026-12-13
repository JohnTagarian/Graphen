/* SuggestInput: a text field with a suggestion list (WAI-ARIA combobox, list autocomplete, manual selection).
   Typing keeps full control of the value; suggestions are optional shortcuts. Arrow keys move through the list,
   Enter picks the highlighted suggestion, Escape closes the list (without closing an enclosing dialog).
   The list is a manual popover anchored to the field (top layer, so dialogs and scroll panes do not clip it);
   without popover + anchor positioning it falls back to an absolutely positioned list under the field. */
import {useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref} from 'react';

export type Suggestion = {
  value: string;
  /** Secondary text, e.g. a document title. Matched when filtering. */
  label?: string;
  /** Muted trailing text, e.g. "current v2 · 2 versions". */
  detail?: string;
};

type Field = HTMLInputElement | HTMLTextAreaElement;
export type SuggestInputProps = {
  value: string;
  onValueChange: (value: string) => void;
  suggestions: Suggestion[];
  /** Accessible name of the list, e.g. "Existing documents". */
  listLabel: string;
  /** Visible field label. Rendered as <label for> beside the field, never around it: the list must not become
      part of the field's accessible name. Omit it when the caller labels the field itself (aria-label or for=). */
  label?: ReactNode;
  /** Help text under the field (also linked with aria-describedby). */
  hint?: ReactNode;
  onPick?: (suggestion: Suggestion) => void;
  /** 'filter' (default) keeps suggestions that contain the typed text; 'none' shows them as given (already filtered by the caller). */
  match?: 'filter' | 'none';
  /** Characters to type before the list opens. 0 opens it on focus. */
  minChars?: number;
  limit?: number;
  /** Shown in the list when there is nothing to suggest yet (e.g. "Searching…"). */
  note?: ReactNode;
  multiline?: boolean;
  rows?: number;
  /** Custom validity message ('' = valid); also sets aria-invalid. */
  validity?: string;
  inputRef?: Ref<Field>;
  id?: string; name?: string; type?: string; required?: boolean; disabled?: boolean; placeholder?: string; maxLength?: number;
  spellCheck?: boolean; autoFocus?: boolean; className?: string;
  inputMode?: 'text' | 'url' | 'search' | 'none';
  'aria-describedby'?: string; 'aria-label'?: string; 'aria-keyshortcuts'?: string; 'aria-invalid'?: boolean; 'data-autofocus'?: string;
  onKeyDown?: (event: KeyboardEvent<Field>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
};

const supportsAnchoredPopover = () => typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
  && typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('anchor-name: --a');

/** Case-insensitive "contains" filter over value, label and detail. */
export function filterSuggestions(suggestions: Suggestion[], text: string): Suggestion[] {
  const q = text.trim().toLocaleLowerCase();
  if (!q) return suggestions;
  return suggestions.filter(item => [item.value, item.label, item.detail].some(part => part?.toLocaleLowerCase().includes(q)));
}

function highlight(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const index = text.toLocaleLowerCase().indexOf(q.toLocaleLowerCase());
  if (index < 0) return text;
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + q.length)}</mark>{text.slice(index + q.length)}</>;
}

export function SuggestInput(props: SuggestInputProps) {
  const {value, onValueChange, suggestions, listLabel, label, hint, onPick, match = 'filter', minChars = 0, limit = 8, note, multiline, rows,
    validity, inputRef, onKeyDown, onFocus, onBlur, ...field} = props;
  const id = useId();
  const fieldId = field.id ?? `${id}-input`, hintId = `${id}-hint`;
  const listId = `${id}-list`, optionId = (index: number) => `${id}-option-${index}`;
  const anchor = `--suggest-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const native = useRef(supportsAnchoredPopover()).current;
  const pop = useRef<HTMLDivElement>(null);
  const own = useRef<Field | null>(null);
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);

  const typed = value.trim();
  const matched = (match === 'filter' ? filterSuggestions(suggestions, value) : suggestions).filter(item => item.value !== value);
  const items = matched.slice(0, limit);
  const more = matched.length - items.length;
  const eligible = open && !field.disabled && typed.length >= minChars;
  const visible = eligible && (items.length > 0 || !!note);  // a validity message alone does not open the list

  // Keep the highlighted option valid as the list changes.
  useEffect(() => { if (active >= items.length) setActive(items.length - 1); }, [items.length, active]);
  useLayoutEffect(() => {
    const element = pop.current;
    if (!native || !element) return;
    const shown = element.matches(':popover-open');
    if (visible && !shown) element.showPopover();
    if (!visible && shown) element.hidePopover();
  }, [native, visible]);
  useEffect(() => {
    if (active < 0) return;
    document.getElementById(optionId(active))?.scrollIntoView?.({block: 'nearest'});
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = own.current;
    if (!element) return;
    element.setCustomValidity(validity ?? '');
  }, [validity]);

  function pick(item: Suggestion) {
    onValueChange(item.value);
    onPick?.(item);
    setOpen(false); setActive(-1);
  }
  function keyDown(event: KeyboardEvent<Field>) {
    const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    // In a textarea the arrows move the caret unless the list is showing.
    if (event.key === 'ArrowDown' && items.length > 0 && (visible || !multiline)) {
      event.preventDefault();
      if (!open) { setOpen(true); setActive(0); return; }
      setActive(index => (index + 1) % items.length);
      return;
    }
    if (event.key === 'ArrowUp' && visible && items.length) {
      event.preventDefault();
      setActive(index => (index <= 0 ? items.length - 1 : index - 1));
      return;
    }
    if (event.key === 'Enter' && plain && visible && active >= 0 && items[active] && !event.nativeEvent.isComposing) {
      event.preventDefault();
      pick(items[active]);
      return;
    }
    if (event.key === 'Escape' && visible) {
      // Close only the list: a surrounding <dialog> or inline editor must not see this Escape.
      event.preventDefault(); event.stopPropagation();
      setOpen(false); setActive(-1);
      return;
    }
    if (event.key === 'Tab') { setOpen(false); setActive(-1); }
    onKeyDown?.(event);
  }

  const setRef = (element: Field | null) => {
    own.current = element;
    if (typeof inputRef === 'function') inputRef(element);
    else if (inputRef) (inputRef as {current: Field | null}).current = element;
  };
  const describedBy = [field['aria-describedby'], hint ? hintId : ''].filter(Boolean).join(' ') || undefined;
  const common = {
    ...field,
    id: fieldId,
    'aria-describedby': describedBy,
    ref: setRef,
    value,
    role: 'combobox',
    autoComplete: 'off',
    'aria-autocomplete': 'list' as const,
    'aria-expanded': visible,
    'aria-controls': listId,
    'aria-activedescendant': visible && active >= 0 ? optionId(active) : undefined,
    'aria-invalid': field['aria-invalid'] || !!validity || undefined,
    style: {anchorName: anchor} as CSSProperties,
    onChange: (event: React.ChangeEvent<Field>) => { onValueChange(event.target.value); setOpen(true); setActive(-1); },
    onFocus: () => { setOpen(true); onFocus?.(); },
    onClick: () => setOpen(true),
    onBlur: () => { setOpen(false); setActive(-1); onBlur?.(); },
    onKeyDown: keyDown,
  };

  const control = <span className="suggest">
    {multiline ? <textarea {...(common as object)} rows={rows}/> : <input {...(common as object)}/>}
    <div ref={pop} className={native ? 'suggest-pop' : 'suggest-pop suggest-fallback'}
      {...(native ? {popover: 'manual'} : {hidden: !visible})}
      style={native ? {positionAnchor: anchor} as CSSProperties : undefined}>
      {visible && validity && <p className="suggest-note suggest-error">{validity}</p>}
      <ul id={listId} role="listbox" aria-label={listLabel}>
        {visible && items.map((item, index) => <li key={item.value} id={optionId(index)} role="option" aria-selected={index === active}
          onPointerDown={event => event.preventDefault()} onClick={() => pick(item)} onPointerMove={() => { if (index !== active) setActive(index); }}>
          <span className="suggest-main"><span className="suggest-value">{highlight(item.value, value)}</span>
            {item.label && <span className="suggest-label">{highlight(item.label, value)}</span>}</span>
          {item.detail && <span className="suggest-detail">{item.detail}</span>}
        </li>)}
      </ul>
      {visible && !items.length && note && <p className="suggest-note" role="status">{note}</p>}
      {visible && more > 0 && <p className="suggest-note">{more.toLocaleString('en')} more — keep typing to narrow</p>}
    </div>
  </span>;
  if (!label && !hint) return control;
  return <div className="field">
    {label && <label htmlFor={fieldId}>{label}</label>}
    {control}
    {hint && <span id={hintId} className="field-hint">{hint}</span>}
  </div>;
}
