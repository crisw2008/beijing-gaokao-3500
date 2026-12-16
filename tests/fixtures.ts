import { SCHEDULER_SNAPSHOT } from '../src/lib/constants';
import { localDateKey } from '../src/lib/time';
import type {
  AnswerEvent,
  DaySummary,
  DerivedProfile,
  Grade,
  LearningSettings,
  PlanGeneratedEvent,
  PlanProgress,
  QuestionType,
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
