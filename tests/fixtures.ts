import { SCHEDULER_SNAPSHOT } from '../src/lib/constants';
import { localDateKey } from '../src/lib/time';
import type {
  AnswerEvent,
  DaySummary,
  DerivedProfile,
  FocusLostEvent,
  Grade,
  LearningSettings,
  PlanGeneratedEvent,
  PlanProgress,
  QuestionType,
  TestAnswerRecord,
  TestAssignedEvent,
  TestAssignmentPayload,
  TestSubmittedEvent,
  Word,
  WordState,
} from '../src/lib/types';

export function makeWord(id: string, overrides: Partial<Word> = {}): Word {
  return {
    id,
    word: id,
    answer: id,
    aliases: [],
    phonetic: '',
    definition: `n. ${id} 的释义`,
    kind: 'word',
    spellable: true,
    caseSensitive: false,
    order: 1,
    sourceNo: '1',
    sourceSeq: 1,
    ...overrides,
  };
}

let sequence = 0;

export interface AnswerOptions {
  id?: string;
  at: string;
  date?: string;
  wordId?: string;
  roundId?: string;
  questionType: QuestionType;
  grade: Grade;
  correct?: boolean;
  independent?: boolean;
  hintUsed?: boolean;
  phase?: AnswerEvent['phase'];
  intent?: AnswerEvent['intent'];
  effective?: boolean;
  evidence?: boolean;
  selfAssessed?: boolean;
  response?: string;
  retryOf?: string;
}

export function makeAnswer(options: AnswerOptions): AnswerEvent {
  sequence += 1;
  const {
    at,
    questionType,
    grade,
  } = options;
  const phase = options.phase ?? 'first';
  const intent = options.intent ?? 'plan-review';
  const correct = options.correct ?? grade >= 2;
  const hintUsed = options.hintUsed ?? false;
  const independent = options.independent ?? (correct && !hintUsed && grade >= 3);
  const effective =
    options.effective ??
    (phase === 'first' && (intent === 'plan-new' || intent === 'plan-review' || intent === 'extra-new'));
  return {
    schema: 1,
    id: options.id ?? `evt-${sequence}`,
    type: 'answer.recorded',
    at,
    date: options.date ?? localDateKey(at),
    actorRole: 'learner',
    writerId: 'learner-test-device',
    deviceId: 'test-device',
    wordId: options.wordId ?? 'w1',
    intent,
    phase,
    roundId: options.roundId ?? `round-${sequence}`,
    questionType,
    question: {
      type: questionType,
      prompt: '',
      choices: [],
      answer: '',
      answerIndex: -1,
    },
    response: options.response ?? '',
    correct,
    grade,
    independent,
    hintUsed,
    durationMs: 1200,
    effective,
    evidence: options.evidence ?? phase !== 'retry',
    selfAssessed: options.selfAssessed ?? questionType === 'recall',
    ...(options.retryOf ? { retryOf: options.retryOf } : {}),
  };
}

export function makeTestAssignment(
  overrides: Partial<TestAssignmentPayload> = {},
): TestAssignmentPayload {
  return {
    id: 'test-1',
    title: '词汇测验',
    mode: 'custom',
    wordIds: ['w1'],
    questionTypes: ['en-zh-choice'],
    createdAt: '2026-12-16T01:00:00.000Z',
    allowRetake: false,
    createdBy: 'admin',
    ...overrides,
  };
}

export function makeTestAssigned(options: {
  at: string;
  date?: string;
  id?: string;
  assignment?: Partial<TestAssignmentPayload>;
}): TestAssignedEvent {
  sequence += 1;
  return {
    schema: 1,
    id: options.id ?? `test-assigned-${sequence}`,
    type: 'test.assigned',
    at: options.at,
    date: options.date ?? localDateKey(options.at),
    actorRole: 'admin',
    writerId: 'admin-test-device',
    deviceId: 'test-device',
    assignment: makeTestAssignment(options.assignment),
  };
}

export function makeTestAnswer(
  overrides: Partial<TestAnswerRecord> = {},
): TestAnswerRecord {
  return {
    wordId: 'w1',
    questionType: 'en-zh-choice',
    prompt: 'w1',
    answer: 'n. w1 的释义',
    response: 'n. w1 的释义',
    correct: true,
    hintUsed: false,
    durationMs: 0,
    ...overrides,
  };
}

