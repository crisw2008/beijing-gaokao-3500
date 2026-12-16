import React, { useEffect, useState } from 'react';
import {
  APP_NAME,
  APP_VERSION,
  STORAGE_KEYS,
} from './lib/constants';
import {
  applyTheme,
  clearConnection,
  loadConnection,
  loadThemeChoice,
  saveThemeChoice,
  type StoredConnection,
  type ThemeChoice,
} from './lib/connection';
import { loadWordData } from './lib/data';
import { ProfileStore, type StoreSnapshot } from './lib/profileStore';
import type { Role, Word, WordData, WordMeta } from './lib/types';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { LearnPage } from './pages/LearnPage';
import { LibraryPage } from './pages/LibraryPage';
import { MePage } from './pages/MePage';
import { SetupPage } from './pages/SetupPage';
import { StatsPage } from './pages/StatsPage';
import { Icon, Spinner, type IconName } from './ui/shared';

type View = 'home' | 'learn' | 'library' | 'stats' | 'me' | 'admin';

const NAV_ITEMS: Array<{ view: View; label: string; icon: IconName }> = [
  { view: 'home', label: '学习', icon: 'home' },
  { view: 'library', label: '词库', icon: 'library' },
  { view: 'stats', label: '统计', icon: 'stats' },
  { view: 'me', label: '我的', icon: 'user' },
];

function inputConnection(connection: StoredConnection) {
  const ownRole = connection.role;
  const learner = {
    actorRole: ownRole,
    repoRole: ownRole,
    owner: connection.owner,
    adminRepo: connection.adminRepo,
    learnerRepo: connection.learnerRepo,
    token: connection.token,
    canLearn: true,
    canWrite: true,
    autoPlan: true,
  } as const;
  const viewer =
    connection.role === 'admin'
      ? ({
          actorRole: 'admin' as Role,
          repoRole: 'learner' as Role,
          owner: connection.owner,
          adminRepo: connection.adminRepo,
          learnerRepo: connection.learnerRepo,
          token: connection.token,
          canLearn: false,
          canWrite: true,
          autoPlan: false,
        } as const)
      : null;
  return { learner, viewer };
}

function buildStore(connection: StoredConnection, words: Word[], purpose: 'own' | 'viewer'): ProfileStore {
  const { learner, viewer } = inputConnection(connection);
  const opts = purpose === 'own' ? learner : viewer;
  if (!opts) throw new Error('当前身份没有管理员查看存档。');
  return new ProfileStore({ ...opts, words });
}

function BootScreen({ text }: { text: string }): React.ReactElement {
  return (
    <div className="boot-screen">
      <div className="boot-mark" aria-hidden="true">
        <span className="brand-axis" />
        <span className="brand-dot" />
      </div>
      <h1>{APP_NAME}</h1>
      <Spinner label={text} />
      <p className="boot-foot">v{APP_VERSION}</p>
    </div>
  );
}

function FatalScreen({
  title,
  message,
  actions,
}: {
  title: string;
  message: string;
  actions: React.ReactNode;
}): React.ReactElement {
  return (
    <main className="fatal-screen">
      <div className="fatal-card card">
        <span className="fatal-icon" aria-hidden="true">
          <Icon name="warning" size={24} />
        </span>
        <h1>{title}</h1>
        <p className="muted">{message}</p>
        <div className="button-row">{actions}</div>
      </div>
    </main>
  );
}

function LearnerNotice({ onAcknowledge }: { onAcknowledge: () => void }): React.ReactElement {
  return (
    <main className="notice-screen">
      <section className="card notice-card">
        <div className="brand-mark" aria-hidden="true">
          <span className="brand-axis" />
          <span className="brand-dot" />
        </div>
        <p className="eyebrow">开始之前</p>
        <h1>这是你和哥哥一起使用的词轴</h1>
        <ul className="notice-list">
          <li>
            你的学习记录会保存在自己的 GitHub 私有存档仓库中。
            <strong>哥哥（管理员）可以查看你的记录</strong>，用来帮你调整计划。
          </li>
          <li>学习顺序是固定乱序的；每天先复习到期内容，再学和练当天的新词。</li>
          <li>作答会先保存在本机，联网后自动上传；换设备时用同一个存档仓库即可恢复。</li>
          <li>这里没有公开注册入口，GitHub 令牌只保存在这台设备上。</li>
        </ul>
        <button type="button" className="btn btn-primary btn-lg" onClick={onAcknowledge}>
          知道了，开始学习
        </button>
      </section>
    </main>
  );
}

