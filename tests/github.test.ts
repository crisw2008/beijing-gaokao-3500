import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubClient, GitHubError, validateConnection } from '../src/lib/github';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stubFetch() {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitHub API 客户端', () => {
  it('读取仓库信息并携带令牌', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        name: 'repo',
        private: true,
        default_branch: 'main',
        html_url: 'https://github.com/o/repo',
        permissions: { push: true, admin: false },
      }),
    );
    const client = new GitHubClient({
      owner: 'o',
      repo: 'repo',
      token: 'tok',
      apiBase: 'https://api.test',
    });
    const info = await client.getRepoInfo();
    expect(info).toMatchObject({
      owner: 'o',
      name: 'repo',
      private: true,
      defaultBranch: 'main',
      canPush: true,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.test/repos/o/repo');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('读取并解码 JSON 文件，404 返回 null', async () => {
    const fetchMock = stubFetch();
    const text = JSON.stringify({ schema: 1, events: [] });
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(text, 'utf8').toString('base64'),
        sha: 'abc',
        size: text.length,
      }),
    );
    const client = new GitHubClient({
      owner: 'o',
      repo: 'repo',
      token: 'tok',
      apiBase: 'https://api.test',
    });
    const file = await client.getFile('logs/learner-a/2026-12.json', 'main');
    expect(file).toMatchObject({ path: 'logs/learner-a/2026-12.json', sha: 'abc', text });
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe(
      'https://api.test/repos/o/repo/contents/logs/learner-a/2026-12.json?ref=main',
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ message: 'Not Found', status: '404' }, 404),
    );
    await expect(client.getFile('missing.json', 'main')).resolves.toBeNull();
  });

  it('只列出符合存档路径规则的日志文件', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        tree: [
          { path: 'logs/learner-a/2026-12.json', type: 'blob', sha: '1' },
          { path: 'logs/learner-a/2026-12.json.bak', type: 'blob', sha: '2' },
          { path: 'logs/admin-b/2026-11.json', type: 'blob', sha: '3' },
          { path: 'logs', type: 'tree', sha: '4' },
          { path: 'README.md', type: 'blob', sha: '5' },
        ],
      }),
    );
    const client = new GitHubClient({
      owner: 'o',
      repo: 'repo',
      token: 'tok',
      apiBase: 'https://api.test',
    });
    const files = await client.listLogFiles('main');
    expect(files).toEqual([
      { path: 'logs/learner-a/2026-12.json', sha: '1' },
      { path: 'logs/admin-b/2026-11.json', sha: '3' },
    ]);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe('https://api.test/repos/o/repo/git/trees/main?recursive=1');
  });

  it('通过未引用的 git blob 验证写入权限，并在写文件时发送分支和 sha', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ sha: 'blob-sha' }, 201));
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ content: { sha: 'content-sha' }, commit: { sha: 'commit-sha' } }, 201),
    );
    const client = new GitHubClient({
      owner: 'o',
      repo: 'repo',
      token: 'tok',
      apiBase: 'https://api.test',
    });
    await client.verifyWriteAccess();
    const [blobUrl, blobInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(blobUrl).toBe('https://api.test/repos/o/repo/git/blobs');
    expect(blobInit.method).toBe('POST');
    expect(JSON.parse(String(blobInit.body))).toEqual({
      content: 'cizhou access check',
      encoding: 'utf-8',
    });

    const result = await client.putFile('logs/learner-a/2026-12.json', '{"events":[]}', 'msg', 'main', 'old-sha');
    expect(result).toEqual({ sha: 'content-sha', commit: 'commit-sha' });
    const [putUrl, putInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(putUrl).toBe('https://api.test/repos/o/repo/contents/logs/learner-a/2026-12.json');
    const body = JSON.parse(String(putInit.body)) as Record<string, string>;
    expect(body.branch).toBe('main');
    expect(body.sha).toBe('old-sha');
    expect(body.message).toBe('msg');
    expect(Buffer.from(body.content, 'base64').toString('utf8')).toBe('{"events":[]}');
  });

  it('把 401 映射为可直接展示的令牌错误', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'Bad credentials' }, 401));
    const client = new GitHubClient({
      owner: 'o',
      repo: 'repo',
      token: 'bad',
      apiBase: 'https://api.test',
    });
    let caught: unknown;
    try {
      await client.getRepoInfo();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(GitHubError);
    expect(caught).toMatchObject({ kind: 'unauthorized', status: 401 });
  });
});

describe('连接前验证', () => {
  it('学习者连接会验证私有性并测试写入', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        name: 'learner',
        private: true,
        default_branch: 'main',
        html_url: 'https://github.com/o/learner',
        permissions: { push: false },
      }),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse({ sha: 'blob' }, 201));
    const result = await validateConnection({
      owner: 'o',
      adminRepo: 'admin',
      learnerRepo: 'learner',
      token: 'tok',
      role: 'learner',
      apiBase: 'https://api.test',
    });
    expect(result.error).toBeUndefined();
    expect(result.learner.private).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('公开的存档仓库会被拒绝，不再尝试写入', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        name: 'learner',
        private: false,
        default_branch: 'main',
        html_url: 'https://github.com/o/learner',
        permissions: { push: true },
      }),
    );
    const result = await validateConnection({
      owner: 'o',
      adminRepo: 'admin',
      learnerRepo: 'learner',
      token: 'tok',
      role: 'learner',
      apiBase: 'https://api.test',
    });
    expect(result.error).toContain('公开');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('读取失败时拒绝连接', async () => {
    const fetchMock = stubFetch();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        name: 'learner',
        private: true,
        default_branch: 'main',
        html_url: 'https://github.com/o/learner',
        permissions: { push: true },
      }),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'Resource not accessible' }, 403));
    const result = await validateConnection({
      owner: 'o',
      adminRepo: 'admin',
      learnerRepo: 'learner',
      token: 'read-only',
      role: 'learner',
      apiBase: 'https://api.test',
    });
    expect(result.error).toContain('写入');
  });
});
