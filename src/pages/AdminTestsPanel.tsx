import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  TEST_LIMITS,
  TEST_QUESTION_TYPE_OPTIONS,
  allLearnedWordIds,
  bestTestSubmission,
  everWrongWordIds,
  latestTestSubmission,
  learnedWordIdsOnDates,
  testQuestionTypeLabel,
  testScorePercent,
  testSelectionSummary,
} from '../lib/exams';
import type { ProfileStore, StoreSnapshot } from '../lib/profileStore';
import { addDays, formatDateTime, localDateKey } from '../lib/time';
import type {
  QuestionType,
  TestProgress,
  TestSelectionSample,
  TestSourceInput,
  TestSourceKind,
  Word,
} from '../lib/types';
import { EmptyState, Icon, Spinner } from '../ui/shared';
import { TestResultDetails } from '../ui/TestResult';

export interface AdminTestsPanelProps {
  snapshot: StoreSnapshot;
  store: ProfileStore;
}

const TEST_SOURCE_OPTIONS: Array<{ id: TestSourceKind; label: string }> = [
  { id: 'manual', label: '手动选题' },
  { id: 'dates', label: '按日期出题' },
  { id: 'learned-random', label: '已学词随机' },
  { id: 'wrong-random', label: '答错词随机' },
];

const TEST_SOURCE_NOTES: Record<TestSourceKind, string> = {
  manual: '自己搜索并挑选词条，也可以批量加入近 7 天学过的词或当前错词本。',
  dates:
    '按北京时间选择起止日期（含起止日期）。统计期间有学习作答记录的词，包含新学、复习、加练和组内巩固；可全部出题或随机抽取指定数量。',
  'learned-random':
    '从所有有过学习作答记录的词里随机抽取指定数量；只看学习记录，考试本身不会把词加入“已学词”。',
  'wrong-random':
    '只要历史上任意一次答错，就进入词池；包含已恢复的旧错词，也包含历史考试中的错误，不要求现在仍在错词本里。',
};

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
  const [sourceKind, setSourceKind] = useState<TestSourceKind>('manual');
  const [dateFrom, setDateFrom] = useState(() => addDays(today, -6));
  const [dateTo, setDateTo] = useState(today);
  const [dateSample, setDateSample] = useState<TestSelectionSample>('all');
  const [sampleCount, setSampleCount] = useState(10);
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
    return learnedWordIdsOnDates(snapshot.events, addDays(today, -6), today).filter((id) =>
      snapshot.wordById.has(id),
    );
  }, [snapshot.events, snapshot.wordById, today]);

  const datePoolIds = useMemo(() => {
    if (!dateFrom || !dateTo || dateFrom > dateTo) return [];
    return learnedWordIdsOnDates(snapshot.events, dateFrom, dateTo).filter((id) =>
      snapshot.wordById.has(id),
    );
  }, [dateFrom, dateTo, snapshot.events, snapshot.wordById]);

  const learnedPoolIds = useMemo(
    () => allLearnedWordIds(snapshot.events).filter((id) => snapshot.wordById.has(id)),
    [snapshot.events, snapshot.wordById],
  );

  const wrongPoolIds = useMemo(
    () => everWrongWordIds(snapshot.events).filter((id) => snapshot.wordById.has(id)),
    [snapshot.events, snapshot.wordById],
  );

  // 词池变小时自动把“随机数量”收回到可用上限，避免默认 10 题超过只有 4 个词的错题池。
  useEffect(() => {
    const activePoolSize =
      sourceKind === 'learned-random'
        ? learnedPoolIds.length
        : sourceKind === 'wrong-random'
          ? wrongPoolIds.length
          : sourceKind === 'dates' && dateSample === 'random'
            ? datePoolIds.length
            : 0;
    if (activePoolSize <= 0) return;
    setSampleCount((current) => {
      const safe = Number.isFinite(current) && current >= 1 ? Math.floor(current) : 1;
      return Math.min(safe, activePoolSize, TEST_LIMITS.wordCountMax);
    });
  }, [
    datePoolIds.length,
    dateSample,
    learnedPoolIds.length,
    sourceKind,
    wrongPoolIds.length,
  ]);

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

  const countField = (poolSize: number, sourceName: string) => (
    <label className="field test-count-field">
      <span>随机抽取题目数量</span>
      <input
        className="input"
        type="number"
        min={1}
        max={TEST_LIMITS.wordCountMax}
        step={1}
        value={sampleCount}
        onChange={(event) => setSampleCount(Number(event.target.value))}
        disabled={publishing}
      />
      <small className={`field-help ${sampleCount > poolSize ? 'danger-text' : ''}`}>
        {sourceName}共 {poolSize} 个；当前最多可抽{' '}
        {Math.min(poolSize, TEST_LIMITS.wordCountMax)} 个，单场最多 {TEST_LIMITS.wordCountMax} 题。
      </small>
    </label>
  );

  const handlePublish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (publishing) return;
    setError(null);
    setMessage(null);
    if (!title.trim()) {
      setError('请填写考试名称。');
      return;
    }
    if (questionTypes.length === 0) {
      setError('请至少选择一种考试题型。');
      return;
    }

    let source: TestSourceInput;
    if (sourceKind === 'manual') {
      if (selectedIds.length === 0) {
        setError('请至少选择一个词条。');
        return;
      }
      source = { kind: 'manual', wordIds: selectedIds };
    } else if (sourceKind === 'dates') {
      source =
        dateSample === 'all'
          ? { kind: 'dates', fromDate: dateFrom, toDate: dateTo, sample: 'all' }
          : {
              kind: 'dates',
              fromDate: dateFrom,
              toDate: dateTo,
              sample: 'random',
              count: sampleCount,
            };
    } else if (sourceKind === 'learned-random') {
      source = { kind: 'learned-random', count: sampleCount };
    } else {
      source = { kind: 'wrong-random', count: sampleCount };
    }

    setPublishing(true);
    try {
      const assignment = await store.assignTest({
        title,
        questionTypes,
        allowRetake,
        note,
        source,
      });
      resetBuilder();
      setMessage(
        `考试“${assignment.title}”已发布（${testSelectionSummary(assignment.selection)}）。学习者同步存档后即可看得到。`,
      );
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
            给学习者发布考试并查看成绩。支持手动选题、按日期出题、已学词随机和答错词随机。考试独立于日常学习：不改变 FSRS、错词本、掌握度或每日统计。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-small admin-tests-toggle"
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
              <strong>出题范围</strong>
              <span className="muted small">单场最多 {TEST_LIMITS.wordCountMax} 题</span>
            </div>
            <div className="test-source-options" role="radiogroup" aria-label="出题范围">
              {TEST_SOURCE_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={sourceKind === option.id}
                  className={`test-source-option ${sourceKind === option.id ? 'active' : ''}`}
                  onClick={() => {
                    setSourceKind(option.id);
                    setError(null);
                    setMessage(null);
                  }}
                  disabled={publishing}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="muted small test-source-note">{TEST_SOURCE_NOTES[sourceKind]}</p>

            {sourceKind === 'manual' ? (
              <>
                <div className="test-builder-label test-sub-label">
                  <strong>已选词条</strong>
                  <span className="muted small">
                    {selectedIds.length} / {TEST_LIMITS.wordCountMax} 个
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
                    加入当前错词本（{wrongIds.length}）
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
                  <p className="muted small">
                    可用上面两个按钮批量加入，也可以在词库中搜索添加。
                  </p>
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
              </>
            ) : null}

            {sourceKind === 'dates' ? (
              <>
                <div className="test-date-grid">
                  <label className="field">
                    <span>开始日期</span>
                    <input
                      className="input"
                      type="date"
                      value={dateFrom}
                      max={today}
                      onChange={(event) => setDateFrom(event.target.value)}
                      disabled={publishing}
                    />
                  </label>
                  <label className="field">
                    <span>结束日期</span>
                    <input
                      className="input"
                      type="date"
                      value={dateTo}
                      max={today}
                      onChange={(event) => setDateTo(event.target.value)}
                      disabled={publishing}
                    />
                  </label>
                </div>
                <div
                  className="test-sample-options"
                  role="radiogroup"
                  aria-label="按日期出题方式"
                >
                  <label className="test-radio-option">
                    <input
                      type="radio"
                      name="test-date-sample"
                      checked={dateSample === 'all'}
                      onChange={() => setDateSample('all')}
                      disabled={publishing}
                    />
                    <span>这几天学过的全部词汇</span>
                  </label>
                  <label className="test-radio-option">
                    <input
                      type="radio"
                      name="test-date-sample"
                      checked={dateSample === 'random'}
                      onChange={() => setDateSample('random')}
                      disabled={publishing}
                    />
                    <span>从这几天学过的词汇中随机抽取</span>
                  </label>
                </div>
                <p className="test-pool-info">
                  {!dateFrom || !dateTo
                    ? '请选择完整的起止日期。'
                    : dateFrom > dateTo
                      ? '开始日期不能晚于结束日期。'
                      : <>
                          所选日期范围内共有 <strong>{datePoolIds.length}</strong>{' '}
                          个他学过的词（含起止日期）。
                          {dateSample === 'all' &&
                          datePoolIds.length > TEST_LIMITS.wordCountMax
                            ? ` 超过单场 ${TEST_LIMITS.wordCountMax} 题，请改用随机抽取。`
                            : ''}
                        </>}
                </p>
                {dateSample === 'random'
                  ? countField(datePoolIds.length, '这段时间学过的词')
                  : null}
              </>
            ) : null}

            {sourceKind === 'learned-random' ? (
              <>
                <p className="test-pool-info">
                  所有有过学习作答记录的词共有 <strong>{learnedPoolIds.length}</strong> 个。
                </p>
                {countField(learnedPoolIds.length, '已学词汇池')}
              </>
            ) : null}

            {sourceKind === 'wrong-random' ? (
              <>
                <p className="test-pool-info">
                  历史上任意一次答错过的词共有 <strong>{wrongPoolIds.length}</strong> 个。
                </p>
                {countField(wrongPoolIds.length, '答错词池')}
              </>
            ) : null}

            {sourceKind !== 'manual' ? (
              <p className="muted small test-source-note">
                随机结果会在发布时确定并随考试保存；之后学习者新学或答错其他词，不会改变这张试卷。
              </p>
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
          <p className="muted">点击右上角“发布考试”，选择出题范围和题型。</p>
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
                    {testSelectionSummary(test.assignment.selection)} ·{' '}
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
