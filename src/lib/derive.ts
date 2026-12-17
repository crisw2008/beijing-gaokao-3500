import { sanitizeSettings } from './constants';
import { compareEvents, computeMastery, isEvidenceAnswer } from './mastery';
import { planRoundId } from './rounds';
import {
  cardCurrentDue,
  cardLastReview,
  estimateRetention,
  getScheduler,
  replayCard,
} from './scheduler';
import { endOfDayMs, localDateKey, startOfDayMs } from './time';
import type {
  AnswerEvent,
  AppEvent,
  DaySummary,
  DerivedProfile,
  FocusLostEvent,
  MasteryLevel,
  PlanGeneratedEvent,
  PlanProgress,
  QuestionType,
  SettingsUpdatedEvent,
  TestAssignedEvent,
  TestProgress,
  TestSubmittedEvent,
  Word,
  WordReviewStats,
  WordState,
} from './types';
import { DEFAULT_SETTINGS } from './types';

const OBJECTIVE_TYPES: QuestionType[] = ['en-zh-choice', 'zh-en-choice', 'spelling', 'cloze', 'confusable'];

/** 去重并按时间排序 */
export function normalizeEvents(events: readonly AppEvent[]): AppEvent[] {
  const byId = new Map<string, AppEvent>();
  for (const event of events) {
    if (event && event.id && !byId.has(event.id)) byId.set(event.id, event);
  }
  return [...byId.values()].sort(compareEvents);
}

export function applySettings(events: readonly AppEvent[]): typeof DEFAULT_SETTINGS {
  const settings = { ...DEFAULT_SETTINGS };
  for (const event of events) {
    if (event.type !== 'settings.updated') continue;
    const patch = sanitizeSettings((event as SettingsUpdatedEvent).patch || {});
    Object.assign(settings, patch);
  }
  return settings;
}

function emptyStats(): WordReviewStats {
  return {
    attempts: 0,
    correct: 0,
    objectiveAttempts: 0,
    objectiveCorrect: 0,
    spellingAttempts: 0,
    spellingCorrect: 0,
    firstAttempts: 0,
    firstCorrect: 0,
    byType: {},
  };
}

function computeWordStats(answers: AnswerEvent[], effective: AnswerEvent[]): WordReviewStats {
  const stats = emptyStats();
  const evidence = answers.filter(isEvidenceAnswer);
  stats.attempts = evidence.length;
  stats.correct = evidence.filter((e) => e.correct).length;
  for (const e of evidence) {
    const objective = OBJECTIVE_TYPES.includes(e.questionType) && !e.selfAssessed;
    if (objective) {
      stats.objectiveAttempts += 1;
      if (e.correct) stats.objectiveCorrect += 1;
    }
    if (e.questionType === 'spelling' && !e.selfAssessed) {
      stats.spellingAttempts += 1;
      if (e.correct) stats.spellingCorrect += 1;
    }
    const t = (stats.byType[e.questionType] ||= { attempts: 0, correct: 0 });
    t.attempts += 1;
    if (e.correct) t.correct += 1;
  }
  for (const e of effective) {
    const objective = OBJECTIVE_TYPES.includes(e.questionType) && !e.selfAssessed;
    if (!objective) continue;
    stats.firstAttempts += 1;
    if (e.correct) stats.firstCorrect += 1;
  }
  return stats;
}

function emptyWordState(wordId: string): WordState {
  return {
    wordId,
    introduced: false,
    firstSeenAt: null,
    lastReviewAt: null,
    dueAt: null,
    stability: 0,
    difficulty: 0,
    reps: 0,
    lapses: 0,
    scheduleStatus: 'new',
    retrievability: null,
    level: 0,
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
    stats: emptyStats(),
    answers: [],
  };
}

function effectiveFromAnswers(answers: AnswerEvent[]): AnswerEvent[] {
  const byRound = new Map<string, AnswerEvent>();
  for (const e of answers) {
    if (!e.effective || e.grade === null) continue;
    if (e.phase !== 'first' || e.retryOf) continue;
    const existing = byRound.get(e.roundId);
    if (!existing || compareEvents(e, existing) < 0) byRound.set(e.roundId, e);
  }
  return [...byRound.values()].sort(compareEvents);
}

