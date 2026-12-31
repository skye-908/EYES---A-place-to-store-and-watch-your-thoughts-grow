import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { ensureMapType } from './db/maps';
import { cleanTemplateCopies, ensureFirstSpace, relinkTemplates, restoreUnwritten } from './db/repo';
import { db, requestPersistence } from './db/db';
import { SpaceProvider, useSpace } from './state/space';
import { backButton, comingBack, navigate, openObject, routeHash, useRoute } from './state/router';
import { parentOf } from './lib/parent';
import { TABLET, useUI } from './state/ui';
import { Sidebar } from './components/Sidebar';
import { ObjectPage } from './components/ObjectPage';
import { DeskPetLink } from './components/DeskPetLink';
import { PetCues } from './components/PetCues';
import { Pet, togglePet } from './components/Pet';
import { PdfImportHost } from './components/PdfImport';
import { SearchPalette } from './components/SearchPalette';
import { Home, Bin, Settings } from './components/Pages';
import { MapOverview } from './components/map/MapOverview';
import { VersionHistoryHost } from './components/VersionHistory';
import { WordCountHost } from './components/WordCount';
import { WordColorsHost } from './components/WordColors';
import { ContinueEditing } from './components/EditTodos';
import { SharedPage, ShareReceiver } from './components/Shared';
import { ActivityPage } from './components/Activity';
import { TaskDialogHost, TasksPage } from './components/Tasks';
import { TaskWidgetSync } from './components/TaskWidget';
import { UpdateHost } from './components/Update';
import { PetAppsSettings, PetSettings } from './components/PetSettings';
import { QuickSettings } from './components/QuickSettings';
import { Transfer } from './components/Transfer';
import { Library, TypePage } from './components/Library';
import { GraphView } from './components/Graph';
import { Icon } from './components/common';
import { TabsPanel, TabStrip } from './components/TabsPanel';
import { ReminderScheduler } from './components/Reminders';
import { ObjectContextMenu } from './components/ObjectOpen';
import { setAbove, useTabs } from './state/tabs';
import { useBackClose } from './state/backClose';
import { startAutoSync } from './sync/controller';
import { DialogHost } from './components/dialogs';
import { TemplateSheet } from './components/TemplateSheet';
import { createWithTemplate } from './components/newObject';
import { decode, launch } from './components/motion';
import { lang, tx } from './i18n';
import { useLooks } from './state/looks';

export default function App() {
  useLooks();
  const { spaceId, setSpace } = useUI();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      await restoreUnwritten().catch(() => undefined);
      const first = await ensureFirstSpace();
      const current = spaceId ? await db.spaces.get(spaceId) : undefined;
      if (!current || current.deletedAt) setSpace(first.id);
      void requestPersistence();
      startAutoSync();
      setReady(true);
    })().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The current space was deleted (or never written): open the first one left.
  const openAnotherSpace = useCallback(() => {
    void ensureFirstSpace().then((s) => setSpace(s.id));
  }, [setSpace]);

  if (error) return <div className="boot">{tx('無法開啟本機資料庫：')}{error}</div>;
  if (!ready || !spaceId) return <Boot />;
  return (
    <>
      <SpaceProvider spaceId={spaceId} fallback={<Boot spaceId={spaceId} />} onMissing={openAnotherSpace}>
        <Shell />
        <SplashOut />
      </SpaceProvider>
    </>
  );
}

