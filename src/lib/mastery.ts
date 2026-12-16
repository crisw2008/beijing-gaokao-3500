import type { AnswerEvent, MasteryLevel, QuestionType } from './types';
import { dayDiff, weekKey } from './time';

export interface MasteryResult {
  level: MasteryLevel;
  levelHistory: Array<{ at: string; level: MasteryLevel; reason: string }>;
  evidenceCount: number;
  correctCount: number;
  independentCorrectCount: number;
  activeRecallCorrectDates: string[];
  spellingCorrectDates: string[];
  correctDates: string[];
  correctWeeks: string[];
  qualityCorrectRounds: number;
  activeRecallRounds: number;
  spellingRounds: number;
  streak: number;
  activeWrong: boolean;
  wrongTypes: string[];
  recentMistakeType: 'meaning' | 'spelling' | 'recognition' | null;
  lastErrorAt: string | null;
  lastCorrect: boolean | null;
}

export function compareEvents(a: { at: string; id: string }, b: { at: string; id: string }): number {
  const t = Date.parse(a.at) - Date.parse(b.at);
  return t !== 0 ? t : a.id.localeCompare(b.id);
}

function mistakeType(type: QuestionType): 'meaning' | 'spelling' | 'recognition' {
  if (type === 'spelling') return 'spelling';
  if (type === 'en-zh-choice' || type === 'confusable' || type === 'cloze') return 'recognition';
  return 'meaning';
}

/** 证据性事件：纠错重答不参与掌握度、等级和错词恢复。 */
export function isEvidenceAnswer(event: AnswerEvent): boolean {
  return event.evidence && event.phase !== 'retry' && event.retryOf === undefined;
}

/** 质量正确：无提示、独立完成且达到 Good/Easy。 */
export function isQualityCorrect(event: AnswerEvent): boolean {
  return (
    isEvidenceAnswer(event) &&
    event.correct &&
    event.independent &&
    event.grade !== null &&
    event.grade >= 3
  );
}

function uniq<T>(items: Iterable<T>): T[] {
  return Array.from(new Set(items));
}

function levelFromWindow(windowEvents: AnswerEvent[], hasAnyRecord: boolean): MasteryLevel {
  if (!hasAnyRecord) return 0;
  const quality = windowEvents.filter(isQualityCorrect);
  const activeRecall = quality.filter((e) => e.questionType === 'recall');
  const spelling = quality.filter((e) => e.questionType === 'spelling');
  const correctRounds = uniq(quality.map((e) => e.roundId));
  const activeRecallRounds = uniq(activeRecall.map((e) => e.roundId));
  const spellingRounds = uniq(spelling.map((e) => e.roundId));
  const correctDates = uniq(quality.map((e) => e.date)).sort();
  const spellingDates = uniq(spelling.map((e) => e.date)).sort();
  const activeRecallDates = uniq(activeRecall.map((e) => e.date)).sort();
  const weeks = uniq(quality.map((e) => weekKey(e.date))).sort();

  let level: MasteryLevel = 1;
  if (activeRecallRounds.length >= 1 && correctRounds.length >= 2) level = 2;
  if (
    level >= 2 &&
    correctDates.length >= 2 &&
    spellingRounds.length >= 1 &&
    spellingDates.length >= 2
  ) {
    level = 3;
  }
  if (
    level >= 3 &&
    correctDates.length >= 4 &&
    correctRounds.length >= 6 &&
    weeks.length >= 2 &&
    activeRecallDates.length >= 2 &&
    spellingDates.length >= 2 &&
    dayDiff(correctDates[correctDates.length - 1], correctDates[0]) >= 14
  ) {
    level = 4;
  }
  return level;
}

function reasonFor(level: MasteryLevel, previous: MasteryLevel, first: boolean): string {
  if (first) return '建立学习记录';
  if (level === 1 && previous > 1) return '再次遗忘，掌握度回落至初识';
  if (level === 2) return '完成无提示主动回忆与跨轮次验证，达到熟悉';
  if (level === 3) return '跨日独立拼写与回忆达标，达到掌握';
  if (level === 4) return '跨周稳定回忆与拼写达标，达到稳固';
  return `等级调整至 L${level}`;
}

