import { describe, expect, it } from 'vitest';
import {
  bestTestSubmission,
  buildTestQuestions,
  latestTestSubmission,
  testScorePercent,
} from '../src/lib/exams';
import type { TestProgress } from '../src/lib/types';
import {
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
