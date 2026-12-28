import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { OPTION_COLORS, type Block, type BlockAlign, type BlockType, type EditTodo, type EyesObject, type OptionColor } from '../../db/schema';
import { addRelationToObject, createObject, createRelation, pinToHome, setBlocks, setSmartLink, updateObject } from '../../db/repo';
import { escapeHtml, htmlToText, sanitizeInline } from '../../lib/sanitize';
import { newId } from '../../lib/id';
import { useSpace } from '../../state/space';
import { openObject } from '../../state/router';
import { useUI } from '../../state/ui';
import { useBackClose } from '../../state/backClose';
import { Cover, EmojiPicker, Emo, Icon, MenuIcon, MenuList, ObjIcon, Popover, anchorOf, usePopover, type Anchor, type MenuItem } from '../common';
import { sourceObjects } from '../../lib/query';
import { openProps } from '../ObjectOpen';
import { TabInk, glide } from '../motion';
import { openInNewTab } from '../../state/tabs';
import { isSpanning, useSpanSelect } from './spanSelect';
import { copySelection, pasteInline, touchedEditables, wholeLinks } from './textClipboard';
import { FORMAT_ICON, ProgressValue, ValueEditor } from '../RelationValue';
import { RelationPicker } from '../RelationsPanel';
import {
  caretAtEnd,
  caretAtStart,
  caretOffset,
  caretOnEdgeLine,
  caretRect,
  deleteBeforeCaret,
  insertHtmlAtCaret,
  placeCaret,
  rangeOf,
  splitAtCaret,
  textBeforeCaret,
  textSpan,
} from './caret';
import {
  LIST_TYPES,
  MARKDOWN_SHORTCUTS,
  PLACEHOLDER,
  SLASH_ITEMS,
  TEXTLIKE,
  filterSlash,
  closedToggleItems,
  hiddenBlockIds,
  withToggleItems,
  listNumber,
  mkBlock,
  type SlashItem,
} from './blockTypes';
import { SetView } from '../sets/SetView';
import { Editable, type EditableProps } from './Editable';
import { CODE_EMBEDS } from '../../lib/embeds';
import { suggestLines, type Suggestion } from '../../lib/suggest';
import { ActivityBlock } from '../Activity';
import { BookmarkBlock, EmbedBlock, FileBlock, LatexBlock, ObjectListBlock, ProgressBlock, TableBlock, TocBlock, filesToBlocks, pasteLinesInCell, type Patch } from './blocks';
import { blockViewStore, copyViews } from '../sets/viewStore';
import { appAlert, appChoose, appConfirm, appPair, appPrompt } from '../dialogs';
import { allBlocks, cardShow, doneLater, editTodoName, laterItems, showCardAs, withoutMarks, wordMarks, type CardShow } from '../../lib/blocks';
import { TOOLS, useToolbar, type ToolId } from './toolbar';
import { SharedSection } from '../Shared';
import { TasksSection } from '../Tasks';
import { EditTodosSection, FOCUS_BLOCK_KEY, FOCUS_MARK_KEY, MAX_PINNED } from '../EditTodos';
import { ensureNotifyPermission, localInput } from '../Reminders';
import { clipFor, cloneBlock, copyBlocks, readBlockClip } from './blockClipboard';
import { headingText, parseSmart, smartHits, type SmartHit } from '../../lib/smartLinks';
import { holdWorks } from '../../lib/platform';
import { tx } from '../../i18n';

// ---------------------------------------------------------------- editor

interface DropAt {
  id: string;
  after: boolean;
  side?: 'left' | 'right';
  /** Dragged sideways on its own row: one level in (1) or out (-1). */
  indent?: 1 | -1;
}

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
  const isNote = space.typeOf(obj)?.layout === 'note';
  const save = useCallback(
    (clean: Block[]) => {
      if (isNote) {
        // Notes have no title: their name is the first line of text.
        const first = clean.find((b) => htmlToText(b.text).trim());
        void updateObject(obj.id, { blocks: clean, name: first ? htmlToText(first.text).trim().slice(0, 80) : '' });
      } else {
        void setBlocks(obj.id, clean);
      }
    },
    [obj.id, isNote],
  );
  // Smart fill compares with the newest pages made from the same template
  // (or, for pages that do not know their template, of the same type).
  const peers = useMemo(() => {
    const pool = space.all.filter((o) => o.id !== obj.id && !o.isTemplate && !o.deletedAt && o.typeId === obj.typeId);
    const same = obj.templateId ? pool.filter((o) => o.templateId === obj.templateId) : [];
    return (same.length ? same : pool)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 30)
      .map((o) => o.blocks);
  }, [space.all, obj.id, obj.typeId, obj.templateId]);
  return (
    <EditorObject.Provider value={obj}>
      <BlockList source={obj.blocks} save={save} autoFocus={autoFocus} peers={peers} />
    </EditorObject.Provider>
  );
}

/** The object whose blocks are being edited (relation blocks show its values). */
const EditorObject = createContext<EyesObject | null>(null);
/** A card block's own actions (select, move, delete), added to the card's long-press / right-click menu. */
const CardBlockMenu = createContext<((blockId: string) => (MenuItem | 'sep')[]) | null>(null);

/** Sanitize the inline HTML of blocks, including table cells and blocks inside columns. */
function cleanBlocks(list: Block[]): Block[] {
  return list.map((b) => {
    if (b.type === 'code' || b.type === 'latex' || (b.type === 'embed' && b.processor && CODE_EMBEDS.has(b.processor))) return b;
    const out: Block = { ...b, text: sanitizeInline(b.text) };
    if (b.rows) out.rows = b.rows.map((r) => r.map((c) => sanitizeInline(c)));
    if (b.columns) out.columns = b.columns.map(cleanBlocks);
    return out;
  });
}

