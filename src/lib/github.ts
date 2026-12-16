export type GitHubErrorKind = 'unauthorized' | 'forbidden' | 'not-found' | 'conflict' | 'rate-limit' | 'network' | 'unknown';

export class GitHubError extends Error {
  status: number;
  kind: GitHubErrorKind;
  constructor(message: string, status = 0, kind: GitHubErrorKind = 'unknown') {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.kind = kind;
  }
}

export interface GitHubRepoInfo {
  owner: string;
  name: string;
  private: boolean;
  defaultBranch: string;
  canPush: boolean;
  htmlUrl: string;
}

export interface GitHubFile {
  path: string;
  sha: string;
  text: string;
  size: number;
}

export interface GitHubLogPath {
  path: string;
  sha: string;
}

export interface GitHubClientOptions {
  owner: string;
  repo: string;
  token: string;
  apiBase?: string;
  timeoutMs?: number;
}

function encodePath(path: string): string {
  return path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(text: string): string {
  const cleaned = text.replace(/\s/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function describeStatus(status: number, fallback: string): { kind: GitHubErrorKind; message: string } {
  if (status === 401) {
    return { kind: 'unauthorized', message: 'GitHub 令牌无效或已过期，请在设置中更换令牌。' };
  }
  if (status === 403) {
    return {
      kind: 'rate-limit',
      message: 'GitHub 拒绝访问：令牌权限不足，或触发了频率限制。请稍后重试，并确认令牌对存档仓库具有 Contents 读写权限。',
    };
  }
  if (status === 404) {
    return { kind: 'not-found', message: '找不到仓库或文件，请确认仓库名和令牌权限。' };
  }
  if (status === 409) {
    return { kind: 'conflict', message: '云端文件已被其他设备修改，正在基于最新版本重试。' };
  }
  return { kind: 'unknown', message: fallback || `GitHub 请求失败（HTTP ${status}）。` };
}

export class GitHubClient {
  readonly owner: string;
  readonly repo: string;
  private readonly token: string;
  private readonly apiBase: string;
  private readonly timeoutMs: number;

  constructor(options: GitHubClientOptions) {
    this.owner = options.owner;
    this.repo = options.repo;
    this.token = options.token;
    this.apiBase = (options.apiBase || 'https://api.github.com').replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  private async rawRequest(
    method: string,
    url: string,
    init: { body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new GitHubError('当前离线，暂时无法连接 GitHub。', 0, 'network');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(url, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers || {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (error) {
      const message =
        error instanceof DOMException && error.name === 'AbortError'
          ? '连接 GitHub 超时。'
          : '无法连接 GitHub（可能网络不可用）。';
      throw new GitHubError(message, 0, 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = `${this.apiBase}${path}`;
    const response = await this.rawRequest(method, url, { body });
    if (!response.ok) {
      let message = '';
      try {
        const data = (await response.json()) as { message?: string };
        message = data.message || '';
      } catch {
        // ignore
      }
      if (response.status === 403 && /rate limit/i.test(message)) {
        throw new GitHubError('GitHub 请求频率已达上限，请稍后再试。', 403, 'rate-limit');
      }
      const info = describeStatus(response.status, message);
      throw new GitHubError(info.message, response.status, info.kind);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  async getRepoInfo(): Promise<GitHubRepoInfo> {
    const data = await this.request<{
      name: string;
      full_name: string;
      private: boolean;
      default_branch: string;
      html_url: string;
      permissions?: { push?: boolean; admin?: boolean };
    }>('GET', `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);
    return {
      owner: this.owner,
      name: data.name,
      private: data.private,
      defaultBranch: data.default_branch,
      canPush: Boolean(data.permissions?.push ?? data.permissions?.admin),
      htmlUrl: data.html_url,
    };
  }

  /**
   * 用未引用的 git blob 验证 Contents 写权限：不会创建提交，也不会改动任何分支。
   */
  async verifyWriteAccess(): Promise<void> {
    await this.request(
      'POST',
      `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/git/blobs`,
      { content: 'cizhou access check', encoding: 'utf-8' },
    );
  }

  async listLogFiles(branch: string): Promise<GitHubLogPath[]> {
    const url = `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
    let data: {
      tree?: Array<{ path?: string; type?: string; sha?: string; mode?: string }>;
      truncated?: boolean;
    };
    try {
      data = await this.request('GET', url);
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'not-found') return [];
      throw error;
    }
    return (data.tree || [])
      .filter(
        (entry) =>
          entry.type === 'blob' &&
          typeof entry.path === 'string' &&
          /^logs\/[^/]+\/\d{4}-\d{2}\.json$/.test(entry.path) &&
          typeof entry.sha === 'string',
      )
      .map((entry) => ({ path: entry.path as string, sha: entry.sha as string }));
  }

  async getFile(path: string, branch: string): Promise<GitHubFile | null> {
    const url = `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`;
    let data: {
      content?: string;
      encoding?: string;
      sha?: string;
      size?: number;
      type?: string;
    };
    try {
      data = await this.request('GET', url);
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'not-found') return null;
      throw error;
    }
    if (Array.isArray(data) || data.type === 'dir') {
      throw new GitHubError('目标路径不是文件。', 0, 'unknown');
    }
    if (data.encoding !== 'base64' || typeof data.content !== 'string') {
      throw new GitHubError('GitHub 返回了无法识别的文件编码。', 0, 'unknown');
    }
    return {
      path,
      sha: data.sha || '',
      text: fromBase64(data.content),
      size: data.size ?? 0,
    };
  }

  async putFile(
    path: string,
    text: string,
    message: string,
    branch: string,
    sha?: string,
  ): Promise<{ sha: string; commit: string }> {
    const url = `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodePath(path)}`;
    const body: Record<string, unknown> = {
      message,
      content: toBase64(text),
      branch,
    };
    if (sha) body.sha = sha;
    const data = await this.request<{ content?: { sha?: string }; commit?: { sha?: string } }>(
      'PUT',
      url,
      body,
    );
    return {
      sha: data.content?.sha || '',
      commit: data.commit?.sha || '',
    };
  }

  repoUrl(): string {
    return `https://github.com/${this.owner}/${this.repo}`;
  }
}

export async function validateConnection(options: {
  owner: string;
  adminRepo: string;
  learnerRepo: string;
  token: string;
  role: 'admin' | 'learner';
  apiBase?: string;
}): Promise<{ admin?: GitHubRepoInfo; learner: GitHubRepoInfo; error?: string }> {
  const learnerClient = new GitHubClient({
    owner: options.owner,
    repo: options.learnerRepo,
    token: options.token,
    apiBase: options.apiBase,
  });
  const learner = await learnerClient.getRepoInfo();
  if (!learner.private) {
    return { learner, error: '学习者存档仓库目前是公开仓库，请改为私有仓库后再连接。' };
  }
  try {
    await learnerClient.verifyWriteAccess();
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
      return {
        learner,
        error: '令牌无法写入学习者存档仓库。请确认令牌对该仓库的 Contents 权限是 Read and write。',
      };
    }
    throw error;
  }

  if (options.role === 'admin') {
    const adminClient = new GitHubClient({
      owner: options.owner,
      repo: options.adminRepo,
      token: options.token,
      apiBase: options.apiBase,
    });
    const admin = await adminClient.getRepoInfo();
    if (!admin.private) {
      return { admin, learner, error: '管理员存档仓库目前是公开仓库，请改为私有仓库后再连接。' };
    }
    if (options.adminRepo === options.learnerRepo) {
      return { admin, learner, error: '管理员存档仓库与学习者存档仓库不能是同一个仓库。' };
    }
    try {
      await adminClient.verifyWriteAccess();
    } catch (error) {
      if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
        return {
          admin,
          learner,
          error: '令牌无法写入管理员存档仓库。请确认令牌对该仓库的 Contents 权限是 Read and write。',
        };
      }
      throw error;
    }
    return { admin, learner };
  }
  return { learner };
}
