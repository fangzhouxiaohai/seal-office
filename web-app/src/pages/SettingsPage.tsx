import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { Account } from '../auth/AuthContext';
import { Icon } from '../components/Icon';
import { useCloud } from '../cloud/CloudContext';
import { apiJson, errorMessage } from '../services/api';
import { formatBytes, formatDateTime } from '../lib/format';

type SectionKey =
  | 'profile'
  | 'security'
  | 'space'
  | 'appearance'
  | 'language'
  | 'shortcuts'
  | 'notify'
  | 'ai'
  | 'privacy'
  | 'help'
  | 'update';

const SECTIONS: Array<{ group: string; items: Array<{ key: SectionKey; label: string; icon: string }> }> = [
  {
    group: '账号',
    items: [
      { key: 'profile', label: '个人信息', icon: 'user' },
      { key: 'security', label: '账号与安全', icon: 'lock' },
      { key: 'space', label: '云空间与会员', icon: 'cloud' },
    ],
  },
  {
    group: '偏好',
    items: [
      { key: 'appearance', label: '外观与界面', icon: 'palette' },
      { key: 'language', label: '语言与区域', icon: 'globe' },
      { key: 'shortcuts', label: '快捷键', icon: 'keyboard' },
      { key: 'notify', label: '消息通知', icon: 'bell' },
      { key: 'ai', label: 'AI 与智能服务', icon: 'sparkle' },
      { key: 'privacy', label: '隐私与数据', icon: 'shield' },
    ],
  },
  {
    group: '帮助',
    items: [
      { key: 'help', label: '帮助手册', icon: 'help' },
      { key: 'update', label: '版本信息', icon: 'refresh' },
    ],
  },
];

const SECTION_TITLES: Record<SectionKey, { title: string; sub: string }> = {
  profile: { title: '个人信息', sub: '账号手机号、实名状态与当前套餐' },
  security: { title: '账号与安全', sub: '登录密码、会话与退出登录' },
  space: { title: '云空间与会员', sub: '云空间用量、开通状态与会员权益' },
  appearance: { title: '外观与界面', sub: '主题色、动效与编辑协作偏好，保存在当前浏览器' },
  language: { title: '语言与区域', sub: '界面语言与日期时间格式' },
  shortcuts: { title: '快捷键', sub: '网页版常用快捷键，避开浏览器保留快捷键' },
  notify: { title: '消息通知', sub: '协作与评论提醒方式' },
  ai: { title: 'AI 与智能服务', sub: '海豹 AI 账号要求与入口' },
  privacy: { title: '隐私与数据', sub: '端到端加密说明与数据控制' },
  help: { title: '帮助手册', sub: '使用指南与常见问题' },
  update: { title: '版本信息', sub: '网页版无需安装，刷新即最新版本' },
};

const BRAND_SWATCHES = ['#2b6cf6', '#00a870', '#ed7b2f', '#7a5cf5', '#e34d59', '#2f95c9'];

interface Prefs {
  brand: string;
  reduceMotion: boolean;
  autosaveHint: boolean;
}

const PREF_KEY = 'seal-web-prefs';

function loadPrefs(): Prefs {
  const base: Prefs = { brand: '#2b6cf6', reduceMotion: false, autosaveHint: true };
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      brand: typeof parsed.brand === 'string' && BRAND_SWATCHES.includes(parsed.brand) ? parsed.brand : base.brand,
      reduceMotion: parsed.reduceMotion === true,
      autosaveHint: parsed.autosaveHint !== false,
    };
  } catch {
    return base;
  }
}

function maskPhone(phone: string | undefined): string {
  if (!phone) return '未绑定';
  if (phone.includes('*')) return phone;
  return phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
}

