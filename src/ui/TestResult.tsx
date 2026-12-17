import React from 'react';
import type { BankLanguage } from '../lib/banks';
import { testQuestionTypeLabel, testScorePercent } from '../lib/exams';
import { formatDateTime, formatDuration } from '../lib/time';
import type { TestSubmittedEvent, Word } from '../lib/types';

/** 考试结果与逐题回顾；学习者成绩页和管理员成绩弹窗共用。 */
export function TestResultDetails({
  submission,
  wordById,
  language = 'en',
}: {
  submission: TestSubmittedEvent;
  wordById: Map<string, Word>;
  language?: BankLanguage;
}): React.ReactElement {
  const percent = testScorePercent(submission.score, submission.total);
  return (
    <div className="test-result">
      <section className="card test-score-card">
        <div>
          <p className="eyebrow">本次成绩</p>
          <p className="test-score-value">{percent}%</p>
        </div>
        <div className="test-score-meta">
          <strong>
            {submission.score} / {submission.total} 题
          </strong>
          <span className="muted small">用时 {formatDuration(submission.durationMs)}</span>
          <span className="muted small">提交于 {formatDateTime(submission.at)}</span>
        </div>
      </section>

      <section className="card test-result-answers">
        <div className="card-heading">
          <div>
            <h2>逐题结果</h2>
            <p className="muted small">考试单独记录成绩和答案，不计入日常学习调度和掌握度。</p>
          </div>
          <span className="muted small">
            {submission.score} 对 / {submission.total - submission.score} 错
          </span>
        </div>
        <ol className="test-answer-list">
          {submission.answers.map((answer, index) => {
            const word = wordById.get(answer.wordId);
            return (
              <li
                key={`${answer.wordId}-${index}`}
                className={`test-answer-item ${answer.correct ? 'is-correct' : 'is-wrong'}`}
              >
                <div className="test-answer-head">
                  <span className="test-answer-index">{index + 1}</span>
                  <div className="test-answer-title">
                    <strong lang={language === 'ja' ? 'ja' : 'en'}>
                      {word?.word ?? answer.wordId}
                    </strong>
                    <span className="muted small">{testQuestionTypeLabel(answer.questionType)}</span>
                  </div>
                  <span className={`tag ${answer.correct ? 'success' : 'danger'}`}>
                    {answer.correct ? '正确' : '错误'}
                  </span>
                </div>
                {word ? <p className="test-answer-definition">{word.definition.replace(/\n/g, ' · ')}</p> : null}
                {answer.prompt && answer.prompt !== word?.word ? (
                  <p className="test-answer-prompt">题干：{answer.prompt}</p>
                ) : null}
                <div className="test-answer-line">
                  <span>你的作答</span>
                  <strong className={answer.correct ? '' : 'wrong'}>
                    {answer.response || '未作答'}
                  </strong>
                </div>
                {!answer.correct ? (
                  <div className="test-answer-line">
                    <span>正确答案</span>
                    <strong>{answer.answer}</strong>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