function summarizeDay(
  date: string,
  events: AppEvent[],
  plan: PlanGeneratedEvent | null,
  words: Word[],
  wordStates: Map<string, WordState>,
  effectiveMap: Map<string, AnswerEvent[]>,
  defaultNewTarget: number,
): DaySummary {
  const dayEvents = events.filter((e) => e.date === date).sort(compareEvents);
  const answers = dayEvents.filter((e): e is AnswerEvent => e.type === 'answer.recorded');
  const focusLosses = dayEvents.filter(
    (e): e is FocusLostEvent => e.type === 'focus.lost',
  );
  const evidence = answers.filter(isEvidenceAnswer);

  // 新学、复习
  const newLearnedSet = new Set<string>();
  const reviewDoneSet = new Set<string>();
  const forgottenSet = new Set<string>();
  for (const word of words) {
    const eff = effectiveMap.get(word.id) ?? [];
    if (eff.length === 0) continue;
    const first = eff[0];
    if (first.date === date && (first.intent === 'plan-new' || first.intent === 'extra-new')) {
      newLearnedSet.add(word.id);
    }
    let seenBefore = false;
    for (const e of eff) {
      if (e.date === date) {
        if (seenBefore && e.grade === 1) forgottenSet.add(word.id);
        if (seenBefore || e.intent === 'plan-review') reviewDoneSet.add(word.id);
      }
      if (compareEvents(e, first) >= 0) seenBefore = true;
    }
  }

  // 每个有效考查轮次的第一次客观作答；自评、纠错均排除
  const objectiveFirst = new Map<string, AnswerEvent>();
  for (const e of evidence) {
    if (e.selfAssessed || !OBJECTIVE_TYPES.includes(e.questionType)) continue;
    if (!objectiveFirst.has(e.roundId)) objectiveFirst.set(e.roundId, e);
  }
  const objective = [...objectiveFirst.values()];
  const firstObjectiveAttempts = objective.length;
  const firstObjectiveCorrect = objective.filter((e) => e.correct).length;

  const spellingFirst = [...new Map(
    evidence
      .filter((e) => e.questionType === 'spelling' && !e.selfAssessed)
      .map((e) => [e.roundId, e]),
  ).values()];
  const spellingAttempts = spellingFirst.length;
  const spellingCorrect = spellingFirst.filter((e) => e.correct).length;

  const errorWords = new Set(answers.filter((e) => !e.correct).map((e) => e.wordId));
  const byType: DaySummary['byType'] = {};
  for (const e of evidence) {
    const t = (byType[e.questionType] ||= { attempts: 0, correct: 0 });
    t.attempts += 1;
    if (e.correct) t.correct += 1;
  }

  // 等级变化
  const masteredSet = new Set<string>();
  for (const ws of wordStates.values()) {
    let prev: MasteryLevel = 0;
    for (const h of ws.levelHistory) {
      if (localDateKey(h.at) === date && prev < 3 && h.level >= 3) masteredSet.add(ws.wordId);
      prev = h.level;
    }
  }

  const effectiveMs = answers.reduce((sum, e) => sum + Math.min(Math.max(0, e.durationMs || 0), 600_000), 0);
  const lastEvent = dayEvents[dayEvents.length - 1];
  const lastAt = lastEvent ? lastEvent.at : null;
  return {
    date,
    newLearned: newLearnedSet.size,
    newTarget: plan?.targetNew ?? defaultNewTarget,
    reviewsDone: reviewDoneSet.size,
    reviewsPlanned: plan?.reviewWordIds.length ?? 0,
    firstObjectiveAttempts,
    firstObjectiveCorrect,
    spellingAttempts,
    spellingCorrect,
    errorWords: errorWords.size,
    newlyMastered: masteredSet.size,
    forgottenWords: forgottenSet.size,
    effectiveMs,
    answerCount: answers.length,
    focusLossCount: focusLosses.length,
    lastFocusLossAt: focusLosses[focusLosses.length - 1]?.at ?? null,
    lastAt,
    plan,
    byType,
    masteredWordIds: [...masteredSet],
    forgottenWordIds: [...forgottenSet],
  };
}

/**
 * 考试与学习事件相互独立：发布会追加 test.assigned，提交会追加 test.submitted。
 * 同一考试 id 只采用最早的一条发布事件，避免重复/冲突发布改变已开始的试卷。
 */