export function makeTestSubmitted(options: {
  at: string;
  date?: string;
  id?: string;
  testId?: string;
  score?: number;
  total?: number;
  answers?: TestAnswerRecord[];
  durationMs?: number;
}): TestSubmittedEvent {
  sequence += 1;
  const answers = options.answers ?? [makeTestAnswer()];
  return {
    schema: 1,
    id: options.id ?? `test-submitted-${sequence}`,
    type: 'test.submitted',
    at: options.at,
    date: options.date ?? localDateKey(options.at),
    actorRole: 'learner',
    writerId: 'learner-test-device',
    deviceId: 'test-device',
    testId: options.testId ?? 'test-1',
    score: options.score ?? answers.filter((answer) => answer.correct).length,
    total: options.total ?? answers.length,
    durationMs: options.durationMs ?? 1000,
    answers,
  };
}

export function makeFocusLost(options: {
  at: string;
  id?: string;
  date?: string;
}): FocusLostEvent {
  sequence += 1;
  return {
    schema: 1,
    id: options.id ?? `focus-${sequence}`,
    type: 'focus.lost',
    at: options.at,
    date: options.date ?? localDateKey(options.at),
    actorRole: 'learner',
    writerId: 'learner-test-device',
    deviceId: 'test-device',
  };
}

export function makeWordState(wordId: string, overrides: Partial<WordState> = {}): WordState {
  return {
    wordId,
    introduced: true,
    firstSeenAt: null,
    lastReviewAt: null,
    dueAt: null,
    stability: 0,
    difficulty: 0,
    reps: 0,
    lapses: 0,
    scheduleStatus: 'review',
    retrievability: null,
    level: 2,
    levelHistory: [],
    effectiveReviews: [],
    evidenceCount: 0,
    correctCount: 0,
    independentCorrectCount: 0,
    activeRecallCorrectDates: [],
    spellingCorrectDates: [],
    correctDates: [],
    correctWeeks: [],
    streak: 0,
    lastGrade: null,
    lastCorrect: null,
    lastErrorAt: null,
    activeWrong: false,
    wrongTypes: [],
    recentMistakeType: null,
    stats: {
      attempts: 0,
      correct: 0,
      objectiveAttempts: 0,
      objectiveCorrect: 0,
      spellingAttempts: 0,
      spellingCorrect: 0,
      firstAttempts: 0,
      firstCorrect: 0,
      byType: {},
    },
    answers: [],
    ...overrides,
  };
}

function emptyDay(date: string): DaySummary {
  return {
    date,
    newLearned: 0,
    newTarget: 0,
    reviewsDone: 0,
    reviewsPlanned: 0,
    firstObjectiveAttempts: 0,
    firstObjectiveCorrect: 0,
    spellingAttempts: 0,
    spellingCorrect: 0,
    errorWords: 0,
    newlyMastered: 0,
    forgottenWords: 0,
    effectiveMs: 0,
    answerCount: 0,
    focusLossCount: 0,
    lastFocusLossAt: null,
    lastAt: null,
    plan: null,
    byType: {},
    masteredWordIds: [],
    forgottenWordIds: [],
  };
}

export function makeDerived(
  wordStates: WordState[],
  options: { date?: string; plans?: PlanGeneratedEvent[]; planProgress?: PlanProgress[] } = {},
): DerivedProfile {
  const date = options.date ?? '2026-12-16';
  const plans = new Map((options.plans ?? []).map((plan) => [plan.date, plan]));
  const planProgress = new Map((options.planProgress ?? []).map((p) => [p.plan.date, p]));
  return {
    wordStates: new Map(wordStates.map((ws) => [ws.wordId, ws])),
    plans,
    planProgress,
    days: new Map([[date, emptyDay(date)]]),
    tests: [],
    today: date,
    todayPlan: plans.get(date) ?? null,
    todayProgress: planProgress.get(date) ?? null,
    totalLearned: 0,
    totalMastered: 0,
    totalWords: wordStates.length,
    dueToday: 0,
    dueOverdue: 0,
    newLearnedToday: 0,
    reviewsDoneToday: 0,
    effectiveMsToday: 0,
    lastEventAt: null,
  };
}

export function makePlan(overrides: Partial<PlanGeneratedEvent> = {}): PlanGeneratedEvent {
  const date = overrides.date ?? '2026-12-16';
  return {
    schema: 1,
    id: 'plan-1',
    type: 'plan.generated',
    at: `${date}T01:00:00.000Z`,
    date,
    actorRole: 'learner',
    writerId: 'learner-test-device',
    deviceId: 'test-device',
    targetNew: 0,
    newWordIds: [],
    reviewWordIds: [],
    reviewRemaining: 0,
    config: { ...SCHEDULER_SNAPSHOT },
    ...overrides,
  };
}

export const DEFAULT_TEST_SETTINGS: LearningSettings = {
  dailyNewTarget: 15,
  desiredRetention: 0.9,
  reviewLimit: 40,
};
