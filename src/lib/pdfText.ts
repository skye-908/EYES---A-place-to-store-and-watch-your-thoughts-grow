// The lines of a PDF, with where they stand and how big they are (what lib/pdfEntries
// tells entries and fields apart by). The PDF reader is only loaded when importing.

export interface PdfLine {
  text: string;
  size: number;
  /** Left and right edge, and how far down the page (points). */
  x0: number;
  x1: number;
  y: number;
  page: number;
  pageW: number;
  pageH: number;
}

/** Radicals that Unicode's own normalization leaves as they are. */
const RADICALS: Record<string, string> = Object.fromEntries(
  [...'⺠民⻁虎⻄西⻅見⻆角⻋車⻑長⻒長⻓长⻔門⻘青⻙韋⻚頁⻛風⻜飛⻝食⻢馬⻣骨⻤鬼⻥魚⻦鳥⻨麥⻩黃⻫齊⻭齒⻮齿⻯竜⻰龍⺟母⻌辶⻏阝⻖阝'].reduce<[string, string][]>((all, c, i, s) => (i % 2 ? all : [...all, [c, s[i + 1]]]), []),
);

/**
 * PDFs made by browsers often write 色, 水, 高… as the radicals ⾊, ⽔, ⾼: they look the
 * same, but searching for the word would not find them. Full-width punctuation is left alone.
 */
export const plainChars = (s: string): string =>
  s
    .replace(/[\u2f00-\u2fdf\uf900-\ufaff]/g, (c) => c.normalize('NFKC'))
    .replace(/[\u2e80-\u2eff]/g, (c) => RADICALS[c] ?? c.normalize('NFKC'))
    .replace(/[\u00a0\u2000-\u200a\u3000]/g, ' ')
    .replace(/[\u200b-\u200d\ufeff\u00ad\0]/g, '');

interface Piece {
  str: string;
  transform: number[];
  width: number;
}

/** Pieces of text on one page, as lines in reading order. */
export function linesOf(pieces: Piece[], page: number, pageW: number, pageH: number): PdfLine[] {
  const rows: { y: number; size: number; items: { s: string; x0: number; x1: number; size: number }[] }[] = [];
  for (const p of pieces) {
    if (!p.str.trim()) continue; // gaps are told by where the text stands
    const size = Math.hypot(p.transform[2], p.transform[3]) || 10;
    const y = pageH - p.transform[5];
    const item = { s: plainChars(p.str), x0: p.transform[4], x1: p.transform[4] + p.width, size };
    let row = rows.find((r) => Math.abs(r.y - y) < Math.max(r.size, size) * 0.4);
    if (!row) rows.push((row = { y, size, items: [] }));
    row.items.push(item);
    row.size = Math.max(row.size, size);
  }
  return rows
    .sort((a, b) => a.y - b.y)
    .map((r) => {
      const items = r.items.sort((a, b) => a.x0 - b.x0);
      let text = '';
      items.forEach((it, i) => {
        const gap = i ? it.x0 - items[i - 1].x1 : 0;
        if (gap > r.size * 0.15 && !text.endsWith(' ')) text += ' ';
        text += it.s;
      });
      return { text: text.trim(), size: Math.round(r.size * 2) / 2, x0: items[0].x0, x1: Math.max(...items.map((i) => i.x1)), y: r.y, page, pageW, pageH };
    });
}

export async function readPdf(bytes: Uint8Array, onPage?: (done: number, total: number) => void): Promise<PdfLine[]> {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  if (typeof Worker !== 'undefined' && !pdf.GlobalWorkerOptions.workerPort) {
    const { default: PdfWorker } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker');
    pdf.GlobalWorkerOptions.workerPort = new PdfWorker();
  }
  const task = pdf.getDocument({ data: bytes, verbosity: 0 });
  try {
    const doc = await task.promise;
    const lines: PdfLine[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      lines.push(...linesOf(content.items.filter((i): i is typeof i & Piece => 'str' in i), n, width, height));
      page.cleanup();
      onPage?.(n, doc.numPages);
    }
    return lines;
  } finally {
    void task.destroy();
  }
}
