import { STORAGE_KEYS } from './constants';
import type { Role } from './types';

export interface StoredConnection {
  role: Role;
  owner: string;
  adminRepo: string;
  learnerRepo: string;
  token: string;
}

export type ThemeChoice = 'system' | 'light' | 'dark';

export const ROLE_LABEL: Record<Role, string> = {
  admin: '哥哥（管理员）',
  learner: '弟弟（学习者）',
};

export const ROLE_SHORT_LABEL: Record<Role, string> = {
  admin: '哥哥',
  learner: '弟弟',
};

export function loadConnection(): StoredConnection | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(STORAGE_KEYS.connection);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredConnection>;
    if (
      (value.role === 'admin' || value.role === 'learner') &&
      typeof value.owner === 'string' &&
      typeof value.adminRepo === 'string' &&
      typeof value.learnerRepo === 'string' &&
      typeof value.token === 'string' &&
      value.owner &&
      value.adminRepo &&
      value.learnerRepo &&
      value.token
    ) {
      return {
        role: value.role,
        owner: value.owner,
        adminRepo: value.adminRepo,
        learnerRepo: value.learnerRepo,
        token: value.token,
      };
    }
  } catch {
    // fall through
  }
  localStorage.removeItem(STORAGE_KEYS.connection);
  return null;
}

export function saveConnection(connection: StoredConnection): void {
  localStorage.setItem(STORAGE_KEYS.connection, JSON.stringify(connection));
}

export function clearConnection(): void {
  localStorage.removeItem(STORAGE_KEYS.connection);
}

export function loadThemeChoice(): ThemeChoice {
  if (typeof localStorage === 'undefined') return 'system';
  const value = localStorage.getItem(STORAGE_KEYS.theme);
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function saveThemeChoice(theme: ThemeChoice): void {
  localStorage.setItem(STORAGE_KEYS.theme, theme);
}

export function systemTheme(): 'light' | 'dark' {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(theme: ThemeChoice, system = systemTheme()): void {
  const resolved = theme === 'system' ? system : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}
