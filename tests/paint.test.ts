import { beforeEach, expect, it } from 'vitest';
import { paintSelection } from '../src/components/editor/FormatBar';

const select = (html: string, word: string) => {
  document.body.innerHTML = `<div class="editable" contenteditable="true">${html}</div>`;
  const el = document.querySelector<HTMLElement>('.editable')!;
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const at = n.textContent!.indexOf(word);
    if (at < 0) continue;
    const r = document.createRange();
    r.setStart(n, at);
    r.setEnd(n, at + word.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  }
  return el;
};
beforeEach(() => getSelection()?.removeAllRanges());

it('a colour, then a background, on the same words: they stay selected', () => {
  const el = select('處於導航中', '導航');
  expect(paintSelection('data-color', 'red', true)).toBe(true);
  expect(getSelection()!.toString()).toBe('導航');
  paintSelection('data-bg', 'blue', true);
  expect(getSelection()!.toString()).toBe('導航');
  expect(el.innerHTML).toBe('處於<span data-bg="blue"><span data-color="red">導航</span></span>中');
  paintSelection('data-color', 'lime', true);
  paintSelection('data-bg', null, true);
  paintSelection('data-color', null, true);
  expect(el.textContent).toBe('處於導航中');
  expect(el.querySelector('[data-color], [data-bg]')).toBeNull();
});
it('taken off a part of coloured words, the rest keeps it, and bold stays bold', () => {
  const el = select('<span data-color="red">甲<b>乙丙丁</b>戊</span>', '丙');
  paintSelection('data-color', null, true);
  expect(el.innerHTML).toBe('<span data-color="red">甲<b>乙</b></span><b>丙</b><span data-color="red"><b>丁</b>戊</span>');
  expect(getSelection()!.toString()).toBe('丙');
});
it('another colour inside, and the background around it kept', () => {
  const el = select('<span data-color="red" data-bg="blue">甲乙丙</span>', '乙');
  paintSelection('data-color', 'teal');
  expect(el.innerHTML).toBe('<span data-color="red" data-bg="blue">甲</span><span data-color="teal"><span data-bg="blue">乙</span></span><span data-color="red" data-bg="blue">丙</span>');
  expect(getSelection()!.isCollapsed).toBe(true);
});
