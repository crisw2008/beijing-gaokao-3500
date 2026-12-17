import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  TEST_LIMITS,
  TEST_QUESTION_TYPE_OPTIONS,
  bestTestSubmission,
  latestTestSubmission,
  testScorePercent,
  testQuestionTypeLabel,
} from '../lib/exams';
import type { ProfileStore, StoreSnapshot } from '../lib/profileStore';
import { addDays, formatDateTime, localDateKey } from '../lib/time';
import type { QuestionType, TestProgress, Word } from '../lib/types';
import { EmptyState, Icon, Spinner } from '../ui/shared';
import { TestResultDetails } from '../ui/TestResult';

export interface AdminTestsPanelProps {
  snapshot: StoreSnapshot;
  store: ProfileStore;
}

function TestAttemptDialog({
  test,
  wordById,
  onClose,
}: {
  test: TestProgress;
  wordById: Map<string, Word>;
  onClose: () => void;
}): React.ReactElement {
  const [attemptIndex, setAttemptIndex] = useState(test.submissions.length - 1);
  const closeRef = useRef<HTMLButtonElement>(null);
  const submission = test.submissions[attemptIndex];

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal test-result-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${test.assignment.title} 考试结果`}
      >
        <div className="modal-head">
          <div>
            <div className="modal-kicker">考试结果</div>
            <h2 className="test-result-title">{test.assignment.title}</h2>
            <p className="muted small">
              {test.assignment.wordIds.length} 题 · 已作答 {test.submissions.length} 次 ·{' '}
              {test.assignment.allowRetake ? '允许重考' : '仅可作答一次'}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn"
            aria-label="关闭"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>

        {test.submissions.length > 1 ? (
          <div className="test-attempt-tabs" role="tablist" aria-label="选择作答次数">
            {test.submissions.map((item, index) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={index === attemptIndex}
                className={`test-attempt-tab ${index === attemptIndex ? 'active' : ''}`}
                onClick={() => setAttemptIndex(index)}
              >
                第 {index + 1} 次 · {testScorePercent(item.score, item.total)}%
              </button>
            ))}
          </div>
        ) : null}

        {submission ? (
          <TestResultDetails submission={submission} wordById={wordById} />
        ) : (
          <p className="muted">还没有作答记录。</p>
        )}
      </div>
    </div>
  );
}

export function AdminTestsPanel({
  snapshot,
  store,
}: AdminTestsPanelProps): React.ReactElement {
  const derived = snapshot.derived;
  const tests = derived?.tests ?? [];
  const today = derived?.today ?? localDateKey();
  const [builderOpen, setBuilderOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [questionTypes, setQuestionTypes] = useState<QuestionType[]>(() =>
    TEST_QUESTION_TYPE_OPTIONS.map((option) => option.id),
  );
  const [allowRetake, setAllowRetake] = useState(false);
  const [query, setQuery] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewingTestId, setViewingTestId] = useState<string | null>(null);

  const recentIds = useMemo(() => {
    const cutoff = addDays(today, -6);
    const lastSeen = new Map<string, string>();
    for (const event of snapshot.events) {
      if (
        event.type !== 'answer.recorded' ||
        !event.effective ||
        event.date < cutoff ||
        event.date > today
      ) {
        continue;
      }
      const previous = lastSeen.get(event.wordId);
      if (!previous || event.at > previous) lastSeen.set(event.wordId, event.at);
    }
    return [...lastSeen.entries()]
      .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
      .map(([wordId]) => wordId);
  }, [snapshot.events, today]);

  const wrongIds = useMemo(() => {
    const ids: string[] = [];
    for (const word of snapshot.wordById.values()) {
      if (derived?.wordStates.get(word.id)?.activeWrong) ids.push(word.id);
    }
    return ids.sort((a, b) => {
      const wa = snapshot.wordById.get(a);
      const wb = snapshot.wordById.get(b);
      return (wa?.order ?? 0) - (wb?.order ?? 0);
    });
  }, [derived, snapshot.wordById]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return [...snapshot.wordById.values()]
      .filter((word) => {
        const haystack = [word.word, word.answer, ...word.aliases, word.definition]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => a.word.localeCompare(b.word, 'en'))
      .slice(0, 20);
  }, [query, snapshot.wordById]);

  const viewingTest = viewingTestId
    ? tests.find((item) => item.assignment.id === viewingTestId)
    : undefined;

  const addWords = (ids: string[]) => {
    const next = [...selectedIds];
    let ignored = 0;
    for (const id of ids) {
      if (!snapshot.wordById.has(id) || next.includes(id)) continue;
      if (next.length >= TEST_LIMITS.wordCountMax) {
        ignored += 1;
        continue;
      }
      next.push(id);
    }
    setSelectedIds(next);
    if (ignored > 0) {
      setError(`一场考试最多 ${TEST_LIMITS.wordCountMax} 个词条，已忽略多余的 ${ignored} 个。`);
    } else {
      setError(null);
    }
    setMessage(null);
  };

  const removeWord = (id: string) => {
    setSelectedIds((previous) => previous.filter((wordId) => wordId !== id));
  };

  const toggleQuestionType = (type: QuestionType) => {
    setQuestionTypes((previous) =>
      previous.includes(type)
        ? previous.filter((item) => item !== type)
        : [...previous, type],
    );
  };

  const resetBuilder = () => {
    setTitle('');
    setNote('');
    setSelectedIds([]);
    setQuery('');
    setAllowRetake(false);
    setError(null);
  };

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (publishing) return;
    setError(null);
    setMessage(null);
    if (!title.trim()) {
      setError('请填写考试名称。');
      return;
    }
    if (selectedIds.length === 0) {
      setError('请至少选择一个词条。');
      return;
    }
    if (questionTypes.length === 0) {
      setError('请至少选择一种考试题型。');
      return;
    }
    setPublishing(true);
    try {
      const assignment = await store.assignTest({
        title,
        wordIds: selectedIds,
        questionTypes,
        allowRetake,
        note,
      });
      resetBuilder();
      setMessage(`考试“${assignment.title}”已发布。学习者同步存档后即可看得到。`);
    } catch (publishError) {
      setError(
        publishError instanceof Error ? publishError.message : '发布失败，请稍后再试。',
      );
    } finally {
      setPublishing(false);
    }
  };

  const openResult = (test: TestProgress) => {
    setViewingTestId(test.assignment.id);
  };

  return (
    <section className="card admin-tests-card">
      <div className="card-heading">
        <div>
          <h2>考试</h2>
          <p className="muted small">
            给学习者发布考试并查看成绩。考试独立于日常学习：不改变 FSRS、错词本、掌握度或每日统计。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={() => {
            setBuilderOpen((open) => !open);
            setMessage(null);
            setError(null);
          }}
          aria-expanded={builderOpen}
        >
          <Icon name="book" size={16} />
          {builderOpen ? '收起出题' : '发布考试'}
        </button>
      </div>

      {builderOpen ? (
        <form className="test-builder" onSubmit={handlePublish}>
          <div className="test-builder-grid">
            <label className="field">
              <span>考试名称</span>
              <input
                className="input"
                type="text"
                value={title}
                maxLength={TEST_LIMITS.titleMaxLength}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="例如：第 1 周词汇测验"
                disabled={publishing}
              />
            </label>
            <label className="field">
              <span>考试说明（可选）</span>
              <input
                className="input"
                type="text"
                value={note}
                maxLength={TEST_LIMITS.noteMaxLength}
                onChange={(event) => setNote(event.target.value)}
                placeholder="会显示在考试开头"
                disabled={publishing}
              />
            </label>
          </div>

          <div className="test-builder-block">
            <div className="test-builder-label">
              <strong>选题</strong>
              <span className="muted small">
                {selectedIds.length} / {TEST_LIMITS.wordCountMax} 个词条
              </span>
            </div>
            <div className="button-row test-preset-row">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => addWords(recentIds)}
                disabled={recentIds.length === 0 || publishing}
              >
                加入近 7 天学过的词（{recentIds.length}）
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => addWords(wrongIds)}
                disabled={wrongIds.length === 0 || publishing}
              >
                加入错词本（{wrongIds.length}）
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => setSelectedIds([])}
                disabled={selectedIds.length === 0 || publishing}
              >
                清空已选
              </button>
            </div>
            {selectedIds.length > 0 ? (
              <div className="test-selected-list" aria-label="已选择的词条">
                {selectedIds.map((id) => {
                  const word = snapshot.wordById.get(id);
                  if (!word) return null;
                  return (
                    <span className="test-word-chip" key={id}>
                      <span>{word.word}</span>
                      <button
                        type="button"
                        className="test-word-remove"
                        aria-label={`移除 ${word.word}`}
                        onClick={() => removeWord(id)}
                        disabled={publishing}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : (
              <p className="muted small">可用下面两个按钮批量加入，也可以在词库中搜索添加。</p>
            )}

            <div className="search-field test-search-field">
              <Icon name="search" size={18} />
              <input
                className="search-input"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索要加入考试的词条"
                aria-label="搜索要加入考试的词条"
                disabled={publishing}
              />
            </div>
            {query.trim() ? (
              searchResults.length === 0 ? (
                <p className="muted small">没有找到匹配词条。</p>
              ) : (
                <div className="search-result-list test-search-results">
                  {searchResults.map((word) => {
                    const selected = selectedIds.includes(word.id);
                    return (
                      <button
                        type="button"
                        key={word.id}
                        className="search-result-row test-search-row"
                        onClick={() => addWords([word.id])}
                        disabled={selected || selectedIds.length >= TEST_LIMITS.wordCountMax}
                      >
                        <span>
                          <strong>{word.word}</strong>
                          <small className="search-result-definition">
                            {word.definition.replace(/\n/g, ' · ')}
                          </small>
                        </span>
                        <span className="tag subtle">{selected ? '已添加' : '添加'}</span>
                      </button>
                    );
                  })}
                </div>
              )
            ) : null}
          </div>

          <div className="test-builder-block">
            <div className="test-builder-label">
              <strong>题型</strong>
              <span className="muted small">只使用有明确对错的题型；短语不会出拼写题。</span>
            </div>
            <div className="test-type-grid">
              {TEST_QUESTION_TYPE_OPTIONS.map((option) => (
                <label className="test-type-option" key={option.id}>
                  <input
                    type="checkbox"
                    checked={questionTypes.includes(option.id)}
                    onChange={() => toggleQuestionType(option.id)}
                    disabled={publishing}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <small>{option.help}</small>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <label className="test-checkbox-row">
            <input
              type="checkbox"
              checked={allowRetake}
              onChange={(event) => setAllowRetake(event.target.checked)}
              disabled={publishing}
            />
            <span>允许学习者重复作答（每次成绩都会保存，管理员可查看每次结果）</span>
          </label>

          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={publishing}>
              {publishing ? <Spinner label="正在发布…" /> : '发布到学习者存档'}
            </button>
            <span className="muted small">
              发布后学习者需要刷新或重新同步存档才能看到。
            </span>
          </div>
          {message ? (
            <div className="alert success" role="status">
              {message}
            </div>
          ) : null}
          {error ? (
            <div className="alert danger" role="alert">
              {error}
            </div>
          ) : null}
        </form>
      ) : null}

      {message && !builderOpen ? (
        <div className="alert success" role="status">
          {message}
        </div>
      ) : null}

      {tests.length === 0 ? (
        <EmptyState title="还没有发布考试">
          <p className="muted">点击右上角“发布考试”，从词库选题并设置题型。</p>
        </EmptyState>
      ) : (
        <ul className="exam-admin-list">
          {tests.map((test) => {
            const latest = latestTestSubmission(test);
            const best = bestTestSubmission(test);
            const latestPercent = latest ? testScorePercent(latest.score, latest.total) : null;
            const bestPercent = best ? testScorePercent(best.score, best.total) : null;
            return (
              <li className="exam-admin-item" key={test.assignment.id}>
                <div className="exam-admin-main">
                  <div className="exam-admin-title">
                    <strong>{test.assignment.title}</strong>
                    {latest ? (
                      <span className="tag success">已作答</span>
                    ) : (
                      <span className="tag subtle">待作答</span>
                    )}
                    {test.assignment.allowRetake ? <span className="tag">可重考</span> : null}
                  </div>
                  <p className="exam-admin-meta">
                    {test.assignment.wordIds.length} 题 ·{' '}
                    {test.assignment.questionTypes
                      .map((type) => testQuestionTypeLabel(type))
                      .join(' / ')}{' '}
                    · 发布 {formatDateTime(test.assignedAt)}
                  </p>
                  {latest ? (
                    <p className="exam-admin-score">
                      已作答 {test.submissions.length} 次 · 最近{' '}
                      {latest.score}/{latest.total}（{latestPercent}%）
                      {test.submissions.length > 1 && best
                        ? ` · 最高 ${best.score}/${best.total}（${bestPercent}%）`
                        : ''}
                    </p>
                  ) : (
                    <p className="muted small">等待学习者同步并完成。</p>
                  )}
                </div>
                {latest ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    onClick={() => openResult(test)}
                  >
                    查看成绩
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {viewingTest ? (
        <TestAttemptDialog
          test={viewingTest}
          wordById={snapshot.wordById}
          onClose={() => setViewingTestId(null)}
        />
      ) : null}
    </section>
  );
}
