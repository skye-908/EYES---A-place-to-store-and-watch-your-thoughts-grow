import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Block, BlockType, EyesObject } from '../../db/schema';
import { createObject, setBlocks, updateObject } from '../../db/repo';
import { escapeHtml, htmlToText, sanitizeInline } from '../../lib/sanitize';
import { useSpace } from '../../state/space';
import { openObject } from '../../state/router';
import { useUI } from '../../state/ui';
import { EmojiPicker, Icon, MenuList, ObjIcon, Popover, anchorOf, usePopover, type Anchor, type MenuItem } from '../common';
import { openProps } from '../ObjectOpen';
import {
  caretAtEnd,
  caretAtStart,
  caretOffset,
  caretOnEdgeLine,
  caretRect,
  deleteBeforeCaret,
  insertHtmlAtCaret,
  placeCaret,
  splitAtCaret,
  textBeforeCaret,
} from './caret';
import {
  LIST_TYPES,
  MARKDOWN_SHORTCUTS,
  PLACEHOLDER,
  SLASH_ITEMS,
  TEXTLIKE,
  filterSlash,
  hiddenBlockIds,
  listNumber,
  mkBlock,
  type SlashItem,
} from './blockTypes';
import { SetView } from '../sets/SetView';

// ---------------------------------------------------------------- editable

interface EditableProps {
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
const Editable = memo(function Editable({ html, plain, className, placeholder, blockId, onChange, onKeyDown, onFocus }: EditableProps) {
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

// ---------------------------------------------------------------- editor

interface SlashState {
  blockId: string;
  start: number;
  prefix: number;
  anchor: Anchor;
  index: number;
  query: string;
}

export function BlockEditor({ obj, autoFocus }: { obj: EyesObject; autoFocus?: boolean }) {
  const space = useSpace();
  const pickObject = useUI((s) => s.pickObject);
  const [blocks, setLocal] = useState<Block[]>(obj.blocks);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ id: string; at: 'start' | 'end' | number } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const lastSaved = useRef(JSON.stringify(obj.blocks));
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const blockMenu = usePopover();
  const [menuBlockId, setMenuBlockId] = useState<string | null>(null);
  const iconPop = usePopover();
  const [iconBlockId, setIconBlockId] = useState<string | null>(null);
  const isNote = space.typeOf(obj)?.layout === 'note';

  // ---- persistence

  const flush = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const clean = blocksRef.current.map((b) => (b.type === 'code' ? b : { ...b, text: sanitizeInline(b.text) }));
    const json = JSON.stringify(clean);
    if (json === lastSaved.current) return;
    lastSaved.current = json;
    if (isNote) {
      // Notes have no title: their name is the first line of text.
      const first = clean.find((b) => htmlToText(b.text).trim());
      void updateObject(obj.id, { blocks: clean, name: first ? htmlToText(first.text).trim().slice(0, 80) : '' });
    } else {
      void setBlocks(obj.id, clean);
    }
  }, [obj.id, isNote]);

  const commit = useCallback(
    (next: Block[], focus?: { id: string; at: 'start' | 'end' | number }) => {
      if (focus) pendingFocus.current = focus;
      blocksRef.current = next;
      setLocal(next);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(flush, 350);
    },
    [flush],
  );

