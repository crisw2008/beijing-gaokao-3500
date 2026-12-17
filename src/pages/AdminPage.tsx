import React, { useEffect, useMemo, useState } from 'react';
import { SETTING_LIMITS } from '../lib/constants';
import type { ProfileStore, StoreSnapshot } from '../lib/profileStore';
import { addDays, formatDateTime, formatDuration, formatFullDate, localDateKey } from '../lib/time';
import type { AnswerEvent } from '../lib/types';
import { AdminTestsPanel } from './AdminTestsPanel';
import {
  EmptyState,
  Icon,
  LevelBadge,
  Spinner,
  SyncChip,
  WordDetailDialog,
} from '../ui/shared';

export interface AdminPageProps {
  snapshot: StoreSnapshot;
  store: ProfileStore;
  onBack: () => void;
}

function percentText(correct: number, attempts: number): string {
  if (attempts <= 0) return '—';
  return `${Math.round((correct / attempts) * 100)}%`;
}

function questionTypeShort(type: AnswerEvent['questionType']): string {
  switch (type) {
    case 'en-zh-choice':
      return '英译中';
    case 'zh-en-choice':
      return '中译英';
    case 'recall':
      return '回忆';
    case 'spelling':
      return '拼写';
    case 'cloze':
      return '填空';
    case 'confusable':
      return '辨析';
    default:
      return type;
  }
}

