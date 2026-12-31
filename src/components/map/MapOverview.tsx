// 總覽圖: every map as a box with its floor plan in small, and the ways between them.
import { useEffect, useMemo, useRef } from 'react';
import type { EyesObject, Id } from '../../db/schema';
import { layOut, passages, readMap } from '../../lib/map';
import { openObject } from '../../state/router';
import { useSpace } from '../../state/space';
import { useThemeName } from '../../state/looks';
import { createWithTemplate } from '../newObject';
import { openProps } from '../ObjectOpen';
import { TopBar } from '../TopBar';
import { coloursOf, drawMap } from './draw';
import { tx } from '../../i18n';

/** The map it was opened from: marked, and brought into view. */
let from: Id | null = null;
export const showOnOverview = (id: Id) => void (from = id);

const [W, H, GAP_X, GAP_Y, PAD] = [184, 132, 116, 84, 40];

function Thumb({ obj }: { obj: EyesObject }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeName();
  useEffect(() => {
    const t = requestAnimationFrame(() => {
      const c = ref.current;
      if (!c) return;
      const dpr = window.devicePixelRatio || 1;
      const [w, h] = [c.clientWidth, c.clientHeight];
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      const m = readMap(obj);
      const k = Math.min(w / m.w, h / m.h);
      drawMap(c.getContext('2d')!, m, { k, x: (w - m.w * k) / 2, y: (h - m.h * k) / 2 }, dpr, coloursOf(c));
    });
    return () => cancelAnimationFrame(t);
  }, [obj, theme]);
  return <canvas ref={ref} aria-hidden="true" />;
}

export function MapOverview() {
  const space = useSpace();
  const maps = useMemo(() => space.all.filter((o) => o.mapSize && !o.isArchived && !o.isTemplate && space.typeOf(o)?.layout === 'map').sort((a, b) => a.createdAt - b.createdAt), [space]);
  const ways = useMemo(() => passages(maps), [maps]);
  const spots = useMemo(() => layOut(maps), [maps]);
  const place = (id: Id) => {
    const s = spots.get(id)!;
    return { x: PAD + s.x * (W + GAP_X), y: PAD + s.y * (H + GAP_Y) };
  };
  const all = [...spots.keys()].map(place);
  const size = { width: Math.max(0, ...all.map((p) => p.x)) + W + PAD, height: Math.max(0, ...all.map((p) => p.y)) + H + PAD };
  const scroll = useRef<HTMLDivElement>(null);
  const current = from;
  useEffect(() => {
    scroll.current?.querySelector('.map-box.on')?.scrollIntoView({ block: 'center', inline: 'center' });
  }, []);
  const make = async () => {
    const o = await createWithTemplate(space.space.id, `${space.space.id}:type:map`);
    if (o) openObject(o.id);
  };
  return (
    <div className="main">
      <TopBar title={tx('地圖總覽')}>
        <button className="btn small primary" onClick={() => void make()}>
          {tx('新地圖')}
        </button>
      </TopBar>
      <div className="map-overview" ref={scroll}>
        {maps.length === 0 ? (
          <div className="center-msg">{tx('還沒有地圖。按右上角的「新地圖」畫第一張。')}</div>
        ) : (
          <div className="map-overview-in" style={size}>
            <svg {...size} aria-hidden="true">
              <defs>
                <marker id="map-way-end" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                  <path d="M2 1 L8 5 L2 9" />
                </marker>
              </defs>
              {ways.map((w) => {
                const [a, b] = [place(w.a), place(w.b)].map((p) => ({ x: p.x + W / 2, y: p.y + H / 2 }));
                // From edge to edge of the boxes.
                const [dx, dy] = [b.x - a.x, b.y - a.y];
                const t = Math.min(dx ? W / 2 / Math.abs(dx) : 1, dy ? H / 2 / Math.abs(dy) : 1);
                const [x1, y1, x2, y2] = [a.x + dx * t, a.y + dy * t, b.x - dx * t, b.y - dy * t];
                const name = w.names.join(tx('、'));
                const flat = Math.abs(dx) > Math.abs(dy);
                return (
                  <g key={`${w.a}|${w.b}`}>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} markerEnd={w.oneWay ? 'url(#map-way-end)' : undefined} />
                    <text x={(x1 + x2) / 2 + (flat ? 0 : 10)} y={(y1 + y2) / 2 + (flat ? -9 : 5)} textAnchor={flat ? 'middle' : 'start'}>
                      {name.length > 10 ? `${name.slice(0, 9)}…` : name}
                    </text>
                  </g>
                );
              })}
            </svg>
            {maps.map((o) => {
              const p = place(o.id);
              return (
                <button key={o.id} className={`map-box ${o.id === current ? 'on' : ''}`} style={{ left: p.x, top: p.y, width: W, height: H }} {...openProps(o.id)}>
                  <Thumb obj={o} />
                  <span className="ellipsis">{o.name || tx('未命名')}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
