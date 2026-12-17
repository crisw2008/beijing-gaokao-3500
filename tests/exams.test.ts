import { describe, expect, it } from 'vitest';
import {
  allLearnedWordIds,
  bestTestSubmission,
  buildTestQuestions,
  everWrongWordIds,
  latestTestSubmission,
  learnedWordIdsOnDates,
  resolveTestSource,
  sampleTestWords,
  testScorePercent,
  testSelectionSummary,
} from '../src/lib/exams';
import type { TestProgress } from '../src/lib/types';
import {
  makeAnswer,
  makeTestAnswer,
  makeTestAssignment,
  makeTestSubmitted,
  makeWord,
} from './fixtures';

const WORDS = [
  makeWord('w1', { word: 'alpha', answer: 'alpha', definition: 'n. 阿尔法', order: 1 }),
  makeWord('w2', { word: 'beta', answer: 'beta', definition: 'n. 贝塔', order: 2 }),
  makeWord('w3', { word: 'gamma', answer: 'gamma', definition: 'n. 伽马', order: 3 }),
  makeWord('p1', {
    word: 'in front of',
    answer: 'in front of',
    definition: '在……前面',
    kind: 'phrase',
    spellable: false,
    order: 4,
  }),
];

describe('考试题目生成与结果汇总', () => {
  it('同一场考试的题序和题型可复现，每个词只出一题，短语不会出拼写题', () => {
    const assignment = makeTestAssignment({
      id: 'test-deterministic',
      wordIds: ['w1', 'w2', 'w3', 'p1'],
      questionTypes: ['spelling', 'en-zh-choice'],
    });
    const first = buildTestQuestions(assignment, WORDS, 'en');
    const second = buildTestQuestions(assignment, WORDS, 'en');

    expect(first).toHaveLength(4);
    expect(new Set(first.map((question) => question.wordId))).toEqual(
      new Set(['w1', 'w2', 'w3', 'p1']),
    );
    expect(first.map((question) => question.wordId)).toEqual(
      second.map((question) => question.wordId),
    );
    expect(first.map((question) => question.questionType)).toEqual(
      second.map((question) => question.questionType),
    );
    for (const question of first) {
      expect(['spelling', 'en-zh-choice']).toContain(question.questionType);
      const word = WORDS.find((item) => item.id === question.wordId);
      expect(word).toBeDefined();
      if (question.wordId === 'p1') {
        expect(question.questionType).not.toBe('spelling');
      }
      if (question.questionType === 'en-zh-choice') {
        expect(question.question.choices).toContain(word?.definition);
      }
      if (question.questionType === 'spelling') {
        expect(question.question.answer).toBe(word?.answer);
      }
    }
  });

  it('日期、已学词和任意答错词的词池口径与随机抽取结果正确', () => {
    const dayOne = '2026-12-16';
    const dayTwo = '2026-12-17';
    const events = [
      makeAnswer({
        at: '2026-12-16T01:00:00.000Z',
        date: dayOne,
        wordId: 'w1',
        questionType: 'en-zh-choice',
        roundId: 'r1',
        intent: 'plan-new',
        grade: 3,
      }),
      makeAnswer({
        at: '2026-12-16T01:05:00.000Z',
        date: dayOne,
        wordId: 'w2',
        questionType: 'en-zh-choice',
        roundId: 'r2',
        intent: 'plan-new',
        grade: 1,
        correct: false,
      }),
      makeAnswer({
        at: '2026-12-17T01:00:00.000Z',
        date: dayTwo,
        wordId: 'w1',
        questionType: 'spelling',
        roundId: 'r1-review',
        intent: 'plan-review',
        grade: 3,
      }),
      makeAnswer({
        at: '2026-12-17T01:02:00.000Z',
        date: dayTwo,
        wordId: 'w3',
        questionType: 'en-zh-choice',
        roundId: 'r3',
        intent: 'plan-new',
        grade: 3,
      }),
      makeAnswer({
        at: '2026-12-17T01:03:00.000Z',
        date: dayTwo,
        wordId: 'w5',
        questionType: 'spelling',
        roundId: 'r5',
        intent: 'plan-review',
        grade: 1,
        correct: false,
      }),
      makeTestSubmitted({
        at: '2026-12-17T01:04:00.000Z',
        date: dayTwo,
        testId: 'test-wrong',
        answers: [makeTestAnswer({ wordId: 'w4', correct: false })],
      }),
    ];

    expect(new Set(learnedWordIdsOnDates(events, dayTwo, dayTwo))).toEqual(
      new Set(['w1', 'w3', 'w5']),
    );
    expect(new Set(allLearnedWordIds(events))).toEqual(new Set(['w1', 'w2', 'w3', 'w5']));
    expect(new Set(everWrongWordIds(events))).toEqual(new Set(['w2', 'w4', 'w5']));

    const known = new Set(['w1', 'w2', 'w3', 'w4', 'w5']);
    const dateAll = resolveTestSource(
      { kind: 'dates', fromDate: dayOne, toDate: dayTwo, sample: 'all' },
      events,
      known,
      'seed-1',
      dayTwo,
    );
    expect(new Set(dateAll.wordIds)).toEqual(new Set(['w1', 'w2', 'w3', 'w5']));
    expect(dateAll.selection).toMatchObject({
      kind: 'dates',
      sample: 'all',
      poolSize: 4,
      selectedCount: 4,
    });

    const dateRandom = resolveTestSource(
      { kind: 'dates', fromDate: dayTwo, toDate: dayTwo, sample: 'random', count: 2 },
      events,
      known,
      'seed-2',
      dayTwo,
    );
    expect(dateRandom.wordIds).toHaveLength(2);
    expect(new Set(dateRandom.wordIds).size).toBe(2);
    expect(dateRandom.wordIds.every((id) => ['w1', 'w3', 'w5'].includes(id))).toBe(true);
    expect(dateRandom.selection).toMatchObject({
      kind: 'dates',
      sample: 'random',
      requestedCount: 2,
      poolSize: 3,
      selectedCount: 2,
    });

    const learned = resolveTestSource(
      { kind: 'learned-random', count: 3 },
      events,
      known,
      'seed-3',
      dayTwo,
    );
    expect(learned.wordIds).toHaveLength(3);
    expect(new Set(learned.wordIds).size).toBe(3);
    expect(learned.wordIds.every((id) => ['w1', 'w2', 'w3', 'w5'].includes(id))).toBe(true);
    expect(learned.selection).toMatchObject({ kind: 'learned-random', poolSize: 4 });

    const wrong = resolveTestSource(
      { kind: 'wrong-random', count: 2 },
      events,
      known,
      'seed-4',
      dayTwo,
    );
    expect(wrong.wordIds).toHaveLength(2);
    expect(new Set(wrong.wordIds).size).toBe(2);
    expect(wrong.wordIds.every((id) => ['w2', 'w4', 'w5'].includes(id))).toBe(true);
    expect(wrong.selection).toMatchObject({ kind: 'wrong-random', poolSize: 3 });

    const manual = resolveTestSource(
      { kind: 'manual', wordIds: ['w1', 'w1', 'w2'] },
      events,
      known,
      'seed-5',
      dayTwo,
    );
    expect(manual.wordIds).toEqual(['w1', 'w2']);
    expect(manual.selection).toMatchObject({
      kind: 'manual',
      poolSize: 2,
      selectedCount: 2,
    });

    expect(() =>
      resolveTestSource(
        { kind: 'learned-random', count: 5 },
        events,
        known,
        'seed-6',
        dayTwo,
      ),
    ).toThrow('只有 4 个');
    expect(() =>
      resolveTestSource(
        { kind: 'dates', fromDate: dayTwo, toDate: dayOne, sample: 'all' },
        events,
        known,
        'seed-7',
        dayTwo,
      ),
    ).toThrow('开始日期不能晚于结束日期');
    expect(() =>
      resolveTestSource(
        { kind: 'wrong-random', count: 2 },
        events,
        new Set(['w1']),
        'seed-8',
        dayTwo,
      ),
    ).toThrow();
    expect(testSelectionSummary(dateRandom.selection)).toContain('随机抽取 2/3');
    expect(testSelectionSummary(learned.selection)).toContain('已学词汇随机');
    expect(testSelectionSummary(wrong.selection)).toContain('答错过的词汇随机');
    expect(sampleTestWords(['a', 'b', 'c'], 2, 'same-seed')).toEqual(
      sampleTestWords(['a', 'b', 'c'], 2, 'same-seed'),
    );
  });

  it('结果汇总使用最近一次和最高正确率，并正确处理零题', () => {
    const assignment = makeTestAssignment();
    const low = makeTestSubmitted({
      at: '2026-12-16T02:00:00.000Z',
      testId: assignment.id,
      answers: [
        makeTestAnswer({ wordId: 'w1', correct: true }),
        makeTestAnswer({ wordId: 'w2', correct: false }),
      ],
    });
    const high = makeTestSubmitted({
      at: '2026-12-16T03:00:00.000Z',
      testId: assignment.id,
      answers: [
        makeTestAnswer({ wordId: 'w1', correct: true }),
        makeTestAnswer({ wordId: 'w2', correct: true }),
      ],
    });
    const progress: TestProgress = {
      assignment,
      assignedAt: '2026-12-16T01:00:00.000Z',
      submissions: [low, high],
    };

    expect(latestTestSubmission(progress)?.id).toBe(high.id);
    expect(bestTestSubmission(progress)?.id).toBe(high.id);
    expect(testScorePercent(high.score, high.total)).toBe(100);
    expect(testScorePercent(low.score, low.total)).toBe(50);
    expect(testScorePercent(1, 0)).toBe(0);
    expect(latestTestSubmission({ ...progress, submissions: [] })).toBeNull();
    expect(bestTestSubmission({ ...progress, submissions: [] })).toBeNull();
  });
});
