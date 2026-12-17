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
import {
  ADMIN_BANKS,
  ADMIN_BANK_IDS,
  GAOKAO_BANK_ID,
  getBankDefinition,
  loadAdminBankChoice,
  saveAdminBankChoice,
  type BankDefinition,
  type BankId,
} from './lib/banks';
import { loadBankData } from './lib/data';
import { ProfileStore, type StoreSnapshot } from './lib/profileStore';
import type { Word, WordData } from './lib/types';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { LearnPage } from './pages/LearnPage';
import { LibraryPage } from './pages/LibraryPage';
import { MePage } from './pages/MePage';
import { SetupPage } from './pages/SetupPage';
import { StatsPage } from './pages/StatsPage';
import { TestPage } from './pages/TestPage';
import { Icon, Spinner, type IconName } from './ui/shared';

type View = 'home' | 'learn' | 'library' | 'stats' | 'me' | 'admin' | 'test';

const NAV_ITEMS: Array<{ view: View; label: string; icon: IconName }> = [
  { view: 'home', label: '学习', icon: 'home' },
  { view: 'library', label: '词库', icon: 'library' },
  { view: 'stats', label: '统计', icon: 'stats' },
  { view: 'me', label: '我的', icon: 'user' },
];

function buildStore(
  connection: StoredConnection,
  words: Word[],
  purpose: 'own' | 'viewer',
  bankId?: BankId,
): ProfileStore {
  const base = {
    owner: connection.owner,
    adminRepo: connection.adminRepo,
    learnerRepo: connection.learnerRepo,
    token: connection.token,
  };
  if (purpose === 'own') {
    return new ProfileStore({
      ...base,
      actorRole: connection.role,
      repoRole: connection.role,
      canLearn: true,
      canWrite: true,
      autoPlan: true,
      // 学习者的高考存档沿用原作用域；管理员自己的词库按 bankId 隔离。
      bankId: connection.role === 'admin' ? bankId : undefined,
      words,
    });
  }
  if (connection.role !== 'admin') throw new Error('当前身份没有管理员查看存档。');
  return new ProfileStore({
    ...base,
    actorRole: 'admin',
    repoRole: 'learner',
    canLearn: false,
    canWrite: true,
    autoPlan: false,
    words,
  });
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
          <li>
            计划和新词预览顺序是固定乱序的；每天先复习到期内容，再学和练当天至少 15 个新词，正式检测和组内巩固的顺序会随机打乱。完成当天计划后，还可以继续学习更多词汇。哥哥发布的考试会显示在首页，提交后成绩和逐题结果会同步给他。
          </li>
          <li>
            学习界面打开时，切到其他标签页、应用或锁屏会被记为一次切屏，哥哥可以在管理视图按日期看到次数和最近时间；不会记录你切到了哪里，返回首页也不计入。
          </li>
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
  bank,
  bankChoices,
  onBankChange,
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
  bank: BankDefinition;
  bankChoices: BankDefinition[];
  onBankChange: (bankId: BankId) => void;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
  onDisconnect: () => void;
}): React.ReactElement {
  const [view, setView] = useState<View>('home');
  const [activeTestId, setActiveTestId] = useState<string | null>(null);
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
        setMessage('今天的计划已经完成了。可以在首页继续学习新词，或到「词库」回看错词。');
      } else {
        setMessage('暂时没有可以开始的内容，请稍后再试。');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法开始学习，请稍后重试。');
    } finally {
      setStarting(false);
    }
  };

  const handleContinue = async () => {
    if (starting) return;
    setStarting(true);
    setMessage(null);
    try {
      const result = await ownStore.startExtraNewSession();
      if (result.session) {
        setView('learn');
      } else if (result.planComplete) {
        setMessage('这本词库的新词已经全部学完了。');
      } else {
        setMessage('请先完成今天的计划，再继续学习新词。');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法继续学习，请稍后重试。');
    } finally {
      setStarting(false);
    }
  };

  const handleOpenTest = (testId: string) => {
    setActiveTestId(testId);
    setView('test');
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
          onContinue={() => void handleContinue()}
          onOpenTest={handleOpenTest}
          onSync={handleSync}
          bankShortLabel={bank.shortLabel}
          bankChoices={bankChoices.map((item) => ({ id: item.id, label: item.label }))}
          activeBankId={connection.role === 'admin' ? bank.id : undefined}
          onBankChange={onBankChange}
        />
      ) : null}

      {view === 'learn' ? (
        <LearnPage
          store={ownStore}
          snapshot={ownSnapshot}
          words={wordData.words}
          language={bank.language}
          onExit={() => setView('home')}
        />
      ) : null}

      {view === 'test' && activeTestId ? (
        <TestPage
          store={ownStore}
          snapshot={ownSnapshot}
          words={wordData.words}
          language={bank.language}
          testId={activeTestId}
          onExit={() => {
            setActiveTestId(null);
            setView('home');
          }}
        />
      ) : null}

      {view === 'library' ? (
        <LibraryPage snapshot={ownSnapshot} meta={wordData.meta} language={bank.language} />
      ) : null}

      {view === 'stats' ? <StatsPage snapshot={ownSnapshot} language={bank.language} /> : null}

      {view === 'me' ? (
        <MePage
          snapshot={ownSnapshot}
          store={ownStore}
          meta={wordData.meta}
          bank={bank}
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
  const [wordBanks, setWordBanks] = useState<Partial<Record<BankId, WordData>>>({});
  const [adminBankId, setAdminBankId] = useState<BankId>(() => loadAdminBankChoice());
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

  const selectedBankId: BankId = connection?.role === 'admin' ? adminBankId : GAOKAO_BANK_ID;
  const ownBank = getBankDefinition(selectedBankId);
  const ownWordData = wordBanks[selectedBankId] ?? null;

  useEffect(() => {
    if (!connection) {
      setWordBanks({});
      setWordError(null);
      return;
    }
    let active = true;
    setWordBanks({});
    setWordError(null);
    const bankIds: BankId[] =
      connection.role === 'admin' ? [GAOKAO_BANK_ID, ...ADMIN_BANK_IDS] : [GAOKAO_BANK_ID];
    Promise.all(
      bankIds.map(async (bankId) => {
        const data = await loadBankData(bankId);
        return [bankId, data] as const;
      }),
    )
      .then((loaded) => {
        if (!active) return;
        const next: Partial<Record<BankId, WordData>> = {};
        for (const [bankId, data] of loaded) next[bankId] = data;
        setWordBanks(next);
      })
      .catch((error) => {
        if (active) setWordError(error instanceof Error ? error.message : '词库加载失败。');
      });
    return () => {
      active = false;
    };
  }, [connection, wordReload]);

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
    if (!connection) {
      setOwnStore(null);
      setOwnSnapshot(null);
      setViewerStore(null);
      setViewerSnapshot(null);
      setStoreError(null);
      return;
    }
    const ownData = wordBanks[selectedBankId];
    const gaokaoData = wordBanks[GAOKAO_BANK_ID];
    if (!ownData || (connection.role === 'admin' && !gaokaoData)) {
      setOwnStore(null);
      setOwnSnapshot(null);
      setViewerStore(null);
      setViewerSnapshot(null);
      setStoreError(null);
      return;
    }
    let active = true;
    setStoreError(null);
    const own = buildStore(
      connection,
      ownData.words,
      'own',
      connection.role === 'admin' ? selectedBankId : undefined,
    );
    const viewer =
      connection.role === 'admin' && gaokaoData
        ? buildStore(connection, gaokaoData.words, 'viewer')
        : null;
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
  }, [connection, selectedBankId, wordBanks]);

  const handleThemeChange = (next: ThemeChoice) => {
    setTheme(next);
    saveThemeChoice(next);
  };

  const handleAdminBankChange = (next: BankId) => {
    if (connection?.role !== 'admin' || next === adminBankId) return;
    if (!ADMIN_BANK_IDS.includes(next)) return;
    saveAdminBankChoice(next);
    setAdminBankId(next);
    // 旧词库的 store 立即卸载，等新词库的独立存档初始化完成再显示页面。
    setOwnStore(null);
    setOwnSnapshot(null);
    setViewerStore(null);
    setViewerSnapshot(null);
    setStoreError(null);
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

  const meta = ownWordData?.meta ?? null;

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

  if (!ownWordData || !ownStore || !ownSnapshot) {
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

  if (ownWordData.words.length === 0 || !meta || !themeInitialized) {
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
      wordData={ownWordData}
      bank={ownBank}
      bankChoices={connection.role === 'admin' ? ADMIN_BANKS : []}
      onBankChange={handleAdminBankChange}
      theme={theme}
      onThemeChange={handleThemeChange}
      onDisconnect={handleDisconnect}
    />
  );
}
