import type { BankLanguage } from './banks';
import { hashPick, seededShuffle } from './hash';
import { buildQuestion } from './study';
import type {
  AppEvent,
  LearnItem,
  QuestionSnapshot,
  QuestionType,
  TestAssignmentPayload,
  TestProgress,
  TestSelection,
  TestSourceInput,
  TestSubmittedEvent,
  Word,
} from './types';

/** 考试只接受有明确对错的题型，不使用需要自评的主动回忆。 */
export const TEST_QUESTION_TYPES: QuestionType[] = ['en-zh-choice', 'zh-en-choice', 'spelling'];

export const TEST_LIMITS = {
  titleMaxLength: 80,
  noteMaxLength: 300,
  wordCountMax: 200,
} as const;

export const TEST_QUESTION_TYPE_OPTIONS: Array<{
  id: QuestionType;
  label: string;
  help: string;
}> = [
  { id: 'en-zh-choice', label: '看词选义', help: '给出英文词，选择中文释义' },
  { id: 'zh-en-choice', label: '看义选词', help: '给出中文释义，选择英文词' },
  { id: 'spelling', label: '独立拼写', help: '给出中文释义，输入完整英文' },
];

export function isTestQuestionType(type: QuestionType): boolean {
  return TEST_QUESTION_TYPES.includes(type);
}

export function testQuestionTypeLabel(type: QuestionType): string {
  return TEST_QUESTION_TYPE_OPTIONS.find((option) => option.id === type)?.label ?? type;
}

export interface TestQuestion {
  wordId: string;
  questionType: QuestionType;
  question: QuestionSnapshot;
}

/**
 * 按考试 id 可复现地生成题目：
 * - 题目顺序按考试 id 打乱，刷新、换设备后仍一致；
 * - 每个选中的词只出一道题；
 * - 题型从管理员勾选的题型中选择；
 * - 不可拼写的短语不会出拼写题。
 */
export function buildTestQuestions(
  assignment: TestAssignmentPayload,
  words: Word[],
  language: BankLanguage = 'en',
): TestQuestion[] {
  const wordById = new Map(words.map((word) => [word.id, word]));
  const selected = assignment.wordIds
    .map((id) => wordById.get(id))
    .filter((word): word is Word => Boolean(word));
  if (selected.length === 0) return [];

  const configured = TEST_QUESTION_TYPES.filter((type) =>
    assignment.questionTypes.includes(type),
  );
  const fallbackTypes = configured.length > 0 ? configured : (['en-zh-choice'] as QuestionType[]);
  const ordered = seededShuffle(selected, `test|${assignment.id}|word-order`);

  return ordered.map((word) => {
    const viable = fallbackTypes.filter((type) => type !== 'spelling' || word.spellable);
    const usable = viable.length > 0 ? viable : (['en-zh-choice'] as QuestionType[]);
    const questionType = hashPick(usable, `test|${assignment.id}|${word.id}|type`);
    const item: LearnItem = {
      id: `test-${assignment.id}-${word.id}`,
      wordId: word.id,
      intent: 'test',
      phase: 'test',
      roundId: `test|${assignment.id}|${word.id}`,
      questionType,
      mode: 'question',
    };
    return {
      wordId: word.id,
      questionType,
      question: buildQuestion(word, item, words, language),
    };
  });
}

/** 指定北京时间日期范围内有过学习作答的词（包含新学、复习、加练、巩固和重答）。 */
export function learnedWordIdsOnDates(
  events: readonly AppEvent[],
  fromDate: string,
  toDate: string,
): string[] {
  if (!fromDate || !toDate || fromDate > toDate) return [];
  const ids = new Set<string>();
  for (const event of events) {
    if (
      event.type !== 'answer.recorded' ||
      event.intent === 'test' ||
      event.date < fromDate ||
      event.date > toDate
    ) {
      continue;
    }
    ids.add(event.wordId);
  }
  return [...ids];
}

/** 学习者所有有过学习作答记录的词。考试作答不计入“学过的词”。 */
export function allLearnedWordIds(events: readonly AppEvent[]): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    if (event.type !== 'answer.recorded' || event.intent === 'test') continue;
    ids.add(event.wordId);
  }
  return [...ids];
}

/**
 * 历史上任意一次答错过的词。
 * 包含学习、复习、加练、巩固和纠错重答，也包含历史考试中的错误答案；
 * 不要求错词状态仍未恢复。
 */
export function everWrongWordIds(events: readonly AppEvent[]): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    if (event.type === 'answer.recorded') {
      if (!event.correct) ids.add(event.wordId);
      continue;
    }
    if (event.type === 'test.submitted') {
      for (const answer of event.answers) {
        if (!answer.correct) ids.add(answer.wordId);
      }
    }
  }
  return [...ids];
}

/** 用发布事件 id 作为随机种子，从词池中无放回抽取指定数量。 */
export function sampleTestWords(
  pool: readonly string[],
  count: number,
  seed: string,
): string[] {
  const safeCount = Math.max(0, Math.min(pool.length, Math.floor(count)));
  return seededShuffle(pool, seed).slice(0, safeCount);
}

function validCount(value: number | undefined, poolSize: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 1
  ) {
    throw new Error('题目数量必须是至少 1 的整数。');
  }
  if (value > TEST_LIMITS.wordCountMax) {
    throw new Error(`一场考试最多 ${TEST_LIMITS.wordCountMax} 题。`);
  }
  if (value > poolSize) {
    throw new Error(`符合条件的词汇只有 ${poolSize} 个，请把题目数量调到 ${poolSize} 或更少。`);
  }
  return value;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * 把管理员的出题范围解析成确定的 wordIds 与来源信息。
 * 随机抽取在这里完成一次；发布的考试之后不会因为学生新学词而改变。
 */
