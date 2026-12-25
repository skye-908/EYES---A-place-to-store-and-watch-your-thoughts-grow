// One editable rich-text area (a block's text, a table cell, a caption).
import { memo, useEffect, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { escapeHtml, htmlToText } from '../../lib/sanitize';
import { clipFor, linkClipFor } from './blockClipboard';
import { deleteBeforeCaret } from './caret';

// ---------------------------------------------------------------- editable

export interface EditableProps {
  html: string;
  plain?: boolean;
  className: string;
  placeholder: string;
  blockId: string;
  /** `typed`: the text just typed (from the input event), when there is one. */
  onChange: (id: string, html: string, typed?: string) => void;
  onKeyDown: (id: string, e: ReactKeyboardEvent<HTMLDivElement>) => void;
  onFocus: (id: string) => void;
}

/** A copied link that a phone keyboard typed in from its clipboard strip. */
export const pastedLink = (e: InputEvent): boolean => e.inputType === 'insertText' && !e.isComposing && !!linkClipFor(e.data);

/** contentEditable that never re-renders its own text while the user types. */
export const Editable = memo(function Editable({ html, plain, className, placeholder, blockId, onChange, onKeyDown, onFocus }: EditableProps) {
  const el = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef<string | null>(null);

  useLayoutEffect(() => {
    const e = el.current;
    if (!e || html === lastEmitted.current) return;
    if (plain) e.innerText = htmlToText(html);
    else e.innerHTML = html;
    lastEmitted.current = html;
    e.classList.toggle('empty', !e.textContent);
  }, [html, plain]);

  // A phone keyboard's own paste (its clipboard strip) types the text in, with no paste
  // event: several lines are blocks then too, and links stay links.
  useEffect(() => {
    const e = el.current;
    if (!e || plain) return;
    const onBefore = (ev: InputEvent) => {
      if (!ev.cancelable || !(ev.data?.includes('\n') || pastedLink(ev))) return;
      ev.preventDefault();
      e.dispatchEvent(new CustomEvent('eyes-paste-lines', { detail: ev.data, bubbles: true }));
    };
    e.addEventListener('beforeinput', onBefore);
    return () => e.removeEventListener('beforeinput', onBefore);
  }, [plain]);

  const emit = (ev?: Event) => {
    const e = el.current;
    if (!e) return;
    if (!plain && ev && pastedLink(ev as InputEvent)) {
      // It could not be stopped before: the words typed make way for the link.
      const data = (ev as InputEvent).data!;
      deleteBeforeCaret(e, data.length);
      e.dispatchEvent(new CustomEvent('eyes-paste-lines', { detail: data, bubbles: true }));
      return;
    }
    const value = plain ? escapeHtml(e.innerText.replace(/\n$/, '')) : e.innerHTML;
    lastEmitted.current = value;
    e.classList.toggle('empty', !e.textContent);
    // Phone keyboards send no key for "/" or "@" (keydown says "Unidentified"):
    // what was typed comes with the input event.
    const ie = ev as InputEvent | undefined;
    const typed = ie && typeof ie.data === 'string' && ie.inputType?.startsWith('insert') ? ie.data : undefined;
    onChange(blockId, value, typed);
  };

  return (
    <div
      ref={el}
      className={`editable ${className}`}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-block-id={blockId}
      data-placeholder={placeholder}
      onInput={(e) => emit(e.nativeEvent)}
      onKeyDown={(e) => onKeyDown(blockId, e)}
      onFocus={() => onFocus(blockId)}
      onPaste={(e) => {
        // Pasted images and files become file blocks (handled upstream via a custom event).
        const files = Array.from(e.clipboardData.files ?? []);
        if (files.length && !plain) {
          e.preventDefault();
          el.current?.dispatchEvent(new CustomEvent('eyes-paste-files', { detail: files, bubbles: true }));
          return;
        }
        // Paste as plain text; multi-line text becomes several blocks (handled upstream via custom event).
        e.preventDefault();
        const text = e.clipboardData.getData('text/plain');
        if (!plain && (text.includes('\n') || clipFor(text))) {
          el.current?.dispatchEvent(new CustomEvent('eyes-paste-lines', { detail: text, bubbles: true }));
          return;
        }
        document.execCommand('insertText', false, text);
      }}
    />
  );
});

