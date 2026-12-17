import type { BankLanguage } from './banks';
import { hashPick, seededShuffle } from './hash';
import { buildQuestion } from './study';
import type {
  LearnItem,
  QuestionSnapshot,
  QuestionType,
  TestAssignmentPayload,
  TestProgress,
  TestSubmittedEvent,
  Word,
} from './types';

/** 考试只接受有明确对错的题型，不使用需要自评的主动回忆。 */
export const TEST_QUESTION_TYPES: QuestionType[] = ['en-zh-choice', 'zh-en-choice', 'spelling'];

export const TEST_LIMITS = {
  titleMaxLength: 80,
  noteMaxLength: 300,
  wordCountMax: 50,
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
