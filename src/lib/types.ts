/** 词轴 · 领域类型定义 */

export type Role = 'admin' | 'learner';

export type Grade = 1 | 2 | 3 | 4;

export type QuestionType = 'en-zh-choice' | 'zh-en-choice' | 'recall' | 'spelling' | 'cloze' | 'confusable';

export type Intent = 'plan-new' | 'plan-review' | 'extra-new' | 'practice' | 'test';

export type Phase = 'first' | 'practice' | 'retry' | 'test';

export type MasteryLevel = 0 | 1 | 2 | 3 | 4;

export interface Word {
  id: string;
  /** 展示用词条，如 abandon / afterward(s) / according to */
  word: string;
  /** 独立拼写时接受的规范答案（可含空格） */
  answer: string;
  /** 其他可接受的拼写，如 afterwards */
  aliases: string[];
  /** 不带斜线的音标 */
  phonetic: string;
  /** 词性 + 中文释义（多义项在同一字符串内，以换行分隔） */
  definition: string;
  kind: 'word' | 'phrase';
  /** 是否可出独立拼写题（短语/多词条默认不出） */
  spellable: boolean;
  /** 专有名词/缩写，拼写时区分大小写 */
  caseSensitive: boolean;
  /** 固定的乱序学习序号（1..N） */
  order: number;
  /** 原 PDF 编号（字符串形式保留原表写法） */
  sourceNo: string;
  /** 原 PDF 行号（从 1 开始，仅供审计追溯） */
  sourceSeq: number;
  /** 不规则词形 / 比较级等（来自源表或审核补录） */
  forms?: string[];
  /** 人工审核备注 */
  note?: string;
}

export interface WordMeta {
  schema: 1;
  title: string;
  subtitle: string;
  generatedAt: string;
  count: number;
  counts: {
    words: number;
    phrases: number;
    spellable: number;
  };
  source: {
    pdf: string;
    pages: number;
    rawRows: number;
    mainEntries: number;
    phraseEntries: number;
    corrections: number;
    correctedPhonetics: number;
    correctedDefinitions: number;
    correctedHeadwords: number;
    mergedRows: number;
    duplicateCards: number;
  };
  audit: {
    dictionary: string;
    dictionaryVersion: string;
    dictionaryLicense: string;
    policy: string;
    notes: string[];
  };
  order: {
    method: string;
    seed: string;
    notes: string[];
  };
}

export interface WordData {
  meta: WordMeta;
  words: Word[];
}

export interface LearningSettings {
  /** 每天安排的新词数 */
  dailyNewTarget: number;
  /** FSRS 目标记忆保留率 */
  desiredRetention: number;
  /** 单日计划中最多纳入的到期复习数，余量留待详情分批 */
  reviewLimit: number;
}

export const DEFAULT_SETTINGS: LearningSettings = {
  dailyNewTarget: 15,
  desiredRetention: 0.9,
  reviewLimit: 40,
};

export interface SchedulerSnapshot {
  engine: 'ts-fsrs';
  packageVersion: string;
  model: 'FSRS-6';
  desiredRetention: number;
  enableShortTerm: false;
  enableFuzz: false;
  maximumInterval: number;
}

export interface EventBase {
  schema: 1;
  id: string;
  type: string;
  /** ISO 时间（UTC 存储，界面按北京时间展示） */
  at: string;
  /** 事件发生时的北京时间日期 YYYY-MM-DD */
  date: string;
  /** 小写角色：admin / learner */
  actorRole: Role;
  /** 写入 logs 的 writerId：admin-<设备> / learner-<设备> */
  writerId: string;
  deviceId: string;
}

export interface SettingsUpdatedEvent extends EventBase {
  type: 'settings.updated';
  patch: Partial<LearningSettings>;
}

export interface PlanGeneratedEvent extends EventBase {
  type: 'plan.generated';
  /** 计划所属北京时间日期 */
  date: string;
  targetNew: number;
  newWordIds: string[];
  reviewWordIds: string[];
  reviewRemaining: number;
  config: SchedulerSnapshot;
}

export interface QuestionSnapshot {
  type: QuestionType;
  /** 题干（英文或中文，或混合） */
  prompt: string;
  /** 选择题选项。非选择题为空 */
  choices: string[];
  /** 正确答案快照 */
  answer: string;
  /** 选择题中答案在 choices 中的下标 */
  answerIndex: number;
  /**
   * 可选的词形提示。日语假名题面若存在同音词歧义，会在这里放置原词（或可区分的汉字写法），
   * 由学习页面以“提示”按钮展示；使用后会记为使用提示。
   */
  promptHint?: string;
}