export function resolveTestSource(
  input: TestSourceInput,
  events: readonly AppEvent[],
  knownIds: ReadonlySet<string>,
  seed: string,
  today: string,
): { wordIds: string[]; selection: TestSelection } {
  if (input.kind === 'manual') {
    const wordIds = [
      ...new Set(
        (Array.isArray(input.wordIds) ? input.wordIds : []).filter(
          (id): id is string => typeof id === 'string',
        ),
      ),
    ];
    if (wordIds.length === 0) throw new Error('至少选择一个词条。');
    if (wordIds.length > TEST_LIMITS.wordCountMax) {
      throw new Error(`一场考试最多 ${TEST_LIMITS.wordCountMax} 个词条。`);
    }
    if (wordIds.some((id) => !knownIds.has(id))) {
      throw new Error('选中的词条不在当前词库中，请刷新后重试。');
    }
    return {
      wordIds,
      selection: {
        kind: 'manual',
        sample: 'all',
        poolSize: wordIds.length,
        selectedCount: wordIds.length,
      },
    };
  }

  if (input.kind === 'dates') {
    if (!validDate(input.fromDate) || !validDate(input.toDate)) {
      throw new Error('请选择有效的起止日期。');
    }
    if (input.fromDate > input.toDate) {
      throw new Error('开始日期不能晚于结束日期。');
    }
    if (input.toDate > today) {
      throw new Error('不能选择未来日期。');
    }
    const pool = learnedWordIdsOnDates(events, input.fromDate, input.toDate).filter((id) =>
      knownIds.has(id),
    );
    if (pool.length === 0) {
      throw new Error('所选日期范围内没有学过的词汇。');
    }
    if (input.sample === 'all') {
      if (pool.length > TEST_LIMITS.wordCountMax) {
        throw new Error(
          `这段时间学过的词汇有 ${pool.length} 个，超过单场 ${TEST_LIMITS.wordCountMax} 题的上限；请改用随机抽取。`,
        );
      }
      return {
        wordIds: pool,
        selection: {
          kind: 'dates',
          fromDate: input.fromDate,
          toDate: input.toDate,
          sample: 'all',
          poolSize: pool.length,
          selectedCount: pool.length,
        },
      };
    }
    if (input.sample !== 'random') {
      throw new Error('请选择全部词汇或随机抽取。');
    }
    const count = validCount(input.count, pool.length);
    return {
      wordIds: sampleTestWords(pool, count, `${seed}|dates`),
      selection: {
        kind: 'dates',
        fromDate: input.fromDate,
        toDate: input.toDate,
        sample: 'random',
        requestedCount: count,
        poolSize: pool.length,
        selectedCount: count,
      },
    };
  }

  if (input.kind === 'learned-random') {
    const pool = allLearnedWordIds(events).filter((id) => knownIds.has(id));
    if (pool.length === 0) throw new Error('他还没有学过的词汇。');
    const count = validCount(input.count, pool.length);
    return {
      wordIds: sampleTestWords(pool, count, `${seed}|learned`),
      selection: {
        kind: 'learned-random',
        sample: 'random',
        requestedCount: count,
        poolSize: pool.length,
        selectedCount: count,
      },
    };
  }

  if (input.kind === 'wrong-random') {
    const pool = everWrongWordIds(events).filter((id) => knownIds.has(id));
    if (pool.length === 0) throw new Error('他还没有答错过的词汇。');
    const count = validCount(input.count, pool.length);
    return {
      wordIds: sampleTestWords(pool, count, `${seed}|wrong`),
      selection: {
        kind: 'wrong-random',
        sample: 'random',
        requestedCount: count,
        poolSize: pool.length,
        selectedCount: count,
      },
    };
  }

  throw new Error('不支持的出题模式。');
}

export function testSelectionSummary(selection?: TestSelection): string {
  if (!selection || selection.kind === 'manual') return '手动选题';
  if (selection.kind === 'dates') {
    const range = `${selection.fromDate ?? '?'} 至 ${selection.toDate ?? '?'}`;
    return selection.sample === 'all'
      ? `按日期 ${range} · 全部学过的词`
      : `按日期 ${range} · 随机抽取 ${selection.selectedCount}/${selection.poolSize}`;
  }
  if (selection.kind === 'learned-random') {
    return `已学词汇随机 · 抽取 ${selection.selectedCount}/${selection.poolSize}`;
  }
  return `答错过的词汇随机 · 抽取 ${selection.selectedCount}/${selection.poolSize}`;
}

export function latestTestSubmission(progress: TestProgress): TestSubmittedEvent | null {
  return progress.submissions.length > 0
    ? progress.submissions[progress.submissions.length - 1]
    : null;
}

export function bestTestSubmission(progress: TestProgress): TestSubmittedEvent | null {
  let best: TestSubmittedEvent | null = null;
  let bestPercent = -1;
  for (const submission of progress.submissions) {
    const percent = testScorePercent(submission.score, submission.total);
    if (percent >= bestPercent) {
      best = submission;
      bestPercent = percent;
    }
  }
  return best;
}

export function testScorePercent(score: number, total: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((Math.max(0, Math.min(score, total)) / total) * 100);
}