function Shell({
  connection,
  ownStore,
  ownSnapshot,
  viewerStore,
  viewerSnapshot,
  wordData,
  theme,
  onThemeChange,
  onDisconnect,
}: {
  connection: StoredConnection;
  ownStore: ProfileStore;
  ownSnapshot: StoreSnapshot;
  viewerStore: ProfileStore | null;
  viewerSnapshot: StoreSnapshot | null;
  wordData: WordData;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
  onDisconnect: () => void;
}): React.ReactElement {
  const [view, setView] = useState<View>('home');
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [view]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 4500);
    return () => window.clearTimeout(timer);
  }, [message]);

  const handleStart = async () => {
    if (starting) return;
    setStarting(true);
    setMessage(null);
    try {
      const result = await ownStore.startOrResumeSession();
      if (result.session) {
        setView('learn');
      } else if (result.planComplete) {
        setMessage('今天的计划已经完成了。可以到「词库」回看错词，或明天再来。');
      } else {
        setMessage('暂时没有可以开始的内容，请稍后再试。');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法开始学习，请稍后重试。');
    } finally {
      setStarting(false);
    }
  };

  const handleSync = () => {
    void ownStore.syncNow({ pull: true });
  };

  const handleOpenAdmin = () => {
    if (viewerStore) setView('admin');
  };

  const showNav = view === 'home' || view === 'library' || view === 'stats' || view === 'me';

  return (
    <div className="app-shell">
      {view === 'home' ? (
        <HomePage
          snapshot={ownSnapshot}
          meta={wordData.meta}
          starting={starting}
          onStart={() => void handleStart()}
          onSync={handleSync}
        />
      ) : null}

      {view === 'learn' ? (
        <LearnPage
          store={ownStore}
          snapshot={ownSnapshot}
          words={wordData.words}
          onExit={() => setView('home')}
        />
      ) : null}

      {view === 'library' ? (
        <LibraryPage snapshot={ownSnapshot} meta={wordData.meta} />
      ) : null}

      {view === 'stats' ? <StatsPage snapshot={ownSnapshot} /> : null}

      {view === 'me' ? (
        <MePage
          snapshot={ownSnapshot}
          store={ownStore}
          meta={wordData.meta}
          theme={theme}
          onThemeChange={onThemeChange}
          onDisconnect={onDisconnect}
          onOpenAdmin={connection.role === 'admin' ? handleOpenAdmin : undefined}
        />
      ) : null}

      {view === 'admin' && viewerStore && viewerSnapshot ? (
        <AdminPage
          snapshot={viewerSnapshot}
          store={viewerStore}
          onBack={() => setView('me')}
        />
      ) : null}

      {view === 'admin' && (!viewerStore || !viewerSnapshot) ? (
        <main className="page">
          <div className="alert warning">管理员查看存档暂时不可用。</div>
        </main>
      ) : null}

      {showNav ? (
        <nav className="bottom-nav" aria-label="主要导航">
          <div className="bottom-nav-inner">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.view}
                type="button"
                className={`nav-item ${view === item.view ? 'active' : ''}`}
                aria-label={item.label}
                aria-current={view === item.view ? 'page' : undefined}
                onClick={() => setView(item.view)}
              >
                <Icon name={item.icon} size={21} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </nav>
      ) : null}

      {message ? (
        <div className="toast" role="status" aria-live="polite">
          <span>{message}</span>
          <button
            type="button"
            className="icon-btn small"
            aria-label="关闭提示"
            onClick={() => setMessage(null)}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function App(): React.ReactElement {
  const [connection, setConnection] = useState<StoredConnection | null>(() => loadConnection());
  const [wordData, setWordData] = useState<WordData | null>(null);
  const [wordError, setWordError] = useState<string | null>(null);
  const [wordReload, setWordReload] = useState(0);
  const [theme, setTheme] = useState<ThemeChoice>(() => loadThemeChoice());
  const [themeInitialized, setThemeInitialized] = useState(false);

  const [ownStore, setOwnStore] = useState<ProfileStore | null>(null);
  const [ownSnapshot, setOwnSnapshot] = useState<StoreSnapshot | null>(null);
  const [viewerStore, setViewerStore] = useState<ProfileStore | null>(null);
  const [viewerSnapshot, setViewerSnapshot] = useState<StoreSnapshot | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);

  const [noticeSeen, setNoticeSeen] = useState(
    () => localStorage.getItem(STORAGE_KEYS.learnerNotice) === '1',
  );

  const meta: WordMeta | null = wordData?.meta ?? null;

  useEffect(() => {
    let active = true;
    setWordError(null);
    loadWordData()
      .then((data) => {
        if (active) setWordData(data);
      })
      .catch((error) => {
        if (active) setWordError(error instanceof Error ? error.message : '词库加载失败。');
      });
    return () => {
      active = false;
    };
  }, [wordReload]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => applyTheme(theme, media.matches ? 'dark' : 'light');
    update();
    setThemeInitialized(true);
    const listener = () => {
      if (theme === 'system') update();
    };
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [theme]);

  useEffect(() => {
    if (!connection || !wordData) {
      setOwnStore(null);
      setOwnSnapshot(null);
      setViewerStore(null);
      setViewerSnapshot(null);
      setStoreError(null);
      return;
    }
    let active = true;
    setStoreError(null);
    const own = buildStore(connection, wordData.words, 'own');
    const viewer = connection.role === 'admin' ? buildStore(connection, wordData.words, 'viewer') : null;
    setOwnStore(own);
    setOwnSnapshot(own.getSnapshot());
    setViewerStore(viewer);
    setViewerSnapshot(viewer ? viewer.getSnapshot() : null);
    const offOwn = own.subscribe(() => setOwnSnapshot(own.getSnapshot()));
    const offViewer = viewer?.subscribe(() => setViewerSnapshot(viewer.getSnapshot()));

    (async () => {
      try {
        await Promise.all([own.init(), ...(viewer ? [viewer.init()] : [])]);
      } catch (error) {
        if (active) {
          setStoreError(
            error instanceof Error ? error.message : '初始化存档失败，请检查 GitHub 连接后重试。',
          );
        }
      }
    })();

    return () => {
      active = false;
      offOwn();
      offViewer?.();
      own.dispose();
      viewer?.dispose();
    };
  }, [connection, wordData]);

  const handleThemeChange = (next: ThemeChoice) => {
    setTheme(next);
    saveThemeChoice(next);
  };

  const handleDisconnect = () => {
    clearConnection();
    setConnection(null);
    setOwnStore(null);
    setOwnSnapshot(null);
    setViewerStore(null);
    setViewerSnapshot(null);
    setStoreError(null);
  };

  const handleAcknowledgeNotice = () => {
    localStorage.setItem(STORAGE_KEYS.learnerNotice, '1');
    setNoticeSeen(true);
  };

  if (!connection) {
    return (
      <SetupPage
        onConnected={(next) => {
          setConnection(next);
        }}
      />
    );
  }

  if (wordError) {
    return (
      <FatalScreen
        title="词库加载失败"
        message={`${wordError} 请检查网络后重试；如果正在离线，先联网打开一次以缓存词库。`}
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={() => setWordReload((v) => v + 1)}>
              重新加载
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleDisconnect}>
              返回连接页
            </button>
          </>
        }
      />
    );
  }

  if (!wordData || !ownStore || !ownSnapshot) {
    return <BootScreen text="正在准备词库与存档…" />;
  }

  if (storeError) {
    return (
      <FatalScreen
        title="存档初始化失败"
        message={storeError}
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleDisconnect}>
              断开此设备
            </button>
          </>
        }
      />
    );
  }

  if (!ownSnapshot.ready) {
    return <BootScreen text="正在同步存档…" />;
  }

  if (connection.role === 'admin' && (!viewerStore || !viewerSnapshot)) {
    return <BootScreen text="正在读取学习者存档…" />;
  }

  if (connection.role === 'admin' && viewerSnapshot && !viewerSnapshot.ready) {
    return <BootScreen text="正在读取学习者存档…" />;
  }

  if (wordError || wordData.words.length === 0 || !meta || !themeInitialized) {
    return <BootScreen text="正在准备词库与存档…" />;
  }

  if (connection.role === 'learner' && !noticeSeen) {
    return <LearnerNotice onAcknowledge={handleAcknowledgeNotice} />;
  }

  return (
    <Shell
      connection={connection}
      ownStore={ownStore}
      ownSnapshot={ownSnapshot}
      viewerStore={viewerStore}
      viewerSnapshot={viewerSnapshot}
      wordData={wordData}
      theme={theme}
      onThemeChange={handleThemeChange}
      onDisconnect={handleDisconnect}
    />
  );
}
