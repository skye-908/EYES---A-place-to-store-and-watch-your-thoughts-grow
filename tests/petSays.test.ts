import { describe, expect, it } from 'vitest';
import type { EyesObject } from '../src/db/schema';
import { pickBack, pickSay, savedLine, saysOf } from '../src/lib/petSays';
import { dayKey } from '../src/lib/activity';
import { DAILY_KEY, didKey, EVERY_DAY } from '../src/lib/tasks';

const NOW = new Date(2026, 11, 26, 9).getTime(); // Saturday
const obj = (id: string, name: string, more: object = {}) => ({ id, name, relations: {}, blocks: [], updatedAt: 1, createdAt: 1, ...more }) as unknown as EyesObject;
const space = { id: 's', name: '我的空間' };
const seen = (all: EyesObject[], now = NOW) => {
  const s = saysOf(space, all, now);
  return new Set(Array.from({ length: 300 }, () => pickSay(s, now).text));
};
describe('what the 桌寵 says', () => {
  const daily = (more: object = {}) => obj('d', '喝水', { relations: { [DAILY_KEY]: EVERY_DAY, ...more } });
  it('has only the greeting when there is nothing else', () => {
    expect([...seen([])]).toEqual(['早安，我的空間']);
    expect([...seen([], new Date(2026, 11, 26, 19).getTime())]).toEqual(['晚安，我的空間']);
  });
  it('speaks of a daily task until it is done, on its days', () => {
    const line = '我的空間，您今天還沒完成喝水，去看看嗎？';
    expect(seen([daily()]).has(line)).toBe(true);
    expect(seen([daily({ [didKey(dayKey(NOW))]: true })]).has(line)).toBe(false);
    expect(seen([daily({ [DAILY_KEY]: '12345' })]).has(line)).toBe(false);
    expect(seen([obj('d', '喝水', { relations: { [DAILY_KEY]: EVERY_DAY }, isArchived: true })]).has(line)).toBe(false);
  });
  it('uses the name a shared page has now, cut when it is long', () => {
    const shared = (name: string) => saysOf(space, [obj('f', name, { relations: { __shared: 5 } })], NOW).shared[0];
    expect(shared('草圖')).toEqual({ text: '檔案草圖已收錄，您要整理這份世界線資訊嗎？', to: { id: 'f' } });
    expect(shared('長'.repeat(300)).text.length).toBeLessThan(90);
    expect(savedLine('草圖')).toBe('草圖已收錄至EYES。');
  });
  it('does not say the same twice when there is something else', () => {
    const s = saysOf(space, [daily()], NOW);
    let last = '';
    for (let i = 0; i < 100; i++) {
      const t = pickSay(s, NOW, Math.random, last).text;
      expect(t).not.toBe(last);
      last = t;
    }
    expect(s.back).toContain(pickBack(s).text);
    expect(s.back[0]).toBe('回來了嗎？我的空間');
  });
});