export function deriveTests(events: readonly AppEvent[]): TestProgress[] {
  const assignments = new Map<
    string,
    { assignment: TestProgress['assignment']; assignedAt: string }
  >();
  const submissions = new Map<string, TestSubmittedEvent[]>();

  for (const event of events) {
    if (event.type === 'test.assigned') {
      const assignment = (event as TestAssignedEvent).assignment;
      if (
        !assignment ||
        typeof assignment.id !== 'string' ||
        typeof assignment.title !== 'string' ||
        !Array.isArray(assignment.wordIds) ||
        !Array.isArray(assignment.questionTypes)
      ) {
        continue;
      }
      if (!assignments.has(assignment.id)) {
        assignments.set(assignment.id, { assignment, assignedAt: event.at });
      }
      continue;
    }
    if (event.type === 'test.submitted') {
      const submission = event as TestSubmittedEvent;
      if (typeof submission.testId !== 'string' || !Array.isArray(submission.answers)) continue;
      const list = submissions.get(submission.testId);
      if (list) list.push(submission);
      else submissions.set(submission.testId, [submission]);
    }
  }

  return [...assignments.values()]
    .map(({ assignment, assignedAt }) => ({
      assignment,
      assignedAt,
      submissions: (submissions.get(assignment.id) ?? []).slice().sort(compareEvents),
    }))
    .sort((a, b) => {
      const time = Date.parse(b.assignedAt) - Date.parse(a.assignedAt);
      return time !== 0 ? time : b.assignment.id.localeCompare(a.assignment.id);
    });
}

export interface DeriveOptions {
  now?: Date;
}

/**
 * 事件溯源派生。所有界面显示的学习状态均由它计算，不直接信任本地缓存中的派生值。
 */
