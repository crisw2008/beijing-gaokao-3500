import React, { useMemo, useState } from 'react';
import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_ADMIN_REPO,
  DEFAULT_LEARNER_REPO,
  DEFAULT_OWNER,
} from '../lib/constants';
import {
  ROLE_LABEL,
  saveConnection,
  type StoredConnection,
} from '../lib/connection';
import { GitHubError, validateConnection } from '../lib/github';
import type { Role } from '../lib/types';
import { Spinner } from '../ui/shared';

export interface SetupPageProps {
  onConnected: (connection: StoredConnection) => void;
}

export function SetupPage({ onConnected }: SetupPageProps): React.ReactElement {
  const [role, setRole] = useState<Role>('learner');
  const [owner, setOwner] = useState(DEFAULT_OWNER);
  const [adminRepo, setAdminRepo] = useState(DEFAULT_ADMIN_REPO);
  const [learnerRepo, setLearnerRepo] = useState(DEFAULT_LEARNER_REPO);
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requiredRepos = useMemo(() => {
    if (role === 'admin') {
      return [adminRepo.trim(), learnerRepo.trim()].filter(Boolean);
    }
    return [learnerRepo.trim()].filter(Boolean);
  }, [role, adminRepo, learnerRepo]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const cleanOwner = owner.trim();
    const cleanAdminRepo = adminRepo.trim();
    const cleanLearnerRepo = learnerRepo.trim();
    const cleanToken = token.trim();
    if (!cleanOwner || !cleanAdminRepo || !cleanLearnerRepo || !cleanToken) {
      setError('请完整填写仓库所有者、仓库名和 GitHub 令牌。');
      return;
    }
    if (role === 'admin' && cleanAdminRepo === cleanLearnerRepo) {
      setError('管理员存档仓库与学习者存档仓库不能相同。');
      return;
    }
    setBusy(true);
    try {
      const result = await validateConnection({
        owner: cleanOwner,
        adminRepo: cleanAdminRepo,
        learnerRepo: cleanLearnerRepo,
        token: cleanToken,
        role,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      const connection: StoredConnection = {
        role,
        owner: cleanOwner,
        adminRepo: cleanAdminRepo,
        learnerRepo: cleanLearnerRepo,
        token: cleanToken,
      };
      saveConnection(connection);
      onConnected(connection);
    } catch (err) {
      if (err instanceof GitHubError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : '连接失败，请稍后重试。');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="setup-page">
      <section className="setup-intro">
        <div className="brand-mark" aria-hidden="true">
          <span className="brand-axis" />
          <span className="brand-dot" />
        </div>
        <p className="eyebrow">英语 / 日语词汇 · 每日间隔复习</p>
        <h1>{APP_NAME}</h1>
        <p className="setup-lead">
          把每天的词汇安排进一条清楚、可回看的轴线里。
          <br />
          学习记录保存在你们自己的 GitHub 私有仓库中。
        </p>
      </section>

      <form className="card setup-form" onSubmit={handleSubmit}>
        <div className="setup-form-head">
          <h2>连接存档</h2>
          <p className="muted">只在这台设备上使用。没有公开注册入口。</p>
        </div>

        <fieldset className="field">
          <legend>你是</legend>
          <div className="segmented role-segment">
            <button
              type="button"
              className={role === 'learner' ? 'active' : ''}
              aria-pressed={role === 'learner'}
              onClick={() => {
                setRole('learner');
                setError(null);
              }}
            >
              <span>{ROLE_LABEL.learner}</span>
              <small>安排并完成每日学习</small>
            </button>
            <button
              type="button"
              className={role === 'admin' ? 'active' : ''}
              aria-pressed={role === 'admin'}
              onClick={() => {
                setRole('admin');
                setError(null);
              }}
            >
              <span>{ROLE_LABEL.admin}</span>
              <small>学习、查看学习者记录、调整设置</small>
            </button>
          </div>
        </fieldset>

        <div className="field-grid">
          <label className="field">
            <span>GitHub 用户名或组织名</span>
            <input
              className="input"
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              autoComplete="username"
              spellCheck={false}
              placeholder="例如 crisw2008"
              disabled={busy}
            />
          </label>

          {role === 'admin' ? (
            <label className="field">
              <span>管理员存档仓库</span>
              <input
                className="input"
                value={adminRepo}
                onChange={(event) => setAdminRepo(event.target.value)}
                spellCheck={false}
                placeholder="beijing-gaokao-3500-save-admin"
                disabled={busy}
              />
            </label>
          ) : null}

          <label className="field">
            <span>学习者存档仓库</span>
            <input
              className="input"
              value={learnerRepo}
              onChange={(event) => setLearnerRepo(event.target.value)}
              spellCheck={false}
              placeholder="beijing-gaokao-3500-save-learner"
              disabled={busy}
            />
          </label>
        </div>

        <label className="field">
          <span>Fine-grained GitHub 令牌</span>
          <div className="password-field">
            <input
              className="input"
              type={showToken ? 'text' : 'password'}
              value={token}
              onChange={(event) => setToken(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="粘贴仅授予存档仓库 Contents 权限的令牌"
              disabled={busy}
            />
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => setShowToken((value) => !value)}
              disabled={busy}
              aria-label={showToken ? '隐藏令牌' : '显示令牌'}
            >
              {showToken ? '隐藏' : '显示'}
            </button>
          </div>
        </label>

        <p className="form-note">
          令牌只会保存在此浏览器的 localStorage 中，不会发送到除 GitHub 以外的任何服务器，也不会写入公开仓库。
        </p>

        {error ? (
          <div className="alert danger" role="alert">
            {error}
          </div>
        ) : null}

        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !token.trim()}>
          {busy ? <Spinner label="正在验证仓库与令牌…" /> : '连接我的存档'}
        </button>

        <div className="setup-repos-note">
          <span className="muted small">需要访问的仓库：</span>
          <span className="repo-list">
            {requiredRepos.length ? requiredRepos.join(' · ') : '请填写仓库名'}
          </span>
        </div>
      </form>

      <details className="help-panel">
        <summary>
          <span>如何生成 GitHub 令牌？</span>
          <span className="summary-hint">首次连接时查看</span>
        </summary>
        <div className="help-body">
          <ol className="help-steps">
            <li>
              打开 GitHub 的{' '}
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
              >
                Fine-grained personal access token 创建页
              </a>
              。
            </li>
            <li>
              Repository access 选择 <strong>Only select repositories</strong>，然后选择：
              <ul>
                {role === 'admin' ? (
                  <li>
                    管理员仓库与学习者仓库（默认是 {DEFAULT_ADMIN_REPO}、{DEFAULT_LEARNER_REPO}）
                  </li>
                ) : (
                  <li>学习者仓库（默认是 {DEFAULT_LEARNER_REPO}）</li>
                )}
              </ul>
            </li>
            <li>
              Repository permissions 找到 <strong>Contents</strong>，设为{' '}
              <strong>Read and write</strong>。Metadata 的只读权限会自动附带。
            </li>
            <li>设置一个容易识别的名称和合适期限，生成后复制令牌并粘贴到上方。</li>
          </ol>
          <p className="help-warning">
            两个存档仓库都应当是 <strong>私有仓库</strong>。不要在公共电脑上保存令牌，也不要把令牌发到聊天里。
          </p>
        </div>
      </details>

      <section className="setup-notes">
        <h3>关于词库</h3>
        <p>
          管理员账号可在首页的「学习词库」中切换 CET-4 英语（6,110 条）与日语 N5–N4（1,303 条）；
          学习者账号继续使用已审核的高考英语词库。每个词库都有独立的计划、进度与存档，切换不会删除另一个词库的数据。
        </p>
        <p>
          新词库逐条核对了词头、读音、词性和释义，数据来源、许可与核对记录见项目文档。
          每日新词最低目标为 15 个；完成当天计划后，可以继续学习下一组新词。
        </p>
        <p className="setup-foot">
          {APP_NAME} v{APP_VERSION} · 本地优先 · GitHub 私有存档
        </p>
      </section>
    </main>
  );
}
