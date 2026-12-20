// The phone's editing toolbar: which buttons, in which order (設定 › 手機編輯工具列).
// Kept on this device.

import { create } from 'zustand';

export type ToolId = 'todo' | 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'color' | 'bg' | 'menu' | 'hide' | 'slash' | 'mention' | 'indent' | 'outdent';

export const TOOLS: Record<ToolId, { label: string; name: string }> = {
  todo: { label: '☑', name: '待辦' },
  bold: { label: 'B', name: '粗體' },
  italic: { label: 'I', name: '斜體' },
  underline: { label: 'U', name: '底線' },
  strike: { label: 'S', name: '刪除線' },
  code: { label: '</>', name: '行內程式碼' },
  color: { label: 'A', name: '文字顏色' },
  bg: { label: '▇', name: '背景顏色' },
  menu: { label: '⋮', name: '區塊選單' },
  hide: { label: '⌄', name: '收起鍵盤' },
  slash: { label: '/', name: '指令選單' },
  mention: { label: '@', name: '提及' },
  indent: { label: '→', name: '縮排' },
  outdent: { label: '←', name: '取消縮排' },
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