export interface AnswerEvent extends EventBase {
  type: 'answer.recorded';
  wordId: string;
  intent: Intent;
  phase: Phase;
  /** 同一轮次的稳定标识；同一天同一词同一 intent 复用同一 roundId */
  roundId: string;
  /** 题型冗余（与 question.type 一致，便于事件检索） */
  questionType: QuestionType;
  question: QuestionSnapshot;
  response: string;
  correct: boolean;
  /** 首次有效作答/自评对应的 FSRS 分数；纠错重答可为 null */
  grade: Grade | null;
  independent: boolean;
  hintUsed: boolean;
  durationMs: number;
  /** 是否影响 FSRS 正式调度（首次 new/review） */
  effective: boolean;
  /** 是否计入掌握度证据（首次、练习、测试；纠错重答不计） */
  evidence: boolean;
  selfAssessed: boolean;
  /** 纠错重答所对应的原始答题事件 */
  retryOf?: string;
  /** 新词分组序号（从 1 开始） */
  group?: number;
}

/**
 * 学习界面进入后台（切换标签页/应用、锁屏）时追加的记录。
 * 只保存发生时间，不保存切到了哪里；用于管理者按日查看切屏次数。
 */
export interface FocusLostEvent extends EventBase {
  type: 'focus.lost';
}

export type TestSourceKind = 'manual' | 'dates' | 'learned-random' | 'wrong-random';

export type TestSelectionSample = 'all' | 'random';

/** 发布考试时实际采用的范围；wordIds 中保存已确定的抽题结果。 */
export interface TestSelection {
  kind: TestSourceKind;
  /** 按日期出题时使用的北京时间日期范围（含起止日期） */
  fromDate?: string;
  toDate?: string;
  sample?: TestSelectionSample;
  requestedCount?: number;
  /** 符合条件的词池大小 */
  poolSize: number;
  selectedCount: number;
}

export type TestSourceInput =
  | { kind: 'manual'; wordIds: string[] }
  | {
      kind: 'dates';
      fromDate: string;
      toDate: string;
      sample: TestSelectionSample;
      count?: number;
    }
  | { kind: 'learned-random'; count: number }
  | { kind: 'wrong-random'; count: number };

export interface TestAssignmentPayload {
  id: string;
  title: string;
  mode: 'weekly' | 'custom';
  wordIds: string[];
  questionTypes: QuestionType[];
  createdAt: string;
  dueDate?: string;
  timeLimitSec?: number;
  allowRetake: boolean;
  createdBy: Role;
  note?: string;
  /** 新版本记录出题范围；旧考试没有该字段时按手动选题处理。 */
  selection?: TestSelection;
}

export interface TestAssignedEvent extends EventBase {
  type: 'test.assigned';
  assignment: TestAssignmentPayload;
}

export interface TestAnswerRecord {
  wordId: string;
  questionType: QuestionType;
  prompt: string;
  answer: string;
  response: string;
  correct: boolean;
  hintUsed: boolean;
  durationMs: number;
}

export interface TestSubmittedEvent extends EventBase {
  type: 'test.submitted';
  testId: string;
  score: number;
  total: number;
  durationMs: number;
  answers: TestAnswerRecord[];
}

export type AppEvent =
  | SettingsUpdatedEvent
  | PlanGeneratedEvent
  | AnswerEvent
  | FocusLostEvent
  | TestAssignedEvent
  | TestSubmittedEvent;

export type EventType = AppEvent['type'];

/** 学习期内存档中的一行日志 */
export interface LogFile {
  schema: 1;
  writerId: string;
  month: string;
  updatedAt: string;
  events: AppEvent[];
}

/** 本地会话队列项 */
export interface LearnItem {
  id: string;
  wordId: string;
  intent: Intent;
  phase: Phase;
  roundId: string;
  questionType: QuestionType;
  /** learn 为旧版卡片+即时检测；preview 为新版先整体预览；question 为普通题目 */
  mode: 'learn' | 'question' | 'preview';
  group?: number;
  retryOf?: string;
  sourceEventId?: string;
  /** 首次题目类型，重测时避免与原题同型 */
  originalType?: QuestionType;
}

export interface LearnSession {
  date: string;
  startedAt: string;
  queue: LearnItem[];
  config: SchedulerSnapshot;
  /** 新词整体预览总数（旧会话可能没有） */
  previewTotal?: number;
  /** 已完成的新词预览数（只保存本机会话，不写入正式学习日志） */
  previewDone?: number;
}

