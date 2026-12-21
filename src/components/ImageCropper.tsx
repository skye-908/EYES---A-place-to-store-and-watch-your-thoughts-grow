// Crop a picked image freely before it is used (the home page's cover): drag
// the frame to move it, its corners to resize it (any shape), then 完成.
import { useEffect, useRef, useState } from 'react';
import { Modal } from './common';

type Rect = { x: number; y: number; w: number; h: number }; // 0–1 of the image
type Grip = 'move' | 'nw' | 'ne' | 'sw' | 'se';
const MIN = 0.06;

export function ImageCropper({ file, maxW = 1600, onDone, onClose }: { file: File; maxW?: number; onDone: (dataUrl: string) => void; onClose: () => void }) {
  const [url] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const imgRef = useRef<HTMLImageElement>(null);
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  const [busy, setBusy] = useState(false);

  const startDrag = (grip: Grip) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const img = imgRef.current;
    if (!img) return;
    const box = img.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, r: rect };
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) / box.width;
      const dy = (ev.clientY - start.y) / box.height;
      const r = start.r;
      let { x, y, w, h } = r;
      if (grip === 'move') {
        x = clamp(r.x + dx, 0, 1 - r.w);
        y = clamp(r.y + dy, 0, 1 - r.h);
      } else {
        const right = r.x + r.w;
        const bottom = r.y + r.h;
        if (grip === 'nw' || grip === 'sw') {
          x = clamp(r.x + dx, 0, right - MIN);
          w = right - x;
        } else w = clamp(r.w + dx, MIN, 1 - r.x);
        if (grip === 'nw' || grip === 'ne') {
          y = clamp(r.y + dy, 0, bottom - MIN);
          h = bottom - y;
        } else h = clamp(r.h + dy, MIN, 1 - r.y);
      }
      setRect({ x, y, w, h });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const done = async () => {
    const img = imgRef.current;
    if (!img) return;
    setBusy(true);
    const sx = rect.x * img.naturalWidth;
    const sy = rect.y * img.naturalHeight;
    const sw = rect.w * img.naturalWidth;
    const sh = rect.h * img.naturalHeight;
    const scale = Math.min(1, maxW / sw);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * scale));
    c.height = Math.max(1, Math.round(sh * scale));
    c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    onDone(c.toDataURL('image/jpeg', 0.85));
  };

  const pct = (v: number) => `${v * 100}%`;
  return (
    <Modal title="裁切封面" onClose={onClose} wide>
      <div className="cropper" role="group" aria-label="裁切封面">
        <p className="muted small">拖曳框框移動位置，拖曳四個角調整大小（任何比例都可以）。</p>
        <div className="cropper-stage">
          <img ref={imgRef} src={url} alt="" draggable={false} />
          <div
            className="cropper-frame"
            aria-label="裁切範圍"
            style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}
            onPointerDown={startDrag('move')}
          >
            {(['nw', 'ne', 'sw', 'se'] as const).map((g) => (
              <span key={g} className={`cropper-grip ${g}`} aria-label={`調整 ${g}`} onPointerDown={startDrag(g)} />
            ))}
          </div>
        </div>
        <div className="row gap end">
          <button className="btn ghost" onClick={() => setRect({ x: 0, y: 0, w: 1, h: 1 })}>
            整張圖片
          </button>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void done()}>
            完成
          </button>
        </div>
      </div>
    </Modal>
  );
}
