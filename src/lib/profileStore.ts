import type { BankId } from './banks';
import { STORAGE_KEYS, sanitizeSettings } from './constants';
import { normalizeEvents } from './derive';
import { deriveProfile, applySettings } from './derive';
import { TEST_LIMITS, TEST_QUESTION_TYPES } from './exams';
import { GitHubClient, GitHubError } from './github';
import { uuid } from './hash';
import { LocalCache, type LogRecord } from './localdb';
import {
  buildExtraNewQueue,
  buildLearningSessionQueue,
  buildPlanPayload,
  evaluateResponse,
  isRetryWorthy,
  makeRetryItem,
  retryInsertIndex,
  retryInsertIndexForQueue,
} from './study';
import { extraNewRoundId, planRoundId } from './rounds';
import { localDateKey } from './time';
import type {
  AnswerEvent,
  AppEvent,
  DerivedProfile,
  FocusLostEvent,
  LearnItem,
  LearnSession,
  LearningSettings,
  LogFile,
  PlanGeneratedEvent,
  QuestionSnapshot,
  Role,
  SettingsUpdatedEvent,
  SyncStatus,
  TestAnswerRecord,
  TestAssignedEvent,
  TestAssignmentPayload,
  TestSubmittedEvent,
  Word,
} from './types';

export interface ProfileStoreOptions {
  words: Word[];
  /** 谁在使用这个设备（影响 localStorage 与事件 actorRole） */
  actorRole: Role;
  /** 这个 store 读写哪个存档仓库 */
  repoRole: Role;
  owner: string;
  adminRepo: string;
  learnerRepo: string;
  token: string;
  apiBase?: string;
  /** 是否允许进入学习流程 */
  canLearn: boolean;
  /** 是否允许写入事件（管理员查看弟弟存档时允许调整设置） */
  canWrite: boolean;
  /** 打开后自动生成当日计划（仅供自己的学习存档使用） */
  autoPlan: boolean;
  /**
   * 仅管理员自己的学习存档使用。设置后，localStorage、IndexedDB 作用域、
   * writerId 与日志路径都按词库隔离；学习者和管理员查看存档的 store 不设置。
   */
  bankId?: BankId;
  branch?: string;
}

export interface StoreSnapshot {
  ready: boolean;
  derived: DerivedProfile | null;
  events: AppEvent[];
  settings: LearningSettings;
  sync: SyncStatus;
  session: LearnSession | null;
  wordById: Map<string, Word>;
  role: Role;
  repoRole: Role;
  owner: string;
  repo: string;
  canLearn: boolean;
  canWrite: boolean;
  branch: string | null;
  repoUrl: string;
  fatalError: string | null;
}

export interface SubmitAnswerOptions {
  hintUsed?: boolean;
  recallRating?: 1 | 2 | 3 | 4;
  recallResponse?: string;
  durationMs?: number;
}

export interface SubmitAnswerResult {
  correct: boolean;
  grade: 1 | 2 | 3 | 4 | null;
  selfAssessed: boolean;
  hintUsed: boolean;
  willRetry: boolean;
  event: AnswerEvent;
}

export interface StartSessionResult {
  session: LearnSession | null;
  /** 已生成的计划仍没有可学项目（例如今天 0 新词且没有到期复习） */
  planComplete: boolean;
}

function parseStoredSession(raw: string | null): LearnSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as LearnSession;
    if (!value || typeof value.date !== 'string' || !Array.isArray(value.queue)) return null;
    if (!Array.isArray(value.queue)) return null;
    return value;
  } catch {
    return null;
  }
}

function parseLogText(text: string): AppEvent[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new GitHubError('存档日志文件不是有效的 JSON，已跳过本次同步。', 0, 'unknown');
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as { events?: unknown }).events)) {
    throw new GitHubError('存档日志文件格式不符合预期。', 0, 'unknown');
  }
  const events = (data as { events: unknown[] }).events;
  return events.filter((event): event is AppEvent => {
    if (!event || typeof event !== 'object') return false;
    const e = event as Partial<AppEvent>;
    return (
      typeof e.id === 'string' &&
      typeof e.type === 'string' &&
      typeof e.at === 'string' &&
      typeof e.date === 'string' &&
      (e.type === 'settings.updated' ||
        e.type === 'plan.generated' ||
        e.type === 'answer.recorded' ||
        e.type === 'focus.lost' ||
        e.type === 'test.assigned' ||
        e.type === 'test.submitted')
    );
  });
}