function Switch({ on, onToggle, label, disabled }: { on: boolean; onToggle: () => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={'switch' + (on ? ' on' : '')} onClick={onToggle} disabled={disabled} />;
}

function PasswordDialog({ account, onClose, onSuccess }: { account: Account; onClose: () => void; onSuccess: (message: string) => void }) {
  const { sendCode, refreshAccount } = useAuth();
  const [method, setMethod] = useState<'current' | 'code'>(account.hasPassword ? 'current' : 'code');
  const [currentPassword, setCurrentPassword] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
  }, []);

  useEffect(() => {
    if (!countdown) return;
    timerRef.current = window.setInterval(() => {
      setCountdown((n) => {
        if (n <= 1) {
          if (timerRef.current) window.clearInterval(timerRef.current);
          return 0;
        }
        return n - 1;
      });
    }, 1000);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, [countdown > 0]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const requestCode = async () => {
    if (sending || countdown > 0) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const retry = await sendCode(account.phone, 'password');
      setCountdown(Math.max(1, retry || 60));
      setNotice('验证码已发送到绑定手机号');
    } catch (sendError) {
      setError(errorMessage(sendError));
    } finally {
      setSending(false);
    }
  };

  const submit = async () => {
    if (busy) return;
    setError('');
    if ([...password].length < 15 || [...password].length > 128) {
      setError('新密码须为 15–128 个字符，可使用中文、空格和符号');
      return;
    }
    if (password !== confirm) {
      setError('两次输入的新密码不一致');
      return;
    }
    if (method === 'current' && !currentPassword) {
      setError('请输入当前密码');
      return;
    }
    if (method === 'code' && !code.trim()) {
      setError('请输入短信验证码');
      return;
    }
    setBusy(true);
    try {
      const body = method === 'current'
        ? { password, currentPassword }
        : { password, code: code.trim() };
      await apiJson<{ account?: Account; otherSessionsRevoked?: boolean }>('/auth/password', { method: 'POST', body });
      await refreshAccount();
      onSuccess('密码已更新，其他设备的登录会话已退出');
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mask" role="dialog" aria-modal="true" aria-label={account.hasPassword ? '修改密码' : '设置密码'} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal modal-sm">
        <div className="modal-head">
          <h2>{account.hasPassword ? '修改登录密码' : '设置登录密码'}</h2>
          <button className="x" type="button" onClick={onClose} disabled={busy} aria-label="关闭"><Icon name="close" size={17} /></button>
        </div>
        <div className="modal-body">
          {error ? <div className="form-error" role="alert">{error}</div> : null}
          {notice ? <div className="form-notice" role="status">{notice}</div> : null}
          {account.hasPassword ? (
            <div className="wfilters" style={{ marginBottom: 12, padding: 0 }}>
              <button type="button" className={'pill' + (method === 'current' ? ' blue' : ' gray')} onClick={() => { setMethod('current'); setError(''); }}>验证当前密码</button>
              <button type="button" className={'pill' + (method === 'code' ? ' blue' : ' gray')} onClick={() => { setMethod('code'); setError(''); }}>使用短信验证码</button>
            </div>
          ) : null}
          {method === 'current' ? (
            <label className="field">
              <span>当前密码</span>
              <input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            </label>
          ) : (
            <label className="field">
              <span>短信验证码（发送至 {maskPhone(account.phone)}）</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={code} inputMode="numeric" maxLength={6} autoComplete="one-time-code" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                <button className="btn btn-outline btn-sm" type="button" style={{ flex: 'none', height: 38 }} onClick={() => void requestCode()} disabled={sending || countdown > 0}>
                  {sending ? '发送中…' : countdown > 0 ? countdown + 's 后重发' : '获取验证码'}
                </button>
              </div>
            </label>
          )}
          <label className="field">
            <span>新密码（15–128 个字符）</span>
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="可使用中文、空格和符号" />
          </label>
          <label className="field">
            <span>确认新密码</span>
            <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
          </label>
          <p className="single-meta" style={{ marginBottom: 0 }}>修改密码后，除当前设备外的其他登录会话将全部退出。</p>
        </div>
        <div className="modal-foot">
          <span className="sp" />
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn btn-primary" type="button" onClick={() => void submit()} disabled={busy}>{busy ? '保存中…' : '确认修改'}</button>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { account, user, updateAccount, logout } = useAuth();
  const { status: cloudStatus, usage, quota, docs, enableSpace, error: cloudError } = useCloud();
  const navigate = useNavigate();
  const [section, setSection] = useState<SectionKey>('profile');
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [toast, setToast] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [autosaveBusy, setAutosaveBusy] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [notifyPermission, setNotifyPermission] = useState<string>(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));

  useEffect(() => {
    document.documentElement.style.setProperty('--brand', prefs.brand);
    document.documentElement.dataset.reduceMotion = prefs.reduceMotion ? 'true' : 'false';
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }, [prefs]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleAutosave = async () => {
    if (!account || autosaveBusy) return;
    const next = !account.autosave;
    setAutosaveBusy(true);
    try {
      const result = await apiJson<{ autosave: boolean }>('/space/autosave', { method: 'POST', body: { enabled: next } });
      updateAccount({ ...account, autosave: result.autosave });
      showToast(result.autosave ? '已开启自动保存到云端' : '已关闭自动保存到云端');
    } catch (toggleError) {
      showToast(errorMessage(toggleError));
    } finally {
      setAutosaveBusy(false);
    }
  };

  const handleEnableCloud = async () => {
    if (enabling) return;
    setEnabling(true);
    try {
      await enableSpace();
      showToast('云空间已开通');
    } catch (enableError) {
      showToast(errorMessage(enableError));
    } finally {
      setEnabling(false);
    }
  };

  const requestNotify = async () => {
    if (typeof Notification === 'undefined') {
      showToast('当前浏览器不支持系统通知');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotifyPermission(permission);
      showToast(permission === 'granted' ? '浏览器通知已开启' : '未获得浏览器通知权限');
    } catch {
      showToast('无法请求通知权限，请检查浏览器设置');
    }
  };

  const usedBytes = usage || account?.used || 0;
  const quotaBytes = quota || account?.quota || 0;
  const percent = quotaBytes > 0 ? Math.min(100, Math.round((usedBytes / quotaBytes) * 100)) : 0;
  const vip = account?.vip;
  const head = SECTION_TITLES[section];

  return (
    <div className="set-body">
      <aside className="set-nav">
        <div className="set-user">
          <span className="wavatar" style={{ margin: 0, width: 38, height: 38, fontSize: 14 }}>
            {user?.initial ?? '海'}
          </span>
          <div>
            <b>{user?.name ?? '海豹用户'}</b>
            <small>{maskPhone(account?.phone)} · {user?.plan ?? '个人版'}</small>
          </div>
        </div>
        {SECTIONS.map((g) => (
          <div key={g.group}>
            <div className="set-group">{g.group}</div>
            {g.items.map((item) => (
              <button key={item.key} type="button" className={'set-item' + (section === item.key ? ' active' : '')} onClick={() => setSection(item.key)}>
                <Icon name={item.icon} size={17} />
                {item.label}
              </button>
            ))}
          </div>
        ))}
      </aside>

      <main className="set-panel">
        <div className="set-head">
          <h1>{head.title}</h1>
          <p>{head.sub}</p>
        </div>
        <div className="set-content">
          {!account ? (
            <div className="set-sec"><p className="single-meta">正在恢复账号信息…</p></div>
          ) : section === 'profile' ? (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>账号名称</b>
                  <small>{user?.name ?? '海豹用户'}</small>
                </div>
                <span className="pill gray">网页版</span>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>绑定手机号</b>
                  <small>{maskPhone(account.phone)}</small>
                </div>
                <span className={'pill ' + (account.identityVerified ? 'green' : 'gray')}>{account.identityVerified ? '已完成手机号验证' : '未完成手机号验证'}</span>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>登录密码</b>
                  <small>{account.hasPassword ? '已设置登录密码，可使用手机号 + 密码登录' : '尚未设置登录密码，当前使用短信验证码登录'}</small>
                </div>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => setPasswordOpen(true)}>
                  {account.hasPassword ? '修改密码' : '设置密码'}
                </button>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>当前套餐</b>
                  <small>
                    {vip?.active
                      ? (vip.planName || vip.badgeName || 'VIP 会员') + (vip.expiresAt ? ' · 有效期至 ' + formatDateTime(vip.expiresAt) : '')
                      : '个人版'}
                  </small>
                </div>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => setSection('space')}>查看权益</button>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>退出登录</b>
                  <small>退出后当前浏览器会话立即失效，需要重新验证身份</small>
                </div>
                <button className="btn btn-danger btn-sm" type="button" onClick={() => void handleLogout()}>
                  退出登录
                </button>
              </div>
            </div>
          ) : section === 'security' ? (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>登录密码</b>
                  <small>{account.hasPassword ? '已设置密码。建议使用 15 位以上的长密码，可使用中文与符号。' : '尚未设置密码。设置后可以使用手机号和密码登录。'}</small>
                </div>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => setPasswordOpen(true)}>
                  {account.hasPassword ? '修改密码' : '设置密码'}
                </button>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>登录会话</b>
                  <small>会话保存在当前浏览器的会话存储中，关闭标签页后自动失效；修改密码后其他设备会话会被撤销。</small>
                </div>
                <span className="pill green">当前设备已登录</span>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>退出当前账号</b>
                  <small>退出登录并返回登录页</small>
                </div>
                <button className="btn btn-danger btn-sm" type="button" onClick={() => void handleLogout()}>
                  退出登录
                </button>
              </div>
            </div>
          ) : section === 'space' ? (
            <>
              <div className="set-sec">
                <div className="sec-title">云空间</div>
                <div className="row-set">
                  <div className="lab">
                    <b>开通状态</b>
                    <small>
                      {account.enabled
                        ? '已开通云空间，云文档使用端到端加密存储'
                        : cloudStatus === 'locked'
                          ? '尚未开通云空间，开通后可新建、导入和同步文档'
                          : '正在读取云空间状态…'}
                    </small>
                  </div>
                  {account.enabled ? (
                    <span className="pill green">已开通</span>
                  ) : (
                    <button className="btn btn-primary btn-sm" type="button" onClick={() => void handleEnableCloud()} disabled={enabling}>
                      {enabling ? '开通中…' : '开通云空间'}
                    </button>
                  )}
                </div>
                <div className="row-set">
                  <div className="lab">
                    <b>存储用量</b>
                    <small>{formatBytes(usedBytes)} / {quotaBytes ? formatBytes(quotaBytes) : '—'}（{percent}%），共 {docs.length} 个云文档</small>
                    <div className="bar" style={{ marginTop: 8, maxWidth: 320 }}><i style={{ width: percent + '%' }} /></div>
                  </div>
                </div>
                {cloudStatus === 'error' ? <div className="form-error" role="alert">云空间同步失败：{cloudError || '请稍后重试'}</div> : null}
                <div className="row-set">
                  <div className="lab">
                    <b>自动保存到云端</b>
                    <small>开启后在编辑器中实时保存更改；关闭后仅保留手动 Ctrl/⌘ + S 保存。</small>
                  </div>
                  <Switch on={Boolean(account.autosave)} onToggle={() => void handleAutosave()} label="自动保存到云端" disabled={autosaveBusy || !account.enabled} />
                </div>
              </div>
              <div className="set-sec">
                <div className="sec-title">会员权益</div>
                <div className="row-set">
                  <div className="lab">
                    <b>{vip?.active ? (vip.planName || 'VIP 会员') : '个人版'}</b>
                    <small>
                      {vip?.active
                        ? [
                            vip.badgeName ? vip.badgeName : '',
                            vip.expiresAt ? '有效期至 ' + formatDateTime(vip.expiresAt) : '长期有效',
                            vip.overBytes ? '已超出套餐云空间额度' : '',
                            vip.graceDaysLeft && vip.graceDaysLeft > 0 ? '宽限期剩余 ' + vip.graceDaysLeft + ' 天' : '',
                          ].filter(Boolean).join(' · ')
                        : '开通 VIP 可获得更大云空间与更高的 AI 每日可用额度'}
                    </small>
                  </div>
                  <span className={'pill ' + (vip?.active ? 'green' : 'gray')}>{vip?.active ? '生效中' : '未开通'}</span>
                </div>
                {vip?.active ? (
                  <div className="row-set">
                    <div className="lab">
                      <b>AI 每日额度</b>
                      <small>当前套餐的 AI 使用状态可在海豹 AI 页面查看</small>
                    </div>
                    <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/ai')}>前往海豹 AI</button>
                  </div>
                ) : null}
              </div>
            </>
          ) : section === 'appearance' ? (
            <>
              <div className="set-sec">
                <div className="sec-title">主题模式</div>
                <div className="theme-opts">
                  <button type="button" className="theme-opt active">
                    <div className="theme-prev light" />
                    浅色
                  </button>
                  <button type="button" className="theme-opt" disabled style={{ opacity: 0.5, cursor: 'not-allowed' }}>
                    <div className="theme-prev dark" />
                    深色（即将支持）
                  </button>
                </div>
                <p className="single-meta" style={{ marginTop: 10, marginBottom: 0 }}>网页版当前提供浅色主题，深色主题将在后续版本提供。</p>
              </div>
              <div className="set-sec">
                <div className="row-set">
                  <div className="lab">
                    <b>主题色</b>
                    <small>用于按钮、选中状态与链接，文档类型仍保留各自标识色</small>
                  </div>
                  <div className="swatches">
                    {BRAND_SWATCHES.map((c) => (
                      <button key={c} type="button" className={'swatch' + (prefs.brand === c ? ' on' : '')} style={{ background: c }} onClick={() => setPrefs((p) => ({ ...p, brand: c }))} aria-label={'主题色 ' + c} />
                    ))}
                  </div>
                </div>
                <div className="row-set">
                  <div className="lab">
                    <b>减少动效</b>
                    <small>关闭页面与面板动画，适合低性能设备或远程办公</small>
                  </div>
                  <Switch on={prefs.reduceMotion} onToggle={() => setPrefs((p) => ({ ...p, reduceMotion: !p.reduceMotion }))} label="减少动效" />
                </div>
              </div>
              <div className="set-sec">
                <div className="sec-title">编辑与协作</div>
                <div className="row-set">
                  <div className="lab">
                    <b>自动保存到云端</b>
                    <small>同步到账号设置，登录任意设备均生效</small>
                  </div>
                  <Switch on={Boolean(account.autosave)} onToggle={() => void handleAutosave()} label="自动保存到云端" disabled={autosaveBusy || !account.enabled} />
                </div>
                <div className="row-set">
                  <div className="lab">
                    <b>显示他人光标与选区</b>
                    <small>多人实时协作光标将在后续版本提供，当前为单人编辑模式</small>
                  </div>
                  <Switch on={prefs.autosaveHint} onToggle={() => setPrefs((p) => ({ ...p, autosaveHint: !p.autosaveHint }))} label="显示他人光标与选区" />
                </div>
              </div>
              <p className="single-meta">外观偏好保存在当前浏览器中，重新打开页面后自动恢复。</p>
            </>
          ) : section === 'language' ? (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>界面语言</b>
                  <small>当前网页版仅提供简体中文界面</small>
                </div>
                <span className="pill gray">简体中文</span>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>日期与时间</b>
                  <small>按当前浏览器所在时区与区域格式显示</small>
                </div>
                <span className="pill gray">{Intl.DateTimeFormat().resolvedOptions().timeZone || '本地时区'}</span>
              </div>
            </div>
          ) : section === 'shortcuts' ? (
            <div className="set-sec">
              {[
                ['全局搜索', 'Ctrl / ⌘ + K'],
                ['保存当前文档', 'Ctrl / ⌘ + S'],
                ['关闭弹层 / 退出放映', 'Esc'],
                ['放映切换下一页', '→ / 空格'],
                ['放映切换上一页', '←'],
                ['单元格确认并下移', 'Enter'],
              ].map(([label, key]) => (
                <div className="row-set" key={label}>
                  <div className="lab"><b>{label}</b></div>
                  <span className="pill gray">{key}</span>
                </div>
              ))}
            </div>
          ) : section === 'notify' ? (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>浏览器通知权限</b>
                  <small>用于接收协作、评论与分享提醒（需在浏览器弹窗中允许）</small>
                </div>
                {notifyPermission === 'granted' ? (
                  <span className="pill green">已允许</span>
                ) : (
                  <button className="btn btn-outline btn-sm" type="button" onClick={() => void requestNotify()}>
                    {notifyPermission === 'denied' ? '已被浏览器拒绝' : '请求通知权限'}
                  </button>
                )}
              </div>
              <p className="single-meta">协作与评论提醒功能将在后续版本开放，当前不发送系统通知。</p>
            </div>
          ) : section === 'ai' ? (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>海豹 AI</b>
                  <small>AI 模型配置与密钥由服务端安全管理；使用前需登录并完成手机号验证。</small>
                </div>
                <button className="btn btn-primary btn-sm" type="button" onClick={() => navigate('/ai')}>
                  打开海豹 AI
                </button>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>手机号验证状态</b>
                  <small>{account.identityVerified ? '已完成手机号验证，可使用海豹 AI' : '尚未完成手机号验证，请使用手机号短信验证码登录后再使用'}</small>
                </div>
                <span className={'pill ' + (account.identityVerified ? 'green' : 'gray')}>{account.identityVerified ? '已验证' : '未验证'}</span>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>当前套餐</b>
                  <small>{vip?.active ? (vip.planName || 'VIP 会员') + ' 可使用更高每日额度' : '个人版使用每日免费额度，具体额度以海豹 AI 页面提示为准'}</small>
                </div>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => setSection('space')}>查看套餐</button>
              </div>
            </div>
          ) : section === 'privacy' ? (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>端到端加密</b>
                  <small>云文档的文件名、元数据与内容均在本机浏览器加密后上传，服务器仅保存密文；解密密钥由云空间根密钥封装。</small>
                </div>
                <span className="pill green">AES-256-GCM</span>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>本地数据</b>
                  <small>登录会话仅保存在当前标签页会话存储；AI 会话历史与外观偏好保存在当前浏览器本地存储。</small>
                </div>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => { try { localStorage.removeItem('seal-web-ai-sessions'); showToast('已清除本机 AI 会话历史'); } catch { showToast('清除失败'); } }}>
                  清除 AI 会话
                </button>
              </div>
              <div className="row-set">
                <div className="lab">
                  <b>云文档数据</b>
                  <small>可在首页将文档移入回收站或彻底删除，彻底删除后不可恢复。</small>
                </div>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/home')}>管理我的文档</button>
              </div>
            </div>
          ) : (
            <div className="set-sec">
              <div className="row-set">
                <div className="lab">
                  <b>{head.title}</b>
                  <small>{head.sub}</small>
                </div>
                {section === 'update' ? <span className="pill green">网页版 · 已是最新</span> : <span className="pill gray">网页版</span>}
              </div>
              {section === 'help' ? (
                <div className="row-set">
                  <div className="lab">
                    <b>快速上手</b>
                    <small>首页可新建或导入 Word、表格、演示与 PDF 文档；编辑器支持自动保存、重命名、分享与导出；模板库可一键创建常用文档。</small>
                  </div>
                </div>
              ) : null}
              {section === 'update' ? (
                <div className="row-set">
                  <div className="lab">
                    <b>登录状态</b>
                    <small>网页版无需安装，刷新页面即可获得最新版本；退出登录后需重新验证身份</small>
                  </div>
                  <button className="btn btn-danger btn-sm" type="button" onClick={() => void handleLogout()}>退出登录</button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </main>
      {passwordOpen && account ? (
        <PasswordDialog
          account={account}
          onClose={() => setPasswordOpen(false)}
          onSuccess={(message) => { setPasswordOpen(false); showToast(message); }}
        />
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}