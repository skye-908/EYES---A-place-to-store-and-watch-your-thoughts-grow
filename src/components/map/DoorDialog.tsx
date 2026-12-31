// Where a door leads: a map, and the cell one comes out at in it.
import { useState } from 'react';
import type { EyesObject, Id } from '../../db/schema';
import { createObject } from '../../db/repo';
import { typeId } from '../../db/seed';
import { acrossFrom, doorChange, landing, readMap, wayBack, type GameMap, type MapChange, type Spot } from '../../lib/map';
import { newId } from '../../lib/id';
import { useSpace } from '../../state/space';
import { Modal, ObjIcon } from '../common';
import { appPrompt } from '../dialogs';
import { Select } from '../Select';
import { MapCanvas } from './MapCanvas';
import { tx } from '../../i18n';

export function DoorDialog({ obj, map, id, onDone, onClose }: { obj: EyesObject; map: GameMap; id: Id; onDone: (c: MapChange) => void; onClose: () => void }) {
  const space = useSpace();
  const door = map.points[id];
  const maps = space.all.filter((o) => o.mapSize && !o.isArchived && !o.isTemplate);
  const known = door.to && maps.some((o) => o.id === door.to!.map) ? door.to.map : undefined;
  const others = maps.filter((o) => o.id !== obj.id);
  const [to, setTo] = useState<Id | undefined>(known ?? (others.length === 1 ? others[0].id : undefined));
  const target = to ? space.objects.get(to) : undefined;
  const there = target && (target.id === obj.id ? map : readMap(target));
  const [picked, setPicked] = useState<Spot | null>(null);
  const at = picked ?? (there ? (known === to ? landing(door, there) : acrossFrom(map, door, there)) : null);
  const [both, setBoth] = useState(!door.to || !!wayBack(obj.id, id, door, door.to.map === obj.id ? obj : space.objects.get(door.to.map)));
  const nameOf = (o: EyesObject) => o.name || tx('未命名');

  const choose = (map: Id) => {
    setTo(map);
    setPicked(null);
  };
  const make = async () => {
    const name = await appPrompt(tx('新地圖的名稱'), '', { ok: tx('建立') });
    if (name === null) return;
    const o = await createObject(obj.spaceId, typeId(obj.spaceId, 'map'), { name: name.trim() }, null);
    choose(o.id);
  };
  return (
    <Modal title={tx('這個出入口通往哪裡？')} onClose={onClose}>
      <div className="map-door">
        <div className="map-door-to">
          <Select
            ariaLabel={tx('通往的地圖')}
            className="grow"
            placeholder={tx('選擇地圖')}
            value={to}
            options={[...others, obj].map((o) => ({ value: o.id, label: o.id === obj.id ? tx('{0}（這張地圖）', nameOf(o)) : nameOf(o), icon: <ObjIcon obj={o} type={space.typeOf(o)} /> }))}
            onChange={choose}
          />
          <button className="btn" onClick={() => void make()}>
            {tx('新地圖…')}
          </button>
        </div>
        {there && (
          <>
            <p className="muted small">{tx('點一下地圖，選要從哪一格出來。')}</p>
            <MapCanvas key={to} map={there} grid target={at} label={tx('選擇出來的位置')} onTap={setPicked} />
            <label className="check-line">
              <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} />
              {tx('雙向：那邊也有一個門可以回來')}
            </label>
          </>
        )}
        <div className="row gap end dialog-actions">
          <button className="btn" onClick={onClose}>
            {tx('取消')}
          </button>
          <button
            className="btn primary"
            disabled={!to || !at}
            onClick={() => {
              onDone(doorChange(obj.id, map, id, { map: to!, at: at!, back: both ? { id: newId('pt'), name: door.name } : undefined }, (m) => (m === obj.id ? { ...obj, mapPoints: map.points } : space.objects.get(m))));
              onClose();
            }}
          >
            {tx('完成')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