/** The loading screen's logo, bar and words (also in index.html, shown before the code loads). */
function SplashArt({ welcome }: { welcome?: string }) {
  return (
    // (--since: what turns around the eye goes on from where index.html's was.)
    <div className="splash-art" style={{ '--since': `-${Math.round(performance.now())}ms` } as CSSProperties}>
      <div className="splash-eye" />
      <div className="splash-bar">
        {/* Continues the bar index.html started: its animation counts from the page load. */}
        <span style={{ animationDelay: `-${Math.round(performance.now())}ms` }} />
      </div>
      {welcome ? (
        <p className="splash-text splash-welcome">{welcome}</p>
      ) : (
        <p className="splash-text">
          Connecting to "EYES"...
          {lang === 'zh' && (
            <>
              <br />
              正在連接至 “EYES” 資料庫......
            </>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * Once the space is open, the loading screen's bar fills, then it becomes a title
 * screen, like a game's: 歡迎回來，(the space) and a slowly blinking 點按以開始. A tap,
 * click or key goes in. (Browsers driven by tests go straight in, unless a test asks
 * for the title screen with eyes.startScreen.)
 */
function SplashOut() {
  const space = useSpace();
  const overlay = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'show' | 'title' | 'fade' | 'gone'>(() => (splashShown ? 'gone' : 'show'));
  const skipTitle = (() => {
    try {
      return navigator.webdriver && localStorage.getItem('eyes.startScreen') !== 'on';
    } catch {
      return false;
    }
  })();
  useEffect(() => {
    if (phase !== 'show') return;
    splashShown = true;
    const left = Math.max(0, SPLASH_MS - (performance.now() - splashStart));
    const a = setTimeout(() => setPhase(skipTitle ? 'fade' : 'title'), left);
    return () => clearTimeout(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (phase === 'fade') {
      const b = setTimeout(() => setPhase('gone'), launch(overlay.current, !skipTitle));
      return () => clearTimeout(b);
    }
    if (phase !== 'title') return;
    const go = (e: Event) => {
      e.preventDefault();
      setPhase('fade');
    };
    window.addEventListener('keydown', go, { once: true });
    return () => window.removeEventListener('keydown', go);
  }, [phase]);
  if (phase === 'gone') return null;
  const title = phase === 'title' || (phase === 'fade' && !skipTitle);
  return (
    <div
      ref={overlay}
      className={`splash overlay ${title ? 'title' : ''} ${phase === 'fade' ? 'fade' : ''}`}
      aria-hidden={title ? undefined : true}
      role={title ? 'button' : undefined}
      aria-label={title ? tx('點按以開始') : undefined}
      onPointerDown={title ? () => setPhase('fade') : undefined}
    >
      <SplashArt welcome={title ? tx('歡迎回來，{0}', space.space.name || tx('我的空間')) : undefined} />
      {title && phase === 'fade' && (
        // (終端機 starts up; motion.css shows this in that style alone.)
        <div className="splash-log" aria-hidden="true">
          <p>{tx('連接資料庫 “EYES”')}</p>
          <p>{tx('讀取 {0} 個條目', space.all.length)}</p>
          <p>{tx('繪製介面')}</p>
        </div>
      )}
      {title && <p className="splash-start">{lang === 'en' ? '-Press Start-' : tx('點按以開始')}</p>}
    </div>
  );
}
const SPLASH_MS = 1100;
const splashStart = performance.now();
let splashShown = false;

/**
 * The loading screen. When opening a space takes long (a large import), it
 * says so after a few seconds and offers to open another space instead.
 */
function Boot({ spaceId }: { spaceId?: string }) {
  const setSpace = useUI((s) => s.setSpace);
  const [slow, setSlow] = useState(false);
  const [others, setOthers] = useState<{ id: string; name: string; icon: string }[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!slow || !spaceId) return;
    void db.spaces.toArray().then((all) => setOthers(all.filter((s) => s.id !== spaceId && !s.deletedAt)));
  }, [slow, spaceId]);
  return (
    <div className="boot splash">
      <SplashArt />
      {slow && (
        <div className="boot-slow">
          <p>{tx('正在開啟空間…資料較多時需要一點時間。')}</p>
          {others.length > 0 && (
            <div className="row gap wrap boot-actions">
              {others.map((o) => (
                <button key={o.id} className="btn small" onClick={() => setSpace(o.id)}>
                  {tx('改開「')}{o.icon} {o.name}{tx('」')}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Shell() {
  const route = useRoute();
  const space = useSpace();
  const { sidebarOpen, setSidebar, searchOpen, openSearch, toast, relationsPanel, toggleRelations } = useUI();
  // On narrow screens the sidebar and the relations panel cover the page: back closes them.
  const narrow = (px: number) => window.matchMedia(`(max-width: ${px}px)`).matches;
  useBackClose(sidebarOpen && narrow(900), () => setSidebar(false));
  useBackClose(relationsPanel && route.name === 'object' && narrow(1100), () => useUI.getState().relationsPanel && toggleRelations());
  // Objects imported before templates were matched by their blocks learn their template (once per space).
  // Then copies of template blocks made by an old template-sync bug go (once per space).
  useEffect(() => {
    void (async () => {
      await ensureMapType(space.space.id).catch(() => undefined);
      await relinkTemplates(space.space.id).catch(() => 0);
      const r = await cleanTemplateCopies(space.space.id).catch(() => ({ pages: 0, blocks: 0 }));
      if (r.pages) useUI.getState().showToast(tx('已清理 {0} 個頁面裡重複的範本區塊（共 {1} 個，可在版本記錄還原）', r.pages, r.blocks));
    })();
  }, [space.space.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearch();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'j' && useUI.getState().pet) {
        e.preventDefault();
        togglePet();
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        setSidebar(!useUI.getState().sidebarOpen);
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void createWithTemplate(space.space.id, `${space.space.id}:type:page`, {}, undefined, true).then((o) => o && openObject(o.id));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [space.space.id, openSearch, setSidebar]);

  // Ctrl Shift PageUp / PageDown puts the open tab one place on.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.shiftKey) || (e.key !== 'PageUp' && e.key !== 'PageDown')) return;
      e.preventDefault();
      const { tabs, activeId, move } = useTabs.getState();
      move(activeId, tabs.findIndex((t) => t.id === activeId) + (e.key === 'PageUp' ? -1 : 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 未來科技: the page's name is decoded.
  const where = routeHash(route);
  useEffect(() => {
    if (!comingBack()) decode();
  }, [where]);

  // The active tab follows every navigation (links, back button, search…).
  useEffect(() => {
    const follow = () => useTabs.getState().follow(location.hash);
    follow();
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('popstate', follow);
    };
  }, []);

  // Back stays in the tab: at its first page, it goes to the one above.
  const live = useRef(space);
  live.current = space;
  useEffect(() => {
    setAbove((id, from, avoid) => parentOf(id, live.current.objects, live.current.backlinks, from, avoid));
    // A mouse's back button and Alt ←, which the browser would take over the history of all tabs.
    const mouse = (e: MouseEvent) => {
      if (e.button !== 3) return;
      e.preventDefault();
      if (e.type === 'mouseup') backButton();
    };
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.key !== 'ArrowLeft') return;
      e.preventDefault();
      backButton();
    };
    window.addEventListener('mousedown', mouse);
    window.addEventListener('mouseup', mouse);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', mouse);
      window.removeEventListener('mouseup', mouse);
      window.removeEventListener('keydown', key);
    };
  }, []);

  // Collapse the sidebar when the window becomes narrow. A tablet turned on its side has room
  // for it again: it comes back unless it was shut there.
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const wide = window.matchMedia(`(min-width: ${TABLET}px) and (pointer: coarse)`);
    let shut = wide.matches && !useUI.getState().sidebarOpen;
    const on = () => mq.matches && setSidebar(false);
    const turned = () => (wide.matches ? !shut && setSidebar(true) : setSidebar(false));
    const off = useUI.subscribe((s, was) => {
      if (s.sidebarOpen !== was.sidebarOpen && wide.matches) shut = !s.sidebarOpen;
    });
    mq.addEventListener('change', on);
    wide.addEventListener('change', turned);
    return () => {
      mq.removeEventListener('change', on);
      wide.removeEventListener('change', turned);
      off();
    };
  }, [setSidebar]);

  let page;
  switch (route.name) {
    case 'object':
      page = <ObjectPage id={route.id} />;
      break;
    case 'type':
      page = <TypePage id={route.id} />;
      break;
    case 'library':
      page = <Library tab={route.tab} />;
      break;
    case 'graph':
      page = <GraphView />;
      break;
    case 'bin':
      page = <Bin />;
      break;
    case 'settings':
      page = route.page === 'pet' ? <PetSettings /> : route.page === 'transfer' ? <Transfer /> : route.page === 'quick' ? <QuickSettings /> : route.page ? <PetAppsSettings /> : <Settings />;
      break;
    case 'continue':
      page = <ContinueEditing />;
      break;
    case 'shared':
      page = <SharedPage />;
      break;
    case 'tasks':
      page = <TasksPage />;
      break;
    case 'activity':
      page = <ActivityPage />;
      break;
    case 'maps':
      page = <MapOverview />;
      break;
    default:
      page = <Home />;
  }

  return (
    <div className={`app ${sidebarOpen ? 'sidebar-open' : 'sidebar-closed'}`}>
      {sidebarOpen && <div className="scrim" onClick={() => setSidebar(false)} />}
      {sidebarOpen && <Sidebar />}
      <div className="page-area">
        <TabStrip />
        {page}
      </div>
      <MobileNav />
      <Pet />
      <DeskPetLink />
      <PetCues />
      <TabsPanel />
      <ObjectContextMenu />
      {searchOpen && <SearchPalette />}
      <DialogHost />
      <TemplateSheet />
      <VersionHistoryHost />
      <WordCountHost />
      <WordColorsHost />
      <PdfImportHost />
      <ReminderScheduler />
      <ShareReceiver />
      <TaskDialogHost />
      <TaskWidgetSync />
      <UpdateHost />
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

function MobileNav() {
  const space = useSpace();
  const { openSearch, setSidebar } = useUI();
  const route = useRoute();
  return (
    <nav className="mobile-nav" aria-label={tx('主要導覽')}>
      <button aria-label={tx('返回')} onClick={() => backButton()}>
        <Icon name="back" size={22} />
      </button>
      <button aria-label={tx('首頁')} className={route.name === 'home' ? 'on' : ''} onClick={() => navigate({ name: 'home' })}>
        <Icon name="home" size={22} />
      </button>
      <button
        aria-label={tx('新增物件')}
        className="fab"
        onClick={async () => {
          const o = await createWithTemplate(space.space.id, `${space.space.id}:type:page`, {}, undefined, true);
          if (o) openObject(o.id);
        }}
      >
        <Icon name="plus" size={24} />
      </button>
      <button aria-label={tx('搜尋')} onClick={openSearch}>
        <Icon name="search" size={22} />
      </button>
      <button aria-label={tx('側欄')} onClick={() => setSidebar(true)}>
        <Icon name="widget" size={22} />
      </button>
    </nav>
  );
}
