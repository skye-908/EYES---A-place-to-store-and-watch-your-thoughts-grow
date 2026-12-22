import { tx } from '../i18n';
// Embeds: services shown in a frame from their address, and code-based
// diagrams rendered on the device.

/** Embeds whose content is code kept in the block (not an address). */
export const CODE_EMBEDS = new Set(['mermaid', 'graphviz', 'kroki', 'excalidraw', 'chart']);

/** Code embeds the app can draw itself (offline). The rest show their code. */
export const RENDERED_CODE_EMBEDS = new Set(['mermaid']);

export interface EmbedFrame {
  processor: string;
  label: string;
  src: string;
  /** Height in px for the frame. */
  height: number;
}

const m = (url: string, re: RegExp) => url.match(re);

/** The frame for an address of a known service, or null to show it as a link. */
export function embedFrame(raw: string): EmbedFrame | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const path = url.pathname;
  let r: RegExpMatchArray | null;

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = url.searchParams.get('v') ?? m(path, /^\/(?:shorts|embed|live)\/([\w-]{6,})/)?.[1];
    if (id) return { processor: 'youtube', label: 'YouTube', src: `https://www.youtube-nocookie.com/embed/${id}`, height: 0 };
  }
  if (host === 'youtu.be' && (r = m(path, /^\/([\w-]{6,})/)))
    return { processor: 'youtube', label: 'YouTube', src: `https://www.youtube-nocookie.com/embed/${r[1]}`, height: 0 };
  if (host === 'vimeo.com' && (r = m(path, /^\/(\d+)/)))
    return { processor: 'vimeo', label: 'Vimeo', src: `https://player.vimeo.com/video/${r[1]}`, height: 0 };
  if (host === 'bilibili.com' && (r = m(path, /^\/video\/(BV\w+)/)))
    return { processor: 'bilibili', label: 'Bilibili', src: `https://player.bilibili.com/player.html?bvid=${r[1]}&autoplay=0`, height: 0 };
  if ((host === 'open.spotify.com') && (r = m(path, /^\/(track|album|playlist|episode|show|artist)\/(\w+)/)))
    return { processor: 'spotify', label: 'Spotify', src: `https://open.spotify.com/embed/${r[1]}/${r[2]}`, height: r[1] === 'track' || r[1] === 'episode' ? 152 : 380 };
  if (host === 'soundcloud.com' && path.length > 1)
    return { processor: 'soundcloud', label: 'SoundCloud', src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}`, height: 166 };
  if (host === 'figma.com' && /^\/(file|design|proto|board)\//.test(path))
    return { processor: 'figma', label: 'Figma', src: `https://www.figma.com/embed?embed_host=eyes&url=${encodeURIComponent(url.href)}`, height: 450 };
  if (host === 'codepen.io' && (r = m(path, /^\/([\w-]+)\/(?:pen|full|details)\/(\w+)/)))
    return { processor: 'codepen', label: 'CodePen', src: `https://codepen.io/${r[1]}/embed/${r[2]}?default-tab=result`, height: 400 };
  if (host === 'miro.com' && (r = m(path, /^\/app\/board\/([\w=-]+)/)))
    return { processor: 'miro', label: 'Miro', src: `https://miro.com/app/live-embed/${r[1]}/`, height: 450 };
  if (host === 'loom.com' && (r = m(path, /^\/share\/(\w+)/)))
    return { processor: 'loom', label: 'Loom', src: `https://www.loom.com/embed/${r[1]}`, height: 0 };
  if ((host === 'google.com' || host === 'maps.google.com') && path.startsWith('/maps')) {
    const q = url.searchParams.get('q') ?? decodeURIComponent(m(path, /\/place\/([^/]+)/)?.[1] ?? '').replace(/\+/g, ' ');
    if (q) return { processor: 'googlemaps', label: tx('Google 地圖'), src: `https://maps.google.com/maps?q=${encodeURIComponent(q)}&output=embed`, height: 360 };
  }
  return null;
}

export const PROCESSOR_LABEL: Record<string, string> = {
  mermaid: tx('Mermaid 圖表'),
  graphviz: 'Graphviz',
  kroki: 'Kroki',
  excalidraw: 'Excalidraw',
  chart: tx('圖表'),
};
