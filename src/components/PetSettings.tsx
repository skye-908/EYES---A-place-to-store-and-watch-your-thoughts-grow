// Settings › 桌寵, on pages of its own: what it does (#/settings/pet), and which apps it
// knows (#/settings/pet/apps).
import { useEffect, type ReactNode } from 'react';
import { tx } from '../i18n';
import { hasDesk } from '../lib/desk';
import { hasPhonePet } from '../lib/phonePet';
import { KNOWN_APPS, placeName } from '../lib/petCues';
import { navigate, returnTo, routeHash, type Route } from '../state/router';
import { useUI } from '../state/ui';
import { Icon } from './common';
import { useArrive } from './motion';
import { PetApps } from './PetApps';
import { TopBar } from './TopBar';

/** A row that leads to settings a level down, with how they are now. */
export function SettingsRow({ label, now, to }: { label: string; now: string; to: Route }) {
  return (
    <button className="settings-row" onClick={() => navigate(to)}>
      <span className="grow">
        <span>{label}</span>
        <span className="muted small">{now}</span>
      </span>
      <Icon name="chevron" />
    </button>
  );
}

export function SettingsPage({ title, up, upName, children }: { title: string; up: Route; upName: string; children: ReactNode }) {
  const arriving = useArrive();
  return (
    <div className="main">
      <TopBar title={title} />
      <div className="page-scroll">
        <div className="page-inner narrow settings" ref={arriving}>
          <button className="settings-up" onClick={() => returnTo(routeHash(up))}>
            <Icon name="back" size={16} /> {upName}
          </button>
          <h1 className="page-title">{title}</h1>
          {children}
        </div>
      </div>
    </div>
  );
}

/** How the pet is now, in a few words. */
export function petNow({ pet, petDesk, petTalk }: { pet: boolean; petDesk: boolean; petTalk: boolean }): string {
  if (!pet) return tx('沒有顯示');
  const all = [tx('顯示中')];
  if (petDesk && hasPhonePet()) all.push(tx('常駐在手機畫面上'));
  if (petDesk && hasDesk()) all.push(tx('常駐在桌面'));
  if (petTalk) all.push(tx('自己說話'));
  return all.join(tx('、'));
}

function Toggle({ label, about, on, off, set }: { label: string; about: ReactNode; on: boolean; off?: boolean; set: (on: boolean) => void }) {
  return (
    <>
      <label className="check-line">
        <input type="checkbox" checked={on} disabled={off} onChange={(e) => set(e.target.checked)} /> {label}
      </label>
      <p className="muted small">{about}</p>
    </>
  );
}

export function PetSettings() {
  const { motion, pet, setPet, petDesk, setPetDesk, petDrift, setPetDrift, petTalk, setPetTalk, petAware, setPetAware, petApps } = useUI();
  const outside = hasPhonePet() || hasDesk();
  return (
    <SettingsPage title={tx('桌寵')} up={{ name: 'settings' }} upName={tx('設定')}>
      <section className="settings-card">
        <Toggle label={tx('顯示桌寵')} on={pet} set={setPet} about={tx('點一下就能問它某樣東西在哪裡、跟什麼有關，拖拽可以換位置。它只搜尋這台裝置上的資料，不需要網路。')} />
        {hasPhonePet() && (
          <Toggle
            label={tx('常駐在手機畫面上')}
            on={pet && petDesk}
            off={!pet}
            set={setPetDesk}
            about={tx('桌寵會浮在主畫面和其他 App 上面，關掉 EYES 也還在。第一次開啟時，請在手機設定裡允許 EYES「顯示在其他應用程式上層」。拖到畫面下方的 ✕ 會先收起來，下次打開 EYES 再出現。')}
          />
        )}
        {hasDesk() && (
          <Toggle
            label={tx('常駐在桌面')}
            on={pet && petDesk}
            off={!pet}
            set={setPetDesk}
            about={tx('桌寵會離開視窗，待在桌面最上層。這時關掉 EYES 的視窗，EYES 仍會在背景執行；要完全結束，請在桌寵上按右鍵，選「結束 EYES」。')}
          />
        )}
        {outside && pet && petDesk && (
          <Toggle
            label={tx('閒置時浮游')}
            on={petDrift && motion}
            off={!motion}
            set={setPetDrift}
            about={tx('5 分鐘沒有操作時，桌寵會在螢幕上慢慢移動，一有動作就回到原位。需要開啟「介面動畫」。看全螢幕影片或玩遊戲時，桌寵會自動躲起來。')}
          />
        )}
      </section>
      {pet && (
        <section className="settings-card">
          <h2>{tx('說話')}</h2>
          <Toggle label={tx('自己說話')} on={petTalk} set={setPetTalk} about={tx('打開 EYES、待了一陣子、勾完任務，或是閒置打瞌睡時，桌寵會說一句話，10 秒後消失。')} />
          {outside && petDesk && (
            <>
              <Toggle
                label={tx('依正在用的 App 說話')}
                on={petTalk && petAware}
                off={!petTalk}
                set={setPetAware}
                about={
                  <>
                    {tx('打開或久待社交媒體、遊戲、地圖、相簿、筆記等 App 時，桌寵會說對應的話。它只看最前面的 App 是哪一個，不讀畫面內容，不記錄也不上傳。')}{' '}
                    {hasPhonePet()
                      ? tx('第一次開啟時，請在手機設定裡允許 EYES 的「使用情況存取權」。如果那裡的開關按不了，請到手機設定 › 應用程式 › EYES › 右上角選單 › 允許受限制的設定。')
                      : tx('在瀏覽器裡，它看的是視窗標題上的網站名稱。')}
                  </>
                }
              />
              {petTalk && petAware && (
                <SettingsRow label={tx('App 分類')} now={petApps.length ? tx('自己加了 {0} 個', petApps.length) : tx('認不出來的 App 可以自己加')} to={{ name: 'settings', page: 'pet/apps' }} />
              )}
            </>
          )}
        </section>
      )}
    </SettingsPage>
  );
}

export function PetAppsSettings() {
  // (Of no use without what it is for.)
  const on = useUI((s) => s.pet && s.petDesk && s.petTalk && s.petAware);
  useEffect(() => {
    if (!on) navigate({ name: 'settings', page: 'pet' }, true, 'back');
  }, [on]);
  return (
    <SettingsPage title={tx('App 分類')} up={{ name: 'settings', page: 'pet' }} upName={tx('桌寵')}>
      <section className="settings-card">
        <h2>{tx('自己加的')}</h2>
        <p className="muted small">{tx('認不出來的 App 可以自己加：輸入 App 名稱，再選它的分類。')}</p>
        <PetApps />
      </section>
      <section className="settings-card">
        <h2>{tx('已經認得的')}</h2>
        <dl className="known-apps">
          {KNOWN_APPS.map(([place, names]) => (
            <div key={place}>
              <dt>{placeName(place)}</dt>
              {names !== placeName(place) && <dd className="muted small">{names}</dd>}
            </div>
          ))}
        </dl>
      </section>
    </SettingsPage>
  );
}
