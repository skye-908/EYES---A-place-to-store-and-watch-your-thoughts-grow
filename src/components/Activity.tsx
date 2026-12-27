// 編輯紀錄: a month as a small calendar (darker = more edited that day), and what was edited
// each day. As a block it opens a day under the calendar; the page lists the whole month.
import { useEffect, useMemo, useState } from 'react';
import type { EyesObject } from '../db/schema';
import { recordActivity } from '../db/repo';
import { dayKey, monthsBefore, mostEdited, readActivity, readEdited, type DayActivity } from '../lib/activity';
import { pinWidget, useWidgetStatus } from '../lib/widget';
import { navigate } from '../state/router';
import { useSpace } from '../state/space';
import { EmoText, Icon, ObjIcon } from './common';
import { openProps } from './ObjectOpen';
import { Arrive, Fold } from './motion';
import { displayName } from './sets/SetView';
import { useToday } from '../state/today';
import { TopBar } from './TopBar';
import { lang, tx } from '../i18n';

const PER_DAY = 8;
const PER_MEMORY = 3;
const NONE: DayActivity = { items: 0, chars: 0 };
const dateOf = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const dayName = (day: string, today: string): string => {
  const date = dateOf(day).toLocaleDateString(lang === 'en' ? 'en-US' : 'zh-TW', { month: 'long', day: 'numeric', weekday: 'short' });
  return day === today ? tx('今天 · {0}', date) : date;
};

/** What was edited, per day; the edits of the last moments are written down first. */
function useActivity() {
  const space = useSpace();
  const spaceId = space.space?.id;
  useEffect(() => {
    if (spaceId) void recordActivity(spaceId);
  }, [spaceId]);
  const home = space.home;
  return useMemo(() => ({ counts: readActivity(home), edited: readEdited(home) }), [home]);
}

function useMonth(today: string) {
  const [at, setAt] = useState(() => today.slice(0, 7));
  const [y, m] = at.split('-').map(Number);
  const move = (by: number) => setAt(dayKey(new Date(y, m - 1 + by, 1).getTime()).slice(0, 7));
  return { y, m, last: at >= today.slice(0, 7), move };
}
type Month = ReturnType<typeof useMonth>;
const daysOf = ({ y, m }: Month): string[] => Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => dayKey(new Date(y, m - 1, i + 1).getTime()));

function Calendar({ month, counts, today, chosen, onChoose, onMove }: { month: Month; counts: Map<string, DayActivity>; today: string; chosen: string | null; onChoose: (day: string) => void; onMove: () => void }) {
  const { y, m } = month;
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // weeks start on Monday
  const cells = daysOf(month).map((key) => ({ key, ...(counts.get(key) ?? NONE) }));
  const max = Math.max(1, ...cells.map((c) => c.items));
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const move = (by: number) => {
    month.move(by);
    onMove();
  };
  return (
    <div className="activity-cal">
      <div className="activity-month">
        <button className="icon-btn tiny" aria-label={tx('上個月')} onClick={() => move(-1)}>
          ‹
        </button>
        <span>
          {y} {tx('年')} {m} {tx('月')}
        </span>
        <button className="icon-btn tiny" aria-label={tx('下個月')} disabled={month.last} onClick={() => move(1)}>
          ›
        </button>
      </div>
      <div className="activity-grid" role="group" aria-label={tx('{0} 年 {1} 月的編輯紀錄', y, m)}>
        {[tx('一'), tx('二'), tx('三'), tx('四'), tx('五'), tx('六'), tx('日')].map((d) => (
          <span key={d} className="activity-dow">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`e${i}`} />
        ))}
        {cells.map((c) => (
          <button
            key={c.key}
            className={`activity-day l${level(c.items)} ${c.key === today ? 'today' : ''} ${c.key === chosen ? 'chosen' : ''}`}
            title={tx('{0}：{1} 個條目、{2} 字', c.key, c.items, c.chars)}
            aria-label={tx('{0}：{1} 個條目、{2} 字', c.key, c.items, c.chars)}
            aria-pressed={c.key === chosen}
            disabled={c.key > today}
            onClick={() => onChoose(c.key)}
          />
        ))}
      </div>
    </div>
  );
}