  // Save when leaving the page or the app goes to background.
  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, [flush]);

  // Pick up changes made elsewhere (another window, an import) when we have nothing pending.
  useEffect(() => {
    const incoming = JSON.stringify(obj.blocks);
    if (incoming !== lastSaved.current && !saveTimer.current) {
      lastSaved.current = incoming;
      setLocal(obj.blocks);
    }
  }, [obj.blocks]);

  useLayoutEffect(() => {
    const f = pendingFocus.current;
    if (!f) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-block-id="${f.id}"]`);
    if (el) {
      pendingFocus.current = null;
      placeCaret(el, f.at);
    }
  });

  useEffect(() => {
    if (!autoFocus) return;
    const first = blocksRef.current.find((b) => TEXTLIKE.includes(b.type));
    if (first) pendingFocus.current = { id: first.id, at: 'end' };
    setLocal((b) => [...b]);
  }, [autoFocus]);

  // ---- helpers

  const indexOf = (id: string) => blocksRef.current.findIndex((b) => b.id === id);
  const elOf = (id: string) => rootRef.current?.querySelector<HTMLElement>(`[data-block-id="${id}"]`) ?? null;

  const patchBlock = useCallback(
    (id: string, patch: Partial<Block>, focus?: { id: string; at: 'start' | 'end' | number }) => {
      commit(
        blocksRef.current.map((b) => (b.id === id ? { ...b, ...patch } : b)),
        focus,
      );
    },
    [commit],
  );

  const insertAfter = useCallback(
    (id: string | null, block: Block, focusAt: 'start' | 'end' | null = 'start') => {
      const list = [...blocksRef.current];
      const i = id ? list.findIndex((b) => b.id === id) : list.length - 1;
      list.splice(i + 1, 0, block);
      commit(list, focusAt && TEXTLIKE.includes(block.type) ? { id: block.id, at: focusAt } : undefined);
    },
    [commit],
  );

  const removeBlock = useCallback(
    (id: string) => {
      const list = blocksRef.current;
      const i = list.findIndex((b) => b.id === id);
      let next = list.filter((b) => b.id !== id);
      let focus: { id: string; at: 'end' } | undefined;
      const prev = next.slice(0, i).reverse().find((b) => TEXTLIKE.includes(b.type));
      if (prev) focus = { id: prev.id, at: 'end' };
      if (next.length === 0) {
        const fresh = mkBlock();
        next = [fresh];
        focus = { id: fresh.id, at: 'end' };
      }
      commit(next, focus);
    },
    [commit],
  );

  const moveBlock = useCallback(
    (id: string, targetId: string, after: boolean) => {
      if (id === targetId) return;
      const list = [...blocksRef.current];
      const i = list.findIndex((b) => b.id === id);
      const baseIndent = list[i].indent ?? 0;
      // Move the block together with its nested children.
      let end = i + 1;
      while (end < list.length && (list[end].indent ?? 0) > baseIndent) end++;
      const chunk = list.splice(i, end - i);
      if (chunk.some((b) => b.id === targetId)) return;
      let j = list.findIndex((b) => b.id === targetId);
      if (after) {
        const tIndent = list[j].indent ?? 0;
        j++;
        while (j < list.length && (list[j].indent ?? 0) > tIndent) j++;
      }
      list.splice(j, 0, ...chunk);
      commit(list);
    },
    [commit],
  );

  const turnInto = useCallback(
    (id: string, type: BlockType) => {
      const b = blocksRef.current.find((x) => x.id === id);
      if (!b) return;
      if (type === 'divider') {
        const fresh = mkBlock();
        const list = blocksRef.current.flatMap((x) => (x.id === id ? [{ ...x, type, text: '' }, fresh] : [x]));
        commit(list, { id: fresh.id, at: 'start' });
        return;
      }
      const patch: Partial<Block> = { type };
      if (type === 'callout' && !b.icon) patch.icon = '💡';
      if (type === 'code') patch.text = escapeHtml(htmlToText(b.text));
      if (!LIST_TYPES.includes(type)) patch.indent = 0;
      patchBlock(id, patch, { id, at: 'end' });
    },
    [commit, patchBlock],
  );

  // ---- slash menu

  const slashItems = useMemo(() => (slash ? filterSlash(slash.query) : []), [slash]);

  const closeSlash = () => setSlash(null);

  const openSlash = (blockId: string, start: number, prefix: number) => {
    const r = caretRect();
    const a = r ? { x: r.left, y: r.top, w: r.width, h: r.height || 20 } : anchorOf(elOf(blockId));
    setSlash({ blockId, start, prefix, anchor: a, index: 0, query: '' });
  };

  const runSlash = (item: SlashItem) => {
    const s = slashRef.current;
    setSlash(null);
    if (!s) return;
    const el = elOf(s.blockId);
    if (!el) return;
    const off = caretOffset(el);
    deleteBeforeCaret(el, Math.max(0, off - s.start) + s.prefix);
    const html = el.innerHTML;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    const empty = !htmlToText(html).trim();
    const id = s.blockId;

    if (item.type) {
      if (empty) turnInto(id, item.type);
      else if (item.type === 'divider') insertAfter(id, mkBlock('divider'), null);
      else insertAfter(id, mkBlock(item.type, '', item.type === 'callout' ? { icon: '💡' } : {}));
      return;
    }
    const replaceOrInsert = (block: Block) => {
      if (empty) {
        const list = blocksRef.current.map((b) => (b.id === id ? { ...block, id } : b));
        const fresh = mkBlock();
        const i = list.findIndex((b) => b.id === id);
        list.splice(i + 1, 0, fresh);
        commit(list, { id: fresh.id, at: 'start' });
      } else insertAfter(id, block, null);
    };
    switch (item.action) {
      case 'link':
        pickObject('連結到物件', (target) => replaceOrInsert(mkBlock('link', '', { targetId: target })));
        break;
      case 'inlineSet':
        pickObject('選擇集合查詢或收藏集', (target) => replaceOrInsert(mkBlock('set', '', { targetId: target })));
        break;
      case 'newCollection':
      case 'newSet': {
        const t = space.types.get(`${space.space.id}:type:${item.action === 'newSet' ? 'set' : 'collection'}`);
        if (!t) return;
        void createObject(space.space.id, t.id).then((o) => {
          replaceOrInsert(mkBlock('set', '', { targetId: o.id }));
          flush();
        });
        break;
      }
      case 'newPage': {
        const pageType = space.types.get(`${space.space.id}:type:page`);
        if (!pageType) return;
        void createObject(space.space.id, pageType.id).then((o) => {
          replaceOrInsert(mkBlock('link', '', { targetId: o.id }));
          flush();
          openObject(o.id);
        });
        break;
      }
      case 'mention':
        startMention(id, caretOffset(el), false);
        break;
    }
  };

  // ---- mention

  const startMention = (blockId: string, offset: number, removeAt: boolean) => {
    pickObject('提及物件', (target) => {
      const el = elOf(blockId);
      if (!el) return;
      placeCaret(el, offset);
      if (removeAt) deleteBeforeCaret(el, 1);
      const name = space.objects.get(target)?.name || '未命名';
      insertHtmlAtCaret(`<span data-mention="${target}" contenteditable="false">${escapeHtml(name)}</span>&nbsp;`);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  // ---- typing

  const onChange = useCallback(
    (id: string, html: string) => {
      const list = blocksRef.current;
      const b = list.find((x) => x.id === id);
      if (!b) return;
      // Markdown shortcuts at the start of a text block.
      if (b.type === 'text') {
        const el = elOf(id);
        const before = el ? textBeforeCaret(el) : '';
        for (const [re, type] of MARKDOWN_SHORTCUTS) {
          if (re.test(before.replace(/\u00a0/g, ' ')) && el && caretOffset(el) === before.length) {
            deleteBeforeCaret(el, before.length);
            const rest = type === 'code' ? escapeHtml(el.innerText) : el.innerHTML;
            const next = blocksRef.current.map((x) => (x.id === id ? { ...x, text: rest } : x));
            blocksRef.current = next;
            turnInto(id, type);
            return;
          }
        }
      }
      // Slash menu tracking.
      const s = slashRef.current;
      if (s && s.blockId === id) {
        const el = elOf(id);
        const off = el ? caretOffset(el) : 0;
        const q = el ? (el.textContent ?? '').slice(s.start, off) : '';
        if (off < s.start || q.length > 24 || /\s\s/.test(q) || (q.length > 2 && filterSlash(q).length === 0)) setSlash(null);
        else setSlash({ ...s, query: q, index: 0 });
      }
      commit(list.map((x) => (x.id === id ? { ...x, text: html } : x)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit, turnInto],
  );

  const onKeyDown = useCallback(
    (id: string, e: ReactKeyboardEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      const list = blocksRef.current;
      const i = list.findIndex((b) => b.id === id);
      const b = list[i];
      if (!b) return;
      const mod = e.ctrlKey || e.metaKey;

      const s = slashRef.current;
      if (s) {
        const items = filterSlash(s.query);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const d = e.key === 'ArrowDown' ? 1 : -1;
          setSlash({ ...s, index: (s.index + d + items.length) % Math.max(1, items.length) });
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          if (items[s.index]) runSlash(items[s.index]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlash(null);
          return;
        }
      }

      if (e.key === '/' && !mod && b.type !== 'code') {
        const off = caretOffset(el);
        const prevChar = (el.textContent ?? '').charAt(off - 1);
        if (off === 0 || /\s/.test(prevChar)) setTimeout(() => openSlash(id, off + 1, 1), 0);
        return;
      }
      if (e.key === '@' && b.type !== 'code') {
        const off = caretOffset(el) + 1;
        setTimeout(() => startMention(id, off, true), 0);
        return;
      }

      if (mod && !e.shiftKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]!);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        document.execCommand('strikeThrough');
        return;
      }
      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        wrapCode();
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        if (b.type === 'code' && !mod) return; // newline inside code
        e.preventDefault();
        const isEmpty = !el.textContent;
        if (isEmpty && LIST_TYPES.includes(b.type)) {
          // Enter on an empty list item: outdent, then leave the list.
          if ((b.indent ?? 0) > 0) patchBlock(id, { indent: (b.indent ?? 0) - 1 }, { id, at: 'start' });
          else patchBlock(id, { type: 'text' }, { id, at: 'start' });
          return;
        }
        const [before, after] = b.type === 'code' ? [b.text, ''] : splitAtCaret(el);
        const nextType: BlockType = LIST_TYPES.includes(b.type) ? (b.type === 'toggle' ? 'text' : b.type) : 'text';
        const fresh = mkBlock(nextType, after, {
          indent: b.type === 'toggle' ? (b.indent ?? 0) + 1 : b.indent,
        });
        if (b.type === 'toggle' && b.collapsed) fresh.indent = b.indent;
        const next = [...list];
        next[i] = { ...b, text: before };
        // Pressing Enter at the very start of a non-empty block inserts an empty block above.
        if (!before && after && b.type !== 'code') {
          next[i] = mkBlock(b.type === 'toggle' ? 'text' : b.type, '', { indent: b.indent });
          next.splice(i + 1, 0, { ...b, text: after });
          commit(next, { id: b.id, at: 'start' });
          return;
        }
        next.splice(i + 1, 0, fresh);
        commit(next, { id: fresh.id, at: 'start' });
        return;
      }

      if (e.key === 'Backspace' && caretAtStart(el)) {
        e.preventDefault();
        if (b.type !== 'text') {
          patchBlock(id, { type: 'text', indent: LIST_TYPES.includes(b.type) ? b.indent : 0 }, { id, at: 'start' });
          return;
        }
        if ((b.indent ?? 0) > 0) {
          patchBlock(id, { indent: (b.indent ?? 0) - 1 }, { id, at: 'start' });
          return;
        }
        if (i === 0) return;
        const prev = list[i - 1];
        if (!TEXTLIKE.includes(prev.type)) {
          // Delete a divider / link card above.
          commit(list.filter((x) => x.id !== prev.id), { id, at: 'start' });
          return;
        }
        const prevLen = htmlToText(prev.text).length;
        const merged = prev.type === 'code' ? prev.text + escapeHtml(el.textContent ?? '') : prev.text + el.innerHTML;
        commit(
          list.filter((x) => x.id !== id).map((x) => (x.id === prev.id ? { ...x, text: merged } : x)),
          { id: prev.id, at: prevLen },
        );
        return;
      }

      if (e.key === 'Delete' && caretAtEnd(el) && i < list.length - 1) {
        const next = list[i + 1];
        if (!TEXTLIKE.includes(next.type)) return;
        e.preventDefault();
        const len = htmlToText(b.text).length;
        commit(
          list.filter((x) => x.id !== next.id).map((x) => (x.id === id ? { ...x, text: el.innerHTML + next.text } : x)),
          { id, at: len },
        );
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        const cur = b.indent ?? 0;
        const prevIndent = i > 0 ? (list[i - 1].indent ?? 0) : -1;
        const nextIndent = e.shiftKey ? Math.max(0, cur - 1) : Math.min(4, prevIndent + 1, cur + 1);
        if (nextIndent !== cur) patchBlock(id, { indent: nextIndent }, { id, at: caretOffset(el) });
        return;
      }

      if ((e.key === 'ArrowUp' && caretOnEdgeLine(el, 'first')) || (e.key === 'ArrowLeft' && caretAtStart(el))) {
        const hidden = hiddenBlockIds(list);
        const prev = list.slice(0, i).reverse().find((x) => TEXTLIKE.includes(x.type) && !hidden.has(x.id));
        if (prev) {
          e.preventDefault();
          const pel = elOf(prev.id);
          if (pel) placeCaret(pel, 'end');
        } else if (e.key === 'ArrowUp') {
          const title = rootRef.current?.closest('.page')?.querySelector<HTMLElement>('.title-input');
          if (title) {
            e.preventDefault();
            placeCaret(title, 'end');
          }
        }
        return;
      }
      if ((e.key === 'ArrowDown' && caretOnEdgeLine(el, 'last')) || (e.key === 'ArrowRight' && caretAtEnd(el))) {
        const hidden = hiddenBlockIds(list);
        const next = list.slice(i + 1).find((x) => TEXTLIKE.includes(x.type) && !hidden.has(x.id));
        if (next) {
          e.preventDefault();
          const nel = elOf(next.id);
          if (nel) placeCaret(nel, 'start');
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit, patchBlock],
  );

  const onFocus = useCallback((id: string) => setFocusedId(id), []);

  // Multi-line paste → one block per line.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onPasteLines = (ev: Event) => {
      const text = (ev as CustomEvent<string>).detail;
      const target = ev.target as HTMLElement;
      const id = target.dataset.blockId;
      if (!id) return;
      const lines = text.replace(/\r/g, '').split('\n');
      const [before, after] = splitAtCaret(target);
      const list = [...blocksRef.current];
      const i = list.findIndex((b) => b.id === id);
      const b = list[i];
      list[i] = { ...b, text: before + escapeHtml(lines[0]) };
      const added = lines.slice(1).map((l) => mkBlock(LIST_TYPES.includes(b.type) ? b.type : 'text', escapeHtml(l), { indent: b.indent }));
      const last = added[added.length - 1];
      const lastLen = htmlToText(last.text).length;
      last.text += after;
      list.splice(i + 1, 0, ...added);
      commit(list, { id: last.id, at: lastLen });
    };
    root.addEventListener('eyes-paste-lines', onPasteLines);
    return () => root.removeEventListener('eyes-paste-lines', onPasteLines);
  }, [commit]);

  // ---- render

  const hidden = useMemo(() => hiddenBlockIds(blocks), [blocks]);
  const menuBlock = blocks.find((b) => b.id === menuBlockId);

  const blockMenuItems = (b: Block): (MenuItem | 'sep')[] => {
    const i = indexOf(b.id);
    const items: (MenuItem | 'sep')[] = [];
    if (TEXTLIKE.includes(b.type)) {
      for (const it of SLASH_ITEMS.filter((x) => x.type && x.type !== 'divider')) {
        items.push({ label: it.label, icon: it.icon, checked: b.type === it.type, onClick: () => turnInto(b.id, it.type!) });
      }
      items.push('sep');
    }
    items.push(
      { label: '上移', icon: 'back', onClick: () => i > 0 && moveBlock(b.id, blocks[i - 1].id, false) },
      { label: '下移', icon: 'forward', onClick: () => i < blocks.length - 1 && moveBlock(b.id, blocks[i + 1].id, true) },
      {
        label: '複製區塊',
        icon: 'copy',
        onClick: () => insertAfter(b.id, { ...b, id: mkBlock().id }, null),
      },
      { label: '刪除', icon: 'bin', danger: true, onClick: () => removeBlock(b.id) },
    );
    return items;
  };

  const onBlankClick = () => {
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'text' && !htmlToText(last.text)) {
      const el = elOf(last.id);
      if (el) placeCaret(el, 'end');
    } else insertAfter(last?.id ?? null, mkBlock());
  };

  return (
    <div
      className="editor"
      ref={rootRef}
      onClick={(e) => {
        const m = (e.target as HTMLElement).closest<HTMLElement>('[data-mention]');
        if (m?.dataset.mention) openObject(m.dataset.mention);
      }}
    >
      {blocks.map((b, i) => {
        if (hidden.has(b.id)) return null;
        const indent = b.indent ?? 0;
        const isDrop = dropAt?.id === b.id;
        return (
          <div
            key={b.id}
            className={`block-row t-${b.type} ${isDrop ? (dropAt.after ? 'drop-after' : 'drop-before') : ''} ${dragId === b.id ? 'dragging' : ''}`}
            style={{ paddingLeft: indent * 26 }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              setDropAt({ id: b.id, after: e.clientY > r.top + r.height / 2 });
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragId && dropAt) moveBlock(dragId, dropAt.id, dropAt.after);
              setDragId(null);
              setDropAt(null);
            }}
          >
            <div className="block-handles" style={{ left: indent * 26 - 52 }}>
              <button
                className="handle-btn"
                title="新增區塊"
                aria-label="新增區塊"
                onClick={() => {
                  const fresh = mkBlock();
                  insertAfter(b.id, fresh);
                  setTimeout(() => openSlash(fresh.id, 0, 0), 30);
                }}
              >
                <Icon name="plus" size={14} />
              </button>
              <button
                className="handle-btn"
                title="拖曳移動，點擊開啟選單"
                aria-label="區塊選單"
                draggable
                onDragStart={(e) => {
                  setDragId(b.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', b.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropAt(null);
                }}
                onClick={(e) => {
                  setMenuBlockId(b.id);
                  blockMenu.open(e);
                }}
              >
                <Icon name="drag" size={14} />
              </button>
            </div>
            <BlockBody
              block={b}
              index={i}
              blocks={blocks}
              focused={focusedId === b.id}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onFocus={onFocus}
              patchBlock={patchBlock}
              onIconClick={(e) => {
                setIconBlockId(b.id);
                iconPop.open(e);
              }}
              onRemove={() => removeBlock(b.id)}
            />
          </div>
        );
      })}
      <div className="editor-tail" onClick={onBlankClick} />

      {slash && slashItems.length > 0 && (
        <SlashMenu items={slashItems} index={slash.index} anchor={slash.anchor} onPick={runSlash} onClose={closeSlash} onHover={(index) => setSlash({ ...slash, index })} />
      )}
      {blockMenu.anchor && menuBlock && (
        <Popover anchor={blockMenu.anchor} onClose={blockMenu.close} width={220}>
          <MenuList items={blockMenuItems(menuBlock)} onClose={blockMenu.close} />
        </Popover>
      )}
      {iconPop.anchor && iconBlockId && (
        <Popover anchor={iconPop.anchor} onClose={iconPop.close} width={300}>
          <EmojiPicker
            onPick={(icon) => {
              patchBlock(iconBlockId, { icon });
              iconPop.close();
            }}
          />
        </Popover>
      )}
      <FormatBar root={rootRef} />
      <MobileBar
        focusedId={focusedId}
        root={rootRef}
        onSlash={() => {
          if (!focusedId) return;
          const el = elOf(focusedId);
          if (!el) return;
          const off = caretOffset(el);
          openSlash(focusedId, off, 0);
        }}
        onIndent={(d) => {
          if (!focusedId) return;
          const b = blocksRef.current.find((x) => x.id === focusedId);
          const el = elOf(focusedId);
          if (!b || !el) return;
          patchBlock(focusedId, { indent: Math.max(0, Math.min(4, (b.indent ?? 0) + d)) }, { id: focusedId, at: caretOffset(el) });
        }}
        onTodo={() => {
          if (!focusedId) return;
          const b = blocksRef.current.find((x) => x.id === focusedId);
          if (b) turnInto(focusedId, b.type === 'todo' ? 'text' : 'todo');
        }}
        onMention={() => {
          if (!focusedId) return;
          const el = elOf(focusedId);
          if (el) startMention(focusedId, caretOffset(el), false);
        }}
      />
    </div>
  );

  function wrapCode() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    insertHtmlAtCaret(`<code>${escapeHtml(sel.toString())}</code>`);
    const el = (sel.anchorNode?.parentElement as HTMLElement | null)?.closest<HTMLElement>('.editable');
    el?.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

// ---------------------------------------------------------------- block body

function BlockBody({
  block: b,
  index,
  blocks,
  focused,
  onChange,
  onKeyDown,
  onFocus,
  patchBlock,
  onIconClick,
  onRemove,
}: {
  block: Block;
  index: number;
  blocks: Block[];
  focused: boolean;
  onChange: EditableProps['onChange'];
  onKeyDown: EditableProps['onKeyDown'];
  onFocus: EditableProps['onFocus'];
  patchBlock: (id: string, patch: Partial<Block>) => void;
  onIconClick: (e: { currentTarget: Element }) => void;
  onRemove: () => void;
}) {
  const placeholder = PLACEHOLDER[b.type] ?? (focused ? '輸入 / 叫出指令，@ 提及物件' : '');
  const editable = (cls = '') => (
    <Editable
      html={b.text}
      plain={b.type === 'code'}
      className={`b-${b.type} ${cls}`}
      placeholder={placeholder}
      blockId={b.id}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    />
  );
  switch (b.type) {
    case 'bullet':
      return (
        <div className="block-line">
          <span className="marker bullet">{['•', '◦', '▪'][(b.indent ?? 0) % 3]}</span>
          {editable()}
        </div>
      );
    case 'numbered':
      return (
        <div className="block-line">
          <span className="marker number">{listNumber(blocks, index)}.</span>
          {editable()}
        </div>
      );
    case 'todo':
      return (
        <div className={`block-line ${b.checked ? 'checked' : ''}`}>
          <button
            className={`checkbox ${b.checked ? 'on' : ''}`}
            role="checkbox"
            aria-checked={!!b.checked}
            onClick={() => patchBlock(b.id, { checked: !b.checked })}
          >
            {b.checked && <Icon name="check" size={12} />}
          </button>
          {editable()}
        </div>
      );
    case 'toggle':
      return (
        <div className="block-line">
          <button className={`marker toggle-btn ${b.collapsed ? '' : 'open'}`} onClick={() => patchBlock(b.id, { collapsed: !b.collapsed })} aria-label="展開/收合">
            <Icon name="chevron" size={14} />
          </button>
          {editable()}
        </div>
      );
    case 'callout':
      return (
        <div className="callout">
          <button className="callout-icon" onClick={onIconClick}>
            {b.icon || '💡'}
          </button>
          {editable()}
        </div>
      );
    case 'code':
      return <div className="code-wrap">{editable('mono')}</div>;
    case 'divider':
      return (
        <div className="divider-wrap" tabIndex={0} onKeyDown={(e) => (e.key === 'Backspace' || e.key === 'Delete') && onRemove()}>
          <hr />
        </div>
      );
    case 'link':
      return <LinkCard targetId={b.targetId} />;
    case 'set':
      return <InlineSet targetId={b.targetId} />;
    default:
      return editable();
  }
}

function LinkCard({ targetId }: { targetId?: string }) {
  const { objects, typeOf } = useSpace();
  const o = targetId ? objects.get(targetId) : undefined;
  if (!o) return <div className="link-card missing">已刪除的物件</div>;
  const type = typeOf(o);
  return (
    <button className={`link-card ${o.isArchived ? 'archived' : ''}`} {...openProps(o.id)} contentEditable={false}>
      <ObjIcon obj={o} type={type} size={22} />
      <span className="link-main">
        <span className="link-name">{o.name || '未命名'}</span>
        {o.description && <span className="link-desc">{o.description}</span>}
      </span>
      <span className="link-type">{type?.name}</span>
    </button>
  );
}

function InlineSet({ targetId }: { targetId?: string }) {
  const { objects, typeOf } = useSpace();
  const o = targetId ? objects.get(targetId) : undefined;
  const layout = o ? typeOf(o)?.layout : undefined;
  if (!o || (layout !== 'set' && layout !== 'collection')) return <LinkCard targetId={targetId} />;
  return (
    <div className="inline-set" contentEditable={false}>
      <div className="inline-set-title">
        <ObjIcon obj={o} type={typeOf(o)} />
        <InlineSetName id={o.id} name={o.name} placeholder={typeOf(o)?.layout === 'set' ? '未命名集合查詢' : '未命名收藏集'} />
        <button className="icon-btn small" aria-label="開啟完整頁面" title="開啟完整頁面" {...openProps(o.id)}>
          <Icon name="open" size={15} />
        </button>
      </div>
      <SetView obj={o} embedded />
    </div>
  );
}

/** The inline set's own name, editable in place. */
function InlineSetName({ id, name, placeholder }: { id: string; name: string; placeholder: string }) {
  const [v, setV] = useState(name);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setV(name);
  }, [name]);
  const save = () => {
    editing.current = false;
    if (v !== name) void updateObject(id, { name: v });
  };
  return (
    <input
      className="inline-set-name"
      value={v}
      placeholder={placeholder}
      aria-label="內嵌集合名稱"
      onFocus={() => (editing.current = true)}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

// ---------------------------------------------------------------- slash menu

function SlashMenu({
  items,
  index,
  anchor,
  onPick,
  onClose,
  onHover,
}: {
  items: SlashItem[];
  index: number;
  anchor: Anchor;
  onPick: (i: SlashItem) => void;
  onClose: () => void;
  onHover: (i: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  let lastGroup = '';
  return (
    <Popover anchor={anchor} onClose={onClose} width={280} className="slash" backClose={false}>
      <div className="menu" ref={listRef} onMouseDown={(e) => e.preventDefault()}>
        {items.map((it, i) => {
          const header = it.group !== lastGroup ? it.group : null;
          lastGroup = it.group;
          return (
            <div key={it.id}>
              {header && <div className="menu-header">{header}</div>}
              <button className={`menu-item slash-item ${i === index ? 'active' : ''}`} onMouseEnter={() => onHover(i)} onClick={() => onPick(it)}>
                <span className="slash-icon">{it.icon}</span>
                <span className="grow">{it.label}</span>
                <span className="hint">{it.hint}</span>
              </button>
            </div>
          );
        })}
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------- format bar

function FormatBar({ root }: { root: React.RefObject<HTMLDivElement | null> }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return setPos(null);
      const r = sel.getRangeAt(0);
      const host = (r.commonAncestorContainer.nodeType === 1 ? (r.commonAncestorContainer as Element) : r.commonAncestorContainer.parentElement)?.closest('.editable');
      if (!host || !root.current?.contains(host) || host.classList.contains('b-code')) return setPos(null);
      const rect = r.getBoundingClientRect();
      setPos({ x: rect.left + rect.width / 2, y: rect.top });
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [root]);
  if (!pos) return null;
  const run = (cmd: string, arg?: string) => document.execCommand(cmd, false, arg);
  const btn = (label: string, title: string, fn: () => void, cls = '') => (
    <button
      className={`fmt-btn ${cls}`}
      title={title}
      onMouseDown={(e) => {
        e.preventDefault();
        fn();
      }}
    >
      {label}
    </button>
  );
  return (
    <div className="format-bar" style={{ left: Math.max(8, Math.min(pos.x - 120, window.innerWidth - 248)), top: Math.max(8, pos.y - 46) }}>
      {btn('B', '粗體 Ctrl+B', () => run('bold'), 'b')}
      {btn('I', '斜體 Ctrl+I', () => run('italic'), 'i')}
      {btn('U', '底線 Ctrl+U', () => run('underline'), 'u')}
      {btn('S', '刪除線 Ctrl+Shift+S', () => run('strikeThrough'), 's')}
      {btn('</>', '行內程式碼 Ctrl+E', () => {
        const sel = window.getSelection();
        if (!sel) return;
        const text = sel.toString();
        run('insertHTML', `<code>${escapeHtml(text)}</code>`);
      })}
      {btn('🔗', '連結', () => {
        const url = window.prompt('連結網址', 'https://');
        if (url && /^(https?:|mailto:|tel:)/.test(url)) run('createLink', url);
      })}
      {btn('✕', '清除格式', () => run('removeFormat'))}
    </div>
  );
}

// ---------------------------------------------------------------- mobile toolbar

function MobileBar({
  focusedId,
  root,
  onSlash,
  onIndent,
  onTodo,
  onMention,
}: {
  focusedId: string | null;
  root: React.RefObject<HTMLDivElement | null>;
  onSlash: () => void;
  onIndent: (d: 1 | -1) => void;
  onTodo: () => void;
  onMention: () => void;
}) {
  const [active, setActive] = useState(false);
  const [bottom, setBottom] = useState(0);
  useEffect(() => {
    const onFocus = () => {
      const a = document.activeElement;
      setActive(!!a && !!root.current?.contains(a) && a.classList.contains('editable'));
    };
    const vv = window.visualViewport;
    const onVV = () => vv && setBottom(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    const onBlur = () => setTimeout(onFocus, 50);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    vv?.addEventListener('resize', onVV);
    vv?.addEventListener('scroll', onVV);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onBlur);
      vv?.removeEventListener('resize', onVV);
      vv?.removeEventListener('scroll', onVV);
    };
  }, [root]);
  useEffect(() => {
    document.body.classList.toggle('editing', active);
    return () => document.body.classList.remove('editing');
  }, [active]);
  if (!active || !focusedId) return null;
  const btn = (label: string, aria: string, fn: () => void) => (
    <button
      aria-label={aria}
      onMouseDown={(e) => e.preventDefault()}
      onTouchEnd={(e) => {
        e.preventDefault();
        fn();
      }}
      onClick={fn}
    >
      {label}
    </button>
  );
  return (
    <div className="mobile-kbd-bar" style={{ bottom }}>
      {btn('/', '指令選單', onSlash)}
      {btn('☑', '待辦', onTodo)}
      {btn('→', '縮排', () => onIndent(1))}
      {btn('←', '取消縮排', () => onIndent(-1))}
      {btn('B', '粗體', () => document.execCommand('bold'))}
      {btn('I', '斜體', () => document.execCommand('italic'))}
      {btn('@', '提及', onMention)}
      {btn('⌄', '收起鍵盤', () => (document.activeElement as HTMLElement | null)?.blur())}
    </div>
  );
}