export function AdminPage({ snapshot, store, onBack }: AdminPageProps): React.ReactElement {
  const derived = snapshot.derived;
  const today = derived?.today ?? localDateKey();
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const [wordsExpanded, setWordsExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [dailyNewTarget, setDailyNewTarget] = useState(snapshot.settings.dailyNewTarget);
  const [desiredRetention, setDesiredRetention] = useState(snapshot.settings.desiredRetention);
  const [reviewLimit, setReviewLimit] = useState(snapshot.settings.reviewLimit);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  useEffect(() => {
    void store.triggerPull();
  }, [store]);

  useEffect(() => {
    setDailyNewTarget(snapshot.settings.dailyNewTarget);
    setDesiredRetention(snapshot.settings.desiredRetention);
    setReviewLimit(snapshot.settings.reviewLimit);
  }, [
    snapshot.settings.dailyNewTarget,
    snapshot.settings.desiredRetention,
    snapshot.settings.reviewLimit,
  ]);

  const day = derived?.days.get(selectedDate);
  const progress = derived?.planProgress.get(selectedDate);
  const dayEvents = useMemo(() => {
    return snapshot.events.filter(
      (event): event is AnswerEvent => event.type === 'answer.recorded' && event.date === selectedDate,
    );
  }, [selectedDate, snapshot.events]);

  const groups = useMemo(() => {
    const map = new Map<string, AnswerEvent[]>();
    for (const event of dayEvents) {
      const list = map.get(event.wordId);
      if (list) list.push(event);
      else map.set(event.wordId, [event]);
    }
    return [...map.entries()]
      .map(([wordId, answers]) => {
        const sorted = answers.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
        return {
          wordId,
          answers: sorted,
          first: sorted[0],
          last: sorted[sorted.length - 1],
          effectiveCount: sorted.filter((e) => e.effective).length,
          practiceCount: sorted.filter((e) => e.phase === 'practice').length,
          retryCount: sorted.filter((e) => e.phase === 'retry').length,
          wrongCount: sorted.filter((e) => !e.correct).length,
        };
      })
      .sort((a, b) => Date.parse(b.last.at) - Date.parse(a.last.at));
  }, [dayEvents]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !derived) return [];
    return [...snapshot.wordById.values()]
      .filter((word) => {
        const haystack = [word.word, word.answer, ...word.aliases, word.definition]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => a.word.localeCompare(b.word, 'en'))
      .slice(0, 24);
  }, [derived, query, snapshot.wordById]);

  const selectedWord = selectedWordId ? snapshot.wordById.get(selectedWordId) : undefined;
  const selectedState = selectedWord ? derived?.wordStates.get(selectedWord.id) : undefined;

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await store.triggerPull();
    } finally {
      setRefreshing(false);
    }
  };

  const changeDate = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    setSelectedDate(date > today ? today : date);
  };

  const handleSaveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingSettings) return;
    setSettingsMessage(null);
    setSettingsError(null);
    if (
      !Number.isFinite(dailyNewTarget) ||
      !Number.isFinite(desiredRetention) ||
      !Number.isFinite(reviewLimit)
    ) {
      setSettingsError('请输入有效数字。');
      return;
    }
    setSavingSettings(true);
    try {
      await store.updateSettings({ dailyNewTarget, desiredRetention, reviewLimit });
      setSettingsMessage('已写入学习者存档。');
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : '保存失败，请稍后再试。');
    } finally {
      setSavingSettings(false);
    }
  };

  if (!derived) {
    return (
      <main className="page admin-page">
        <Spinner label="正在读取学习者存档…" />
      </main>
    );
  }

  return (
    <main className="page admin-page">
      <header className="admin-top">
        <button type="button" className="btn btn-ghost btn-small" onClick={onBack}>
          <Icon name="arrow-left" size={17} /> 返回我的
        </button>
        <SyncChip sync={snapshot.sync} />
      </header>

      <div className="page-heading admin-heading">
        <div>
          <p className="eyebrow">管理员后台</p>
          <h1>弟弟的学习</h1>
          <p className="page-sub">
            读取自 <strong>{snapshot.owner}/{snapshot.repo}</strong>。只读查看，设置调整会写入学习者存档。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          onClick={handleRefresh}
          disabled={refreshing}
        >
          {refreshing ? <Spinner label="刷新中…" /> : <><Icon name="refresh" size={16} /> 刷新存档</>}
        </button>
      </div>

      {snapshot.sync.lastError ? (
        <div className="alert warning" role="alert">
          {snapshot.sync.lastError}
        </div>
      ) : null}

      <section className="card admin-date-card">
        <div className="date-nav">
          <button
            type="button"
            className="icon-btn"
            aria-label="前一天"
            onClick={() => changeDate(addDays(selectedDate, -1))}
          >
            <Icon name="arrow-left" size={18} />
          </button>
          <label className="date-input-wrap">
            <span className="sr-only">选择日期</span>
            <input
              type="date"
              className="input date-input"
              value={selectedDate}
              max={today}
              onChange={(event) => changeDate(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="icon-btn"
            aria-label="后一天"
            disabled={selectedDate >= today}
            onClick={() => changeDate(addDays(selectedDate, 1))}
          >
            <Icon name="arrow-right" size={18} />
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => setSelectedDate(today)}>
            今天
          </button>
        </div>
        <p className="date-label">{formatFullDate(selectedDate)}</p>
      </section>

      <section className="card admin-summary-card">
        <div className="card-heading">
          <div>
            <h2>当日概况</h2>
            <p className="muted small">
              {progress?.plan
                ? `计划：新词 ${progress.newTotal}，复习 ${progress.reviewTotal}${
                    progress.plan.reviewRemaining > 0
                      ? `（另有 ${progress.plan.reviewRemaining} 个到期词未排入）`
                      : ''
                  }`
                : '这一天没有生成学习计划。'}
            </p>
          </div>
        </div>
        {day ? (
          <>
            <div className="summary-stats admin-summary-stats">
              <div className="metric-card plain">
                <span className="metric-label">新学</span>
                <span className="metric-value">{day.newLearned}</span>
                <span className="metric-sub">/ 目标 {day.newTarget}</span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">复习</span>
                <span className="metric-value">{day.reviewsDone}</span>
                <span className="metric-sub">/ 计划 {day.reviewsPlanned}</span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">首次客观正确率</span>
                <span className="metric-value">
                  {percentText(day.firstObjectiveCorrect, day.firstObjectiveAttempts)}
                </span>
                <span className="metric-sub">
                  {day.firstObjectiveCorrect} / {day.firstObjectiveAttempts} 次 · 首遍作答
                </span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">独立拼写题正确率</span>
                <span className="metric-value">
                  {percentText(day.spellingCorrect, day.spellingAttempts)}
                </span>
                <span className="metric-sub">
                  {day.spellingCorrect} / {day.spellingAttempts} 题 · 仅统计抽到的拼写题
                </span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">当日错词</span>
                <span className="metric-value">{day.errorWords}</span>
                <span className="metric-sub">{day.answerCount} 次作答</span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">新掌握 / 遗忘</span>
                <span className="metric-value">
                  {day.newlyMastered} / {day.forgottenWords}
                </span>
                <span className="metric-sub">L3 及以上</span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">有效学习时长</span>
                <span className="metric-value">{formatDuration(day.effectiveMs)}</span>
                <span className="metric-sub">
                  {day.lastAt ? `最后活动 ${formatDateTime(day.lastAt)}` : '无活动'}
                </span>
              </div>
              <div className="metric-card plain">
                <span className="metric-label">切屏次数</span>
                <span className="metric-value">{day.focusLossCount}</span>
                <span className="metric-sub">
                  {day.lastFocusLossAt
                    ? `最近 ${formatDateTime(day.lastFocusLossAt)}`
                    : '当天未检测到切屏'}
                </span>
              </div>
            </div>
            <p className="muted small admin-metric-note">
              统计口径：“首次客观正确率”按每个有效轮次第一遍选择/拼写是否答对计算，使用提示答对也算对；自评回忆和纠错重答不计入。“独立拼写题正确率”只统计当天实际抽到的拼写题，不是所有学习词都会出拼写题（新词首题固定看词选义，组内巩固为回忆）。“错词本”标签表示该词历史上答错后尚未恢复，不代表今天答错；今日实际答错的词看上方“当日错词”。管理员发布的考试单独统计成绩，不计入以上指标。
            </p>
            <p className="muted small admin-focus-note">
              切屏指学习界面打开期间切换到其他标签页、应用或锁屏；返回首页、点击浏览器地址栏不计。只记录次数与时间，不记录切到哪里。该统计从 v0.6.0 开始，历史日期不会补算。
            </p>
          </>
        ) : (
          <p className="muted">这一天还没有任何学习记录。</p>
        )}
      </section>

      <AdminTestsPanel snapshot={snapshot} store={store} />

      <section className="card admin-words-card">
        <div className="card-heading admin-words-heading">
          <div>
            <h2>当日作答过的词</h2>
            <p className="muted small">按最后作答时间排序；展开后点击词条可查看该词的全部时间线。</p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-small admin-words-toggle"
            aria-expanded={wordsExpanded}
            aria-controls="admin-words-panel"
            aria-label={`${wordsExpanded ? '收起' : '展开'}当日作答过的词（${groups.length} 个词）`}
            onClick={() => setWordsExpanded((expanded) => !expanded)}
          >
            <span>{groups.length} 个词</span>
            <span>{wordsExpanded ? '收起' : '展开'}</span>
            <Icon name={wordsExpanded ? 'chevron-down' : 'chevron-right'} size={16} />
          </button>
        </div>
        {wordsExpanded ? (
          <div id="admin-words-panel" className="admin-words-panel">
            {groups.length === 0 ? (
              <EmptyState title="当日没有作答记录">
                <p className="muted">选择其他日期，或在学习者完成学习后点击刷新存档。</p>
              </EmptyState>
            ) : (
              <ul className="admin-word-list">
                {groups.map((group) => {
                  const word = snapshot.wordById.get(group.wordId);
                  if (!word) return null;
                  const state = derived.wordStates.get(word.id);
                  return (
                    <li key={group.wordId}>
                      <button
                        type="button"
                        className="admin-word-row"
                        onClick={() => setSelectedWordId(word.id)}
                      >
                        <span className="admin-word-main">
                          <span className="word-row-title">
                            <span className="word-row-word">{word.word}</span>
                            {state ? <LevelBadge level={state.level} /> : null}
                            {state?.activeWrong ? (
                              <span className="tag warning" title="历史上答错后尚未恢复，不代表今天答错">
                                错词本
                              </span>
                            ) : null}
                          </span>
                          <span className="word-row-meta">
                            <span>正式 {group.effectiveCount}</span>
                            {group.practiceCount > 0 ? <span>练习 {group.practiceCount}</span> : null}
                            {group.retryCount > 0 ? <span>重测 {group.retryCount}</span> : null}
                            {group.wrongCount > 0 ? (
                              <span className="danger-text">错误 {group.wrongCount}</span>
                            ) : null}
                            <span>{questionTypeShort(group.last.questionType)}</span>
                          </span>
                          <span className="word-row-definition">
                            {word.definition.replace(/\n/g, ' · ')}
                          </span>
                        </span>
                        <span className="word-row-side" aria-hidden="true">
                          <Icon name="chevron-right" size={18} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </section>

      <section className="card admin-search-card">
        <div className="card-heading">
          <div>
            <h2>按词查看全部记录</h2>
            <p className="muted small">搜索单词或中文释义，查看这个学习者历次作答、等级与到期时间。</p>
          </div>
        </div>
        <div className="search-field">
          <Icon name="search" size={18} />
          <input
            className="search-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索单词、短语或释义"
            aria-label="搜索学习者词条"
          />
        </div>
        {query.trim() ? (
          searchResults.length === 0 ? (
            <p className="muted small">没有找到匹配词条。</p>
          ) : (
            <div className="search-result-list">
              {searchResults.map((word) => {
                const state = derived.wordStates.get(word.id);
                return (
                  <button
                    type="button"
                    key={word.id}
                    className="search-result-row"
                    onClick={() => setSelectedWordId(word.id)}
                  >
                    <span>
                      <strong>{word.word}</strong>
                      <small>
                        {state?.introduced
                          ? `${state.level >= 3 ? '掌握' : '学习中'} · L${state.level}`
                          : '未学习'}
                        {state?.activeWrong ? ' · 错词本' : ''}
                      </small>
                    </span>
                    <span className="search-result-definition">
                      {word.definition.replace(/\n/g, ' · ').slice(0, 80)}
                    </span>
                  </button>
                );
              })}
              {searchResults.length >= 24 ? (
                <p className="muted small">仅显示前 24 条，请输入更具体的关键词。</p>
              ) : null}
            </div>
          )
        ) : (
          <p className="muted small">输入关键词查看具体词条。</p>
        )}
      </section>

      <section className="card settings-card admin-settings-card">
        <div className="card-heading">
          <div>
            <h2>学习者计划设置</h2>
            <p className="muted small">
              更改会写入学习者存档。每日新词最低 15 个；新词和复习上限从下一次计划开始生效；目标保留率会改变之后的到期计算。
            </p>
          </div>
        </div>
        <form className="settings-form" onSubmit={handleSaveSettings}>
          <label className="field">
            <span>每日新词目标</span>
            <input
              className="input"
              type="number"
              min={SETTING_LIMITS.dailyNewTarget.min}
              max={SETTING_LIMITS.dailyNewTarget.max}
              step={SETTING_LIMITS.dailyNewTarget.step}
              value={Number.isFinite(dailyNewTarget) ? dailyNewTarget : 15}
              onChange={(event) => setDailyNewTarget(Number(event.target.value))}
              disabled={savingSettings}
            />
            <small className="field-help">每日最低 15 个；从下一次生成计划开始生效。</small>
          </label>
          <label className="field">
            <span>目标记忆保留率</span>
            <input
              className="input"
              type="number"
              min={SETTING_LIMITS.desiredRetention.min}
              max={SETTING_LIMITS.desiredRetention.max}
              step={SETTING_LIMITS.desiredRetention.step}
              value={Number.isFinite(desiredRetention) ? desiredRetention : 0.9}
              onChange={(event) => setDesiredRetention(Number(event.target.value))}
              disabled={savingSettings}
            />
          </label>
          <label className="field">
            <span>单日计划复习上限</span>
            <input
              className="input"
              type="number"
              min={SETTING_LIMITS.reviewLimit.min}
              max={SETTING_LIMITS.reviewLimit.max}
              step={SETTING_LIMITS.reviewLimit.step}
              value={Number.isFinite(reviewLimit) ? reviewLimit : 40}
              onChange={(event) => setReviewLimit(Number(event.target.value))}
              disabled={savingSettings}
            />
          </label>
          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={savingSettings}>
              {savingSettings ? <Spinner label="正在保存…" /> : '保存到学习者存档'}
            </button>
            {settingsMessage ? <span className="tag success">{settingsMessage}</span> : null}
            {settingsError ? (
              <span className="field-error" role="alert">
                {settingsError}
              </span>
            ) : null}
          </div>
        </form>
      </section>

      {selectedWord ? (
        <WordDetailDialog
          word={selectedWord}
          state={selectedState}
          answers={selectedState?.answers ?? []}
          role="admin"
          onClose={() => setSelectedWordId(null)}
        />
      ) : null}

      <p className="admin-foot muted small">
        本页数据来自学习者存档中的追加式事件日志。管理员看不到令牌，也无法看到未上传到 GitHub 的其他设备本地离线记录。
      </p>
    </main>
  );
}
