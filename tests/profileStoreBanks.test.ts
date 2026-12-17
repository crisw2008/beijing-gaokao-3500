import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/lib/constants';
import {
  bankLogPathPrefix,
  buildBankWriterId,
  buildProfileScope,
  filterBankLogFiles,
  ProfileStore,
} from '../src/lib/profileStore';
import type { Role } from '../src/lib/types';
import { makeWord } from './fixtures';

describe('词库隔离的纯辅助函数', () => {
  it('local cache / session scope 按词库隔离，且不改变旧的高考 scope', () => {
    expect(buildProfileScope('admin', 'admin', 'crisw2008', 'admin-repo')).toBe(
      'admin:admin:crisw2008:admin-repo',
    );
    const cet4 = buildProfileScope('admin', 'admin', 'crisw2008', 'admin-repo', 'cet4');
    const jlpt = buildProfileScope('admin', 'admin', 'crisw2008', 'admin-repo', 'jlpt-n5n4');
    expect(cet4).toBe('admin:admin:crisw2008:admin-repo:cet4');
    expect(jlpt).toBe('admin:admin:crisw2008:admin-repo:jlpt-n5n4');
    expect(cet4).not.toBe(jlpt);
    expect(buildProfileScope('learner', 'learner', 'crisw2008', 'learner-repo')).toBe(
      'learner:learner:crisw2008:learner-repo',
    );
  });

  it('writerId 和日志路径前缀带上词库名，不会扫描其他词库或旧高考日志', () => {
    expect(buildBankWriterId('admin', 'dev-1')).toBe('admin-dev-1');
    expect(buildBankWriterId('admin', 'dev-1', 'cet4')).toBe('admin-cet4-dev-1');
    expect(buildBankWriterId('admin', 'dev-1', 'jlpt-n5n4')).toBe('admin-jlpt-n5n4-dev-1');

    const prefix = bankLogPathPrefix('admin', 'cet4');
    expect(prefix).toBe('logs/admin-cet4-');
    expect(bankLogPathPrefix('admin')).toBeNull();

    const files = [
      { path: 'logs/admin-abc/2026-12.json' },
      { path: 'logs/admin-cet4-abc/2026-12.json' },
      { path: 'logs/admin-cet4-abc/2026-11.json' },
      { path: 'logs/admin-jlpt-n5n4-abc/2026-12.json' },
      { path: 'logs/learner-xyz/2026-12.json' },
    ];
    expect(filterBankLogFiles(files, prefix)).toEqual([
      { path: 'logs/admin-cet4-abc/2026-12.json' },
      { path: 'logs/admin-cet4-abc/2026-11.json' },
    ]);
    expect(filterBankLogFiles(files, bankLogPathPrefix('admin', 'jlpt-n5n4'))).toEqual([
      { path: 'logs/admin-jlpt-n5n4-abc/2026-12.json' },
    ]);
    expect(filterBankLogFiles(files, null)).toHaveLength(files.length);
  });

  it('ProfileStore 实际使用按词库加前缀的 writerId，设备 ID 仍然共用', () => {
    const values = new Map<string, string>();
    const localStorageMock: Storage = {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => [...values.keys()][index] ?? null,
      removeItem: (key) => {
        values.delete(key);
      },
      setItem: (key, value) => {
        values.set(key, value);
      },
    };
    vi.stubGlobal('localStorage', localStorageMock);
    try {
      const owner = 'crisw2008';
      const deviceKey = `${STORAGE_KEYS.deviceAdmin}:admin:${owner}`;
      values.set(deviceKey, 'device-1');
      const base = {
        words: [makeWord('w1')],
        actorRole: 'admin' as Role,
        repoRole: 'admin' as Role,
        owner,
        adminRepo: 'admin-repo',
        learnerRepo: 'learner-repo',
        token: 'test-token',
        canLearn: true,
        canWrite: true,
        autoPlan: false,
      };
      const cet4 = new ProfileStore({ ...base, bankId: 'cet4' });
      const jlpt = new ProfileStore({ ...base, bankId: 'jlpt-n5n4' });
      const legacy = new ProfileStore(base);
      expect(cet4.writerId).toBe('admin-cet4-device-1');
      expect(jlpt.writerId).toBe('admin-jlpt-n5n4-device-1');
      expect(legacy.writerId).toBe('admin-device-1');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
