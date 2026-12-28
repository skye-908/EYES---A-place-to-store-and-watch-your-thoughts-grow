// Settings › 桌寵: apps it does not know (or knows as something else), put in a place by name.
import { useState } from 'react';
import { tx } from '../i18n';
import { placeName, PLACES, type PlaceId } from '../lib/petCues';
import { useUI } from '../state/ui';
import { Icon } from './common';
import { Select } from './Select';

export function PetApps() {
  const { petApps, setPetApps } = useUI();
  const [name, setName] = useState('');
  const [place, setPlace] = useState<PlaceId>('notes');
  const places = PLACES.map((p) => ({ value: p, label: placeName(p) }));
  const add = () => {
    const n = name.trim();
    if (n.length < 2) return;
    setPetApps([...petApps.filter((a) => a.name.toLowerCase() !== n.toLowerCase()), { name: n, place }]);
    setName('');
  };
  return (
    <div className="pet-apps">
      {petApps.map((a) => (
        <div key={a.name} className="pet-app">
          <span className="ellipsis">{a.name}</span>
          <Select ariaLabel={tx('{0} 的分類', a.name)} value={a.place} options={places} onChange={(p) => setPetApps(petApps.map((x) => (x === a ? { ...a, place: p as PlaceId } : x)))} />
          <button className="icon-btn" aria-label={tx('移除 {0}', a.name)} onClick={() => setPetApps(petApps.filter((x) => x !== a))}>
            <Icon name="close" />
          </button>
        </div>
      ))}
      <form
        className="pet-app"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tx('App 名稱')} aria-label={tx('App 名稱')} />
        <Select ariaLabel={tx('分類')} value={place} options={places} onChange={(p) => setPlace(p as PlaceId)} />
        <button className="btn" type="submit" disabled={name.trim().length < 2}>
          {tx('加入')}
        </button>
      </form>
    </div>
  );
}
