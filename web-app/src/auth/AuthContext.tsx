import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { apiJson, setApiSession } from '../services/api';
import { randomId } from '../lib/crypto';

export interface VipStatus {
  active: boolean;
  status?: string;
  used?: number;
  quota?: number;
  planCode?: string;
  planName?: string;
  expiresAt?: number | null;
  badgeName?: string | null;
  badgeStyle?: string | null;
  graceUntil?: number;
  graceDaysLeft?: number;
  overBytes?: boolean;
}

export interface Account {
  id: string;
  phone: string;
  identityVerified: boolean;
  identityMethod?: string;
  hasPassword: boolean;
  enabled: boolean;
  autosave: boolean;
  keyRevision: number;
  used: number;
  quota: number;
  vip: VipStatus;
  agreementVersion: string;
}

export interface WebUser {
  name: string;
  initial: string;
  phone: string;
  plan: string;
}

interface LoginResponse {
  token: string;
  account: Account;
}

interface AuthContextValue {
  account: Account | null;
  user: WebUser | null;
  ready: boolean;
  loginWithCode: (phone: string, code: string) => Promise<Account>;
  loginWithPassword: (phone: string, password: string) => Promise<Account>;
  sendCode: (phone: string, purpose?: string) => Promise<number>;
  refreshAccount: () => Promise<Account | null>;
  updateAccount: (account: Account) => void;
  logout: () => Promise<void>;
}

const TOKEN_KEY = 'seal-web-session-token';
const DEVICE_KEY = 'seal-web-device-id';

function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 隐私模式忽略 */
  }
}

function deviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const next = randomId();
    localStorage.setItem(DEVICE_KEY, next);
    return next;
  } catch {
    return randomId();
  }
}

function deviceName(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '浏览器';
  return '海豹办公网页版 · ' + browser;
}

function deriveUser(account: Account | null): WebUser | null {
  if (!account) return null;
  return {
    name: '海豹用户',
    initial: '海',
    phone: account.phone,
    plan: account.vip?.active && account.vip.planName ? account.vip.planName : '个人版',
  };
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);
  const unauthorizedRef = useRef<() => void>(() => {});

  unauthorizedRef.current = () => {
    writeToken(null);
    setAccount(null);
  };

  // 同步注入令牌读取与 401 清理，确保子组件首次请求前已生效。
  setApiSession(readToken, () => unauthorizedRef.current());

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!readToken()) {
        if (alive) setReady(true);
        return;
      }
      try {
        const me = await apiJson<Account>('/me', { skipAuthRedirect: true });
        if (alive) setAccount(me);
      } catch {
        writeToken(null);
        if (alive) setAccount(null);
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const finishLogin = useCallback((response: LoginResponse) => {
    if (!response?.token || !response.account) throw new Error('登录响应无效，请稍后重试');
    writeToken(response.token);
    setAccount(response.account);
    return response.account;
  }, []);

  const loginWithCode = useCallback(async (phone: string, code: string) => {
    const response = await apiJson<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { phone, code, deviceId: deviceId(), deviceName: deviceName() },
      auth: false,
      skipAuthRedirect: true,
    });
    return finishLogin(response);
  }, [finishLogin]);

  const loginWithPassword = useCallback(async (phone: string, password: string) => {
    const response = await apiJson<LoginResponse>('/auth/password-login', {
      method: 'POST',
      body: { phone, password, deviceId: deviceId(), deviceName: deviceName() },
      auth: false,
      skipAuthRedirect: true,
    });
    return finishLogin(response);
  }, [finishLogin]);

  const sendCode = useCallback(async (phone: string, purpose = 'login') => {
    const result = await apiJson<{ sent: boolean; retryAfter?: number }>('/auth/code', {
      method: 'POST',
      body: { phone, purpose },
      auth: purpose !== 'login',
    });
    return typeof result?.retryAfter === 'number' ? result.retryAfter : 60;
  }, []);

  const refreshAccount = useCallback(async (): Promise<Account | null> => {
    if (!readToken()) return null;
    try {
      const me = await apiJson<Account>('/me');
      setAccount(me);
      return me;
    } catch {
      return null;
    }
  }, []);

  const updateAccount = useCallback((next: Account) => setAccount(next), []);

  const logout = useCallback(async () => {
    try {
      if (readToken()) await apiJson('/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } catch {
      /* 即使网络失败也清理本地会话 */
    } finally {
      writeToken(null);
      setAccount(null);
    }
  }, []);

  const user = useMemo(() => deriveUser(account), [account]);
  const value = useMemo(() => ({
    account, user, ready, loginWithCode, loginWithPassword, sendCode, refreshAccount, updateAccount, logout,
  }), [account, user, ready, loginWithCode, loginWithPassword, sendCode, refreshAccount, updateAccount, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}
