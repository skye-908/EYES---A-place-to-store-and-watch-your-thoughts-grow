// The 桌寵's panel over the phone's other apps (scripts/EyesPet.kt: EyesPetPanel): asked as
// in the app; what it finds opens there.
import { useCallback, useEffect, useRef, useState } from 'react';
import { tx } from '../i18n';
import type { DeskGo } from '../lib/desk';
import type { PetHost } from '../lib/phonePet';
import { useLooks } from '../state/looks';
import { SpaceProvider } from '../state/space';
import { useUI } from '../state/ui';
import { moodOf, PetPanel, usePet, useSearching } from './Pet';

/** The settings it is drawn by; it starts again when the app changed one. */
const settings = () => ['theme', 'emojiStyle', 'font', 'motion', 'space', 'lang'].map((k) => localStorage.getItem(`eyes.${k}`)).join('|');

export function PhonePet({ host }: { host: PetHost }) {
  useLooks();
  const { open, setOpen, turns } = usePet();
  const spaceId = useUI((s) => s.spaceId);
  const began = useRef(settings());

  useEffect(() => {
    (window as unknown as { __petSay?: (what: string) => void }).__petSay = (what) => {
      if (what === 'open' && settings() !== began.current) return location.reload();
      setOpen(what === 'open');
    };
    host.ready();
  }, [host, setOpen]);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !open) host.close();
    was.current = open;
  }, [open, host]);

  const mood = moodOf(open, turns, useSearching(turns));
  const go = useCallback(
    (id: string, blockId?: string) => {
      was.current = false; // it closes with this
      setOpen(false);
      host.go(JSON.stringify({ id, blockId, spaceId: useUI.getState().spaceId ?? '' } satisfies DeskGo));
    },
    [host, setOpen],
  );
  if (!open) return null;
  return (
    <div className="phone-pet" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
      {spaceId ? (
        <SpaceProvider spaceId={spaceId} fallback={<Waiting host={host} />}>
          <PetPanel mood={mood} go={go} />
        </SpaceProvider>
      ) : (
        <Waiting host={host} />
      )}
    </div>
  );
}

/** The notes are being read; or there are none yet, or not where they were. */
function Waiting({ host }: { host: PetHost }) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLong(true), 3000);
    return () => clearTimeout(t);
  }, []);
  return (
    <section className="pet-panel pet-waiting">
      <p>{long ? tx('還讀不到 EYES 的資料，請先打開 EYES 一次。') : tx('我找找…')}</p>
      {long && (
        <button className="btn primary" onClick={() => host.go('')}>
          {tx('打開 EYES')}
        </button>
      )}
    </section>
  );
}