function isGitHubUnknownError(error: unknown): error is GitHubError {
  return error instanceof GitHubError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Local-cache/session scope; bank-scoped stores never share a scope with the old gaokao store. */
export function buildProfileScope(
  actorRole: Role,
  repoRole: Role,
  owner: string,
  repo: string,
  bankId?: BankId | null,
): string {
  return `${actorRole}:${repoRole}:${owner}:${repo}${bankId ? `:${bankId}` : ''}`;
}

export function buildBankWriterId(
  actorRole: Role,
  deviceId: string,
  bankId?: BankId | null,
): string {
  return bankId ? `${actorRole}-${bankId}-${deviceId}` : `${actorRole}-${deviceId}`;
}

export function bankLogPathPrefix(actorRole: Role, bankId?: BankId | null): string | null {
  return bankId ? `logs/${actorRole}-${bankId}-` : null;
}

export function filterBankLogFiles<T extends { path: string }>(
  files: T[],
  prefix: string | null,
): T[] {
  return prefix ? files.filter((file) => file.path.startsWith(prefix)) : files;
}

export class ProfileStore {
  private readonly options: ProfileStoreOptions;
  private readonly client: GitHubClient;
  private readonly db: LocalCache;
  private readonly wordById: Map<string, Word>;
  private readonly owner: string;
  private readonly actorRole: Role;
  private readonly repoRole: Role;
  private readonly repo: string;
  private readonly scope: string;
  private readonly sessionKey: string;
  private readonly deviceId: string;
  private readonly bankId: BankId | null;
  private readonly logPathPrefix: string | null;
  readonly writerId: string;
  private readonly canLearn: boolean;
  private readonly canWrite: boolean;
  private readonly autoPlan: boolean;

  private logs = new Map<string, LogRecord>();
  private outbox = new Map<string, AppEvent>();
  private currentSession: LearnSession | null = null;
  private currentDerived: DerivedProfile | null = null;
  private currentEvents: AppEvent[] = [];
  private currentSettings: LearningSettings;
  private syncStatus: SyncStatus = {
    state: 'pending',
    pending: 0,
    lastSyncedAt: null,
    lastError: null,
  };
  private branch: string | null;
  private repoInfoLoaded = false;
  private currentRepoPrivate: boolean | null = null;

  private snapshot: StoreSnapshot;
  private listeners = new Set<() => void>();
  private ready = false;
  private initialized = false;
  private initializing: Promise<void> | null = null;
  private fatalError: string | null = null;

  private recomputeChain: Promise<void> = Promise.resolve();
  private ensuringPlan: Promise<void> | null = null;
  private syncPromise: Promise<void> | null = null;
  private syncAgain = false;
  private syncPull = false;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private onlineHandler: (() => void) | null = null;
  private disposed = false;

  // 箭头方法保证 useSyncExternalStore 中引用稳定
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): StoreSnapshot => this.snapshot;

  constructor(options: ProfileStoreOptions) {
    this.options = options;
    this.wordById = new Map(options.words.map((w) => [w.id, w]));
    this.owner = options.owner;
    this.actorRole = options.actorRole;
    this.repoRole = options.repoRole;
    this.repo = options.repoRole === 'admin' ? options.adminRepo : options.learnerRepo;
    this.canLearn = options.canLearn;
    this.canWrite = options.canWrite;
    this.autoPlan = options.autoPlan;
    this.branch = options.branch || null;
    this.client = new GitHubClient({
      owner: options.owner,
      repo: this.repo,
      token: options.token,
      apiBase: options.apiBase,
    });
    this.bankId = options.bankId ?? null;
    this.scope = buildProfileScope(
      options.actorRole,
      options.repoRole,
      options.owner,
      this.repo,
      this.bankId,
    );
    this.db = new LocalCache(`cizhou-cache-v1-${this.scope}`);
    this.sessionKey = `cizhou:session:v1:${this.scope}`;
    this.deviceId = this.resolveDeviceId();
    this.writerId = buildBankWriterId(options.actorRole, this.deviceId, this.bankId);
    this.logPathPrefix = bankLogPathPrefix(options.actorRole, this.bankId);
    this.currentSettings = applySettings([]);
    this.snapshot = this.buildSnapshot();
  }

  private resolveDeviceId(): string {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(this.deviceKey());
      if (existing) return existing;
      const created = uuid();
      localStorage.setItem(this.deviceKey(), created);
      return created;
    }
    return uuid();
  }

  private deviceKey(): string {
    const ownerKey = this.owner.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    return `${STORAGE_KEYS.deviceAdmin}:${this.actorRole}:${ownerKey}`;
  }

  private buildSnapshot(): StoreSnapshot {
    return {
      ready: this.ready,
      derived: this.currentDerived,
      events: this.currentEvents,
      settings: this.currentSettings,
      sync: this.syncStatus,
      session: this.currentSession,
      wordById: this.wordById,
      role: this.actorRole,
      repoRole: this.repoRole,
      owner: this.owner,
      repo: this.repo,
      canLearn: this.canLearn,
      canWrite: this.canWrite,
      branch: this.branch,
      repoUrl: this.client.repoUrl(),
      fatalError: this.fatalError,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }

  private setSync(partial: Partial<SyncStatus>): void {
    this.syncStatus = { ...this.syncStatus, ...partial };
    this.emit();
  }

  private collectorEvents(): AppEvent[] {
    const map = new Map<string, AppEvent>();
    for (const log of this.logs.values()) {
      for (const event of log.events) map.set(event.id, event);
    }
    for (const event of this.outbox.values()) map.set(event.id, event);
    return normalizeEvents([...map.values()]);
  }

  private async recompute(): Promise<void> {
    this.recomputeChain = this.recomputeChain
      .catch(() => undefined)
      .then(async () => {
        const events = this.collectorEvents();
        const settings = applySettings(events);
        const derived = await deriveProfile(this.options.words, events, { now: new Date() });
        this.currentEvents = events;
        this.currentSettings = settings;
        this.currentDerived = derived;
        this.emit();
      });
    await this.recomputeChain;
  }

  private baseFields(): {
    schema: 1;
    id: string;
    at: string;
    date: string;
    actorRole: Role;
    writerId: string;
    deviceId: string;
  } {
    const now = new Date();
    return {
      schema: 1,
      id: uuid(),
      at: now.toISOString(),
      date: localDateKey(now),
      actorRole: this.actorRole,
      writerId: this.writerId,
      deviceId: this.deviceId,
    };
  }

  private async persistSession(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    if (this.currentSession) {
      localStorage.setItem(this.sessionKey, JSON.stringify(this.currentSession));
    } else {
      localStorage.removeItem(this.sessionKey);
    }
  }

  private async addEvent(event: AppEvent): Promise<void> {
    if (this.outbox.has(event.id)) return;
    await this.db.putOutbox(event);
    this.outbox.set(event.id, event);
    await this.recompute();
    this.scheduleSync();
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initializing) return this.initializing;
    this.initializing = this.doInit()
      .catch((error) => {
        this.fatalError = error instanceof Error ? error.message : '初始化失败。';
        this.setSync({ state: 'error', lastError: this.fatalError });
        throw error;
      })
      .finally(() => {
        this.initializing = null;
      });
    return this.initializing;
  }

  private async doInit(): Promise<void> {
    await this.db.open();
    const logs = await this.db.loadLogs();
    this.logs = new Map(logs.map((log) => [log.path, log]));
    const outbox = await this.db.loadOutbox();
    this.outbox = new Map(outbox.map((event) => [event.id, event]));

    if (typeof localStorage !== 'undefined') {
      const stored = parseStoredSession(localStorage.getItem(this.sessionKey));
      if (stored && stored.date === localDateKey()) this.currentSession = stored;
      else if (stored) localStorage.removeItem(this.sessionKey);
    }

    await this.recompute();

    if (typeof window !== 'undefined') {
      this.onlineHandler = () => {
        void this.syncNow({ pull: true });
      };
      window.addEventListener('online', this.onlineHandler);
    }

    // 首次拉取远端 + 把之前离线积压的事件推上去；失败不阻塞本地可用
    await this.syncNow({ pull: true });
    if (this.autoPlan && this.canLearn) {
      await this.ensurePlan();
    }
    this.ready = true;
    this.emit();
    this.initialized = true;
  }

  async ensureRepoInfo(): Promise<void> {
    if (this.repoInfoLoaded && this.branch) return;
    const info = await this.client.getRepoInfo();
    this.repoInfoLoaded = true;
    this.currentRepoPrivate = info.private;
    this.branch = this.branch || info.defaultBranch;
    if (!info.canPush) {
      this.setSync({
        lastError:
          this.actorRole === 'admin' || this.canWrite
            ? '当前令牌似乎没有写入权限，请检查令牌的 Contents 权限。'
            : '当前令牌没有写入权限。',
      });
    }
    if (this.branch) await this.recompute();
  }

  private scheduleSync(delay = 700): void {
    if (this.syncTimer) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.syncNow();
    }, delay);
  }

  async syncNow(options: { pull?: boolean } = {}): Promise<void> {
    if (this.disposed) return;
    this.syncPull = this.syncPull || Boolean(options.pull);
    this.syncAgain = true;
    if (this.syncPromise) return this.syncPromise;
    this.syncPromise = (async () => {
      try {
        do {
          const pull = this.syncPull;
          this.syncAgain = false;
          this.syncPull = false;
          await this.doSync(pull);
        } while (this.syncAgain);
      } finally {
        this.syncPromise = null;
      }
    })();
    return this.syncPromise;
  }

  private async doSync(pull: boolean): Promise<void> {
    if (!this.canWrite && !pull) {
      this.setSync({ pending: this.outbox.size });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setSync({
        state: 'offline',
        pending: this.outbox.size,
        lastError: '当前离线，学习记录会先保存在本机，联网后自动同步。',
      });
      return;
    }
    this.setSync({ state: 'syncing', pending: this.outbox.size });
    try {
      if (!this.branch) await this.ensureRepoInfo();
      if (pull) await this.pullRemote();
      if (this.outbox.size > 0) await this.pushOutbox();
      await this.recompute();
      this.setSync({
        state: this.outbox.size > 0 ? 'pending' : 'synced',
        pending: this.outbox.size,
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '同步失败。';
      const isNetwork =
        (isGitHubUnknownError(error) && error.kind === 'network') ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      this.setSync({
        state: isNetwork
          ? typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline'
            : 'pending'
          : 'error',
        pending: this.outbox.size,
        lastError: message,
      });
    }
  }

  private async pullRemote(): Promise<void> {
    if (!this.branch) throw new GitHubError('尚未获取仓库分支信息。', 0, 'unknown');
    const allRemoteFiles = await this.client.listLogFiles(this.branch);
    const remoteFiles = filterBankLogFiles(allRemoteFiles, this.logPathPrefix);
    const remotePaths = new Set(remoteFiles.map((f) => f.path));
    const changed: LogRecord[] = [];
    for (const remote of remoteFiles) {
      const cached = this.logs.get(remote.path);
      if (cached && cached.sha === remote.sha) continue;
      const file = await this.client.getFile(remote.path, this.branch);
      if (!file) continue;
      const events = parseLogText(file.text);
      changed.push({
        path: remote.path,
        sha: file.sha,
        events,
        updatedAt: Date.now(),
      });
    }
    if (changed.length) {
      await this.db.saveLogs(changed);
      for (const record of changed) this.logs.set(record.path, record);
    }

    // 本地缓存中已经被远端删除的日志同步删除；只使用成功读到的远程树
    const stalePaths = [...this.logs.keys()].filter((path) => !remotePaths.has(path));
    if (stalePaths.length) {
      await this.db.deleteLogs(stalePaths);
      for (const path of stalePaths) this.logs.delete(path);
    }

    // 已成功上传的事件从 outbox 移除，避免反复上传
    const remoteIds = new Set<string>();
    for (const log of this.logs.values()) for (const event of log.events) remoteIds.add(event.id);
    const doneIds = [...this.outbox.keys()].filter((id) => remoteIds.has(id));
    if (doneIds.length) {
      await this.db.removeOutbox(doneIds);
      for (const id of doneIds) this.outbox.delete(id);
    }
  }

  private async pushOutbox(): Promise<void> {
    if (this.outbox.size === 0) return;
    if (!this.canWrite) throw new GitHubError('当前没有写入存档的权限。', 0, 'forbidden');
    if (!this.branch) throw new GitHubError('尚未获取仓库分支信息。', 0, 'unknown');

    interface Group {
      writerId: string;
      month: string;
      path: string;
      events: AppEvent[];
    }
    const groups = new Map<string, Group>();
    for (const event of this.outbox.values()) {
      const month = event.date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) continue;
      const path = `logs/${event.writerId}/${month}.json`;
      const group = groups.get(path) || {
        writerId: event.writerId,
        month,
        path,
        events: [],
      };
      group.events.push(event);
      groups.set(path, group);
    }

    for (const group of groups.values()) {
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const existing = await this.client.getFile(group.path, this.branch);
          const existingEvents = existing ? parseLogText(existing.text) : [];
          const merged = normalizeEvents([...existingEvents, ...group.events]);
          const log: LogFile = {
            schema: 1,
            writerId: group.writerId,
            month: group.month,
            updatedAt: new Date().toISOString(),
            events: merged,
          };
          const text = JSON.stringify(log);
          const message = `同步存档 ${group.month}（${this.actorRole === 'admin' ? '管理员' : '学习者'}设备 ${this.deviceId.slice(0, 8)}）`;
          const result = await this.client.putFile(group.path, text, message, this.branch, existing?.sha);
          const record: LogRecord = {
            path: group.path,
            sha: result.sha,
            events: merged,
            updatedAt: Date.now(),
          };
          await this.db.saveLogs([record]);
          this.logs.set(group.path, record);
          const ids = group.events.map((e) => e.id);
          await this.db.removeOutbox(ids);
          for (const id of ids) this.outbox.delete(id);
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (
            error instanceof GitHubError &&
            (error.status === 409 || error.status === 422)
          ) {
            await sleep(400);
            continue;
          }
          throw error;
        }
      }
      if (lastError) throw lastError;
    }
  }

  async ensurePlan(): Promise<void> {
    if (!this.canLearn || !this.canWrite) return;
    if (this.ensuringPlan) return this.ensuringPlan;
    this.ensuringPlan = (async () => {
      await this.ensureCurrentDateState();
      if (!this.currentDerived) return;
      if (this.currentDerived.todayPlan) return;

      const date = this.currentDerived.today;
      const payload = await buildPlanPayload(this.options.words, this.currentDerived, this.currentSettings, date);
      const base = this.baseFields();
      const event: PlanGeneratedEvent = {
        ...base,
        type: 'plan.generated',
        date,
        targetNew: payload.targetNew,
        newWordIds: payload.newWordIds,
        reviewWordIds: payload.reviewWordIds,
        reviewRemaining: payload.reviewRemaining,
        config: payload.config,
      };
      await this.addEvent(event);
    })().finally(() => {
      this.ensuringPlan = null;
    });
    return this.ensuringPlan;
  }

  private async ensureCurrentDateState(): Promise<void> {
    const today = localDateKey();
    if (!this.currentDerived || this.currentDerived.today !== today) {
      await this.recompute();
    }
    if (this.currentSession && this.currentSession.date !== today) {
      this.currentSession = null;
      await this.persistSession();
      this.emit();
    }
  }

  private pruneQueue(
    queue: LearnItem[],
    completedEffective: Set<string>,
    completedAny: Set<string>,
    date: string,
  ): LearnItem[] {
    return queue.filter((item) => {
      // 新词预览只服务于尚未正式学习的新词；别的设备已完成正式词条的预览可以移除。
      if (item.mode === 'preview') {
        return (
          !completedEffective.has(planRoundId(date, 'plan-new', item.wordId)) &&
          !completedEffective.has(extraNewRoundId(date, item.wordId))
        );
      }
      if (item.phase === 'retry') return true;
      if (item.phase === 'practice') return !completedAny.has(item.roundId);
      return !completedEffective.has(item.roundId);
    });
  }

  /**
   * 同步会话里的预览计数。旧版会话没有这些字段；旧格式会在迁移时重建。
   */
  private adjustPreviewCounters(session: LearnSession, reset = false): void {
    const remaining = session.queue.filter((item) => item.mode === 'preview').length;
    if (reset) {
      session.previewDone = 0;
      session.previewTotal = remaining;
      return;
    }
    if (
      remaining > 0 ||
      session.previewTotal !== undefined ||
      session.previewDone !== undefined
    ) {
      const done = session.previewDone ?? 0;
      session.previewDone = done;
      session.previewTotal = done + remaining;
    }
  }

  /**
   * 旧会话中，新词先显示卡片再立刻检测（mode=learn）。在当前版本里，
   * 改为一律先整体预览（mode=preview）再检测；会话恢复时迁移一次。
   * 迁移会保留尚未完成的重测项，避免用户在更新后丢掉纠错练习。
   */
  private migrateLegacySession(session: LearnSession, plan: PlanGeneratedEvent, date: string): LearnSession {
    const pendingRetries = session.queue.filter((item) => item.phase === 'retry');
    const rebuilt = buildLearningSessionQueue({
      words: this.options.words,
      state: this.currentDerived as DerivedProfile,
      plan,
      date,
    });
    if (pendingRetries.length > 0) {
      let lastPreview = -1;
      for (let i = 0; i < rebuilt.length; i += 1) {
        if (rebuilt[i].mode === 'preview') lastPreview = i;
      }
      const insertAt =
        lastPreview >= 0 ? lastPreview + 1 : retryInsertIndex(rebuilt.length);
      rebuilt.splice(insertAt, 0, ...pendingRetries);
    }
    return {
      ...session,
      queue: rebuilt,
      previewDone: 0,
      previewTotal: rebuilt.filter((item) => item.mode === 'preview').length,
    };
  }

  async startOrResumeSession(): Promise<StartSessionResult> {
    if (!this.canLearn) return { session: null, planComplete: true };
    await this.ensurePlan();
    await this.ensureCurrentDateState();
    if (!this.currentDerived || !this.currentDerived.todayPlan) {
      return { session: null, planComplete: false };
    }
    const date = this.currentDerived.today;
    const plan = this.currentDerived.todayPlan;

    const completedEffective = new Set<string>();
    const completedAny = new Set<string>();
    for (const event of this.currentEvents) {
      if (event.type !== 'answer.recorded') continue;
      if (event.phase !== 'retry') completedAny.add(event.roundId);
      if (event.effective) completedEffective.add(event.roundId);
    }

    if (this.currentSession && this.currentSession.date === date) {
      this.currentSession.queue = this.pruneQueue(
        this.currentSession.queue,
        completedEffective,
        completedAny,
        date,
      );
      this.adjustPreviewCounters(this.currentSession);
      if (this.currentSession.queue.some((item) => item.mode === 'learn')) {
        this.currentSession = this.migrateLegacySession(this.currentSession, plan, date);
      }
    } else if (this.currentSession) {
      this.currentSession = null;
    }

    if (!this.currentSession || this.currentSession.queue.length === 0) {
      const built = buildLearningSessionQueue({
        words: this.options.words,
        state: this.currentDerived,
        plan,
        date,
      });
      if (built.length === 0) {
        this.currentSession = null;
        await this.persistSession();
        this.emit();
        return { session: null, planComplete: Boolean(this.currentDerived.todayProgress?.isComplete) };
      }
      this.currentSession = {
        date,
        startedAt: new Date().toISOString(),
        queue: built,
        config: plan.config,
        previewDone: 0,
        previewTotal: built.filter((item) => item.mode === 'preview').length,
      };
    }

    await this.persistSession();
    this.emit();
    return { session: this.currentSession, planComplete: false };
  }

  /**
   * 完成当日计划后，继续学习下一组新词（每组最多 5 个）。
   * 继续使用 extra-new 意图和稳定 roundId；不修改当日计划目标，
   * 但这些新词会正常进入 FSRS/掌握度/统计。
   */
  async startExtraNewSession(): Promise<StartSessionResult> {
    if (!this.canLearn) return { session: null, planComplete: true };
    await this.ensurePlan();
    await this.ensureCurrentDateState();
    if (!this.currentDerived || !this.currentDerived.todayPlan) {
      return { session: null, planComplete: false };
    }
    if (!this.currentDerived.todayProgress?.isComplete) {
      return { session: null, planComplete: false };
    }

    const date = this.currentDerived.today;
    if (this.currentSession && this.currentSession.date === date) {
      return this.startOrResumeSession();
    }

    const built = buildExtraNewQueue({
      words: this.options.words,
      state: this.currentDerived,
      date,
    });
    if (built.length === 0) {
      this.currentSession = null;
      await this.persistSession();
      this.emit();
      return { session: null, planComplete: true };
    }

    this.currentSession = {
      date,
      startedAt: new Date().toISOString(),
      queue: built,
      config: this.currentDerived.todayPlan.config,
      previewDone: 0,
      previewTotal: built.filter((item) => item.mode === 'preview').length,
    };
    await this.persistSession();
    this.emit();
    return { session: this.currentSession, planComplete: false };
  }

  getCurrentItem(): LearnItem | null {
    return this.currentSession?.queue[0] ?? null;
  }

  /**
   * 完成一张“新词预览”卡片。预览不产生作答事件，也不影响 FSRS/掌握度；
   * 只推进本机会话队列和预览计数，关掉页面后仍能接着预览。
   */
  async completePreview(item: LearnItem): Promise<void> {
    if (!this.canLearn) throw new Error('当前存档只读。');
    if (!this.currentSession) throw new Error('没有进行中的学习会话。');
    if (item.mode !== 'preview') throw new Error('当前项目不是新词预览。');
    const queue = this.currentSession.queue;
    const index = queue.findIndex((candidate) => candidate.id === item.id);
    if (index < 0) throw new Error('这张预览卡片已经不在当前队列中，请返回首页重新进入。');
    const remaining = queue.filter((_, i) => i !== index);
    if (remaining.length === 0) {
      this.currentSession = null;
    } else {
      const session = this.currentSession;
      this.currentSession = {
        ...session,
        queue: remaining,
        previewDone: (session.previewDone ?? 0) + 1,
        previewTotal:
          session.previewTotal ??
          (session.previewDone ?? 0) + 1 +
            remaining.filter((candidate) => candidate.mode === 'preview').length,
      };
    }
    await this.persistSession();
    this.emit();
  }

  async submitAnswer(
    item: LearnItem,
    question: QuestionSnapshot,
    response: string,
    options: SubmitAnswerOptions = {},
  ): Promise<SubmitAnswerResult> {
    if (!this.canLearn) throw new Error('当前存档只读。');
    if (!this.currentSession) throw new Error('没有进行中的学习会话。');
    if (item.mode === 'preview') throw new Error('新词预览卡片不能作为正式作答提交。');
    const queue = this.currentSession.queue;
    const index = queue.findIndex((candidate) => candidate.id === item.id);
    if (index < 0) throw new Error('这道题已经不在当前队列中，请返回首页重新进入。');
    const word = this.wordById.get(item.wordId);
    if (!word) throw new Error('词库中找不到该词条。');

    const evaluation = evaluateResponse(word, question, response, {
      hintUsed: Boolean(options.hintUsed),
      recallRating: options.recallRating,
    });

    const effective =
      item.phase === 'first' &&
      (item.intent === 'plan-new' || item.intent === 'plan-review' || item.intent === 'extra-new');
    const evidence = item.phase !== 'retry';
    const base = this.baseFields();
    const event: AnswerEvent = {
      ...base,
      type: 'answer.recorded',
      wordId: item.wordId,
      intent: item.intent,
      phase: item.phase,
      roundId: item.roundId,
      questionType: item.questionType,
      question,
      response: question.type === 'recall' ? options.recallResponse || String(options.recallRating || '') : response,
      correct: evaluation.correct,
      grade: evaluation.grade,
      independent: evaluation.independent,
      hintUsed: evaluation.hintUsed,
      durationMs: Math.max(0, Math.round(options.durationMs ?? 0)),
      effective,
      evidence,
      selfAssessed: evaluation.selfAssessed,
      retryOf: item.phase === 'retry' ? item.sourceEventId : undefined,
      group: item.group,
    };

    const remaining = queue.filter((_, i) => i !== index);
    const willRetry = isRetryWorthy(evaluation, item.phase, evaluation.grade);
    if (willRetry) {
      const retry = makeRetryItem(item, word, item.questionType);
      retry.sourceEventId = event.id;
      remaining.splice(retryInsertIndexForQueue(remaining), 0, retry);
    }
    if (remaining.length > 0) {
      this.currentSession = { ...this.currentSession, queue: remaining };
    } else {
      this.currentSession = null;
    }
    await this.persistSession();

    const existingOutbox = this.outbox;
    if (!existingOutbox.has(event.id)) {
      await this.db.putOutbox(event);
      this.outbox.set(event.id, event);
    }
    await this.recompute();
    this.scheduleSync();
    return {
      correct: evaluation.correct,
      grade: evaluation.grade,
      selfAssessed: evaluation.selfAssessed,
      hintUsed: evaluation.hintUsed,
      willRetry,
      event,
    };
  }

  /**
   * 管理员向学习者发布一场考试。事件写入学习者仓库，学习者同步后即可看到。
   * 只接受自定义选词和客观题型；“是否允许重考”随试卷保存。
   */
  async assignTest(input: {
    title: string;
    wordIds: string[];
    questionTypes: string[];
    allowRetake: boolean;
    note?: string;
  }): Promise<TestAssignmentPayload> {
    if (this.actorRole !== 'admin' || this.repoRole !== 'learner') {
      throw new Error('只有管理员可以向学习者发布考试。');
    }
    if (!this.canWrite) throw new Error('当前令牌没有写入学习者存档的权限。');

    const title = input.title.trim();
    if (!title) throw new Error('请填写考试名称。');
    if (title.length > TEST_LIMITS.titleMaxLength) {
      throw new Error(`考试名称不能超过 ${TEST_LIMITS.titleMaxLength} 个字。`);
    }

    const wordIds = [...new Set(input.wordIds.filter((id) => typeof id === 'string'))];
    if (wordIds.length === 0) throw new Error('至少选择一个词条。');
    if (wordIds.length > TEST_LIMITS.wordCountMax) {
      throw new Error(`一场考试最多选择 ${TEST_LIMITS.wordCountMax} 个词条。`);
    }
    const missing = wordIds.find((id) => !this.wordById.has(id));
    if (missing) throw new Error('选中的词条不在当前词库中，请刷新后重试。');

    const questionTypes = TEST_QUESTION_TYPES.filter((type) =>
      input.questionTypes.includes(type),
    );
    if (questionTypes.length === 0) {
      throw new Error('请至少选择一种考试题型。');
    }
    if (
      questionTypes.length === 1 &&
      questionTypes[0] === 'spelling' &&
      wordIds.some((id) => !this.wordById.get(id)?.spellable)
    ) {
      throw new Error('所选词条包含不可拼写的短语；请增加其它题型或移除这些短语。');
    }

    const note = input.note?.trim();
    if (note && note.length > TEST_LIMITS.noteMaxLength) {
      throw new Error(`考试说明不能超过 ${TEST_LIMITS.noteMaxLength} 个字。`);
    }

    const base = this.baseFields();
    const assignment: TestAssignmentPayload = {
      id: uuid(),
      title,
      mode: 'custom',
      wordIds,
      questionTypes,
      createdAt: base.at,
      allowRetake: Boolean(input.allowRetake),
      createdBy: this.actorRole,
      ...(note ? { note } : {}),
    };
    const event: TestAssignedEvent = {
      ...base,
      type: 'test.assigned',
      assignment,
    };
    await this.addEvent(event);
    await this.syncNow();
    return assignment;
  }

  /**
   * 学习者提交一场考试。答案只进入 test.submitted，不写入 answer.recorded，
   * 因此不会改变 FSRS、错词本、掌握度或每日学习统计。
   */
  async submitTest(
    testId: string,
    answers: TestAnswerRecord[],
    durationMs: number,
  ): Promise<TestSubmittedEvent> {
    if (!this.canLearn || !this.canWrite) {
      throw new Error('当前存档只读，不能提交考试。');
    }
    const test = this.currentDerived?.tests.find((item) => item.assignment.id === testId);
    if (!test) throw new Error('找不到这场考试，请先同步存档。');
    if (!test.assignment.allowRetake && test.submissions.length > 0) {
      throw new Error('这场考试不允许重复作答。');
    }
    const expected = new Set(test.assignment.wordIds);
    if (answers.length !== expected.size) {
      throw new Error('答卷不完整，请重新打开考试。');
    }
    const seen = new Set<string>();
    for (const answer of answers) {
      if (!expected.has(answer.wordId)) {
        throw new Error('答卷包含不属于这场考试的词条。');
      }
      if (seen.has(answer.wordId)) {
        throw new Error('同一道题只能提交一次。');
      }
      seen.add(answer.wordId);
    }

    const event: TestSubmittedEvent = {
      ...this.baseFields(),
      type: 'test.submitted',
      testId,
      score: answers.filter((answer) => answer.correct).length,
      total: answers.length,
      durationMs: Math.max(0, Math.round(durationMs)),
      answers: answers.map((answer) => ({
        ...answer,
        durationMs: Math.max(0, Math.round(answer.durationMs || 0)),
      })),
    };
    await this.addEvent(event);
    await this.syncNow();
    return event;
  }

  /**
   * 记录一次“学习界面进入后台”。由学习页面在 document 变为 hidden 时调用；
   * 只追加切屏事件，不改动计划、FSRS 或掌握度。事件先写入本机 outbox，
   * 再尽力立即同步一次，确保管理员能尽快看到。
   */
  async recordFocusLoss(): Promise<void> {
    if (!this.canLearn || !this.canWrite) return;
    const event: FocusLostEvent = {
      ...this.baseFields(),
      type: 'focus.lost',
    };
    await this.addEvent(event);
    await this.syncNow();
  }

  async updateSettings(patch: Partial<LearningSettings>): Promise<void> {
    if (!this.canWrite) throw new Error('当前令牌只读，不能修改设置。');
    const clean = sanitizeSettings(patch);
    if (Object.keys(clean).length === 0) return;
    const event: SettingsUpdatedEvent = {
      ...this.baseFields(),
      type: 'settings.updated',
      patch: clean,
    };
    await this.addEvent(event);
  }

  async triggerPull(): Promise<void> {
    await this.syncNow({ pull: true });
  }

  getAllEvents(): AppEvent[] {
    return this.collectorEvents();
  }

  isPrivateRepo(): boolean | null {
    return this.currentRepoPrivate;
  }

  getRepoUrl(): string {
    return this.client.repoUrl();
  }

  getRepoName(): string {
    return this.repo;
  }

  dispose(): void {
    this.disposed = true;
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.onlineHandler && typeof window !== 'undefined') {
      window.removeEventListener('online', this.onlineHandler);
      this.onlineHandler = null;
    }
    void this.db.close();
  }
}