export type SyncState = 'disconnected' | 'offline' | 'syncing' | 'synced' | 'pending' | 'error';

export interface SyncStatus {
  state: SyncState;
  pending: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface ProfileSnapshot {
  wordById: Map<string, Word>;
  events: AppEvent[];
  settings: LearningSettings;
  state: DerivedProfile;
  sync: SyncStatus;
}

/** 派生状态 */

export interface WordReviewStats {
  attempts: number;
  correct: number;
  objectiveAttempts: number;
  objectiveCorrect: number;
  spellingAttempts: number;
  spellingCorrect: number;
  firstAttempts: number;
  firstCorrect: number;
  byType: Partial<
    Record<
      QuestionType,
      {
        attempts: number;
        correct: number;
      }
    >
  >;
}

/** 由事件派生的每词状态 */
export interface WordState {
  wordId: string;
  introduced: boolean;
  /** 首次有效学习/复习时间 */
  firstSeenAt: string | null;
  lastReviewAt: string | null;
  dueAt: string | null;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  scheduleStatus: string;
  retrievability: number | null;
  level: MasteryLevel;
  levelHistory: Array<{
    at: string;
    level: MasteryLevel;
    reason: string;
  }>;
  effectiveReviews: Array<{
    at: string;
    date: string;
    grade: Grade;
    roundId: string;
    questionType: QuestionType;
    hintUsed: boolean;
    selfAssessed: boolean;
  }>;
  evidenceCount: number;
  correctCount: number;
  independentCorrectCount: number;
  activeRecallCorrectDates: string[];
  spellingCorrectDates: string[];
  correctDates: string[];
  correctWeeks: string[];
  streak: number;
  lastGrade: Grade | null;
  /** 最近一次非纠错作答是否正确 */
  lastCorrect: boolean | null;
  lastErrorAt: string | null;
  activeWrong: boolean;
  wrongTypes: string[];
  /** 最近一次错因（用于错词本筛选/后续选题） */
  recentMistakeType: 'meaning' | 'spelling' | 'recognition' | null;
  /** 下一题推荐题型 */
  stats: WordReviewStats;
  /** 原始答题事件（按时间升序） */
  answers: AnswerEvent[];
}

/** 一场已发布考试及其收到的全部提交，由事件日志派生。 */
export interface TestProgress {
  assignment: TestAssignmentPayload;
  /** 发布事件的写入时间（管理员设备时钟） */
  assignedAt: string;
  /** 按提交时间升序 */
  submissions: TestSubmittedEvent[];
}

export interface DaySummary {
  date: string;
  newLearned: number;
  newTarget: number;
  reviewsDone: number;
  reviewsPlanned: number;
  firstObjectiveAttempts: number;
  firstObjectiveCorrect: number;
  spellingAttempts: number;
  spellingCorrect: number;
  errorWords: number;
  newlyMastered: number;
  forgottenWords: number;
  effectiveMs: number;
  answerCount: number;
  /** 学习界面进入后台的检测次数（不含返回首页、地址栏聚焦等未离开页面的操作） */
  focusLossCount: number;
  /** 当日最近一次检测到切屏的时间 */
  lastFocusLossAt: string | null;
  lastAt: string | null;
  plan: PlanGeneratedEvent | null;
  /** 题型统计 */
  byType: Partial<Record<QuestionType, { attempts: number; correct: number }>>;
  /** 当日状态变化 */
  masteredWordIds: string[];
  forgottenWordIds: string[];
}

export interface PlanProgress {
  plan: PlanGeneratedEvent;
  newDone: number;
  newTotal: number;
  reviewDone: number;
  reviewTotal: number;
  isComplete: boolean;
  remainingNewIds: string[];
  remainingReviewIds: string[];
}

export interface DerivedProfile {
  wordStates: Map<string, WordState>;
  plans: Map<string, PlanGeneratedEvent>;
  planProgress: Map<string, PlanProgress>;
  days: Map<string, DaySummary>;
  /** 管理员发布的考试，按发布时间倒序 */
  tests: TestProgress[];
  today: string;
  todayPlan: PlanGeneratedEvent | null;
  todayProgress: PlanProgress | null;
  totalLearned: number;
  totalMastered: number;
  totalWords: number;
  dueToday: number;
  dueOverdue: number;
  newLearnedToday: number;
  reviewsDoneToday: number;
  effectiveMsToday: number;
  lastEventAt: string | null;
}

/** 目标/设置使用的 planner 输入 */
export interface PlanCandidateState {
  wordStates: Map<string, WordState>;
  plans: Map<string, PlanGeneratedEvent>;
}