export function computeMastery(answers: readonly AnswerEvent[]): MasteryResult {
  const sorted = answers.slice().sort(compareEvents);
  const evidence = sorted.filter(isEvidenceAnswer);
  const quality = evidence.filter(isQualityCorrect);

  let windowEvents: AnswerEvent[] = [];
  let level: MasteryLevel = 0;
  const history: Array<{ at: string; level: MasteryLevel; reason: string }> = [];
  for (const event of evidence) {
    if (event.grade === 1) {
      // 最近一次证据性作答为 Again：L2 以上条件重新累计。
      windowEvents = [];
      const nextLevel: MasteryLevel = 1;
      if (nextLevel !== level) {
        history.push({
          at: event.at,
          level: nextLevel,
          reason: reasonFor(nextLevel, level, history.length === 0),
        });
        level = nextLevel;
      }
      continue;
    }
    windowEvents = [...windowEvents, event];
    const nextLevel = levelFromWindow(windowEvents, true);
    if (nextLevel !== level) {
      history.push({
        at: event.at,
        level: nextLevel,
        reason: reasonFor(nextLevel, level, history.length === 0),
      });
      level = nextLevel;
    }
  }
  if (level === 0 && sorted.length > 0) {
    // 仅有纠错记录等情况：仍视为已经接触过。
    level = 1;
    history.push({
      at: sorted[0].at,
      level: 1,
      reason: '建立学习记录',
    });
  }

  // 最近一次 Again 后重新累计等级相关证据；注意 windowEvents 本身只包含该词在最后一次
  // Again 之后出现的证据性作答（Again 事件本身不在窗口内）。
  const windowQuality = windowEvents.filter(isQualityCorrect);
  const qualityEventIds = new Set(windowQuality.map((e) => e.id));
  const allCorrect = evidence.filter((e) => e.correct);
  const activeRecall = windowQuality.filter((e) => e.questionType === 'recall');
  const spelling = windowQuality.filter((e) => e.questionType === 'spelling');
  const wrongEvents = sorted.filter((e) => !e.correct);
  const lastError = wrongEvents.length ? wrongEvents[wrongEvents.length - 1] : null;
  const wrongTypes = uniq(wrongEvents.map((e) => mistakeType(e.questionType)));
  const recoveryDates = uniq(
    quality
      .filter((e) => !lastError || compareEvents(e, lastError) > 0)
      .map((e) => e.date),
  );
  const activeWrong = lastError !== null && recoveryDates.length < 2;
  let streak = 0;
  for (let i = evidence.length - 1; i >= 0; i -= 1) {
    const e = evidence[i];
    if (qualityEventIds.has(e.id)) {
      streak += 1;
    } else if (!e.correct) {
      break;
    } else {
      // 正确但带提示/不独立：打断连续独立正确，但不算答错。
      break;
    }
  }

  return {
    level,
    levelHistory: history,
    evidenceCount: evidence.length,
    correctCount: allCorrect.length,
    independentCorrectCount: windowQuality.length,
    activeRecallCorrectDates: uniq(activeRecall.map((e) => e.date)).sort(),
    spellingCorrectDates: uniq(spelling.map((e) => e.date)).sort(),
    correctDates: uniq(windowQuality.map((e) => e.date)).sort(),
    correctWeeks: uniq(windowQuality.map((e) => weekKey(e.date))).sort(),
    qualityCorrectRounds: uniq(windowQuality.map((e) => e.roundId)).length,
    activeRecallRounds: uniq(activeRecall.map((e) => e.roundId)).length,
    spellingRounds: uniq(spelling.map((e) => e.roundId)).length,
    streak,
    activeWrong,
    wrongTypes,
    recentMistakeType: lastError ? mistakeType(lastError.questionType) : null,
    lastErrorAt: lastError ? lastError.at : null,
    lastCorrect: evidence.length ? evidence[evidence.length - 1].correct : null,
  };
}