function Stats({ month, counts, today }: { month: Month; counts: Map<string, DayActivity>; today: string }) {
  const total = daysOf(month).reduce((a, d) => {
    const c = counts.get(d) ?? NONE;
    return { items: a.items + c.items, chars: a.chars + c.chars };
  }, NONE);
  const now = counts.get(today) ?? NONE;
  return (
    <div className="activity-stats">
      <div>
        <b>{now.items}</b> {tx('個條目 ·')} <b>{now.chars}</b> {tx('字')}
        <span className="muted small">{tx('今天')}</span>
      </div>
      <div>
        <b>{total.items}</b> {tx('個條目 ·')} <b>{total.chars}</b> {tx('字')}
        <span className="muted small">
          {month.m} {tx('月')}
        </span>
      </div>
      <div className="activity-legend muted small">
        {tx('少')}
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={`activity-day l${l}`} />
        ))}
        {tx('多')}
      </div>
    </div>
  );
}

const timeOf = (t: number) => new Date(t).toLocaleTimeString(lang === 'en' ? 'en-US' : 'zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });

/** The pages edited on a day, the last edited first. */
function DayList({ day, today, edited, counts, most }: { day: string; today: string; edited: Map<string, string[]>; counts: Map<string, DayActivity>; most?: number }) {
  const space = useSpace();
  const [all, setAll] = useState(false);
  const ids = edited.get(day);
  const pages = (ids ?? []).map((id) => space.objects.get(id)).filter((o): o is EyesObject => !!o && !o.isArchived && !o.deletedAt);
  const shown = most && !all ? pages.slice(0, most) : pages;
  const gone = (ids?.length ?? 0) - pages.length;
  const count = counts.get(day)?.items ?? 0;
  return (
    <section className="activity-list" aria-label={dayName(day, today)}>
      <h3 className="activity-date">
        {dayName(day, today)}
        {count > 0 && <span className="muted small">{tx('{0} 個條目', count)}</span>}
      </h3>
      {shown.map((o) => {
        const type = space.typeOf(o);
        return (
          <button key={o.id} className="home-row" {...openProps(o.id)}>
            <ObjIcon obj={o} type={type} />
            <span className="ellipsis grow">{displayName(o, type?.layout)}</span>
            <span className="muted small hide-narrow">{type?.name}</span>
            {/* Edited again on a later day: that time is not this day's. */}
            {dayKey(o.updatedAt) === day && <span className="muted small">{timeOf(o.updatedAt)}</span>}
          </button>
        );
      })}
      {shown.length < pages.length && (
        <button className="btn small ghost" onClick={() => setAll(true)}>
          {tx('再顯示 {0} 個', pages.length - shown.length)}
        </button>
      )}
      {!ids && <p className="muted small">{count > 0 ? tx('這天只記下了數量，沒有記下是哪些條目。') : tx('這天沒有編輯。')}</p>}
      {gone > 0 && <p className="muted small">{tx('另有 {0} 個已刪除或在垃圾桶。', gone)}</p>}
    </section>
  );
}

/** 那年今日: what was edited most on this day a month and a year ago; nothing where there is nothing. */
function OnThisDay({ today }: { today: string }) {
  const space = useSpace();
  const days = [
    { name: tx('一個月前'), day: monthsBefore(today, 1) },
    { name: tx('一年前'), day: monthsBefore(today, 12) },
  ].map((d) => ({
    ...d,
    pages: mostEdited(space.home, d.day)
      .flatMap(({ id, chars }) => {
        const obj = space.objects.get(id);
        return obj && !obj.isArchived && !obj.deletedAt ? [{ obj, chars }] : [];
      })
      .slice(0, PER_MEMORY),
  }));
  if (!days.some((d) => d.pages.length)) return null;
  return (
    <section className="activity-memory" aria-label={tx('那年今日')}>
      <h3 className="activity-memory-title">
        <EmoText text={tx('🕰️ 那年今日')} />
      </h3>
      {days.map(
        (d) =>
          d.pages.length > 0 && (
            <div key={d.day} role="group" aria-label={d.name}>
              <div className="activity-memory-day">
                {d.name}
                <span className="muted small">{dateOf(d.day).toLocaleDateString(lang === 'en' ? 'en-US' : 'zh-TW', { year: 'numeric', month: 'long', day: 'numeric' })}</span>
              </div>
              {d.pages.map(({ obj, chars }) => {
                const type = space.typeOf(obj);
                return (
                  <button key={obj.id} className="home-row" {...openProps(obj.id)}>
                    <ObjIcon obj={obj} type={type} />
                    <span className="ellipsis grow">{displayName(obj, type?.layout)}</span>
                    {chars > 0 && <span className="muted small">{tx('＋{0} 字', chars)}</span>}
                  </button>
                );
              })}
            </div>
          ),
      )}
    </section>
  );
}

export function ActivityBlock() {
  const today = useToday();
  const { counts, edited } = useActivity();
  const month = useMonth(today);
  const [open, setOpen] = useState<string | null>(null);
  // The day last open: still shown while it folds.
  const [shown, setShown] = useState(open);
  if (open && open !== shown) setShown(open);
  const toggle = (day: string) => setOpen(open === day ? null : day);
  return (
    <div className="activity-block" contentEditable={false}>
      <div className="objlist-head">
        <button className="objlist-title activity-open" title={tx('打開編輯紀錄頁面')} onClick={() => navigate({ name: 'activity' })}>
          <EmoText text={tx('🗓️ 編輯紀錄')} />
        </button>
      </div>
      <div className="activity-body">
        <Calendar month={month} counts={counts} today={today} chosen={open} onChoose={toggle} onMove={() => setOpen(null)} />
        <Stats month={month} counts={counts} today={today} />
      </div>
      <button className="activity-toggle" aria-expanded={open !== null} onClick={() => setOpen(open ? null : today)}>
        <span className={`activity-chevron ${open ? 'open' : ''}`} aria-hidden="true">
          <Icon name="forward" size={14} />
        </span>
        {open && open !== today ? tx('收起') : tx('今天編輯過的條目')}
      </button>
      <Fold open={open !== null}>{shown && <DayList key={shown} day={shown} today={today} edited={edited} counts={counts} most={PER_DAY} />}</Fold>
      <OnThisDay today={today} />
    </div>
  );
}

/** The 編輯紀錄 page: the month's days with what was edited; a day chosen in the calendar alone. */
export function ActivityPage() {
  const today = useToday();
  const { counts, edited } = useActivity();
  const month = useMonth(today);
  const [day, setDay] = useState<string | null>(null);
  const days = daysOf(month)
    .filter((d) => (counts.get(d)?.items ?? 0) > 0 || edited.has(d))
    .reverse();
  const status = useWidgetStatus((s) => s.status);
  return (
    <div className="main">
      <TopBar title={tx('編輯紀錄')} />
      <div className="page-scroll">
        <div className="page-inner narrow activity-page">
          <h1 className="page-title">
            <EmoText text={tx('🗓️ 編輯紀錄')} />
          </h1>
          <div className="activity-body">
            <Calendar month={month} counts={counts} today={today} chosen={day} onChoose={(d) => setDay(day === d ? null : d)} onMove={() => setDay(null)} />
            <Stats month={month} counts={counts} today={today} />
          </div>
          {!day && month.last && <OnThisDay today={today} />}
          {day && (
            <button className="btn small" onClick={() => setDay(null)}>
              {tx('顯示整個月')}
            </button>
          )}
          <Arrive key={`${month.y}-${month.m}${day ?? ''}`} className="activity-days">
            {(day ? [day] : days).map((d) => (
              <DayList key={d} day={d} today={today} edited={edited} counts={counts} />
            ))}
          </Arrive>
          {!day && !days.length && <p className="muted">{tx('這個月還沒有編輯紀錄。')}</p>}
          {status?.canPin && !status.activity && (
            <button className="btn small ghost task-widget-offer" onClick={() => pinWidget('activity')}>
              <EmoText text={tx('📱 把編輯紀錄放到手機桌面')} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
