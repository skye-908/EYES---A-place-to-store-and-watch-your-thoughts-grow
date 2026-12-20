// Builds src/data/emoji.json, the emoji picker's data, from emojibase-data
// (MIT): every emoji with its Traditional Chinese name and keywords, its
// English name, group, Unicode emoji version and skin tones.
//
//   node scripts/build-emoji.mjs
//
// Rows: [emoji, 中文名稱, 中文關鍵字 (space-separated), English name, group, version, skin tones?]
import { readFileSync, writeFileSync } from 'node:fs';

const load = (p) => JSON.parse(readFileSync(new URL(`../node_modules/emojibase-data/${p}`, import.meta.url), 'utf8'));
const zh = load('zh-hant/data.json');
const en = new Map(load('en/data.json').map((e) => [e.hexcode, e]));
const groups = load('zh-hant/messages.json').groups;

const rows = zh
  .filter((e) => e.group !== undefined && e.group !== 2) // 2 = components (skin tone swatches, hair)
  .sort((a, b) => a.order - b.order)
  .map((e) => {
    const skins = (e.skins ?? []).filter((s) => typeof s.tone === 'number').map((s) => s.emoji);
    const row = [e.emoji, e.label, (e.tags ?? []).join(' '), en.get(e.hexcode)?.label ?? '', e.group, e.version ?? 0];
    if (skins.length === 5) row.push(skins.join(' '));
    return row;
  });

const out = {
  source: 'emojibase-data ' + JSON.parse(readFileSync(new URL('../node_modules/emojibase-data/package.json', import.meta.url), 'utf8')).version,
  groups: groups.filter((g) => g.order !== 2).map((g) => [g.order, g.message]),
  emoji: rows,
};
writeFileSync(new URL('../src/data/emoji.json', import.meta.url), JSON.stringify(out));
console.log(`${rows.length} emoji`);