export async function deriveProfile(
  words: Word[],
  rawEvents: readonly AppEvent[],
  options: DeriveOptions = {},
): Promise<DerivedProfile> {
  const now = options.now ?? new Date();
  const events = normalizeEvents(rawEvents);
  const settings = applySettings(events);
  const today = localDateKey(now);

  // 计划：同一天可能有离线冲突的多份，取最早生成的一份
  const plans = new Map<string, PlanGeneratedEvent>();
  for (const e of events) {
    if (e.type !== 'plan.generated') continue;
    const existing = plans.get(e.date);
    if (!existing || compareEvents(e, existing) < 0) plans.set(e.date, e);
  }

  const answersByWord = new Map<string, AnswerEvent[]>();
  for (const e of events) {
    if (e.type !== 'answer.recorded') continue;
    const list = answersByWord.get(e.wordId);
    if (list) list.push(e);
    else answersByWord.set(e.wordId, [e]);
  }
  for (const list of answersByWord.values()) list.sort(compareEvents);

  const effectiveMap = new Map<string, AnswerEvent[]>();
  for (const [wordId, answers] of answersByWord) effectiveMap.set(wordId, effectiveFromAnswers(answers));

  const scheduler = await getScheduler(settings.desiredRetention);
  const wordStates = new Map<string, WordState>();
  const dueAtMs = new Map<string, number | null>();

  for (const word of words) {
    const answers = answersByWord.get(word.id) ?? [];
    if (answers.length === 0) {
      wordStates.set(word.id, emptyWordState(word.id));
      dueAtMs.set(word.id, null);
      continue;
    }
    const effective = effectiveMap.get(word.id) ?? [];
    const card = replayCard(
      scheduler,
      effective.map((e) => ({ at: e.at, grade: e.grade as 1 | 2 | 3 | 4 })),
    );
    const mastery = computeMastery(answers);
    const stats = computeWordStats(answers, effective);
    const dueAt = cardCurrentDue(card);
    dueAtMs.set(word.id, dueAt ? Date.parse(dueAt) : null);
    const lastEffective = effective[effective.length - 1];
    const state: WordState = {
      wordId: word.id,
      introduced: card !== null,
      firstSeenAt: effective[0]?.at ?? answers[0]?.at ?? null,
      lastReviewAt: cardLastReview(card),
      dueAt,
      stability: card?.stability ?? 0,
      difficulty: card?.difficulty ?? 0,
      reps: card?.reps ?? 0,
      lapses: card?.lapses ?? 0,
      scheduleStatus: card ? String(card.scheduleStatus) : 'new',
      retrievability: card ? estimateRetention(scheduler, card, now) : null,
      level: mastery.level,
      levelHistory: mastery.levelHistory,
      effectiveReviews: effective.map((e) => ({
        at: e.at,
        date: e.date,
        grade: e.grade as 1 | 2 | 3 | 4,
        roundId: e.roundId,
        questionType: e.questionType,
        hintUsed: e.hintUsed,
        selfAssessed: e.selfAssessed,
      })),
      evidenceCount: mastery.evidenceCount,
      correctCount: mastery.correctCount,
      independentCorrectCount: mastery.independentCorrectCount,
      activeRecallCorrectDates: mastery.activeRecallCorrectDates,
      spellingCorrectDates: mastery.spellingCorrectDates,
      correctDates: mastery.correctDates,
      correctWeeks: mastery.correctWeeks,
      streak: mastery.streak,
      lastGrade: lastEffective ? (lastEffective.grade as 1 | 2 | 3 | 4) : null,
      lastCorrect: mastery.lastCorrect,
      lastErrorAt: mastery.lastErrorAt,
      activeWrong: mastery.activeWrong,
      wrongTypes: mastery.wrongTypes,
      recentMistakeType: mastery.recentMistakeType,
      stats,
      answers,
    };
    wordStates.set(word.id, state);
  }

  // 计划进度（按 roundId 精确判断）
  const effectiveRoundIds = new Set<string>();
  for (const eff of effectiveMap.values()) {
    for (const e of eff) effectiveRoundIds.add(e.roundId);
  }
  const planProgress = new Map<string, PlanProgress>();
  for (const [date, plan] of plans) {
    const remainingNewIds = plan.newWordIds.filter(
      (id) => !effectiveRoundIds.has(planRoundId(date, 'plan-new', id)),
    );
    const remainingReviewIds = plan.reviewWordIds.filter(
      (id) => !effectiveRoundIds.has(planRoundId(date, 'plan-review', id)),
    );
    planProgress.set(date, {
      plan,
      newDone: plan.newWordIds.length - remainingNewIds.length,
      newTotal: plan.newWordIds.length,
      reviewDone: plan.reviewWordIds.length - remainingReviewIds.length,
      reviewTotal: plan.reviewWordIds.length,
      isComplete: remainingNewIds.length === 0 && remainingReviewIds.length === 0,
      remainingNewIds,
      remainingReviewIds,
    });
  }

  // 每日汇总：事件日、计划日、今日
  const dates = new Set<string>([today]);
  for (const e of events) dates.add(e.date);
  for (const d of plans.keys()) dates.add(d);
  const days = new Map<string, DaySummary>();
  for (const date of dates) {
    days.set(
      date,
      summarizeDay(
        date,
        events,
        plans.get(date) ?? null,
        words,
        wordStates,
        effectiveMap,
        settings.dailyNewTarget,
      ),
    );
  }

  // 总量与今日
  let totalLearned = 0;
  let totalMastered = 0;
  for (const ws of wordStates.values()) {
    if (ws.introduced) totalLearned += 1;
    if (ws.level >= 3) totalMastered += 1;
  }
  const startToday = startOfDayMs(today);
  const endToday = endOfDayMs(today);
  let dueToday = 0;
  let dueOverdue = 0;
  for (const ws of wordStates.values()) {
    if (!ws.introduced || !ws.dueAt) continue;
    const due = Date.parse(ws.dueAt);
    if (due <= endToday) dueToday += 1;
    if (due < startToday) dueOverdue += 1;
  }
  const todayPlan = plans.get(today) ?? null;
  const todayProgress = planProgress.get(today) ?? null;
  const todaySummary = days.get(today);

  return {
    wordStates,
    plans,
    planProgress,
    days,
    tests: deriveTests(events),
    today,
    todayPlan,
    todayProgress,
    totalLearned,
    totalMastered,
    totalWords: words.length,
    dueToday,
    dueOverdue,
    newLearnedToday: todaySummary?.newLearned ?? 0,
    reviewsDoneToday: todaySummary?.reviewsDone ?? 0,
    effectiveMsToday: todaySummary?.effectiveMs ?? 0,
    lastEventAt: events.length ? events[events.length - 1].at : null,
  };
}