/** An editable list of blocks: a page's body, or one column inside a columns block. */
function BlockList({
  source,
  save,
  autoFocus,
  nested,
  peers,
}: {
  source: Block[];
  save: (blocks: Block[]) => void;
  autoFocus?: boolean;
  /** Inside a columns block: no title above, no columns inside. */
  nested?: boolean;
  /** Blocks of similar pages, newest first, for smart fill suggestions. */
  peers?: Block[][];
}) {
  const space = useSpace();
  const editorObj = useContext(EditorObject);
  const showToast = useUI((s) => s.showToast);
  const pickObject = useUI((s) => s.pickObject);
  const smartFill = useUI((s) => s.smartFill);
  const peersRef = useRef(peers);
  peersRef.current = smartFill ? peers : undefined;
  const [suggest, setSuggest] = useState<SuggestState | null>(null);
  const suggestRef = useRef(suggest);
  suggestRef.current = suggest;
  const saveRef = useRef(save);
  saveRef.current = save;
  const [blocks, setLocal] = useState<Block[]>(source);
  const blocksRef = useRef(blocks);
  /** Saved, but the page as saved has not come back from the database yet. */
  const awaitingSave = useRef(false);
  const [checked, recheck] = useState(0);
  blocksRef.current = blocks;
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ id: string; at: 'start' | 'end' | number } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const lastSaved = useRef(JSON.stringify(source));
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [slash, setSlash] = useState<SlashState | null>(null);
  /** A command just ran: "/" and "@" do not open their menus again for a moment (see runSlash). */
  const slashQuietUntil = useRef(0);
  /** A phone keyboard is composing text (an IME). */
  const composing = useRef(false);
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const [dragId, setDragId] = useState<string | null>(null);
  /** Where a dragged block goes: above / below a row, or beside it (side by side, in columns). */
  const [dropAt, setDropAt] = useState<DropAt | null>(null);
  const blockMenu = usePopover();
  const [menuBlockId, setMenuBlockId] = useState<string | null>(null);
  /** The block menu was opened with text selected (or the caret in a linked word): 自動連結 comes first in it. */
  const [menuSmart, setMenuSmart] = useState<{ range: Range; linked: boolean } | null>(null);
  /** Selection mode (a two-second long-press, or 選取 in the block menu): the selected blocks; null when off. */
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const selectedRef = useRef(selected);
  const stylePop = usePopover();
  const morePop = usePopover();
  selectedRef.current = selected;
  const iconPop = usePopover();
  const [iconBlockId, setIconBlockId] = useState<string | null>(null);
  const [relPick, setRelPick] = useState<{ anchor: Anchor; pick: (key: string) => void } | null>(null);

  // ---- persistence

  const flush = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const clean = cleanBlocks(blocksRef.current);
    const json = JSON.stringify(clean);
    if (json === lastSaved.current) return;
    lastSaved.current = json;
    awaitingSave.current = true;
    saveRef.current(clean);
  }, []);

  const commit = useCallback(
    (next: Block[], focus?: { id: string; at: 'start' | 'end' | number }) => {
      if (focus) pendingFocus.current = focus;
      blocksRef.current = next;
      setLocal(next);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(flush, nested ? 0 : 350);
    },
    [flush, nested],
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
    const incoming = JSON.stringify(source);
    if (incoming === lastSaved.current) {
      awaitingSave.current = false;
      return;
    }
    if (saveTimer.current) return;
    if (awaitingSave.current) {
      // Our own save has not come back yet: this is the page from before it (another change
      // of the page, a property say, arrived first). Taking it would undo what was just
      // written. If the save does not come back as sent, look again in a while.
      const t = window.setTimeout(() => {
        awaitingSave.current = false;
        recheck((n) => n + 1);
      }, 2000);
      return () => clearTimeout(t);
    }
    lastSaved.current = incoming;
    setLocal(source);
  }, [source, checked]);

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

  /** A new empty line at `index`, with the caret in it. */
  const insertLineAt = (index: number) => {
    const list = blocksRef.current;
    const at = Math.max(0, Math.min(index, list.length));
    const line = mkBlock('text', '', at < list.length && list[at].indent ? { indent: list[at].indent } : {});
    const next = [...list];
    next.splice(at, 0, line);
    commit(next, { id: line.id, at: 'start' });
  };

  // Enter in the page's title: a new first line (or the empty one already there).
  useEffect(() => {
    if (nested || !editorObj) return;
    const onTitleEnter = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== editorObj.id) return;
      const first = blocksRef.current[0];
      const blank = (h: string) => !h.replace(/<br\s*\/?>|&nbsp;/g, ' ').replace(/<[^>]*>/g, '').trim();
      if (first && first.type === 'text' && blank(first.text) && !first.indent) {
        pendingFocus.current = { id: first.id, at: 'start' };
        setLocal((b) => [...b]);
      } else insertLineAt(0);
    };
    window.addEventListener('eyes:title-enter', onTitleEnter);
    return () => window.removeEventListener('eyes:title-enter', onTitleEnter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nested, editorObj?.id]);
  /** A property shown in the page is one of the page's own (in its 屬性 panel, in sets' columns). */
  const addToPage = async (key: string) => {
    const o = editorObj && space.objects.get(editorObj.id);
    const rel = space.relations.get(key);
    // Read from the database (this render's copy can be stale: two added in a row).
    if (o && !rel?.readonly && !(space.typeOf(o)?.relationKeys ?? []).includes(key)) await addRelationToObject(o.id, key);
  };

  const elOf = (id: string) => rootRef.current?.querySelector<HTMLElement>(`[data-block-id="${id}"]`) ?? null;

  const patchBlock = useCallback(
    (id: string, patch: Partial<Block> | ((b: Block) => Partial<Block>), focus?: { id: string; at: 'start' | 'end' | number }) => {
      commit(
        blocksRef.current.map((b) => (b.id === id ? { ...b, ...(typeof patch === 'function' ? patch(b) : patch) } : b)),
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
      if (type === 'quote' || type === 'h1' || type === 'h2' || type === 'h3' || type === 'code') patch.align = type === 'code' ? undefined : b.align;
      if (type === 'code') patch.text = escapeHtml(htmlToText(b.text));
      if (!LIST_TYPES.includes(type)) patch.indent = 0;
      patchBlock(id, patch, { id, at: 'end' });
    },
    [commit, patchBlock],
  );

  // ---- slash menu

  const slashItems = useMemo(() => (slash ? filterSlash(slash.query, nested) : []), [slash, nested]);

  const closeSlash = () => setSlash(null);

  const openSlash = (blockId: string, start: number, prefix: number) => {
    const r = caretRect();
    const a = r ? { x: r.left, y: r.top, w: r.width, h: r.height || 20 } : anchorOf(elOf(blockId));
    // Text typed since the "/" (a fast keyboard can send it before the menu opens) is already the query.
    const el = elOf(blockId);
    const query = el && start > 0 ? (el.textContent ?? '').slice(start, Math.max(start, caretOffset(el))) : '';
    setSlash({ blockId, start, prefix, anchor: a, index: 0, query });
  };

  const runSlash = (item: SlashItem) => {
    const s = slashRef.current;
    setSlash(null);
    slashRef.current = null; // now, not at the next render: the text changing below must not open it again
    if (!s) return;
    const el = elOf(s.blockId);
    if (!el) return;
    // A phone keyboard may still be composing ("/數字條" underlined): end that
    // first, or it puts the text (and its "/") back once the command has run.
    if (composing.current) {
      el.blur();
      el.focus();
      composing.current = false;
      slashQuietUntil.current = Date.now() + 1200;
    }
    const off = caretOffset(el);
    deleteBeforeCaret(el, Math.max(0, off - s.start) + s.prefix);
    const html = el.innerHTML;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    const empty = !htmlToText(html).trim();
    const id = s.blockId;

    if (item.make) {
      replaceOrInsert(item.make());
      return;
    }
    if (item.type) {
      if (empty) turnInto(id, item.type);
      else if (item.type === 'divider') insertAfter(id, mkBlock('divider'), null);
      else insertAfter(id, mkBlock(item.type, '', item.type === 'callout' ? { icon: '💡' } : {}));
      return;
    }
    function replaceOrInsert(block: Block) {
      if (empty) {
        const list = blocksRef.current.map((b) => (b.id === id ? { ...block, id } : b));
        const fresh = mkBlock();
        const i = list.findIndex((b) => b.id === id);
        list.splice(i + 1, 0, fresh);
        commit(list, TEXTLIKE.includes(block.type) ? { id, at: 'end' } : { id: fresh.id, at: 'start' });
      } else insertAfter(id, block, TEXTLIKE.includes(block.type) ? 'end' : null);
    }
    switch (item.action) {
      case 'link':
        pickObject(tx('連結到物件'), (target) => replaceOrInsert(mkBlock('link', '', { targetId: target })));
        break;
      case 'inlineSet':
        pickObject(tx('選擇集合查詢或收藏集'), (target) => replaceOrInsert(mkBlock('set', '', { targetId: target })));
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
        // Blank, and straight to it: its own bar at the top offers the templates.
        void createObject(space.space.id, pageType.id, {}, null).then((o) => {
          replaceOrInsert(mkBlock('link', '', { targetId: o.id }));
          flush();
          openObject(o.id);
        });
        break;
      }
      case 'mention':
        startMention(id, caretOffset(el), false);
        break;
      case 'progressRelation': {
        // A 數字條 property in the page: an existing one, or a new one.
        const insert = (key: string) => replaceOrInsert(mkBlock('relation', '', { relationKey: key }));
        const existing = space.relationList.filter((r) => r.format === 'progress');
        void (async () => {
          let key: string | null = null;
          if (existing.length) {
            key = await appChoose(tx('數字條屬性'), [
              ...existing.map((r) => ({ value: r.key, label: r.name, icon: FORMAT_ICON.progress, hint: `${r.min ?? 0}–${r.max ?? 100}` })),
              { value: '__new', label: tx('新增數字條屬性…'), icon: tx('＋') },
            ]);
            if (key === null) return;
          }
          if (!key || key === '__new') {
            const name = await appPrompt(tx('數字條屬性名稱'), tx('進度'), { ok: tx('建立') });
            if (!name?.trim()) return;
            key = (await createRelation(space.space.id, name.trim(), 'progress')).key;
          }
          await addToPage(key);
          insert(key);
        })();
        break;
      }
      case 'relation': {
        const r = caretRect();
        setRelPick({ anchor: r ? { x: r.left, y: r.top, w: r.width, h: r.height || 20 } : anchorOf(el), pick: (key) => replaceOrInsert(mkBlock('relation', '', { relationKey: key })) });
        break;
      }
    }
  };

  // ---- mention

  /**
   * The "/" or "@" just typed is still there and the caret is still in its block,
   * after it (what was typed since is the query). Fast typing or a keyboard
   * committing its text can move on (Enter, another block) before the menu opens:
   * then it does not open, rather than open on the wrong line.
   */
  const stillAfter = (blockId: string, offset: number, ch: string): boolean => {
    const el = elOf(blockId);
    if (!el || document.activeElement !== el) return false;
    if ((el.textContent ?? '').charAt(offset - 1) !== ch) return false;
    return caretOffset(el) >= offset;
  };

  const startMention = (blockId: string, offset: number, removeAt: boolean) => {
    pickObject(tx('提及物件'), (target) => {
      const el = elOf(blockId);
      if (!el) return;
      placeCaret(el, offset);
      if (removeAt) deleteBeforeCaret(el, 1);
      const name = space.objects.get(target)?.name || tx('未命名');
      insertHtmlAtCaret(`<span data-mention="${target}" contenteditable="false">${escapeHtml(name)}</span>&nbsp;`);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  // ---- typing

  const onChange = useCallback(
    (id: string, html: string, typed?: string) => {
      const list = blocksRef.current;
      const b = list.find((x) => x.id === id);
      if (!b) return;
      // "/" opens the command menu and "@" a mention, from any keyboard. Phone
      // keyboards (Chinese ones above all) often send no key and no typed text,
      // so it goes by the text: a "/" or "@" just before the caret that is new.
      if (b.type !== 'code' && !slashRef.current && Date.now() > slashQuietUntil.current) {
        const el = elOf(id);
        const off = el ? caretOffset(el) : 0;
        const text = el?.textContent ?? '';
        const last = text.charAt(off - 1);
        if (el && off > 0 && '/@＠／'.includes(last)) {
          const before = htmlToText(b.text).replace(/\u00a0/g, ' ');
          const count = (t: string) => t.split(last).length - 1;
          const isNew = typed?.slice(-1) === last || (text.length > before.length && count(text) > count(before));
          if (isNew) {
            if (last === '/' || last === '／') {
              // Not inside a link or a date (a/b, 12/6, https://…); fine right after Chinese text.
              const prevChar = text.charAt(off - 2);
              if (off === 1 || !/[A-Za-z0-9/:._-]/.test(prevChar)) setTimeout(() => stillAfter(id, off, last) && openSlash(id, off, 1), 0);
            } else if (off === 1 || !/[A-Za-z0-9._-]/.test(text.charAt(off - 2))) setTimeout(() => stillAfter(id, off, last) && startMention(id, off, true), 0);
          }
        }
      }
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
        if (off < s.start || q.length > 24 || /\s\s/.test(q) || (q.length > 2 && filterSlash(q, nested).length === 0)) setSlash(null);
        else {
          // The line moved since (the page scrolled for the keyboard): the menu goes with it.
          const y = caretRect()?.top;
          const anchor = y !== undefined && Math.abs(y - s.anchor.y) > 4 ? { ...s.anchor, y } : s.anchor;
          setSlash({ ...s, query: q, index: 0, anchor });
        }
      }
      const next = list.map((x) => (x.id === id ? { ...x, text: html } : x));
      commit(next);
      updateSuggest(id, next);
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

      const sg = suggestRef.current;
      if (sg && sg.blockId === id && !slashRef.current) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const d = e.key === 'ArrowDown' ? 1 : -1;
          setSuggest({ ...sg, index: (sg.index + d + sg.items.length) % sg.items.length });
          return;
        }
        if (e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault();
          acceptSuggestion(sg.items[sg.index]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSuggest(null);
          return;
        }
      }

      const s = slashRef.current;
      if (s) {
        const items = filterSlash(s.query, nested);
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
        next.splice(i + 1 + closedToggleItems(next, i).length, 0, fresh);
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
          // A divider or table of contents above goes; anything with content (properties,
          // 數字條, links, sets, tables, files…) stays. An empty line under it goes instead,
          // and the caret moves up to the text before it.
          if (['divider', 'toc'].includes(prev.type)) {
            commit(list.filter((x) => x.id !== prev.id), { id, at: 'start' });
            return;
          }
          if (!el.textContent) {
            const up = list.slice(0, i).reverse().find((x) => TEXTLIKE.includes(x.type));
            commit(list.filter((x) => x.id !== id), up ? { id: up.id, at: 'end' } : undefined);
          }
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
        } else if (e.key === 'ArrowUp' && !nested) {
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

  const onFocus = useCallback((id: string) => {
    setFocusedId(id);
    setSlash((sl) => (sl && sl.blockId !== id ? null : sl));
    setSuggest((sg) => (sg && sg.blockId !== id ? null : sg));
  }, []);

  // ---- smart fill

  /** Suggest lines that similar pages have in this section, for what has been typed. */
  function updateSuggest(id: string, list: Block[]) {
    const peerBlocks = peersRef.current;
    const el = elOf(id);
    const i = list.findIndex((b) => b.id === id);
    if (!peerBlocks?.length || !el || i < 0 || slashRef.current || !caretAtEnd(el)) return setSuggest(null);
    const items = suggestLines(list, i, el.textContent ?? '', peerBlocks);
    if (!items.length) return setSuggest(null);
    const r = caretRect();
    const anchor = r ? { x: r.left, y: r.top, w: r.width, h: r.height || 20 } : anchorOf(el);
    setSuggest({ blockId: id, items, index: 0, anchor });
  }

  function acceptSuggestion(item: Suggestion | undefined) {
    const sg = suggestRef.current;
    setSuggest(null);
    if (!sg || !item) return;
    patchBlock(sg.blockId, { text: sanitizeInline(item.html) }, { id: sg.blockId, at: 'end' });
  }

  // Text copied or cut keeps its formatting (see textClipboard; across blocks, cut is spanSelect's).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onClip = (e: ClipboardEvent) => {
      const els = touchedEditables(root);
      if (els.length !== 1 || els[0].closest('.editor') !== root || els[0].classList.contains('b-code')) return;
      const rowId = els[0].closest<HTMLElement>('.block-row')?.dataset.rowId; // (a table's cell or a caption: the block it is in)
      if (!rowId || indexOf(rowId) < 0) return;
      // Cut in one line takes that line's text only: what a closed toggle holds stays in it.
      const from = blocksRef.current.filter((b) => (e.type === 'cut' ? b.id === rowId : !goneRef.current.has(b.id)));
      if (copySelection(e, root, from) && e.type === 'cut') document.execCommand('delete');
    };
    root.addEventListener('copy', onClip);
    root.addEventListener('cut', onClip);
    return () => {
      root.removeEventListener('copy', onClip);
      root.removeEventListener('cut', onClip);
    };
  }, []);

  // Multi-line paste → one block per line.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onPasteLines = (ev: Event) => {
      if (pasteLinesInCell(ev)) {
        ev.stopPropagation();
        return;
      }
      const text = (ev as CustomEvent<string>).detail;
      const target = ev.target as HTMLElement;
      const id = target.dataset.blockId;
      if (!id || target.closest('.editor') !== root || indexOf(id) < 0) return;
      ev.stopPropagation();
      if (!window.getSelection()?.isCollapsed) document.execCommand('delete'); // pasted over the selected text
      const list = [...blocksRef.current];
      const i = indexOf(id);
      const b = list[i];
      // Copied in EYES: pasted as blocks (their types, colours, columns).
      const clip = clipFor(text);
      // (One line copied as a block goes on in a line with text, too.)
      const oneLine = clip?.blocks.length === 1 && TEXTLIKE.includes(clip.blocks[0].type) && !!htmlToText(b.text).trim();
      if (clip?.inline || (clip && oneLine)) {
        const [before, after] = splitAtCaret(target);
        const { next, focus } = pasteInline(list, i, before, after, clip.blocks, !!clip.inline?.firstWhole);
        commit(next, focus);
        return;
      }
      if (clip) {
        const copies = clip.blocks.map(cloneBlock);
        const empty = !htmlToText(b.text).trim() && b.type === 'text';
        list.splice(empty ? i : i + 1 + closedToggleItems(list, i).length, empty ? 1 : 0, ...copies);
        const off = hiddenBlockIds(copies);
        const lastCopy = copies.filter((c) => !off.has(c.id)).pop()!;
        commit(list, TEXTLIKE.includes(lastCopy.type) ? { id: lastCopy.id, at: 'end' } : undefined);
        return;
      }
      const lines = text.replace(/\r/g, '').split('\n');
      const [before, after] = splitAtCaret(target);
      list[i] = { ...b, text: before + escapeHtml(lines[0]) };
      const added = lines.slice(1).map((l) => mkBlock(LIST_TYPES.includes(b.type) ? b.type : 'text', escapeHtml(l), { indent: b.indent }));
      const last = added[added.length - 1];
      const lastLen = htmlToText(last.text).length;
      last.text += after;
      list.splice(i + 1, 0, ...added);
      commit(list, { id: last.id, at: lastLen });
    };
    // Pasted or dropped files become file blocks after the block they land on.
    const onPasteFiles = (ev: Event) => {
      const row = (ev.target as HTMLElement).closest<HTMLElement>('.block-row');
      if (!row || row.closest('.editor') !== root) return;
      ev.stopPropagation();
      void addFiles(row.dataset.rowId ?? null, (ev as CustomEvent<File[]>).detail);
    };
    root.addEventListener('eyes-paste-lines', onPasteLines);
    root.addEventListener('eyes-paste-files', onPasteFiles);
    return () => {
      root.removeEventListener('eyes-paste-lines', onPasteLines);
      root.removeEventListener('eyes-paste-files', onPasteFiles);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

  const addFiles = async (afterId: string | null, files: File[], atTop = false) => {
    if (!files.length) return;
    try {
      const picked = await Promise.all(files.map(async (f) => ({ name: f.name || 'file', mime: f.type || 'application/octet-stream', data: await f.arrayBuffer() })));
      const added = await filesToBlocks(space.space.id, picked);
      const list = [...blocksRef.current];
      const at = atTop ? -1 : afterId ? list.findIndex((b) => b.id === afterId) : list.length - 1;
      const cur = list[at];
      // An empty text block is replaced by the first file.
      if (cur && cur.type === 'text' && !htmlToText(cur.text).trim()) list.splice(at, 1, ...added);
      else list.splice(at + 1, 0, ...added);
      commit(list);
    } catch (e) {
      void appAlert(tx('無法加入檔案：{0}', e instanceof Error ? e.message : String(e)));
    }
  };

  /** Replace a columns block by its contents, column after column. */
  const unwrapColumns = (id: string) => {
    commit(blocksRef.current.flatMap((b) => (b.id === id ? (b.columns ?? []).flat() : [b])));
  };

  // ---- render

  /** Cards of pages in the bin (or gone for good): not shown; the block stays, so a restored page is back in its place. */
  const gone = useMemo(() => {
    const out = new Set<string>();
    for (const b of blocks) {
      if ((b.type !== 'link' && b.type !== 'set') || !b.targetId) continue;
      const o = space.objects.get(b.targetId);
      if (!o || o.isArchived) out.add(b.id);
    }
    return out;
  }, [blocks, space.objects]);
  const goneRef = useRef(gone);
  goneRef.current = gone;
  const hidden = useMemo(() => new Set([...hiddenBlockIds(blocks), ...gone]), [blocks, gone]);
  useSpanSelect({ root: rootRef, enabled: !nested, blocks: blocksRef, commit, keep: goneRef });
  // Blocks that just appeared (a new line, an opened toggle) fade in; the page's first render does not.
  const shownIds = useRef<Set<string> | null>(null);
  const visibleIds = blocks.filter((b) => !hidden.has(b.id)).map((b) => b.id);
  const sections = useMemo(() => headingSections(blocks.filter((b) => !hidden.has(b.id))), [blocks, hidden]);
  const entering = shownIds.current ? new Set(visibleIds.filter((id) => !shownIds.current!.has(id))) : new Set<string>();
  useEffect(() => {
    shownIds.current = new Set(visibleIds);
  });
  const menuBlock = blocks.find((b) => b.id === menuBlockId);
  /** Scroll to a block and flash it, opening the closed toggles it is in. */
  const revealBlock = (id: string, mark?: string | null) => {
    const list = blocksRef.current;
    let i = list.findIndex((b) => b.id === id || allBlocks([b]).some((x) => x.id === id));
    const open = new Set<string>();
    for (let level = list[i]?.indent ?? 0; i > 0 && level > 0; ) {
      const b = list[--i];
      if ((b.indent ?? 0) >= level) continue;
      level = b.indent ?? 0;
      if (b.type === 'toggle' && b.collapsed) open.add(b.id);
    }
    if (open.size) commit(list.map((b) => (open.has(b.id) ? { ...b, collapsed: false } : b)));
    const t = setTimeout(() => {
      const row = rootRef.current?.querySelector<HTMLElement>(`[data-row-id="${id}"]`);
      if (!row) return;
      const words = mark ? [...row.querySelectorAll<HTMLElement>('[data-later]')].filter((x) => x.dataset.later === mark) : [];
      if (words.length) {
        words[0].scrollIntoView({ block: 'center' });
        // (An animation, not a class: it leaves the text's HTML alone.)
        for (const w of words) w.animate([{ backgroundColor: 'rgba(255, 181, 34, 0.75)' }, { backgroundColor: 'rgba(255, 181, 34, 0.75)', offset: 0.4 }, {}], 1800);
        return;
      }
      row.scrollIntoView({ block: 'center' });
      row.classList.add('flash');
      setTimeout(() => row.classList.remove('flash'), 1800);
    }, 250);
    return () => clearTimeout(t);
  };
  // Opened from 繼續編輯, or by a word that leads to a heading: show that block.
  const revealWanted = () => {
    if (nested) return;
    const id = sessionStorage.getItem(FOCUS_BLOCK_KEY);
    if (!id || !blocksRef.current.some((b) => b.id === id || allBlocks([b]).some((x) => x.id === id))) return;
    const mark = sessionStorage.getItem(FOCUS_MARK_KEY);
    sessionStorage.removeItem(FOCUS_BLOCK_KEY);
    sessionStorage.removeItem(FOCUS_MARK_KEY);
    return revealBlock(id, mark);
  };
  const revealWantedRef = useRef(revealWanted);
  revealWantedRef.current = revealWanted;
  useEffect(() => {
    // Asked for while this page is already open (桌寵).
    const again = () => void revealWantedRef.current();
    window.addEventListener('eyes:reveal', again);
    const stop = revealWanted();
    return () => {
      window.removeEventListener('eyes:reveal', again);
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Where a block dragged over `row` at (x, y) goes. Near a side edge: beside it, in columns. */
  const dropTarget = (row: HTMLElement, target: Block, x: number, y: number): DropAt | null => {
    const r = row.getBoundingClientRect();
    const dragged = dragRef.current ? blocksRef.current.find((b) => b.id === dragRef.current) : undefined;
    if (dragged && dragged.id === target.id) {
      // Sideways on its own row: indent (right) or outdent (left), like Anytype.
      const dx = x - dragStartX.current;
      const level = target.indent ?? 0;
      if (dx > 36 && level < 4) return { id: target.id, after: false, indent: 1 };
      if (dx < -36 && level > 0) return { id: target.id, after: false, indent: -1 };
      return null;
    }
    const sideOk = !nested && dragged && dragged.type !== 'columns' && (target.type !== 'columns' || (target.columns?.length ?? 2) < 5);
    // Beside it (columns) only at the very edges of the block, and over its middle:
    // a drop near the text or between two blocks goes above or below.
    const edge = Math.min(28, r.width * 0.08);
    const middle = y > r.top + r.height * 0.2 && y < r.bottom - r.height * 0.2;
    if (sideOk && middle && x < r.left + edge) return { id: target.id, after: false, side: 'left' };
    if (sideOk && middle && x > r.right - edge) return { id: target.id, after: false, side: 'right' };
    return { id: target.id, after: y > r.top + r.height / 2 };
  };

  /** Put a dragged block where it was dropped: above / below, or beside the target (columns). */
  const placeBlock = (id: string, at: DropAt) => {
    if (at.indent) {
      const b = blocksRef.current.find((x) => x.id === id);
      if (b) patchBlock(id, { indent: Math.max(0, Math.min(4, (b.indent ?? 0) + at.indent)) });
      return;
    }
    if (!at.side) {
      moveBlock(id, at.id, at.after);
      return;
    }
    const list = blocksRef.current;
    const moving = list.find((b) => b.id === id);
    const target = list.find((b) => b.id === at.id);
    if (!moving || !target || moving.id === target.id) return;
    const rest = list.filter((b) => b.id !== id);
    const plain: Block = { ...moving, indent: 0 };
    const cols: Block[][] =
      target.type === 'columns'
        ? at.side === 'left'
          ? [[plain], ...(target.columns ?? [])]
          : [...(target.columns ?? []), [plain]]
        : at.side === 'left'
          ? [[plain], [{ ...target, indent: 0 }]]
          : [[{ ...target, indent: 0 }], [plain]];
    const columns: Block = target.type === 'columns' ? { ...target, columns: cols, widths: undefined } : mkBlock('columns', '', { columns: cols });
    commit(rest.map((b) => (b.id === target.id ? columns : b)));
  };

  const dragRef = useRef<string | null>(null);
  dragRef.current = dragId;
  /** Where the drag started (x): dragging sideways on its own row indents. */
  const dragStartX = useRef(0);

  /**
   * Phones: long-press a block that is not being edited, then drag it (up or down, or
   * to a side edge of another block to put them side by side). In the block being edited
   * a long-press selects text as usual.
   */
  const rowTouchStart = (id: string, e: React.TouchEvent<HTMLDivElement>) => {
    if (isSpanning(rootRef.current)) return; // the system's own text selection
    // A touch on a menu opened from this row reaches here through React, though it is not in the row.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (!nested && selected && e.touches.length === 1) {
      rangeTouch(id, e);
      return;
    }
    if (nested || selected || e.touches.length !== 1 || !holdWorks()) return;
    const row = e.currentTarget;
    if (row.contains(document.activeElement) && document.activeElement !== document.body) return;
    const t0 = e.touches[0];
    const target0 = t0.target as HTMLElement;
    // A page's card is held like any block; other controls keep their own long-press.
    if (!target0.closest('.link-card, .tile-card') && target0.closest('button, input, textarea, select, a, .set, .card, .kanban-card')) return;
    const start = { x: t0.clientX, y: t0.clientY };
    dragStartX.current = t0.clientX;
    let dragging = false;
    // Held still for a second (or let go without moving it): selection mode instead of a drag.
    let moved = false;
    let toSelect = false;
    const selTimer = window.setTimeout(() => {
      if (!dragging || moved) return;
      toSelect = true;
      dragging = false;
      dragRef.current = null;
      setDragId(null);
      setDropAt(null);
      document.documentElement.classList.remove('touch-dragging');
      navigator.vibrate?.([10, 40, 10]);
      startSelect(id);
    }, 1000);
    let target: DropAt | null = null;
    const scroller = rootRef.current?.closest<HTMLElement>('.page-scroll');
    const noSelect = (ev: Event) => ev.preventDefault();
    const timer = window.setTimeout(() => {
      dragging = true;
      dragRef.current = id;
      setDragId(id);
      navigator.vibrate?.(12);
      window.getSelection()?.removeAllRanges();
      document.documentElement.classList.add('touch-dragging');
    }, 420);
    const move = (ev: TouchEvent) => {
      const t = ev.touches[0];
      if (!t) return;
      if (toSelect) {
        ev.preventDefault();
        return;
      }
      if (!dragging) {
        if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 8) cleanup();
        return;
      }
      ev.preventDefault();
      if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) moved = true;
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        if (t.clientY < r.top + 60) scroller.scrollBy(0, -14);
        else if (t.clientY > r.bottom - 60) scroller.scrollBy(0, 14);
      }
      // The row under the finger (its own row when it has not left it: sideways = indent).
      const over = document.elementFromPoint(t.clientX, t.clientY)?.closest<HTMLElement>('[data-row-id]') ?? (Math.abs(t.clientY - start.y) < 30 ? row : null);
      if (!over || !rootRef.current?.contains(over) || over.closest('.columns')) return;
      const b = blocksRef.current.find((x) => x.id === over.dataset.rowId);
      target = b ? dropTarget(over, b, t.clientX, t.clientY) : null;
      setDropAt(target);
    };
    const finish = (ev: TouchEvent) => {
      if (toSelect) ev.preventDefault();
      if (dragging) {
        ev.preventDefault();
        if (target) placeBlock(id, target);
      }
      const select = dragging && !moved && ev.type === 'touchend';
      cleanup();
      if (select) startSelect(id);
    };
    const cleanup = () => {
      clearTimeout(timer);
      clearTimeout(selTimer);
      target0.removeEventListener('touchend', finish);
      target0.removeEventListener('touchcancel', finish);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', finish);
      document.removeEventListener('touchcancel', finish);
      document.removeEventListener('selectstart', noSelect);
      document.removeEventListener('contextmenu', noSelect);
      document.documentElement.classList.remove('touch-dragging');
      if (dragging) {
        dragRef.current = null;
        setDragId(null);
        setDropAt(null);
      }
    };
    document.addEventListener('touchmove', move, { passive: false });
    // On what was touched too: if the page redraws it meanwhile (a property just changed),
    // the finger lifting is only told to that element, and the press would never end.
    target0.addEventListener('touchend', finish, { passive: false });
    target0.addEventListener('touchcancel', finish);
    document.addEventListener('touchend', finish, { passive: false });
    document.addEventListener('touchcancel', finish);
    document.addEventListener('selectstart', noSelect);
    document.addEventListener('contextmenu', noSelect);
  };

  /** The page's own row (not one inside columns) at a point on the screen. */
  const topRowAt = (x: number, y: number): HTMLElement | null => {
    const root = rootRef.current;
    const hit = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!root || !hit) return null;
    for (const row of root.querySelectorAll<HTMLElement>(':scope > .block-row')) if (row.contains(hit)) return row;
    return null;
  };
  /** Blocks from index a to b (either order), added to or taken from `base`. */
  const rangeFrom = (base: Set<string>, a: number, b: number, add: boolean) => {
    const next = new Set(base);
    const list = blocksRef.current;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (list[i]) (add ? next.add(list[i].id) : next.delete(list[i].id));
    return next;
  };

  /**
   * Phones, in selection mode: a finger slid down the tick boxes (the left edge of the
   * rows) selects every block it passes, like Anytype; begun on a ticked box, it unticks.
   */
  const rangeTouch = (id: string, e: React.TouchEvent<HTMLDivElement>) => {
    const t0 = e.touches[0];
    if (t0.clientX > e.currentTarget.getBoundingClientRect().left + 40) return; // a tap on the block itself
    const base = new Set(selectedRef.current ?? []);
    const add = !base.has(id);
    const from = indexOf(id);
    let moved = false;
    const scroller = rootRef.current?.closest<HTMLElement>('.page-scroll');
    const move = (ev: TouchEvent) => {
      const t = ev.touches[0];
      if (!t) return;
      if (!moved && Math.abs(t.clientY - t0.clientY) < 8) return;
      moved = true;
      ev.preventDefault();
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        if (t.clientY < r.top + 60) scroller.scrollBy(0, -12);
        else if (t.clientY > r.bottom - 80) scroller.scrollBy(0, 12);
      }
      const row = topRowAt(Math.max(t.clientX, (rootRef.current?.getBoundingClientRect().left ?? 0) + 50), t.clientY);
      const to = row?.dataset.rowId ? indexOf(row.dataset.rowId) : -1;
      if (to >= 0) setSelected(rangeFrom(base, from, to, add));
    };
    const end = (ev: TouchEvent) => {
      if (moved) ev.preventDefault(); // no tap on the last block
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end, { passive: false });
    document.addEventListener('touchcancel', end);
  };

  // ---- 自動連結: a word with a main page shows as a link wherever it appears, drawn over
  // the text (CSS highlights) without changing it, so it is no backlink and editing,
  // copying and sync see plain text. Not on its main page, nor where a page switched it off.

  /** Where the word leads, if it still exists: its page, or a heading in it (a heading since deleted: the page). */
  const smartTarget = (word: string): { obj: EyesObject; block?: Block; label: string } | undefined => {
    const v = space.space.smartLinks?.[word];
    if (!v) return undefined;
    const { objectId, blockId } = parseSmart(v);
    const obj = space.objects.get(objectId);
    if (!obj || obj.isArchived) return undefined;
    const block = blockId ? allBlocks(obj.blocks).find((b) => b.id === blockId) : undefined;
    return { obj, block, label: (block && headingText(block)) || obj.name || tx('未命名') };
  };
  /** The words linked on this page, longest first (a longer word wins where they overlap). */
  const smartWords = useMemo(() => {
    if (nested || !editorObj || editorObj.isTemplate) return [] as string[];
    const off = new Set(editorObj.smartOff ?? []);
    return Object.entries(space.space.smartLinks ?? {})
      .filter(([w, v]) => {
        const { objectId, blockId } = parseSmart(v);
        const o = space.objects.get(objectId);
        // A word that leads to a heading of this page is linked in the rest of the page.
        return !off.has(w) && o && !o.isArchived && (o.id !== editorObj.id || (!!blockId && allBlocks(o.blocks).some((b) => b.id === blockId)));
      })
      .map(([w]) => w)
      .sort((a, b) => b.length - a.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nested, editorObj?.id, editorObj?.isTemplate, editorObj?.smartOff?.join('\u0001'), space.space.smartLinks, space.objects]);
  const smartRanges = useRef<{ range: Range; word: string }[]>([]);
  useEffect(() => {
    const root = rootRef.current;
    if (nested || !root) return;
    const registry = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null;
    let timer = 0;
    const compute = () => {
      const found: { range: Range; word: string }[] = [];
      if (smartWords.length)
        for (const ed of root.querySelectorAll<HTMLElement>('.editable')) {
          if (ed.classList.contains('b-code')) continue;
          // Not in the heading the word leads to.
          const words = smartWords.filter((w) => parseSmart(space.space.smartLinks?.[w] ?? '').blockId !== (ed.dataset.blockId ?? ''));
          const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
          let n: Node | null;
          while ((n = walker.nextNode())) {
            if (n.parentElement?.closest('[data-mention], [data-smart], a, code')) continue;
            const text = n.textContent ?? '';
            let at = 0;
            for (;;) {
              let best = -1;
              let word = '';
              for (const w of words) {
                const k = text.indexOf(w, at);
                if (k >= 0 && (best < 0 || k < best)) {
                  best = k;
                  word = w;
                }
              }
              if (best < 0) break;
              const r = document.createRange();
              r.setStart(n, best);
              r.setEnd(n, best + word.length);
              found.push({ range: r, word });
              at = best + word.length;
            }
          }
        }
      smartRanges.current = found;
      if (registry) {
        if (found.length) registry.set('eyes-smart', new Highlight(...found.map((f) => f.range)));
        else registry.delete('eyes-smart');
      }
    };
    compute();
    const mo = new MutationObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(compute, 150);
    });
    mo.observe(root, { subtree: true, childList: true, characterData: true });
    return () => {
      mo.disconnect();
      clearTimeout(timer);
      registry?.delete('eyes-smart');
      smartRanges.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nested, smartWords]);
  /** The linked word at a point on the screen (a tap), if any. */
  const smartWordAt = (x: number, y: number): string | null => {
    for (const { range, word } of smartRanges.current)
      for (const r of range.getClientRects()) if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 2 && y <= r.bottom + 2) return word;
    return null;
  };

  /** Choose where a word leads: a page whose title has it, or a heading (first linked, or 更換主頁面). */
  const pickMainPage = async (word: string): Promise<SmartHit | undefined> => {
    // This page's headings as they are now, not as last saved.
    const objects = space.all.map((o) => (o.id === editorObj?.id ? { ...o, blocks: blocksRef.current } : o));
    const hits = smartHits(word, objects);
    // Nothing is called that yet: a page of that name can be made on the spot.
    const pageType = space.types.get(`${space.space.id}:type:page`);
    const make = async (): Promise<SmartHit | undefined> => {
      if (!pageType) return undefined;
      const obj = await createObject(space.space.id, pageType.id, { name: word }, null);
      await setSmartLink(space.space.id, word, obj.id);
      return { value: obj.id, obj, label: word };
    };
    if (!hits.length) {
      const yes = await appConfirm(tx('還沒有頁面標題或內文標題（H1–H3）有「{0}」。要建立這個頁面嗎？建立後，所有頁面裡的「{0}」都會連到那裡。', word), { title: tx('建立「{0}」？', word), ok: tx('建立頁面') });
      return yes ? make() : undefined;
    }
    const where = (h: SmartHit) => (h.obj.id === editorObj?.id ? tx('這一頁') : h.block ? h.obj.name || tx('未命名') : '');
    const pick = await appChoose(
      tx('「{0}」的主頁面', word),
      [
        ...hits.slice(0, 99).map((h) => ({ value: h.value, label: h.label, icon: h.block ? h.block.type.toUpperCase() : h.obj.icon || '📄', hint: where(h) })),
        // (They only have the word in them.)
        ...(hits.some((h) => h.label === word) ? [] : [{ value: 'new', label: tx('建立新頁面「{0}」', word), icon: '➕' }]),
      ],
      tx('頁面標題或內文標題（H1–H3）有它。選一個作為主要連結：所有頁面裡的「{0}」都會連到那裡。', word),
    );
    if (!pick) return undefined;
    if (pick === 'new') return make();
    await setSmartLink(space.space.id, word, pick);
    return hits.find((h) => h.value === pick);
  };

  /** To a page, or to a heading in it (already here: just scrolls there). */
  const goSmart = (t: { obj: EyesObject; block?: Block }) => {
    if (t.block && t.obj.id === editorObj?.id) return revealBlock(t.block.id);
    if (t.block) {
      sessionStorage.setItem(FOCUS_BLOCK_KEY, t.block.id);
      sessionStorage.removeItem(FOCUS_MARK_KEY);
    }
    openObject(t.obj.id);
  };

  /** Tapped a linked word: to its main page (chosen now, if it has none). */
  const openSmart = async (word: string) => {
    const target = smartTarget(word) ?? (await pickMainPage(word));
    if (target) goSmart(target);
  };

  /** 自動連結 on the selected word: its main page chosen, or, already linked, its choices. */
  const smartLink = async (from?: Range) => {
    const sel = window.getSelection();
    if (!from && !sel?.rangeCount) return;
    const range = from ?? sel!.getRangeAt(0).cloneRange();
    const node = range.commonAncestorContainer;
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const host = el?.closest<HTMLElement>('.editable');
    if (!host || !rootRef.current?.contains(host)) return;
    // The word: what is selected, or the linked word the caret is in.
    const span = el?.closest<HTMLElement>('[data-smart]') ?? [...host.querySelectorAll<HTMLElement>('[data-smart]')].find((x) => range.intersectsNode(x));
    let word = span?.dataset.smart ?? range.toString().trim();
    if (!word) {
      const hit = smartRanges.current.find((r) => r.range.isPointInRange(range.startContainer, range.startOffset));
      word = hit?.word ?? '';
    }
    if (!word) {
      showToast(tx('先選取要連結的字'));
      return;
    }
    if (word.length > 40 || /\n/.test(word)) {
      void appAlert(tx('自動連結的字要在一行裡，最多 40 個字。'));
      return;
    }
    const target = smartTarget(word);
    if (!target) {
      const chosen = await pickMainPage(word);
      if (!chosen) return;
      // No longer selected: the next tap on it goes there.
      window.getSelection()?.removeAllRanges();
      showToast(tx('「{0}」已連結到「{1}」', word, chosen.label));
      return;
    }
    const off = editorObj?.smartOff ?? [];
    const isOff = off.includes(word);
    const pick = await appChoose(tx('「{0}」', word), [
      { value: 'open', label: tx('前往「{0}」', target.label), icon: target.block ? target.block.type.toUpperCase() : target.obj.icon || '📄', hint: target.block ? target.obj.name : undefined },
      ...(editorObj && (target.block || editorObj.id !== target.obj.id)
        ? [isOff ? { value: 'on', label: tx('在此頁恢復連結'), icon: '⇢' } : { value: 'off', label: tx('在此頁取消連結'), icon: '✕' }]
        : []),
      { value: 'change', label: tx('更換主頁面…'), icon: '⇄' },
      { value: 'forget', label: tx('不再自動連結「{0}」', word), icon: '🗑' },
    ]);
    if (pick === 'open') goSmart(target);
    else if (pick === 'change') await pickMainPage(word);
    else if ((pick === 'off' || pick === 'on') && editorObj) {
      const next = pick === 'off' ? [...off, word] : off.filter((w) => w !== word);
      await updateObject(editorObj.id, { smartOff: next.length ? next : undefined });
      showToast(pick === 'off' ? tx('此頁的「{0}」不再連結', word) : tx('此頁的「{0}」恢復連結', word));
    } else if (pick === 'forget' && (await appConfirm(tx('所有頁面的「{0}」都不再連結到「{1}」？', word, target.label), { ok: tx('不再連結') }))) {
      await setSmartLink(space.space.id, word, null);
    }
  };

  /** 稍後回來...: name it, say what to edit and when; null when it is called off. `id`: the item's, once there is one. */
  const askLater = async (cur: EditTodo | undefined, id: string, name: string): Promise<EditTodo | null> => {
    // Pinned items: this page's as it is now, and the other pages'.
    const pinned = (o: Pick<EyesObject, 'blocks' | 'later'>) => laterItems(o).filter((x) => x.t.pinned && x.id !== id).length;
    const pinnedElsewhere =
      pinned({ blocks: pageBlocksNow(), later: editorObj?.later }) + space.all.filter((o) => o.id !== editorObj?.id && !o.isArchived && !o.isTemplate).reduce((n, o) => n + pinned(o), 0);
    const r = await appPair(cur ? tx('修改稍後回來') : tx('稍後回來...'), cur?.name ?? name, cur?.note ?? '', {
      labels: [tx('條目名稱'), tx('內容')],
      ok: cur ? tx('儲存') : tx('加入'),
      when: { label: tx('提醒時間（選填）'), value: cur?.remindAt ? localInput(cur.remindAt) : '' },
      check: { label: tx('釘選在上方'), value: !!cur?.pinned, disabled: pinnedElsewhere >= MAX_PINNED ? tx('已釘選 {0} 個（上限）', MAX_PINNED) : undefined },
    });
    if (!r) return null;
    const remindAt = r.when ? new Date(r.when).getTime() : undefined;
    if (remindAt) void ensureNotifyPermission();
    return {
      name: r.value.trim() || name,
      note: r.value2.trim(),
      at: cur?.at ?? Date.now(),
      ...(remindAt ? { remindAt } : {}),
      ...(r.check && (cur?.pinned || pinnedElsewhere < MAX_PINNED) ? { pinned: true } : {}),
    };
  };
  /** The whole page's blocks: this list, or, inside a column, the page's (as last saved). */
  const pageBlocksNow = () => (!nested ? blocksRef.current : (editorObj?.blocks ?? blocksRef.current));

  /** On a whole block: named after the page and the headings above, like a breadcrumb. */
  const editTodoDialog = async (b: Block) => {
    flush();
    const t = await askLater(b.editTodo, b.id, editTodoName(editorObj ? editorObj.name || tx('未命名') : '', pageBlocksNow(), b.id));
    if (!t) return;
    patchBlock(b.id, { editTodo: t });
    if (!b.editTodo) showToast(tx('已加入繼續編輯'));
  };

  /** On the selected words, like a comment: they are the name. In words marked already: that mark is edited. */
  const laterOnWords = async (range: Range) => {
    if (!editorObj) return;
    const at = range.commonAncestorContainer;
    const inEl = at instanceof Element ? at : at.parentElement;
    const host = inEl?.closest<HTMLElement>('.editable');
    const blockId = host?.dataset.blockId;
    if (!host || !blockId || host.classList.contains('b-code')) return;
    const marked = inEl!.closest<HTMLElement>('[data-later]')?.dataset.later;
    if (marked && editorObj.later?.[marked]) return editMark(marked);
    // By its place in the text: the page may draw it anew while the dialog is open.
    const place = textSpan(host, wholeLinks(range));
    if (!place) return;
    const words = (host.textContent ?? '').slice(...place).replace(/\s+/g, ' ');
    const id = newId('later');
    const t = await askLater(undefined, id, words.length > 40 ? `${words.slice(0, 40)}…` : words);
    if (!t) return;
    const el = elOf(blockId);
    const r = el && rangeOf(el, place);
    if (!r || r.toString().replace(/\s+/g, ' ') !== words) return showToast(tx('文字已經改變，請重新選取'));
    const whole = wholeLinks(r);
    const span = document.createElement('span');
    span.dataset.later = id;
    span.appendChild(whole.extractContents());
    whole.insertNode(span);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    window.getSelection()?.removeAllRanges();
    await updateObject(editorObj.id, (cur) => ({ later: { ...cur.later, [id]: t } }));
    showToast(tx('已加入繼續編輯'));
  };
  const editMark = async (id: string) => {
    const cur = editorObj?.later?.[id];
    const t = cur && (await askLater(cur, id, cur.name));
    if (t) await updateObject(editorObj!.id, (o) => ({ later: { ...o.later, [id]: t } }));
  };
  const removeMark = (id: string) => {
    flush();
    void updateObject(editorObj!.id, (cur) => doneLater(cur, id));
  };
  // The marked words are shown as such while their mark is there (words from an older version
  // of the page may still carry one that is done).
  const markIds = Object.keys(editorObj?.later ?? {}).join(' ');
  useEffect(() => {
    if (nested || !markIds || !('adoptedStyleSheets' in document)) return;
    const sheet = new CSSStyleSheet();
    const which = markIds.split(' ').map((id) => `[data-later="${id}"]`).join(',');
    sheet.replaceSync(`.editable :is(${which}) { background: color-mix(in srgb, var(--c-orange, #ffb522) 20%, transparent); box-shadow: 0 2px 0 var(--c-orange, #ffb522); border-radius: 2px; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== sheet);
    };
  }, [nested, markIds]);

  // ---- selection mode: several blocks at once (copy, cut, paste, delete)

  const startSelect = (id: string) => {
    flush();
    (document.activeElement as HTMLElement | null)?.blur();
    window.getSelection()?.removeAllRanges();
    setSlash(null);
    setSelected(new Set([id]));
  };
  const toggleSelect = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedCount = selected ? [...selected].filter((id) => !gone.has(id)).length : 0;
  /** The selected blocks, in page order. */
  const selectedBlocks = () => blocksRef.current.filter((b) => selected?.has(b.id) && !goneRef.current.has(b.id));
  /** The same with what closed toggles hold: copied, cut and pasted as one. */
  const selectedWithItems = () => withToggleItems(blocksRef.current, selected ?? new Set()).filter((b) => !goneRef.current.has(b.id));
  /** The page one selected card opens. */
  const selectedPage = () => {
    const list = selectedBlocks();
    return list.length === 1 && (list[0].type === 'link' || list[0].type === 'set') && list[0].targetId ? space.objects.get(list[0].targetId) : undefined;
  };
  const dropSelected = (ids: Set<string>) => {
    let next = blocksRef.current.filter((b) => !ids.has(b.id));
    if (!next.some((b) => !goneRef.current.has(b.id))) next = [...next, mkBlock()];
    commit(next);
  };
  const selectActions = {
    copy: async () => {
      const list = selectedWithItems();
      if (!list.length) return;
      await copyBlocks(list, (id) => space.objects.get(id)?.name ?? '');
      setSelected(null);
      showToast(tx('已複製 {0} 個區塊', list.length));
    },
    cut: async () => {
      const list = selectedWithItems();
      if (!list.length) return;
      await copyBlocks(list, (id) => space.objects.get(id)?.name ?? '');
      dropSelected(new Set(list.map((b) => b.id)));
      setSelected(null);
      showToast(tx('已剪下 {0} 個區塊', list.length));
    },
    remove: () => {
      const list = selectedBlocks();
      if (!list.length) return;
      dropSelected(new Set(list.map((b) => b.id)));
      setSelected(null);
      showToast(tx('已刪除 {0} 個區塊', list.length));
    },
    /** The selected blocks one step up or down (together). */
    move: (dir: -1 | 1) => {
      const sel = selectedRef.current;
      if (!sel?.size) return;
      const next = [...blocksRef.current];
      const order = dir < 0 ? next.map((_, i) => i) : next.map((_, i) => next.length - 1 - i);
      for (const i of order) {
        const j = i + dir;
        if (j < 0 || j >= next.length) continue;
        let at = i;
        let to = j;
        // One place on the screen: past cards that are not shown too.
        while (sel.has(next[at].id) && next[to] && !sel.has(next[to].id)) {
          const past = goneRef.current.has(next[to].id);
          [next[at], next[to]] = [next[to], next[at]];
          if (!past) break;
          at = to;
          to += dir;
        }
      }
      commit(next);
    },
    /** A type, or a text colour / background ('' for none), for every selected text block. */
    style: (patch: { type?: BlockType; color?: OptionColor | ''; bg?: OptionColor | ''; align?: BlockAlign }) => {
      const sel = selectedRef.current;
      if (!sel?.size) return;
      commit(
        blocksRef.current.map((b) => {
          if (!sel.has(b.id) || !TEXTLIKE.includes(b.type)) return b;
          const next: Block = { ...b };
          if (patch.type) {
            next.type = patch.type;
            if (!LIST_TYPES.includes(patch.type)) next.indent = 0;
            if (patch.type === 'callout' && !b.icon) next.icon = '💡';
            if (patch.type === 'code') next.text = escapeHtml(htmlToText(b.text));
          }
          if (patch.color !== undefined) next.color = patch.color || undefined;
          if (patch.bg !== undefined) next.bg = patch.bg || undefined;
          if (patch.align !== undefined && next.type !== 'code') next.align = patch.align === 'left' ? undefined : patch.align;
          return next;
        }),
      );
    },
    /** A new line above the first selected block, or below the last. */
    insert: (where: 'above' | 'below') => {
      const list = selectedBlocks();
      if (!list.length) return;
      setSelected(null);
      insertLineAt(where === 'above' ? indexOf(list[0].id) : indexOf(list[list.length - 1].id) + 1);
    },
    duplicate: () => {
      const list = selectedWithItems();
      if (!list.length) return;
      const after = list[list.length - 1].id;
      const next = [...blocksRef.current];
      next.splice(next.findIndex((b) => b.id === after) + 1, 0, ...list.map(cloneBlock));
      commit(next);
      setSelected(null);
      showToast(tx('已建立 {0} 個副本', list.length));
    },
    /** After the last selected block (or at the end). */
    paste: () => {
      const clip = readBlockClip();
      if (!clip?.blocks.length) return;
      const list = selectedWithItems();
      const next = [...blocksRef.current];
      const at = list.length ? next.findIndex((b) => b.id === list[list.length - 1].id) + 1 : next.length;
      next.splice(at, 0, ...clip.blocks.map(cloneBlock));
      commit(next);
      setSelected(null);
      showToast(tx('已貼上 {0} 個區塊', clip.blocks.length));
    },
    all: () => setSelected((cur) => (cur && cur.size === blocksRef.current.length ? new Set() : new Set(blocksRef.current.map((b) => b.id)))),
  };
  // Computers: press beside the page's text (in its margin) and drag a box over blocks
  // to select them, like Anytype; Delete / Backspace removes them, Ctrl+C / Ctrl+X copy / cut.
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    if (nested) return;
    const root = rootRef.current;
    const area = root?.closest<HTMLElement>('.page-scroll');
    if (!root || !area) return;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || !window.matchMedia('(pointer: fine)').matches) return;
      const target = e.target as HTMLElement;
      // Only from empty space: not text, not a control, not another part of the page.
      if (target.closest('.editable, button, input, textarea, select, a, .set, .popover, .modal, .select-bar, .page-head, .title-input, .relations-panel, [contenteditable="true"]')) return;
      if (target.closest('.block-row, .editor-tail')) return; // on a block (selection mode taps it)
      const r = root.getBoundingClientRect();
      if (e.clientY < r.top - 8) return; // above the blocks (title, cover)
      const start = { x: e.clientX, y: e.clientY };
      let moved = false;
      const pick = (x: number, y: number) => {
        const box = { left: Math.min(start.x, x), right: Math.max(start.x, x), top: Math.min(start.y, y), bottom: Math.max(start.y, y) };
        setMarquee({ x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top });
        const ids = new Set<string>();
        root.querySelectorAll<HTMLElement>(':scope > .block-row').forEach((row) => {
          const rr = row.getBoundingClientRect();
          // The blocks the box spans from top to bottom (it is drawn beside them).
          if (rr.bottom > box.top + 2 && rr.top < box.bottom - 2 && row.dataset.rowId) ids.add(row.dataset.rowId);
        });
        setSelected(ids.size ? ids : new Set());
      };
      const move = (ev: MouseEvent) => {
        if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        if (!moved) {
          moved = true;
          flush();
          (document.activeElement as HTMLElement | null)?.blur();
          window.getSelection()?.removeAllRanges();
        }
        ev.preventDefault();
        // Near the top or bottom: the page scrolls along.
        const ar = area.getBoundingClientRect();
        if (ev.clientY < ar.top + 40) area.scrollBy(0, -12);
        else if (ev.clientY > ar.bottom - 40) area.scrollBy(0, 12);
        pick(ev.clientX, ev.clientY);
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        setMarquee(null);
        if (!moved) {
          // A plain click beside the text: selection mode ends.
          setSelected((cur) => (cur ? null : cur));
          return;
        }
        setSelected((cur) => (cur && cur.size ? cur : null));
      };
      e.preventDefault(); // no text selection while drawing the box
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    };
    area.addEventListener('mousedown', onDown);
    return () => area.removeEventListener('mousedown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nested]);
  // Computers, like Anytype: selecting text and dragging out of the block selects whole
  // blocks instead (browsers keep a text selection inside one editable block), from the
  // one it began in to the one under the mouse.
  useEffect(() => {
    const root = rootRef.current;
    if (nested || !root) return;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || !window.matchMedia('(pointer: fine)').matches || selectedRef.current) return;
      const target = e.target as HTMLElement;
      if (!target.closest('.editable')) return;
      const startRow = topRowAt(e.clientX, e.clientY);
      const startId = startRow?.dataset.rowId;
      if (!startId) return;
      const from = indexOf(startId);
      let blockMode = false;
      const noSelect = (ev: Event) => ev.preventDefault();
      const move = (ev: MouseEvent) => {
        if (!(ev.buttons & 1)) return up();
        const row = topRowAt(Math.max(ev.clientX, root.getBoundingClientRect().left + 40), ev.clientY);
        const id = row?.dataset.rowId;
        if (!id) return;
        if (!blockMode) {
          if (id === startId) return;
          blockMode = true;
          flush();
          (document.activeElement as HTMLElement | null)?.blur();
          document.addEventListener('selectstart', noSelect);
        }
        window.getSelection()?.removeAllRanges();
        ev.preventDefault();
        setSelected(rangeFrom(new Set(), from, indexOf(id), true));
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.removeEventListener('selectstart', noSelect);
        if (blockMode) {
          // The click that ends the drag must not tick a block off again.
          const swallow = (ev: Event) => ev.stopPropagation();
          window.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
        }
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    };
    root.addEventListener('mousedown', onDown);
    return () => root.removeEventListener('mousedown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nested]);

  // Keys while blocks are selected (no text being edited).
  useEffect(() => {
    if (!selected?.size) return;
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        selectActions.remove();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        void selectActions.copy();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        void selectActions.cut();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectActions.all();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // The back button (Android's included) leaves selection mode first.
  useBackClose(!!selected, () => setSelected(null));
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selected]);

  /** The block being edited: the one focus says, or else the editable that has the focus (they can drift apart). */
  const liveFocus = (): string | null => {
    const list = blocksRef.current;
    if (focusedId && list.some((x) => x.id === focusedId)) return focusedId;
    const id = (document.activeElement as HTMLElement | null)?.dataset?.blockId;
    return id && list.some((x) => x.id === id) ? id : null;
  };

  /** For the block's menu: the text selected in it, or the linked word the caret is in. */
  const smartSelection = (el: HTMLElement | null): { range: Range; linked: boolean } | null => {
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount) return null;
    const range = sel.getRangeAt(0).cloneRange();
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
    const linked =
      [...el.querySelectorAll('[data-smart]')].some((x) => range.intersectsNode(x)) ||
      (range.collapsed ? smartRanges.current.some((x) => x.range.isPointInRange(range.startContainer, range.startOffset)) : !!smartTarget(range.toString().trim()));
    return linked || range.toString().trim() ? { range, linked } : null;
  };

  /** A page's or a set's card as a line or as a square, a set in full too (every card among these blocks). */
  const tileItems = (list: Block[]): MenuItem[] => {
    const cards = list.filter((b) => b.type === 'link' || b.type === 'set');
    if (!cards.length) return [];
    const ids = new Set(cards.map((b) => b.id));
    const isSet = (b: Block) => isSetTarget(space, b.targetId);
    // In full: the sets among them; pages stay as they are.
    const show = (how: CardShow) => commit(blocksRef.current.map((b) => (ids.has(b.id) && (how !== 'inline' || isSet(b)) ? { ...b, ...showCardAs(how) } : b)));
    return cardShowItems(cards.some(isSet), (how) => cards.every((b) => cardShow(b, isSet(b)) === how), show);
  };

  const blockMenuItems = (b: Block): (MenuItem | 'sep')[] => {
    const i = indexOf(b.id);
    const items: (MenuItem | 'sep')[] = [];
    if (menuSmart) {
      const { range, linked } = menuSmart;
      items.push({ label: linked ? tx('連結選項') : tx('自動連結'), icon: '⇢', onClick: () => void smartLink(range) });
    }
    const canMark = !!editorObj && !editorObj.isHome && !editorObj.isTemplate;
    if (canMark) {
      if (menuSmart && !menuSmart.range.collapsed && b.type !== 'code') items.push({ label: tx('稍後回來（選取的文字）...'), icon: '🔖', onClick: () => void laterOnWords(menuSmart.range) });
      else items.push({ label: b.editTodo ? tx('修改稍後回來...') : tx('稍後回來...'), icon: '🔖', onClick: () => void editTodoDialog(b) });
      if (b.editTodo) items.push({ label: tx('移除稍後回來'), icon: 'close', onClick: () => patchBlock(b.id, { editTodo: undefined }) });
    }
    if (items.length) items.push('sep');
    if (TEXTLIKE.includes(b.type)) {
      for (const it of SLASH_ITEMS.filter((x) => x.type && x.type !== 'divider')) {
        items.push({ label: it.label, icon: it.icon, checked: b.type === it.type, onClick: () => turnInto(b.id, it.type!) });
      }
      items.push('sep');
    }
    items.push(
      { label: tx('在上方插入一行'), icon: '↑', onClick: () => insertLineAt(indexOf(b.id)) },
      { label: tx('在下方插入一行'), icon: '↓', onClick: () => insertLineAt(indexOf(b.id) + 1) },
      ...(!nested ? [{ label: tx('選取多個區塊…'), icon: '☑', onClick: () => startSelect(b.id) }] : []),
      { label: tx('上移'), icon: '↑', onClick: () => i > 0 && moveBlock(b.id, blocks[i - 1].id, false) },
      { label: tx('下移'), icon: '↓', onClick: () => i < blocks.length - 1 && moveBlock(b.id, blocks[i + 1].id, true) },
      {
        label: tx('複製區塊'),
        icon: 'copy',
        onClick: () => insertAfter(b.id, { ...withoutMarks([b])[0], id: mkBlock().id }, null),
      },
      ...tileItems([b]),
      ...(editorObj && !editorObj.isHome
        ? [
            {
              label: tx('釘選到首頁'),
              icon: 'pin',
              onClick: () => {
                flush();
                void pinToHome(space.space.id, blocksRef.current.find((x) => x.id === b.id) ?? b).then(() => showToast(tx('已釘選到首頁')));
              },
            },
          ]
        : []),
      { label: tx('刪除'), icon: 'bin', danger: true, onClick: () => removeBlock(b.id) },
    );
    return items;
  };

  /** A card block's actions for its long-press menu (phones hold a card to get them). */
  const cardMenu = (id: string): (MenuItem | 'sep')[] => {
    const i = indexOf(id);
    const list = blocksRef.current;
    return [
      { label: tx('選取多個區塊…'), icon: '☑', onClick: () => startSelect(id) },
      ...(i > 0 ? [{ label: tx('上移'), icon: '↑', onClick: () => moveBlock(id, list[i - 1].id, false) }] : []),
      ...(i >= 0 && i < list.length - 1 ? [{ label: tx('下移'), icon: '↓', onClick: () => moveBlock(id, list[i + 1].id, true) }] : []),
      ...tileItems(list.filter((b) => b.id === id)),
      { label: tx('刪除區塊'), icon: 'bin', danger: true, onClick: () => removeBlock(id) },
    ];
  };

  /** What a page's card offers in selection mode: hold it, then 更多. */
  const pageItems = (o: EyesObject): (MenuItem | 'sep')[] => [
    { label: tx('開啟'), icon: 'forward', onClick: () => openObject(o.id) },
    { label: tx('在新分頁開啟'), icon: 'tabs', onClick: () => openInNewTab(o.id) },
    { label: o.isFavorite ? tx('取消最愛') : tx('加入最愛'), icon: 'star', onClick: () => void updateObject(o.id, { isFavorite: !o.isFavorite }) },
    'sep',
  ];

  const onBlankClick = () => {
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'text' && !htmlToText(last.text)) {
      const el = elOf(last.id);
      if (el) placeCaret(el, 'end');
    } else insertAfter(last?.id ?? null, mkBlock());
  };

  return (
    <CardBlockMenu.Provider value={nested ? null : cardMenu}>
    <div
      className={`editor${selected ? ' selecting' : ''}`}
      ref={rootRef}
      onCompositionStart={() => (composing.current = true)}
      onCompositionEnd={() => (composing.current = false)}
      onClick={(e) => {
        const sm = (e.target as HTMLElement).closest<HTMLElement>('[data-smart]');
        const word = sm?.dataset.smart ?? (window.getSelection()?.isCollapsed !== false ? smartWordAt(e.clientX, e.clientY) : null);
        if (word && !selected) {
          e.preventDefault();
          void openSmart(word);
          return;
        }
        const m = (e.target as HTMLElement).closest<HTMLElement>('[data-mention]');
        if (m?.dataset.mention) openObject(m.dataset.mention);
      }}
    >
      {blocks.map((b, i) => {
        if (hidden.has(b.id)) return null;
        const indent = b.indent ?? 0;
        const style = STYLABLE.includes(b.type) ? `${b.color ? ` fg-${b.color}` : ''}${b.bg ? ` tinted bg-${b.bg}` : ''}${b.align && b.align !== 'left' ? ` al-${b.align}` : ''}` : '';
        const isDrop = dropAt?.id === b.id;
        return (
          <div
            key={b.id}
            data-row-id={b.id}
            className={`block-row t-${b.type}${b.editTodo ? ' has-edit-todo' : ''}${style}${sections.get(b.id) ?? ''}${entering.has(b.id) ? ' enter' : ''} ${isDrop ? (dropAt.indent ? `drop-indent-${dropAt.indent > 0 ? 'in' : 'out'}` : dropAt.side ? `drop-${dropAt.side}` : dropAt.after ? 'drop-after' : 'drop-before') : ''} ${dragId === b.id ? 'dragging' : ''}${selected?.has(b.id) ? ' selected' : ''}${b.tile && (b.type === 'link' || b.type === 'set') ? ' tile' : ''}`}
            style={{ '--indent': indent } as React.CSSProperties}
            onTouchStart={(e) => rowTouchStart(b.id, e)}
            onClickCapture={(e) => {
              if (!selected) return;
              e.preventDefault();
              e.stopPropagation();
              toggleSelect(b.id);
            }}
            aria-selected={selected ? selected.has(b.id) : undefined}
            onDragOver={(e) => {
              if (!dragId && e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                setDropAt({ id: b.id, after: e.clientY > r.top + r.height / 2 });
                return;
              }
              if (!dragId) return;
              e.preventDefault();
              setDropAt(dropTarget(e.currentTarget, b, e.clientX, e.clientY));
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (!dragId && e.dataTransfer.files.length) {
                e.stopPropagation();
                const files = [...e.dataTransfer.files];
                const top = dropAt?.after === false && i === 0;
                const target = dropAt?.after === false ? (blocks[i - 1]?.id ?? null) : b.id;
                setDropAt(null);
                void addFiles(target, files, top);
                return;
              }
              if (dragId && dropAt) placeBlock(dragId, dropAt);
              setDragId(null);
              setDropAt(null);
            }}
          >
            <div className="block-handles">
              <button
                className="handle-btn"
                title={tx('新增區塊')}
                aria-label={tx('新增區塊')}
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
                title={tx('拖曳移動，點擊開啟選單')}
                aria-label={tx('區塊選單')}
                draggable
                onDragStart={(e) => {
                  setDragId(b.id);
                  dragStartX.current = e.clientX;
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', b.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDropAt(null);
                }}
                onClick={(e) => {
                  setMenuBlockId(b.id);
                  setMenuSmart(smartSelection(elOf(b.id)));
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
              nested={nested}
              onUnwrap={() => unwrapColumns(b.id)}
              onIconClick={(e) => {
                setIconBlockId(b.id);
                iconPop.open(e);
              }}
              onRemove={() => removeBlock(b.id)}
            />
            <LaterMark
              block={b}
              later={editorObj?.later}
              onBlock={() => void editTodoDialog(b)}
              onUnblock={() => patchBlock(b.id, { editTodo: undefined })}
              onEdit={(id) => void editMark(id)}
              onRemove={removeMark}
            />
          </div>
        );
      })}
      <div className="editor-tail" onClick={onBlankClick} />

      {suggest && !slash && (
        <SuggestMenu
          state={suggest}
          onPick={acceptSuggestion}
          onHover={(index) => setSuggest({ ...suggest, index })}
          onClose={() => setSuggest(null)}
        />
      )}
      {slash && slashItems.length > 0 && (
        <SlashMenu items={slashItems} index={slash.index} anchor={slash.anchor} onPick={runSlash} onClose={closeSlash} onHover={(index) => setSlash({ ...slash, index })} />
      )}
      {blockMenu.anchor && menuBlock && (
        <Popover anchor={blockMenu.anchor} onClose={blockMenu.close} width={236}>
          <MenuList items={blockMenuItems(menuBlock)} onClose={blockMenu.close} />
          {STYLABLE.includes(menuBlock.type) && <BlockStyle block={menuBlock} patch={(p) => patchBlock(menuBlock.id, p)} />}
        </Popover>
      )}
      {relPick && (
        <Popover anchor={relPick.anchor} onClose={() => setRelPick(null)} width={260}>
          <div className="menu-header">{tx('在頁面中顯示的屬性')}</div>
          <RelationPicker
            system
            exclude={['name', 'type', 'links', 'backlinks']}
            onPick={(key) => {
              setRelPick(null);
              void addToPage(key).then(() => relPick.pick(key));
            }}
          />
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
      {marquee && <div className="select-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
      {/* Selection mode, like Anytype: a bar at the top (select all, the count, done) and one
          at the bottom (the actions). On the screen itself (a portal): an animated page
          around it must not carry it off screen. */}
      {selected &&
        createPortal(
          <div className="select-bars" role="toolbar" aria-label={tx('已選取的區塊')}>
            <div className="select-top">
              <button className="select-top-btn" onClick={selectActions.all}>
                {selected.size === blocks.length ? tx('全不選') : tx('全選')}
              </button>
              <span className="select-count">{selected.size ? tx('已選取 {0} 個', selectedCount) : tx('點選區塊來選取')}</span>
              <button className="select-top-btn done" aria-label={tx('結束選取')} onClick={() => setSelected(null)}>
                {tx('完成')}
              </button>
            </div>
            <div className="select-bottom">
              {/* Computers: one wide bar, with select all, the count and done in it too. */}
              <button className="select-top-btn desk-only" onClick={selectActions.all}>
                {selected.size === blocks.length ? tx('全不選') : tx('全選')}
              </button>
              <span className="select-count desk-only">{selected.size ? tx('已選取 {0} 個', selectedCount) : tx('點選區塊來選取')}</span>
              <span className="select-sep desk-only" />
              <button className="select-act danger" disabled={!selected.size} onClick={selectActions.remove}>
                <Icon name="bin" size={20} />
                <span>{tx('刪除')}</span>
              </button>
              <button className="select-act" disabled={!selected.size} onClick={() => void selectActions.copy()}>
                <Icon name="copy" size={20} />
                <span>{tx('複製')}</span>
              </button>
              <button className="select-act" disabled={!selected.size} onClick={() => void selectActions.cut()}>
                <span className="select-glyph">✂</span>
                <span>{tx('剪下')}</span>
              </button>
              <button className="select-act" disabled={!readBlockClip()?.blocks.length} onClick={selectActions.paste}>
                <span className="select-glyph">📋</span>
                <span>{tx('貼上')}</span>
              </button>
              <button className="select-act desk-only" disabled={!selected.size} onClick={selectActions.duplicate}>
                <span className="select-glyph">⧉</span>
                <span>{tx('建立副本')}</span>
              </button>
              <button className="select-act desk-only" disabled={!selected.size} onClick={() => selectActions.insert('above')}>
                <span className="select-glyph">↑</span>
                <span>{tx('上方插入')}</span>
              </button>
              <button className="select-act desk-only" disabled={!selected.size} onClick={() => selectActions.insert('below')}>
                <span className="select-glyph">↓</span>
                <span>{tx('下方插入')}</span>
              </button>
              <button className="select-act" disabled={!selectedBlocks().some((b) => TEXTLIKE.includes(b.type))} onClick={stylePop.open}>
                <span className="select-glyph">Aa</span>
                <span>{tx('樣式')}</span>
              </button>
              {/* Phones: the rest under 更多 (computers drag blocks to move them). */}
              <button className="select-act phone-only" disabled={!selected.size} onClick={morePop.open}>
                <Icon name="more" size={20} />
                <span>{tx('更多')}</span>
              </button>
              <span className="select-sep desk-only" />
              <button className="select-top-btn done desk-only" aria-label={tx('結束選取')} onClick={() => setSelected(null)}>
                {tx('完成')}
              </button>
            </div>
            {stylePop.anchor && (
              <Popover anchor={stylePop.anchor} onClose={stylePop.close} width={300}>
                <div className="menu-header">{tx('轉換為')}</div>
                <div className="select-types">
                  {SLASH_ITEMS.filter((x) => x.type && TEXTLIKE.includes(x.type)).map((it) => (
                    <button key={it.id} className="select-type" onClick={() => selectActions.style({ type: it.type! })}>
                      <span className="select-type-icon">{it.icon}</span>
                      {it.label}
                    </button>
                  ))}
                </div>
                <BlockStyle
                  block={selectedBlocks().find((b) => TEXTLIKE.includes(b.type)) ?? mkBlock()}
                  patch={(p) =>
                    selectActions.style({
                      ...('color' in p ? { color: p.color ?? '' } : {}),
                      ...('bg' in p ? { bg: p.bg ?? '' } : {}),
                      ...('align' in p ? { align: p.align ?? 'left' } : {}),
                    })
                  }
                />
              </Popover>
            )}
            {morePop.anchor && (
              <Popover anchor={morePop.anchor} onClose={morePop.close} width={220}>
                <MenuList
                  onClose={morePop.close}
                  items={[
                    ...(selectedPage() ? pageItems(selectedPage()!) : []),
                    ...tileItems(selectedBlocks()),
                    ...(selectedBlocks().some((b) => b.type === 'link' || b.type === 'set') ? (['sep'] as const) : []),
                    { label: tx('上方插入'), icon: '↑', onClick: () => selectActions.insert('above') },
                    { label: tx('下方插入'), icon: '↓', onClick: () => selectActions.insert('below') },
                    'sep',
                    { label: tx('上移'), icon: '↑', onClick: () => selectActions.move(-1) },
                    { label: tx('下移'), icon: '↓', onClick: () => selectActions.move(1) },
                    'sep',
                    { label: tx('建立副本'), icon: 'copy', onClick: selectActions.duplicate },
                  ]}
                />
              </Popover>
            )}
          </div>,
          document.body,
        )}
      <FormatBar
        root={rootRef}
        onSmart={() => void smartLink()}
        onLater={
          editorObj && !editorObj.isHome && !editorObj.isTemplate
            ? () => {
                const sel = window.getSelection();
                if (sel?.rangeCount) void laterOnWords(sel.getRangeAt(0).cloneRange());
              }
            : undefined
        }
      />
      <MobileBar
        root={rootRef}
        onSlash={() => {
          const fid = liveFocus();
          if (!fid) return;
          const el = elOf(fid);
          if (!el) return;
          const off = caretOffset(el);
          openSlash(fid, off, 0);
        }}
        onIndent={(d) => {
          const fid = liveFocus();
          if (!fid) return;
          const b = blocksRef.current.find((x) => x.id === fid);
          const el = elOf(fid);
          if (!b || !el) return;
          patchBlock(fid, { indent: Math.max(0, Math.min(4, (b.indent ?? 0) + d)) }, { id: fid, at: caretOffset(el) });
        }}
        onMenu={() => {
          const fid = liveFocus();
          if (!fid) return;
          const el = elOf(fid);
          if (!el) return;
          setMenuBlockId(fid);
          setMenuSmart(smartSelection(el));
          blockMenu.openAt(anchorOf(el));
        }}
        onTodo={() => {
          const fid = liveFocus();
          if (!fid) return;
          const b = blocksRef.current.find((x) => x.id === fid);
          if (b) turnInto(fid, b.type === 'todo' ? 'text' : 'todo');
        }}
        onMention={() => {
          const fid = liveFocus();
          if (!fid) return;
          const el = elOf(fid);
          if (el) startMention(fid, caretOffset(el), false);
        }}
        onBlockColor={(k, c) => {
          const fid = liveFocus();
          if (!fid) return;
          // Text selected across blocks: all of them.
          const many = isSpanning(rootRef.current) ? new Set(touchedEditables(rootRef.current!).map((x) => x.dataset.blockId)) : null;
          if (many && many.size > 1) {
            commit(blocksRef.current.map((b) => (many.has(b.id) ? { ...b, [k]: c ?? undefined } : b)));
            return;
          }
          const el = elOf(fid);
          patchBlock(fid, { [k]: c ?? undefined }, el ? { id: fid, at: caretOffset(el) } : undefined);
        }}
      />
    </div>
    </CardBlockMenu.Provider>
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
  nested,
  onUnwrap,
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
  patchBlock: (id: string, patch: Partial<Block> | ((b: Block) => Partial<Block>)) => void;
  nested?: boolean;
  onUnwrap: () => void;
  onIconClick: (e: { currentTarget: Element }) => void;
  onRemove: () => void;
}) {
  const patch: Patch = (p) => patchBlock(b.id, p);
  const placeholder = PLACEHOLDER[b.type] ?? (focused ? tx('輸入 / 叫出指令，@ 提及物件') : '');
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
          <button className={`marker toggle-btn ${b.collapsed ? '' : 'open'}`} onClick={(e) => {
              const editor = e.currentTarget.closest('.editor');
              // Its lines come and go; what is under them makes room.
              glide(
                () => editor?.querySelectorAll<HTMLElement>('.block-row') ?? [],
                () => patchBlock(b.id, { collapsed: !b.collapsed }),
              );
            }} aria-label={tx('展開/收合')}>
            <Icon name="chevron" size={14} />
          </button>
          {editable()}
        </div>
      );
    case 'callout':
      return (
        <div className="callout">
          <button className="callout-icon" onClick={onIconClick}>
            <Emo e={b.icon || '💡'} />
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
      return b.tile ? <TileCard targetId={b.targetId} blockId={b.id} /> : <LinkCard targetId={b.targetId} blockId={b.id} />;
    case 'set':
      return b.tile ? <TileCard targetId={b.targetId} blockId={b.id} /> : <InlineSet block={b} patch={patch} />;
    case 'file':
      return <FileBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'table':
      return <TableBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'latex':
      return <LatexBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'embed':
      return <EmbedBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'bookmark':
      return <BookmarkBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'toc':
      return <TocBlock id={b.id} blocks={blocks} />;
    case 'progress':
      return <ProgressBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'recent':
    case 'favorites':
      return <ObjectListBlock block={b} patch={patch} onRemove={onRemove} />;
    case 'activity':
      return <ActivityBlock />;
    case 'editTodos':
      return (
        <div contentEditable={false}>
          <EditTodosSection />
        </div>
      );
    case 'shared':
      return (
        <div contentEditable={false}>
          <SharedSection />
        </div>
      );
    case 'tasks':
      return (
        <div contentEditable={false}>
          <TasksSection />
        </div>
      );
    case 'relation':
      return <RelationBlock relKey={b.relationKey} />;
    case 'columns':
      // Columns never nest: a nested list shows their contents as plain blocks.
      return nested ? <div className="muted small">{tx('（多欄）')}</div> : <ColumnsBlock block={b} patch={patch} onUnwrap={onUnwrap} onRemove={onRemove} />;
    default:
      return editable();
  }
}

function LinkCard({ targetId, blockId }: { targetId?: string; blockId?: string }) {
  const cardMenu = useContext(CardBlockMenu);
  const extra = cardMenu && blockId ? () => cardMenu(blockId) : undefined;
  const { objects, typeOf } = useSpace();
  const o = targetId ? objects.get(targetId) : undefined;
  if (!o || o.isArchived) return null;
  const type = typeOf(o);
  return (
    <button className="link-card" {...openProps(o.id, undefined, undefined, extra)} contentEditable={false}>
      <ObjIcon obj={o} type={type} size={22} />
      <span className="link-main">
        <span className="link-name">{o.name || tx('未命名')}</span>
        {o.description && <span className="link-desc">{o.description}</span>}
      </span>
      <span className="link-type">{type?.name}</span>
    </button>
  );
}

/** A page or a set shown as a square: its cover, icon and name (and, for a set, how many it holds). */
function TileCard({ targetId, blockId }: { targetId?: string; blockId?: string }) {
  const cardMenu = useContext(CardBlockMenu);
  const extra = cardMenu && blockId ? () => cardMenu(blockId) : undefined;
  const { objects, typeOf, all } = useSpace();
  const o = targetId ? objects.get(targetId) : undefined;
  if (!o || o.isArchived) return null;
  const type = typeOf(o);
  const isSet = type?.layout === 'set' || type?.layout === 'collection';
  const count = isSet ? sourceObjects(o, all).length : 0;
  return (
    <button className={`tile-card ${o.cover ? 'has-cover' : ''}`} {...openProps(o.id, undefined, undefined, extra)} contentEditable={false} title={o.name || tx('未命名')}>
      {o.cover && <Cover className="tile-cover" cover={o.cover} />}
      <span className="tile-icon">
        <ObjIcon obj={o} type={type} size={34} />
      </span>
      <span className="tile-name">{o.name || tx('未命名')}</span>
      <span className="tile-meta">{isSet ? tx('{0} 個物件', count) : type?.name}</span>
    </button>
  );
}

function InlineSet({ block: b, patch }: { block: Block; patch: Patch }) {
  const { objects, typeOf } = useSpace();
  const showPop = usePopover();
  const targetId = b.targetId;
  const o = targetId ? objects.get(targetId) : undefined;
  const layout = o ? typeOf(o)?.layout : undefined;
  if (!o || (layout !== 'set' && layout !== 'collection')) return <LinkCard targetId={targetId} />;
  // With views of its own, this block keeps its filters, sorts and views apart from the set's.
  const own = !!b.views?.length;
  const toggle = (
    <button
      className={`icon-btn ${own ? 'on' : ''}`}
      aria-label={own ? tx('改用來源的檢視') : tx('此區塊使用獨立檢視')}
      title={own ? tx('獨立檢視：篩選與檢視只屬於這個區塊（點擊改用來源的檢視）') : tx('使用來源的檢視（點擊讓這個區塊有自己的檢視）')}
      aria-pressed={own}
      onClick={() => {
        if (own) {
          void appConfirm(tx('改用來源集合的檢視？這個區塊自己的檢視與篩選會被移除。'), { ok: tx('改用'), danger: true }).then((yes) => yes && patch({ views: undefined, activeViewId: undefined }));
        } else patch(copyViews(o.views ?? [], o.activeViewId));
      }}
    >
      <Icon name="pin" />
    </button>
  );
  return (
    <div className="inline-set" contentEditable={false}>
      <div className="inline-set-title">
        <ObjIcon obj={o} type={typeOf(o)} />
        <InlineSetName id={o.id} name={o.name} placeholder={typeOf(o)?.layout === 'set' ? tx('未命名集合查詢') : tx('未命名收藏集')} />
        {own && <span className="chip small">{tx('獨立檢視')}</span>}
        <button className="icon-btn small" aria-label={tx('開啟完整頁面')} title={tx('開啟完整頁面')} {...openProps(o.id)}>
          <Icon name="open" size={15} />
        </button>
        <button className="icon-btn small" aria-label={tx('顯示方式')} title={tx('顯示方式')} aria-haspopup="menu" onClick={showPop.open}>
          <Icon name="more" size={15} />
        </button>
        {showPop.anchor && (
          <Popover anchor={showPop.anchor} onClose={showPop.close} width={200}>
            <MenuList onClose={showPop.close} items={cardShowItems(true, (how) => how === 'inline', (how) => patch(showCardAs(how)))} />
          </Popover>
        )}
      </div>
      <SetView obj={o} embedded viewStore={own ? blockViewStore(b, patch) : undefined} toolbarExtra={toggle} />
    </div>
  );
}

const isSetTarget = (space: Pick<ReturnType<typeof useSpace>, 'objects' | 'typeOf'>, id?: string): boolean => {
  const o = id ? space.objects.get(id) : undefined;
  const layout = o && space.typeOf(o)?.layout;
  return layout === 'set' || layout === 'collection';
};

const cardShowItems = (sets: boolean, on: (how: CardShow) => boolean, show: (how: CardShow) => void): MenuItem[] => [
  ...(sets ? [{ label: tx('內嵌顯示'), icon: '▤', checked: on('inline'), onClick: () => show('inline') }] : []),
  { label: tx('以一行顯示'), icon: '▭', checked: on('line'), onClick: () => show('line') },
  { label: tx('以方塊顯示'), icon: '▦', checked: on('tile'), onClick: () => show('tile') },
];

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
      aria-label={tx('內嵌集合名稱')}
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

// ---------------------------------------------------------------- heading panels

/**
 * 標題背景板. An H1 and everything under it, up to the next H1 (its H2s and
 * H3s included), form a card. (H2 and H3 headings get a bar beside their
 * text, in CSS.) Returns the classes of each row in a card: " sec", with
 * " sec-start" on the H1 and " sec-end" on the card's last row.
 */
function headingSections(visible: Block[]): Map<string, string> {
  const out = new Map<string, string>();
  let open = false;
  let last: string | null = null;
  const close = () => {
    if (last) out.set(last, `${out.get(last) ?? ''} sec-end`);
    last = null;
  };
  for (const b of visible) {
    if (b.type === 'h1' && !(b.indent ?? 0)) {
      close();
      open = true;
      out.set(b.id, ' sec sec-start');
    } else if (open) out.set(b.id, ' sec');
    if (open) last = b.id;
  }
  close();
  return out;
}

// ---------------------------------------------------------------- relation block

/** A relation of the page shown in its body: the name, and the value, editable in place. */
function RelationBlock({ relKey }: { relKey?: string }) {
  const obj = useContext(EditorObject);
  const space = useSpace();
  const rel = relKey ? space.relations.get(relKey) : undefined;
  if (!obj || !rel || rel.deletedAt) return <div className="rel-block missing">{tx('已刪除的屬性')}</div>;
  if (rel.format === 'progress')
    return (
      <div contentEditable={false}>
        <ProgressValue obj={obj} rel={rel} />
      </div>
    );
  return (
    <div className="rel-block" contentEditable={false}>
      <span className="rel-block-name" title={rel.name}>
        <span className="rel-icon">{FORMAT_ICON[rel.format]}</span>
        <span className="ellipsis">{rel.name}</span>
      </span>
      <div className="rel-block-value">
        <ValueEditor obj={obj} rel={rel} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- columns

function ColumnsBlock({ block: b, patch, onUnwrap, onRemove }: { block: Block; patch: Patch; onUnwrap: () => void; onRemove: () => void }) {
  const cols = b.columns?.length ? b.columns : [[mkBlock()], [mkBlock()]];
  const widths = b.widths?.length === cols.length ? b.widths : cols.map(() => 1);
  const wrap = useRef<HTMLDivElement>(null);
  const curCols = (cur: Block) => (cur.columns?.length ? cur.columns : cols);

  const startResize = (i: number, e: React.PointerEvent) => {
    e.preventDefault();
    const el = wrap.current;
    if (!el) return;
    const total = el.getBoundingClientRect().width;
    const startX = e.clientX;
    const sum = widths.reduce((a, w) => a + w, 0);
    const start = [...widths];
    const move = (ev: PointerEvent) => {
      const d = ((ev.clientX - startX) / total) * sum;
      const pair = start[i] + start[i + 1];
      const left = Math.max(pair * 0.15, Math.min(pair * 0.85, start[i] + d));
      const next = [...start];
      next[i] = Math.round(left * 100) / 100;
      next[i + 1] = Math.round((pair - left) * 100) / 100;
      el.style.gridTemplateColumns = template(next);
      el.dataset.widths = JSON.stringify(next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (el.dataset.widths) patch({ widths: JSON.parse(el.dataset.widths) as number[] });
      delete el.dataset.widths;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="columns-block" contentEditable={false}>
      <div className="columns-tools" onMouseDown={(e) => e.preventDefault()}>
        {cols.length < 5 && (
          <button
            className="chip small"
            title={tx('新增一欄')}
            onClick={() => patch((cur) => ({ columns: [...curCols(cur), [mkBlock()]], widths: undefined }))}
          >
            {tx('+欄')}
          </button>
        )}
        <button
          className="chip small"
          title={tx('移除最後一欄，內容併入前一欄')}
          onClick={() =>
            patch((cur) => {
              const c = curCols(cur);
              if (c.length <= 2) return {};
              const last = c[c.length - 1].filter((x) => x.type !== 'text' || htmlToText(x.text).trim());
              return { columns: [...c.slice(0, -2), [...c[c.length - 2], ...last]], widths: undefined };
            })
          }
          disabled={cols.length <= 2}
        >
          {tx('−欄')}
        </button>
        <button className="chip small" title={tx('取消分欄，內容依序排成單欄')} onClick={onUnwrap}>
          {tx('取消分欄')}
        </button>
        <button className="icon-btn small" aria-label={tx('刪除多欄區塊')} title={tx('刪除多欄區塊與其內容')} onClick={() => void appConfirm(tx('刪除這個多欄區塊和裡面的所有內容？'), { ok: tx('刪除'), danger: true }).then((yes) => yes && onRemove())}>
          <Icon name="bin" size={14} />
        </button>
      </div>
      <div className="columns" ref={wrap} style={{ gridTemplateColumns: template(widths) }}>
        {cols.map((col, ci) => (
          <div className="column" key={ci}>
            <BlockList
              nested
              source={col}
              save={(clean) => patch((cur) => ({ columns: curCols(cur).map((c, i) => (i === ci ? clean : c)) }))}
            />
            {ci < cols.length - 1 && <div className="col-resizer" onPointerDown={(e) => startResize(ci, e)} aria-hidden />}
          </div>
        ))}
      </div>
    </div>
  );
}

const template = (widths: number[]) => widths.map((w) => `minmax(0, ${w}fr)`).join(' ');

// ---------------------------------------------------------------- block style

/** Blocks whose text colour, background and alignment can be set. */
const STYLABLE: BlockType[] = ['text', 'h1', 'h2', 'h3', 'quote', 'callout', 'bullet', 'numbered', 'todo', 'toggle', 'table', 'latex', 'file', 'bookmark', 'toc'];

const COLOR_NAME: Record<OptionColor, string> = {
  grey: tx('灰'),
  yellow: tx('黃'),
  orange: tx('橙'),
  red: tx('紅'),
  pink: tx('粉'),
  purple: tx('紫'),
  blue: tx('藍'),
  ice: tx('冰藍'),
  teal: tx('青'),
  lime: tx('萊姆'),
};

function BlockStyle({ block: b, patch }: { block: Block; patch: (p: Partial<Block>) => void }) {
  const swatches = (key: 'color' | 'bg') => (
    <div className="swatches">
      <button className={`swatch none ${!b[key] ? 'on' : ''}`} title={tx('預設')} aria-label={tx('預設')} onClick={() => patch({ [key]: undefined })} />
      {OPTION_COLORS.map((c) => (
        <button
          key={c}
          className={`swatch ${key === 'color' ? 'fg' : 'bg'} c-${c} ${b[key] === c ? 'on' : ''}`}
          title={COLOR_NAME[c]}
          aria-label={`${key === 'color' ? tx('文字') : tx('背景')}${COLOR_NAME[c]}`}
          onClick={() => patch({ [key]: c })}
        >
          {key === 'color' ? 'A' : ''}
        </button>
      ))}
    </div>
  );
  return (
    <div className="block-style">
      <div className="menu-sep" />
      <div className="menu-header">{tx('文字顏色')}</div>
      {swatches('color')}
      <div className="menu-header">{tx('背景')}</div>
      {swatches('bg')}
      <div className="menu-header">{tx('對齊')}</div>
      <div className="seg small">
        {(
          [
            ['left', tx('靠左')],
            ['center', tx('置中')],
            ['right', tx('靠右')],
          ] as [BlockAlign, string][]
        ).map(([a, label]) => (
          <button key={a} className={(b.align ?? 'left') === a ? 'on' : ''} onClick={() => patch({ align: a === 'left' ? undefined : a })}>
            {label}
          </button>
        ))}
        <TabInk />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- smart fill

interface SuggestState {
  blockId: string;
  items: Suggestion[];
  index: number;
  anchor: Anchor;
}

function SuggestMenu({ state, onPick, onHover, onClose }: { state: SuggestState; onPick: (s: Suggestion) => void; onHover: (i: number) => void; onClose: () => void }) {
  return (
    <Popover anchor={state.anchor} onClose={onClose} width={300} className="suggest" backClose={false}>
      <div className="menu" role="listbox" aria-label={tx('智慧填寫建議')} onMouseDown={(e) => e.preventDefault()}>
        <div className="menu-header">
          <span>{tx('智慧填寫')}</span>
          <span className="hint desktop-only">{tx('Tab 填入 · Esc 略過')}</span>
          <span className="hint mobile-only">{tx('點選填入')}</span>
        </div>
        {state.items.map((it, i) => (
          <button
            key={it.text}
            role="option"
            aria-selected={i === state.index}
            className={`menu-item suggest-item ${i === state.index ? 'active' : ''}`}
            onMouseEnter={() => onHover(i)}
            onClick={() => onPick(it)}
          >
            <span className="grow ellipsis">{it.text}</span>
            {it.count > 1 && <span className="hint">{it.count} {tx('頁')}</span>}
          </button>
        ))}
      </div>
    </Popover>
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
                <span className="slash-icon"><MenuIcon icon={it.icon} /></span>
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

/** Colour the selected text (or its background); false when nothing is selected. */
function paintSelection(attr: 'data-color' | 'data-bg', c: OptionColor | null): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const host = (range.commonAncestorContainer.nodeType === 1 ? (range.commonAncestorContainer as Element) : range.commonAncestorContainer.parentElement)?.closest<HTMLElement>('.editable');
  if (!host) return false;
  const frag = range.extractContents();
  // Drop the same attribute inside the selection, then wrap it once.
  frag.querySelectorAll(`[${attr}]`).forEach((n) => n.removeAttribute(attr));
  let node: Node = frag;
  if (c) {
    const span = document.createElement('span');
    span.setAttribute(attr, c);
    span.appendChild(frag);
    node = span;
  }
  const last = node.nodeType === 11 ? node.lastChild : node;
  range.insertNode(node);
  if (last) {
    const r = document.createRange();
    r.setStartAfter(last);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  host.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/** The bookmark beside a block with something to come back to: straight to it, or, with marked words, their menu. */
function LaterMark({ block: b, later, onBlock, onUnblock, onEdit, onRemove }: { block: Block; later: EyesObject['later']; onBlock: () => void; onUnblock: () => void; onEdit: (id: string) => void; onRemove: (id: string) => void }) {
  const pop = usePopover();
  const words = wordMarks(b, later);
  if (!b.editTodo && !words.length) return null;
  const all = [...(b.editTodo ? [{ t: b.editTodo, edit: onBlock, remove: onUnblock }] : []), ...words.map((w) => ({ t: w.t, edit: () => onEdit(w.id), remove: () => onRemove(w.id) }))];
  return (
    <>
      <button className="edit-todo-mark" contentEditable={false} title={all.map(({ t }) => tx('稍後回來：{0}', t.name) + (t.note ? `\n${t.note}` : '')).join('\n')} aria-label={tx('稍後回來')} onClick={(e) => (words.length ? pop.open(e) : onBlock())}>
        <Emo e="🔖" />
        {all.length > 1 && <small>{all.length}</small>}
      </button>
      {pop.anchor && (
        <Popover anchor={pop.anchor} onClose={pop.close} width={280}>
          <MenuList
            onClose={pop.close}
            items={all.flatMap(({ t, edit, remove }, i): (MenuItem | 'sep')[] => [
              ...(i ? ['sep' as const] : []),
              { label: tx('修改：{0}', t.name), icon: '🔖', onClick: edit },
              { label: tx('移除：{0}', t.name), icon: 'close', onClick: remove },
            ])}
          />
        </Popover>
      )}
    </>
  );
}

function FormatBar({ root, onSmart, onLater }: { root: React.RefObject<HTMLDivElement | null>; onSmart: () => void; onLater?: () => void }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    if (!pos) setPaletteOpen(false);
  }, [pos]);
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return setPos(null);
      const r = sel.getRangeAt(0);
      const host = (r.commonAncestorContainer.nodeType === 1 ? (r.commonAncestorContainer as Element) : r.commonAncestorContainer.parentElement)?.closest('.editable');
      if (!host || host.closest('.editor') !== root.current || host.classList.contains('b-code')) return setPos(null);
      const rect = r.getBoundingClientRect();
      setPos({ x: rect.left + rect.width / 2, y: rect.top });
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [root]);
  if (!pos) return null;
  const run = (cmd: string, arg?: string) => document.execCommand(cmd, false, arg);
  const paint = (attr: 'data-color' | 'data-bg', c: OptionColor | null) => {
    paintSelection(attr, c);
    setPaletteOpen(false);
  };
  const btn = (label: React.ReactNode, title: string, fn: () => void, cls = '') => (
    <button
      className={`fmt-btn ${cls}`}
      title={title}
      aria-label={title}
      onMouseDown={(e) => {
        e.preventDefault();
        fn();
      }}
    >
      {label}
    </button>
  );
  return (
    <div className="format-bar" style={{ left: Math.max(8, Math.min(pos.x - 140, window.innerWidth - 288)), top: Math.max(8, pos.y - 46) }}>
      {btn('B', tx('粗體 Ctrl+B'), () => run('bold'), 'b')}
      {btn('I', tx('斜體 Ctrl+I'), () => run('italic'), 'i')}
      {btn('U', tx('底線 Ctrl+U'), () => run('underline'), 'u')}
      {btn('S', tx('刪除線 Ctrl+Shift+S'), () => run('strikeThrough'), 's')}
      {btn('</>', tx('行內程式碼 Ctrl+E'), () => {
        const sel = window.getSelection();
        if (!sel) return;
        const text = sel.toString();
        run('insertHTML', `<code>${escapeHtml(text)}</code>`);
      })}
      {btn('🔗', tx('連結'), () => {
        // The dialog takes the focus: keep the selection and put it back for the link.
        const sel = window.getSelection();
        const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        const host = (range?.commonAncestorContainer.nodeType === 1 ? (range.commonAncestorContainer as Element) : range?.commonAncestorContainer.parentElement)?.closest<HTMLElement>('.editable');
        void appPrompt(tx('連結網址'), 'https://').then((url) => {
          if (!url || !/^(https?:|mailto:|tel:)/.test(url) || !range || !host) return;
          host.focus();
          const s = window.getSelection();
          s?.removeAllRanges();
          s?.addRange(range);
          run('createLink', url);
          host.dispatchEvent(new Event('input', { bubbles: true }));
        });
      })}
      {btn('⇢', tx('自動連結：前往這個字的主頁面'), onSmart, 'smart-btn')}
      {onLater && btn(<Emo e="🔖" />, tx('稍後回來：標記選取的文字'), onLater, 'later-btn')}
      {btn('A', tx('文字顏色與背景'), () => setPaletteOpen((v) => !v), 'color')}
      {btn('✕', tx('清除格式'), () => run('removeFormat'))}
      {paletteOpen && (
        <div className="fmt-palette" onMouseDown={(e) => e.preventDefault()}>
          <div className="swatches">
            <button className="swatch none" title={tx('預設文字顏色')} aria-label={tx('預設文字顏色')} onClick={() => paint('data-color', null)} />
            {OPTION_COLORS.map((c) => (
              <button key={c} className={`swatch fg c-${c}`} title={COLOR_NAME[c]} aria-label={tx('文字{0}', COLOR_NAME[c])} onClick={() => paint('data-color', c)}>
                A
              </button>
            ))}
          </div>
          <div className="swatches">
            <button className="swatch none" title={tx('無背景')} aria-label={tx('無背景')} onClick={() => paint('data-bg', null)} />
            {OPTION_COLORS.map((c) => (
              <button key={c} className={`swatch bg c-${c}`} title={COLOR_NAME[c]} aria-label={tx('背景{0}', COLOR_NAME[c])} onClick={() => paint('data-bg', c)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- mobile toolbar

/**
 * Buttons in the phone's editing bars: they act when the finger lifts (so the
 * text keeps its selection), but only for a tap: a swipe to scroll the row
 * does nothing, whatever button it ends on.
 */
function tapProps(fn: () => void) {
  return {
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      const t = e.touches[0];
      if (t) e.currentTarget.dataset.tap = `${t.clientX},${t.clientY}`;
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      const [x, y] = (e.currentTarget.dataset.tap ?? '').split(',').map(Number);
      delete e.currentTarget.dataset.tap;
      const t = e.changedTouches[0];
      if (e.cancelable) e.preventDefault(); // no click after it
      if (t && Number.isFinite(x) && Math.hypot(t.clientX - x, t.clientY - y) < 10) fn();
    },
    onClick: fn,
  };
}

/** How many editing toolbars are showing (see MobileBar). */
let editingBars = 0;

function MobileBar({
  root,
  onSlash,
  onIndent,
  onTodo,
  onMention,
  onMenu,
  onBlockColor,
}: {
  /** Colour the whole block (when no text is selected). */
  onBlockColor: (k: 'color' | 'bg', c: OptionColor | null) => void;
  root: React.RefObject<HTMLDivElement | null>;
  /** The block's menu (move, copy, pin to home, delete…): phones have no handles to open it. */
  onMenu: () => void;
  onSlash: () => void;
  onIndent: (d: 1 | -1) => void;
  onTodo: () => void;
  onMention: () => void;
}) {
  const [active, setActive] = useState(false);
  const [bottom, setBottom] = useState(0);
  const tools = useToolbar((s) => s.tools);
  const [palette, setPalette] = useState<'data-color' | 'data-bg' | null>(null);
  // The bars above it (previous / next) sit on its top edge, measured: its
  // height depends on the font size and the space for the system's navigation.
  // Kept without the keyboard's part (--kbd-h), so they move with it in the same frame.
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!active) return;
    const measure = () => {
      // Not shown on a computer: it takes no room there (measured, it would seem to take all of it).
      const tops = [barRef.current, document.querySelector('.mobile-palette')].flatMap((x) => (x instanceof HTMLElement && x.offsetHeight ? [x.getBoundingClientRect().top] : []));
      const kbd = parseFloat(root.style.getPropertyValue('--kbd-h')) || 0;
      if (!tops.length) root.style.removeProperty('--kbdbar-h');
      else root.style.setProperty('--kbdbar-h', `${Math.max(0, Math.round(window.innerHeight - Math.min(...tops) - kbd))}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (barRef.current) ro.observe(barRef.current);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', measure);
    window.addEventListener('resize', measure);
    const t = setInterval(measure, 500);
    return () => {
      ro.disconnect();
      vv?.removeEventListener('resize', measure);
      window.removeEventListener('resize', measure);
      clearInterval(t);
    };
  }, [active, bottom, palette]);
  useEffect(() => {
    if (!active) setPalette(null);
  }, [active]);
  useEffect(() => {
    const onFocus = () => {
      const a = document.activeElement;
      if (a && a === root.current && isSpanning(root.current)) return setActive(true); // text selected across blocks
      setActive(!!a && a.closest('.editor') === root.current && a.classList.contains('editable') && a.closest<HTMLElement>('.block-row')?.dataset.rowId === (a as HTMLElement).dataset.blockId);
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
  // Several editors (columns, the home page) each have a bar: count the active ones.
  useEffect(() => {
    if (!active) return;
    editingBars++;
    document.body.classList.add('editing');
    return () => {
      editingBars = Math.max(0, editingBars - 1);
      if (editingBars) return;
      document.body.classList.remove('editing');
      document.documentElement.style.removeProperty('--kbdbar-h');
    };
  }, [active]);
  if (!active) return null;
  const btn = (id: ToolId, fn: () => void, on = false) => (
    <button
      key={id}
      aria-label={TOOLS[id].name}
      className={`kbd-tool-${id} ${on ? 'on' : ''}`}
      {...tapProps(fn)}
    >
      {TOOLS[id].label}
    </button>
  );
  const act: Record<ToolId, () => void> = {
    todo: onTodo,
    bold: () => document.execCommand('bold'),
    italic: () => document.execCommand('italic'),
    underline: () => document.execCommand('underline'),
    strike: () => document.execCommand('strikeThrough'),
    code: () => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) document.execCommand('insertHTML', false, `<code>${escapeHtml(sel.toString())}</code>`);
    },
    color: () => setPalette(palette === 'data-color' ? null : 'data-color'),
    bg: () => setPalette(palette === 'data-bg' ? null : 'data-bg'),
    menu: onMenu,
    hide: () => (document.activeElement as HTMLElement | null)?.blur(),
    slash: onSlash,
    mention: onMention,
    indent: () => onIndent(1),
    outdent: () => onIndent(-1),
  };
  // A colour: the selected text, or (nothing selected) the whole block.
  const pick = (c: OptionColor | null) => {
    const attr = palette!;
    if (!paintSelection(attr, c)) onBlockColor(attr === 'data-color' ? 'color' : 'bg', c);
    setPalette(null);
  };
  const swatch = (c: OptionColor | null) => (
    <button
      key={c ?? 'none'}
      className={`swatch ${palette === 'data-color' ? 'fg' : 'bg'} ${c ? `c-${c}` : 'none'}`}
      aria-label={`${palette === 'data-color' ? tx('文字') : tx('背景')}${c ? COLOR_NAME[c] : tx('預設')}`}
      {...tapProps(() => pick(c))}
    >
      {palette === 'data-color' && c ? 'A' : ''}
    </button>
  );
  return (
    <>
      {palette && (
        <div className="mobile-palette" role="group" aria-label={palette === 'data-color' ? tx('文字顏色') : tx('背景顏色')} style={{ bottom: `calc(${bottom + 46}px + var(--kbd-h, 0px))` }}>
          {[null, ...OPTION_COLORS].map(swatch)}
        </div>
      )}
      <div className="mobile-kbd-bar" ref={barRef} style={{ bottom: `calc(${bottom}px + var(--kbd-h, 0px))` }}>
        {tools.map((id) => btn(id, act[id], (id === 'color' && palette === 'data-color') || (id === 'bg' && palette === 'data-bg')))}
      </div>
    </>
  );
}
