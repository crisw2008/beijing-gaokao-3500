import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BankLanguage } from '../lib/banks';
import {
  buildTestQuestions,
  latestTestSubmission,
  testQuestionTypeLabel,
  testScorePercent,
} from '../lib/exams';
import type { ProfileStore, StoreSnapshot } from '../lib/profileStore';
import { evaluateResponse } from '../lib/study';
import type { TestAnswerRecord, TestSubmittedEvent, Word } from '../lib/types';
import {
  Definition,
  Icon,
  ProgressBar,
  Spinner,
  SyncChip,
} from '../ui/shared';
import { TestResultDetails } from '../ui/TestResult';

export interface TestPageProps {
  store: ProfileStore;
  snapshot: StoreSnapshot;
  words: Word[];
  language: BankLanguage;
  testId: string;
  onExit: () => void;
}

export function TestPage({
  store,
  snapshot,
  words,
  language,
  testId,
  onExit,
}: TestPageProps): React.ReactElement {
  const progress = snapshot.derived?.tests.find((item) => item.assignment.id === testId);
  const assignment = progress?.assignment ?? null;
  const submissions = progress?.submissions ?? [];
  const latest = progress ? latestTestSubmission(progress) : null;
  const [taking, setTaking] = useState<boolean>(() => submissions.length === 0);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localSubmission, setLocalSubmission] = useState<TestSubmittedEvent | null>(null);
  const startedAtRef = useRef(performance.now());

  const questions = useMemo(() => {
    if (!assignment) return [];
    return buildTestQuestions(assignment, words, language);
  }, [assignment, words, language]);

  const answeredCount = questions.filter(
    (question) => (responses[question.wordId] ?? '').trim().length > 0,
  ).length;
  const displayedSubmission =
    localSubmission && (!latest || localSubmission.at >= latest.at)
      ? localSubmission
      : latest;
  const showResult = Boolean(displayedSubmission) && !taking;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [taking, testId]);

  const handleExit = useCallback(() => {
    if (
      !showResult &&
      answeredCount > 0 &&
      !window.confirm('考试还没有提交，返回会丢失本次未提交的作答。确定返回首页吗？')
    ) {
      return;
    }
    onExit();
  }, [answeredCount, onExit, showResult]);

  const startRetake = () => {
    if (!assignment?.allowRetake) return;
    setResponses({});
    setError(null);
    setLocalSubmission(null);
    startedAtRef.current = performance.now();
    setTaking(true);
  };

  const submitExam = async () => {
    if (!assignment || !progress || submitting) return;
    if (answeredCount < questions.length) {
      setError('请完成所有题目后再提交。');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const records: TestAnswerRecord[] = [];
      for (const question of questions) {
        const word = snapshot.wordById.get(question.wordId);
        if (!word) throw new Error('考试中的词条已不在当前词库，请联系管理员重新发布。');
        const raw = responses[question.wordId] ?? '';
        const response = question.questionType === 'spelling' ? raw.trim() : raw;
        const evaluation = evaluateResponse(word, question.question, response, {
          hintUsed: false,
        });
        records.push({
          wordId: question.wordId,
          questionType: question.questionType,
          prompt: question.question.prompt,
          answer: question.question.answer,
          response,
          correct: evaluation.correct,
          hintUsed: false,
          durationMs: 0,
        });
      }
      const event = await store.submitTest(
        assignment.id,
        records,
        performance.now() - startedAtRef.current,
      );
      setLocalSubmission(event);
      setResponses({});
      setTaking(false);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '提交考试失败，请稍后再试。');
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <header className="learn-top">
      <div className="learn-top-inner">
        <div className="learn-top-row">
          <button type="button" className="icon-btn" onClick={handleExit} aria-label="返回首页">
            <Icon name="arrow-left" />
          </button>
          <div className="learn-top-title">
            <span className="learn-top-kicker">词轴 · 考试</span>
            <span className="learn-top-label">{assignment?.title ?? '考试'}</span>
          </div>
          <SyncChip sync={snapshot.sync} compact />
        </div>
      </div>
    </header>
  );

  if (!assignment) {
    return (
      <div className="learn-screen">
        {header}
        <main className="learn-main">
          <section className="card empty-panel">
            <h1>找不到这场考试</h1>
            <p className="muted">这场考试可能还没有同步到当前设备，请返回首页刷新存档后再试。</p>
            <button type="button" className="btn btn-primary" onClick={onExit}>
              返回首页
            </button>
          </section>
        </main>
      </div>
    );
  }

  if (showResult && displayedSubmission) {
    const percent = testScorePercent(displayedSubmission.score, displayedSubmission.total);
    const bestPercent = submissions.reduce(
      (best, submission) => Math.max(best, testScorePercent(submission.score, submission.total)),
      percent,
    );
    return (
      <div className="learn-screen">
        {header}
        <main className="learn-main test-main">
          <section className="test-intro">
            <p className="eyebrow">考试结果</p>
            <h1>{assignment.title}</h1>
            <p className="muted">
              共 {questions.length} 题，本场最高 {bestPercent}% · 本场考试不改变日常学习进度。
            </p>
          </section>
          <TestResultDetails
            submission={displayedSubmission}
            wordById={snapshot.wordById}
            language={language}
          />
          <div className="learn-actions">
            {assignment.allowRetake ? (
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={startRetake}
                disabled={submitting}
              >
                再考一次
                <Icon name="arrow-right" size={18} />
              </button>
            ) : (
              <p className="muted small test-one-attempt">本场考试只允许一次作答。</p>
            )}
            <button
              type="button"
              className={assignment.allowRetake ? 'btn btn-secondary btn-lg' : 'btn btn-primary btn-lg'}
              onClick={onExit}
            >
              返回首页
            </button>
          </div>
        </main>
      </div>
    );
  }

  const progressPercent =
    questions.length > 0 ? (answeredCount / questions.length) * 100 : 0;

  return (
    <div className="learn-screen">
      {header}
      <main className="learn-main test-main">
        <section className="test-intro">
          <p className="eyebrow">管理员发布的考试</p>
          <h1>{assignment.title}</h1>
          <p className="muted">
            共 {questions.length} 题。提交后才会显示成绩和答案；考试不计入 FSRS、错词本、掌握度或每日学习统计。
          </p>
          {assignment.note ? <p className="test-note">{assignment.note}</p> : null}
          <div className="test-progress-line">
            <span className="muted small">
              已答 {answeredCount} / {questions.length} 题
            </span>
            <span className="muted small">
              {assignment.questionTypes.map((type) => testQuestionTypeLabel(type)).join(' · ')}
            </span>
          </div>
          <ProgressBar value={progressPercent} label="考试作答进度" />
        </section>

        {error ? (
          <div className="alert danger" role="alert">
            {error}
          </div>
        ) : null}

        <div className="test-question-list">
          {questions.map((question, index) => (
            <section
              key={`${question.wordId}-${index}`}
              className="card test-question-card"
              aria-labelledby={`test-question-${index}`}
            >
              <div className="test-question-head">
                <span className="test-question-number" id={`test-question-${index}`}>
                  第 {index + 1} 题
                </span>
                <span className="tag subtle">{testQuestionTypeLabel(question.questionType)}</span>
              </div>

              {question.questionType === 'en-zh-choice' ? (
                <>
                  <h2 className="test-prompt-word" lang={language === 'ja' ? 'ja' : 'en'}>
                    {question.question.prompt}
                  </h2>
                  <div className="choice-list">
                    {question.question.choices.map((choice, choiceIndex) => {
                      const selected = responses[question.wordId] === choice;
                      return (
                        <button
                          type="button"
                          key={`${choice}-${choiceIndex}`}
                          className={`choice-button ${selected ? 'selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() =>
                            setResponses((previous) => ({
                              ...previous,
                              [question.wordId]: choice,
                            }))
                          }
                        >
                          <span className="choice-key" aria-hidden="true">
                            {choiceIndex + 1}
                          </span>
                          <span className="choice-text">{choice}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}

              {question.questionType === 'zh-en-choice' ? (
                <>
                  <div className="prompt-definition">
                    <Definition value={question.question.prompt} />
                  </div>
                  <div className="choice-list">
                    {question.question.choices.map((choice, choiceIndex) => {
                      const selected = responses[question.wordId] === choice;
                      return (
                        <button
                          type="button"
                          key={`${choice}-${choiceIndex}`}
                          className={`choice-button ${selected ? 'selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() =>
                            setResponses((previous) => ({
                              ...previous,
                              [question.wordId]: choice,
                            }))
                          }
                        >
                          <span className="choice-key" aria-hidden="true">
                            {choiceIndex + 1}
                          </span>
                          <span
                            className="choice-text"
                            lang={language === 'ja' ? 'ja' : 'en'}
                          >
                            {choice}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}

              {question.questionType === 'spelling' ? (
                <>
                  <div className="prompt-definition">
                    <Definition value={question.question.prompt} />
                  </div>
                  <input
                    className="input spelling-input"
                    value={responses[question.wordId] ?? ''}
                    onChange={(event) =>
                      setResponses((previous) => ({
                        ...previous,
                        [question.wordId]: event.target.value,
                      }))
                    }
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    lang={language === 'ja' ? 'ja' : 'en'}
                    placeholder={language === 'ja' ? '写出完整词形' : '写出完整单词'}
                    aria-label={`第 ${index + 1} 题作答`}
                  />
                </>
              ) : null}
            </section>
          ))}
        </div>

        <div className="test-submit-row">
          <p className="muted small">
            已答 {answeredCount} / {questions.length} 题
            {answeredCount < questions.length ? '，全部完成后才能提交。' : '。'}
          </p>
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => void submitExam()}
            disabled={submitting || answeredCount < questions.length}
          >
            {submitting ? <Spinner label="正在提交…" /> : '提交考试'}
            {!submitting ? <Icon name="arrow-right" size={18} /> : null}
          </button>
        </div>
      </main>
    </div>
  );
}
