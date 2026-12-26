// The four times of day for the home page's greeting, and what each says unless changed.
import type { Space } from '../db/schema';
import { tx } from '../i18n';

export const GREETING_SLOTS = [
  { label: tx('深夜'), hours: tx('0–5 點'), text: tx('夜深了') },
  { label: tx('早上'), hours: tx('5–12 點'), text: tx('早安') },
  { label: tx('下午'), hours: tx('12–18 點'), text: tx('午安') },
  { label: tx('晚上'), hours: tx('18–24 點'), text: tx('晚安') },
];

/** Which of the four times of day an hour is in (深夜, 早上, 下午, 晚上). */
export const greetingSlot = (hour: number) => (hour < 5 ? 0 : hour < 12 ? 1 : hour < 18 ? 2 : 3);

export function greetingFor(space: Pick<Space, 'greetings'>, hour: number): string {
  const i = greetingSlot(hour);
  return space.greetings?.[i]?.trim() || GREETING_SLOTS[i].text;
}
/** What goes between the greeting and the space's name. */
export const greetingComma = (greet: string): string => (/[，。！？!?,.~～…]$/.test(greet) ? ' ' : tx('，'));
