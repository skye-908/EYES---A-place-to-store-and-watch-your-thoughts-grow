import { useEffect, useMemo, useRef, useState } from 'react';
import { useSpace } from '../state/space';
import { openObject } from '../state/router';
import { ObjIcon, textIcon } from './common';
import { TopBar } from './TopBar';
import { displayName } from './sets/SetView';
import { tx } from '../i18n';

interface Node {
  id: string;
  label: string;
  icon: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  deg: number;
  fixed?: boolean;
}

const PALETTE = ['#5b7cfa', '#e0855a', '#3fa58b', '#c45fa0', '#d6a630', '#7a6ff0', '#4aa3c7', '#9a8f6b'];

export function GraphView() {
  const space = useSpace();
  const [showOrphans, setShowOrphans] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const typeColor = useMemo(() => new Map(space.typeList.map((t, i) => [t.id, PALETTE[i % PALETTE.length]])), [space.typeList]);

  const { nodes, edges } = useMemo(() => {
    const live = space.all.filter((o) => !o.isArchived && !o.isTemplate);
    const ids = new Set(live.map((o) => o.id));
    const edges: [string, string][] = [];
    const deg = new Map<string, number>();
    for (const o of live)
      for (const l of o.links)
        if (ids.has(l)) {
          edges.push([o.id, l]);
          deg.set(o.id, (deg.get(o.id) ?? 0) + 1);
          deg.set(l, (deg.get(l) ?? 0) + 1);
        }
    const nodes: Node[] = live
      .filter((o) => showOrphans || deg.get(o.id))
      .map((o, i) => {
        const a = i * 2.39996; // golden angle spiral start
        const r = 30 * Math.sqrt(i + 1);
        const type = space.typeOf(o);
        return {
          id: o.id,
          label: displayName(o, type?.layout),
          icon: textIcon(o, type),
          color: typeColor.get(o.typeId) ?? '#888',
          x: Math.cos(a) * r,
          y: Math.sin(a) * r,
          vx: 0,
          vy: 0,
          deg: deg.get(o.id) ?? 0,
        };
      });
    const present = new Set(nodes.map((n) => n.id));
    return { nodes, edges: edges.filter(([a, b]) => present.has(a) && present.has(b)) };
  }, [space.all, space, showOrphans, typeColor]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d')!;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const view = { x: 0, y: 0, k: 1 };
    let alpha = 1;
    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = window.devicePixelRatio || 1;

    const resize = () => {
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const styles = getComputedStyle(document.documentElement);
    const fg = styles.getPropertyValue('--text').trim() || '#222';
    const line = styles.getPropertyValue('--line').trim() || '#ccc';
    const accent = styles.getPropertyValue('--accent').trim() || '#5b7cfa';

    const step = () => {
      if (alpha > 0.005) {
        const n = nodes.length;
        for (let i = 0; i < n; i++) {
          const a = nodes[i];
          for (let j = i + 1; j < n; j++) {
            const b = nodes[j];
            let dx = a.x - b.x;
            let dy = a.y - b.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 0.01) {
              dx = Math.random() - 0.5;
              dy = Math.random() - 0.5;
              d2 = 0.25;
            }
            if (d2 > 90000) continue;
            const f = (900 / d2) * alpha;
            a.vx += dx * f;
            a.vy += dy * f;
            b.vx -= dx * f;
            b.vy -= dy * f;
          }
        }
        for (const [s, t] of edges) {
          const a = byId.get(s)!;
          const b = byId.get(t)!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          const f = ((d - 70) / d) * 0.06 * alpha;
          a.vx += dx * f;
          a.vy += dy * f;
          b.vx -= dx * f;
          b.vy -= dy * f;
        }
        for (const nd of nodes) {
          nd.vx -= nd.x * 0.012 * alpha;
          nd.vy -= nd.y * 0.012 * alpha;
          if (!nd.fixed) {
            nd.x += nd.vx;
            nd.y += nd.vy;
          }
          nd.vx *= 0.6;
          nd.vy *= 0.6;
        }
        alpha *= 0.985;
      }
      draw();
      raf = requestAnimationFrame(step);
    };

    const radius = (n: Node) => 4 + Math.min(10, Math.sqrt(n.deg) * 2.2);

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2 + view.x, h / 2 + view.y);
      ctx.scale(view.k, view.k);
      const sel = selectedRef.current;
      const neighbors = new Set<string>();
      if (sel)
        for (const [a, b] of edges) {
          if (a === sel) neighbors.add(b);
          if (b === sel) neighbors.add(a);
        }
      ctx.lineWidth = 1 / view.k;
      for (const [s, t] of edges) {
        const a = byId.get(s)!;
        const b = byId.get(t)!;
        const hot = sel && (s === sel || t === sel);
        ctx.strokeStyle = hot ? accent : line;
        ctx.globalAlpha = sel && !hot ? 0.35 : 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const n of nodes) {
        const dim = sel && n.id !== sel && !neighbors.has(n.id);
        ctx.globalAlpha = dim ? 0.3 : 1;
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, radius(n), 0, Math.PI * 2);
        ctx.fill();
        if (n.id === sel) {
          ctx.strokeStyle = accent;
          ctx.lineWidth = 3 / view.k;
          ctx.stroke();
          ctx.lineWidth = 1 / view.k;
        }
        if (view.k > 0.7 || n.id === sel || neighbors.has(n.id)) {
          ctx.fillStyle = fg;
          ctx.font = `${12 / Math.max(1, view.k * 0.9)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          const label = n.label.length > 18 ? n.label.slice(0, 17) + '…' : n.label;
          ctx.fillText(label, n.x, n.y + radius(n) + 13 / Math.max(1, view.k * 0.9));
        }
      }
      ctx.globalAlpha = 1;
    };

    // ---- interaction (mouse, touch and pen via pointer events)
    const toWorld = (px: number, py: number) => ({ x: (px - w / 2 - view.x) / view.k, y: (py - h / 2 - view.y) / view.k });
    const hit = (px: number, py: number) => {
      const p = toWorld(px, py);
      let best: Node | null = null;
      let bd = Infinity;
      for (const n of nodes) {
        const d = (n.x - p.x) ** 2 + (n.y - p.y) ** 2;
        const r = radius(n) + 6 / view.k;
        if (d < r * r && d < bd) {
          best = n;
          bd = d;
        }
      }
      return best;
    };
    const pointers = new Map<number, { x: number; y: number }>();
    let dragNode: Node | null = null;
    let moved = false;
    let pinch: { d: number; k: number } | null = null;

    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      moved = false;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k };
        dragNode = null;
        return;
      }
      dragNode = hit(p.x, p.y);
      if (dragNode) dragNode.fixed = true;
    };
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y) > 1) moved = true;
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        view.k = Math.max(0.2, Math.min(4, (pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d));
        return;
      }
      if (dragNode) {
        const wp = toWorld(p.x, p.y);
        dragNode.x = wp.x;
        dragNode.y = wp.y;
        alpha = Math.max(alpha, 0.3);
      } else {
        view.x += p.x - prev.x;
        view.y += p.y - prev.y;
      }
    };
    const onUp = (e: PointerEvent) => {
      const p = local(e);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (dragNode) dragNode.fixed = false;
      if (!moved) {
        const n = hit(p.x, p.y);
        if (n && selectedRef.current === n.id) openObject(n.id);
        else setSelected(n ? n.id : null);
      }
      dragNode = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = { x: e.offsetX, y: e.offsetY };
      const before = toWorld(p.x, p.y);
      view.k = Math.max(0.2, Math.min(4, view.k * Math.exp(-e.deltaY * 0.0015)));
      view.x = p.x - w / 2 - before.x * view.k;
      view.y = p.y - h / 2 - before.y * view.k;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [nodes, edges]);

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const sel = selected ? space.objects.get(selected) : undefined;

  return (
    <div className="main">
      <TopBar title={tx('關係圖')}>
        <label className="check-line small hide-mobile">
          <input type="checkbox" checked={showOrphans} onChange={(e) => setShowOrphans(e.target.checked)} /> {tx('顯示未連結物件')}
        </label>
      </TopBar>
      <div className="graph-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="graph-canvas" aria-label={tx('物件關係圖')} />
        <div className="graph-legend">
          {space.typeList
            .filter((t) => nodes.some((n) => space.objects.get(n.id)?.typeId === t.id))
            .map((t) => (
              <span key={t.id}>
                <i style={{ background: typeColor.get(t.id) }} /> {t.name}
              </span>
            ))}
          <span className="muted">
            {nodes.length} {tx('個物件 ·')} {edges.length} {tx('條連結')}
          </span>
        </div>
        {sel && (
          <div className="graph-card">
            <ObjIcon obj={sel} type={space.typeOf(sel)} size={22} />
            <div className="grow">
              <div className="ellipsis">{displayName(sel, space.typeOf(sel)?.layout)}</div>
              <div className="muted small">
                {space.typeOf(sel)?.name} · {sel.links.length} {tx('連出 ·')} {(space.backlinks.get(sel.id) ?? []).length} {tx('連入')}
              </div>
            </div>
            <button className="btn small primary" onClick={() => openObject(sel.id)}>
              {tx('開啟')}
            </button>
          </div>
        )}
        {nodes.length === 0 && <div className="center-msg">{tx('沒有可顯示的物件')}</div>}
      </div>
    </div>
  );
}
