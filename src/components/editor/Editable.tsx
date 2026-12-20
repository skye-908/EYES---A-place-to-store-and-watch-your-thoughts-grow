// One editable rich-text area (a block's text, a table cell, a caption).
import { memo, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { escapeHtml, htmlToText } from '../../lib/sanitize';

// ---------------------------------------------------------------- editable

export interface EditableProps {
  html: string;
  plain?: boolean;
  className: string;
  placeholder: string;
  blockId: string;
  onChange: (id: string, html: string) => void;
  onKeyDown: (id: string, e: ReactKeyboardEvent<HTMLDivElement>) => void;
  onFocus: (id: string) => void;
}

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

  const emit = () => {
    const e = el.current;
    if (!e) return;
    const value = plain ? escapeHtml(e.innerText.replace(/\n$/, '')) : e.innerHTML;
    lastEmitted.current = value;
    e.classList.toggle('empty', !e.textContent);
    onChange(blockId, value);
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
      onInput={emit}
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
        if (!plain && text.includes('\n')) {
          el.current?.dispatchEvent(new CustomEvent('eyes-paste-lines', { detail: text, bubbles: true }));
          return;
        }
        document.execCommand('insertText', false, text);
      }}
    />
  );
});

