// The phone's editing toolbar: which buttons, in which order (設定 › 手機編輯工具列).
// Kept on this device.

import { create } from 'zustand';
import { tx } from '../../i18n';

export type ToolId = 'todo' | 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'color' | 'bg' | 'menu' | 'hide' | 'slash' | 'mention' | 'indent' | 'outdent';

export const TOOLS: Record<ToolId, { label: string; name: string }> = {
  todo: { label: '☑', name: tx('待辦') },
  bold: { label: 'B', name: tx('粗體') },
  italic: { label: 'I', name: tx('斜體') },
  underline: { label: 'U', name: tx('底線') },
  strike: { label: 'S', name: tx('刪除線') },
  code: { label: '</>', name: tx('行內程式碼') },
  color: { label: 'A', name: tx('文字顏色') },
  bg: { label: '▇', name: tx('背景顏色') },
  menu: { label: '⋮', name: tx('區塊選單') },
  hide: { label: '⌄', name: tx('收起鍵盤') },
  slash: { label: '/', name: tx('指令選單') },
  mention: { label: '@', name: tx('提及') },
  indent: { label: '→', name: tx('縮排') },
  outdent: { label: '←', name: tx('取消縮排') },
};

/** Without "/", "@" and the indent arrows: typing / and @ works, and blocks are indented by dragging. */
export const DEFAULT_TOOLS: ToolId[] = ['todo', 'bold', 'italic', 'color', 'bg', 'menu', 'hide'];

const KEY = 'eyes.mobileToolbar';

function load(): ToolId[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as string[] | null;
    if (Array.isArray(raw)) return raw.filter((x): x is ToolId => x in TOOLS);
  } catch {
    /* ignore */
  }
  return DEFAULT_TOOLS;
}

export const useToolbar = create<{ tools: ToolId[]; set: (t: ToolId[]) => void }>((set) => ({
  tools: typeof localStorage === 'undefined' ? DEFAULT_TOOLS : load(),
  set: (tools) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(tools));
    } catch {
      /* private mode */
    }
    set({ tools });
  },
}));
