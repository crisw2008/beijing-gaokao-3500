import React, { useEffect, useState } from 'react';
import {
  APP_NAME,
  APP_VERSION,
  SETTING_LIMITS,
} from '../lib/constants';
import type { BankDefinition } from '../lib/banks';
import {
  ROLE_LABEL,
  type ThemeChoice,
} from '../lib/connection';
import type { ProfileStore, StoreSnapshot } from '../lib/profileStore';
import { localDateKey } from '../lib/time';
import type { WordMeta } from '../lib/types';
import { Icon, Spinner, SyncChip } from '../ui/shared';

export interface MePageProps {
  snapshot: StoreSnapshot;
  store: ProfileStore;
  meta: WordMeta;
  bank: BankDefinition;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
  onDisconnect: () => void;
  onOpenAdmin?: () => void;
}

const THEME_OPTIONS: Array<{ value: ThemeChoice; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

export function MePage({
  snapshot,
  store,
  meta,
  bank,
  theme,
  onThemeChange,
  onDisconnect,
  onOpenAdmin,
}: MePageProps): React.ReactElement {
  const [dailyNewTarget, setDailyNewTarget] = useState(snapshot.settings.dailyNewTarget);
  const [desiredRetention, setDesiredRetention] = useState(snapshot.settings.desiredRetention);
  const [reviewLimit, setReviewLimit] = useState(snapshot.settings.reviewLimit);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [exported, setExported] = useState(false);

  useEffect(() => {
    setDailyNewTarget(snapshot.settings.dailyNewTarget);
    setDesiredRetention(snapshot.settings.desiredRetention);
    setReviewLimit(snapshot.settings.reviewLimit);
  }, [
    snapshot.settings.dailyNewTarget,
    snapshot.settings.desiredRetention,
    snapshot.settings.reviewLimit,
  ]);

  const handleSaveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSettingsError(null);
    setSaved(false);
    if (!Number.isFinite(dailyNewTarget) || !Number.isFinite(desiredRetention) || !Number.isFinite(reviewLimit)) {
      setSettingsError('请输入有效数字。');
      return;
    }
    setSaving(true);
    try {
      await store.updateSettings({ dailyNewTarget, desiredRetention, reviewLimit });
      setSaved(true);
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : '保存失败，请稍后再试。');
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await store.triggerPull();
    } finally {
      setSyncing(false);
    }
  };

  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: APP_NAME,
      version: APP_VERSION,
      role: snapshot.role,
      bank: bank.id,
      owner: snapshot.owner,
      repo: snapshot.repo,
      events: store.getAllEvents(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `cizhou-${snapshot.role}-${bank.id}-${localDateKey()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setExported(true);
  };

  const handleDisconnect = () => {
    const confirmed = window.confirm(
      '断开连接只会移除本设备保存的 GitHub 令牌和登录状态，不会删除 GitHub 私有仓库中的存档。确定继续吗？',
    );
    if (confirmed) onDisconnect();
  };

  const lastError = snapshot.sync.lastError;
  const roleDesc =
    snapshot.role === 'admin'
      ? '你可以在 CET-4 英语与日语 N5–N4 之间切换自己的学习词库，也可以查看弟弟的学习记录并调整计划。'
      : '你的学习记录保存在私有仓库中；哥哥（管理员）可以查看，用来帮你调整计划。';
  const bankNote =
    bank.id === 'gaokao'
      ? '原表并非官方发布的北京高考词汇表，请以学校老师提供的范围为准。'
      : bank.id === 'cet4'
        ? '词表据 2016 年 CET-4 考试大纲整理；核对记录与数据来源见项目文档。'
        : 'N5–N4 分级采用 OpenJLPT/Waller 的近似分级；核对记录与数据来源见项目文档。';

  return (
    <main className="page me-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">我的</p>
          <h1>{ROLE_LABEL[snapshot.role]}</h1>
          <p className="page-sub">{roleDesc}</p>
        </div>
      </header>

      <section className="card sync-card">
        <div className="card-heading">
          <div>
            <h2>学习存档</h2>
            <p className="muted small">
              存档由本机数据库和 GitHub 私有仓库共同保存；换设备连接同一个仓库会恢复全部事件。
            </p>
          </div>
          <SyncChip sync={snapshot.sync} />
        </div>

        <dl className="archive-grid">
          <div>
            <dt>存档仓库</dt>
            <dd>
              <a href={snapshot.repoUrl} target="_blank" rel="noreferrer">
                {snapshot.owner}/{snapshot.repo}
              </a>
            </dd>
          </div>
          <div>
            <dt>当前身份</dt>
            <dd>{ROLE_LABEL[snapshot.role]}</dd>
          </div>
          <div>
            <dt>最近同步</dt>
            <dd>
              {snapshot.sync.lastSyncedAt
                ? new Date(snapshot.sync.lastSyncedAt).toLocaleString('zh-CN', {
                    timeZone: 'Asia/Shanghai',
                  })
                : '尚未同步'}
            </dd>
          </div>
          <div>
            <dt>待上传事件</dt>
            <dd>{snapshot.sync.pending} 条</dd>
          </div>
        </dl>

        {lastError ? (
          <div className="alert warning" role="alert">
            <span>{lastError}</span>
          </div>
        ) : null}

        <div className="button-row">
          <button type="button" className="btn btn-secondary" onClick={handleSync} disabled={syncing}>
            {syncing ? <Spinner label="正在同步…" /> : <><Icon name="refresh" size={17} /> 立即同步</>}
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleExport}>
            <Icon name="download" size={17} /> 导出事件 JSON
          </button>
        </div>
        {exported ? <p className="muted small">已生成导出文件，请妥善保管。</p> : null}
        <p className="muted small archive-note">
          如果换设备，请用同一角色和同一个存档仓库连接。离线时产生的记录会先留在本机，联网后自动合并。
        </p>
      </section>

      {snapshot.role === 'admin' && onOpenAdmin ? (
        <section className="card admin-entry-card">
          <div>
            <h2>弟弟的学习</h2>
            <p className="muted small">
              查看学习者的当日记录和错词时间线，也可以调整他的学习设置。
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={onOpenAdmin}>
            <Icon name="shield" size={17} /> 打开管理视图
            <Icon name="chevron-right" size={17} />
          </button>
        </section>
      ) : null}

      <section className="card settings-card">
        <div className="card-heading">
          <div>
            <h2>学习设置</h2>
            <p className="muted small">
              每日新词最低 15 个；新词和复习上限从下一次生成计划开始生效；目标保留率会改变后续 FSRS 到期计算。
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
              disabled={saving}
            />
            <small className="field-help">
              15–80 个；默认 15 个。每日最低 15 个，只影响之后生成的计划。
            </small>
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
              disabled={saving}
            />
            <small className="field-help">
              0.75–0.97，默认 0.90。越高，复习会越频繁。
            </small>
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
              disabled={saving}
            />
            <small className="field-help">超出的到期词会留在后续批次，不会被丢弃。</small>
          </label>
          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner label="正在保存…" /> : '保存设置'}
            </button>
            {saved ? <span className="tag success">已保存</span> : null}
            {settingsError ? (
              <span className="field-error" role="alert">
                {settingsError}
              </span>
            ) : null}
          </div>
        </form>
      </section>

      <section className="card settings-card">
        <div className="card-heading">
          <div>
            <h2>外观</h2>
            <p className="muted small">配色会保存在本设备。</p>
          </div>
        </div>
        <div className="segmented theme-segment" role="radiogroup" aria-label="外观主题">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={theme === option.value}
              className={theme === option.value ? 'active' : ''}
              onClick={() => onThemeChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section className="card danger-card">
        <div>
          <h2>断开此设备</h2>
          <p className="muted small">
            会把本设备保存的令牌和登录状态清除。GitHub 存档不会删除；以后可以重新连接恢复。
          </p>
        </div>
        <button type="button" className="btn btn-ghost danger-text" onClick={handleDisconnect}>
          <Icon name="logout" size={17} /> 断开连接
        </button>
      </section>

      <footer className="me-footer muted small">
        <p>
          当前词库：《{meta.title}》，实际整理 {meta.count.toLocaleString('zh-CN')} 条（
          {meta.counts.words} 个单词，{meta.counts.phrases} 个短语）。{bankNote}
        </p>
        <p>
          本应用不包含音频、游戏化奖励或社交功能。各词库的学习顺序由固定 order 决定；计划、作答、掌握度和错词状态都可由事件日志重新计算。
        </p>
        <p>
          {APP_NAME} v{APP_VERSION} · 数据来源与审核记录见项目文档。
        </p>
      </footer>
    </main>
  );
}
