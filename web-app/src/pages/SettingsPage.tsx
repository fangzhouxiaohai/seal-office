import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { Account } from '../auth/AuthContext';
import { Icon } from '../components/Icon';
import { useCloud } from '../cloud/CloudContext';
import { ApiError, apiJson, errorMessage } from '../services/api';
import qrcode from 'qrcode-generator';
import { formatDateTime, formatStorageMb, formatStorageSize } from '../lib/format';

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

interface VipPlan {
  id: string;
  code: string;
  name: string;
  priceCents: number;
  durationMonths: number;
  storageBytes: number;
  benefitAiText?: string;
  badgeName?: string;
  badgeStyle?: string;
}

interface PayChannel {
  channel: string;
  name: string;
  icon?: string;
}

interface CreatedOrder {
  orderId: string;
  channel: string;
  channelName?: string;
  amountCents: number;
  planName?: string;
  codeUrl?: string;
  payUrl?: string;
}

interface OrderInfo {
  id: string;
  status: string;
  planName?: string;
  amountCents?: number;
}

function formatPrice(cents: number): string {
  const value = Number(cents) / 100;
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function PayQr({ value }: { value: string }) {
  const model = useMemo(() => {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      let d = '';
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (qr.isDark(row, col)) d += 'M' + col + ',' + row + 'h1v1h-1z';
        }
      }
      return { count, d };
    } catch {
      return null;
    }
  }, [value]);
  if (!model || !model.d) return <div className="pay-qr-missing">二维码生成失败，请重新下单</div>;
  return (
    <div className="pay-qr-wrap">
      <svg viewBox={'0 0 ' + model.count + ' ' + model.count} role="img" aria-label="微信支付二维码" shapeRendering="crispEdges">
        <rect width={model.count} height={model.count} fill="#fff" />
        <path d={model.d} fill="#111827" />
      </svg>
    </div>
  );
}

function PaymentDialog({ order, onClose, onPaid }: { order: CreatedOrder; onClose: () => void; onPaid: (order: CreatedOrder) => void }) {
  const [state, setState] = useState<'pending' | 'paid' | 'failed' | 'timeout'>('pending');
  const [message, setMessage] = useState('');
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  useEffect(() => {
    if (!order.orderId || (!order.codeUrl && !order.payUrl)) {
      setState('failed');
      setMessage('支付参数缺失，请关闭窗口后重新下单');
      return;
    }
    let stopped = false;
    let timer: number | null = null;
    const started = Date.now();
    const poll = async () => {
      if (stopped) return;
      try {
        const info = await apiJson<OrderInfo>('/vip/orders/' + encodeURIComponent(order.orderId), { skipAuthRedirect: true });
        if (stopped) return;
        if (info.status === 'paid') {
          stopped = true;
          setState('paid');
          onPaidRef.current(order);
          return;
        }
        if (info.status === 'failed' || info.status === 'closed' || info.status === 'refunded') {
          stopped = true;
          setState('failed');
          setMessage(info.status === 'closed' ? '订单已关闭，请重新下单' : '支付未完成，请重新下单');
          return;
        }
      } catch (pollError) {
        if (stopped) return;
        if (pollError instanceof ApiError && pollError.status === 404) {
          stopped = true;
          setState('failed');
          setMessage('订单不存在或已失效，请重新下单');
          return;
        }
        /* 网络抖动时继续轮询 */
      }
      if (Date.now() - started > 10 * 60 * 1000) {
        stopped = true;
        setState('timeout');
        setMessage('支付确认超时。如已完成付款，请稍后刷新会员状态。');
        return;
      }
      timer = window.setTimeout(() => void poll(), 2000);
    };
    void poll();
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [order]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const wechat = order.channel === 'wechat' && Boolean(order.codeUrl);
  const alipay = order.channel === 'alipay' && Boolean(order.payUrl);
  return (
    <div className="mask" role="dialog" aria-modal="true" aria-label="会员支付" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-sm pay-modal">
        <div className="modal-head">
          <h2>{state === 'paid' ? '开通成功' : '会员支付'}</h2>
          <button className="x" type="button" onClick={onClose} aria-label="关闭"><Icon name="close" size={17} /></button>
        </div>
        <div className="modal-body">
          <div className="pay-summary">
            <div>
              <b>{order.planName || 'VIP 会员'}</b>
              <small>{order.channelName || (order.channel === 'wechat' ? '微信支付' : '支付宝')}</small>
            </div>
            <strong>¥{formatPrice(order.amountCents)}</strong>
          </div>
          {state === 'paid' ? (
            <div className="pay-result success" role="status">
              <span className="pay-ok"><Icon name="sparkle" size={20} /></span>
              <b>会员权益已生效</b>
              <p>云空间与 AI 可用量已更新，现在可以继续使用。</p>
              <button className="btn btn-primary" type="button" onClick={onClose}>完成</button>
            </div>
          ) : state === 'failed' || state === 'timeout' ? (
            <>
              <div className="form-error" role="alert">{message || '支付未完成，请重新下单'}</div>
              <p className="single-meta" style={{ marginBottom: 0 }}>订单未支付不会扣款，可关闭窗口后重新选择套餐发起支付。</p>
            </>
          ) : (
            <>
              {wechat ? (
                <>
                  <p className="pay-tip">请使用微信扫一扫，扫描下方二维码完成支付</p>
                  <div className="pay-qr-box"><PayQr value={order.codeUrl || ''} /></div>
                </>
              ) : alipay ? (
                <>
                  <p className="pay-tip">请在新打开的支付宝页面完成付款</p>
                  <div className="pay-alipay">
                    <a className="btn btn-primary" href={order.payUrl} target="_blank" rel="noopener noreferrer">前往支付宝付款</a>
                    <span className="single-meta">如未自动打开支付页面，请点击上方按钮。</span>
                  </div>
                </>
              ) : (
                <div className="form-error" role="alert">支付参数缺失，请关闭窗口后重新下单</div>
              )}
              <div className="pay-wait" role="status">
                <span className="cloud-spin" aria-hidden="true" />
                等待支付结果，支付完成后会自动开通…
              </div>
            </>
          )}
          <p className="pay-order-id">订单号：{order.orderId || '—'}</p>
        </div>
        <div className="modal-foot">
          <span className="sp" />
          <button className="btn btn-ghost" type="button" onClick={onClose}>{state === 'paid' ? '关闭' : '取消支付'}</button>
        </div>
      </div>
    </div>
  );
}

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
  const { account, user, updateAccount, logout, refreshAccount } = useAuth();
  const { status: cloudStatus, usage, quota, docs, enableSpace, error: cloudError, refreshQuiet } = useCloud();
  const navigate = useNavigate();
  const [section, setSection] = useState<SectionKey>('profile');
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [toast, setToast] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [autosaveBusy, setAutosaveBusy] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [notifyPermission, setNotifyPermission] = useState<string>(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [vipPlans, setVipPlans] = useState<VipPlan[]>([]);
  const [vipPlansLoading, setVipPlansLoading] = useState(false);
  const [vipPlansError, setVipPlansError] = useState('');
  const [payChannels, setPayChannels] = useState<PayChannel[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedChannel, setSelectedChannel] = useState('');
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [payOrder, setPayOrder] = useState<CreatedOrder | null>(null);

  useEffect(() => {
    document.documentElement.style.setProperty('--brand', prefs.brand);
    document.documentElement.dataset.reduceMotion = prefs.reduceMotion ? 'true' : 'false';
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }, [prefs]);

  useEffect(() => {
    if (section !== 'space') return;
    let alive = true;
    setVipPlansLoading(true);
    setVipPlansError('');
    (async () => {
      try {
        const [plansRes, channelsRes] = await Promise.all([
          apiJson<{ items?: VipPlan[]; benefitText?: string }>('/vip/plans', { auth: false, skipAuthRedirect: true }),
          apiJson<{ payEnabled?: boolean; channels?: PayChannel[] }>('/pay/channels', { auth: false, skipAuthRedirect: true }),
        ]);
        if (!alive) return;
        const items = Array.isArray(plansRes?.items) ? plansRes.items : [];
        setVipPlans(items);
        setSelectedPlanId((prev) => {
          if (prev && items.some((p) => p.id === prev)) return prev;
          const current = account?.vip?.active
            ? items.find((p) => p.code === account.vip?.planCode || p.name === account.vip?.planName)
            : undefined;
          return current?.id || items.find((p) => p.code === 'quarterly')?.id || items[0]?.id || '';
        });
        const list = channelsRes?.payEnabled && Array.isArray(channelsRes.channels) ? channelsRes.channels : [];
        setPayChannels(list);
        setSelectedChannel((prev) => (prev && list.some((c) => c.channel === prev) ? prev : (list[0]?.channel || '')));
      } catch (loadError) {
        if (alive) setVipPlansError(errorMessage(loadError));
      } finally {
        if (alive) setVipPlansLoading(false);
      }
    })();
    return () => { alive = false; };
    // 仅在进入云空间页或当前会员状态变化时重新加载套餐与通道
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, account?.vip?.active, account?.vip?.planCode, account?.vip?.planName]);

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

  const startPurchase = async () => {
    const plan = vipPlans.find((p) => p.id === selectedPlanId);
    if (!plan || !selectedChannel || orderBusy) return;
    setOrderBusy(true);
    setOrderError('');
    try {
      const created = await apiJson<CreatedOrder>('/vip/orders', {
        method: 'POST',
        body: { planId: plan.id, channel: selectedChannel },
      });
      if (!created || !created.orderId) throw new Error('订单创建失败，请稍后重试');
      setPayOrder(created);
    } catch (createError) {
      setOrderError(errorMessage(createError));
    } finally {
      setOrderBusy(false);
    }
  };

  const handleOrderPaid = async (order: CreatedOrder) => {
    await refreshAccount();
    try {
      await refreshQuiet();
    } catch {
      /* 云空间同步失败不影响已开通结果 */
    }
    showToast('支付成功，' + (order.planName || 'VIP 会员') + ' 已生效');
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
  const selectedPlan = vipPlans.find((p) => p.id === selectedPlanId) || null;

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
                    <small>{formatStorageSize(usedBytes)} / {quotaBytes ? formatStorageSize(quotaBytes) : '—'}（{percent}%），共 {docs.length} 个云文档</small>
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
                      <b>AI 每日可用量</b>
                      <small>当前套餐的 AI 剩余可用量可在海豹 AI 页面查看</small>
                    </div>
                    <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/ai')}>前往海豹 AI</button>
                  </div>
                ) : null}
              </div>
              <div className="set-sec">
                <div className="sec-title">开通会员</div>
                {vipPlansLoading ? (
                  <div className="vip-plans-state"><span className="cloud-spin" aria-hidden="true" /><span>正在加载套餐…</span></div>
                ) : vipPlansError ? (
                  <div className="form-error" role="alert">套餐加载失败：{vipPlansError}</div>
                ) : vipPlans.length === 0 ? (
                  <p className="single-meta" style={{ marginBottom: 0 }}>暂无可开通的 VIP 套餐，请稍后再试。</p>
                ) : (
                  <>
                    <div className="vip-plans">
                      {vipPlans.map((plan) => {
                        const selected = plan.id === selectedPlanId;
                        const current = Boolean(vip?.active && (vip.planCode === plan.code || vip.planName === plan.name));
                        return (
                          <button
                            key={plan.id}
                            type="button"
                            className={'vip-plan' + (selected ? ' selected' : '')}
                            onClick={() => setSelectedPlanId(plan.id)}
                            aria-pressed={selected}
                          >
                            <div className="vp-top">
                              <span className="vp-name">{plan.name}</span>
                              {current ? <span className="pill green">当前套餐</span> : null}
                              {plan.badgeName ? <span className="vp-badge">{plan.badgeName}</span> : null}
                            </div>
                            <div className="vp-price">
                              <strong>¥{formatPrice(plan.priceCents)}</strong>
                              <span>/ {plan.durationMonths} 个月</span>
                            </div>
                            <div className="vp-meta">
                              <span>云空间 {formatStorageMb(plan.storageBytes)}</span>
                              {plan.benefitAiText ? <span>{plan.benefitAiText}</span> : null}
                            </div>
                            <div className="vp-cta">{selected ? '已选择' : '选择此套餐'}</div>
                          </button>
                        );
                      })}
                    </div>
                    {payChannels.length > 0 ? (
                      <div className="vip-pay-bar">
                        <div className="vip-channels" role="radiogroup" aria-label="支付方式">
                          <span className="vip-pay-label">支付方式</span>
                          {payChannels.map((ch) => (
                            <button
                              key={ch.channel}
                              type="button"
                              role="radio"
                              aria-checked={selectedChannel === ch.channel}
                              className={'pay-ch' + (selectedChannel === ch.channel ? ' selected' : '')}
                              onClick={() => setSelectedChannel(ch.channel)}
                            >
                              <span className={'pay-ch-ic ' + ch.channel}>{ch.channel === 'wechat' ? '微' : '支'}</span>
                              {ch.name}
                            </button>
                          ))}
                        </div>
                        <button
                          className="btn btn-primary"
                          type="button"
                          onClick={() => void startPurchase()}
                          disabled={!selectedPlan || !selectedChannel || orderBusy}
                        >
                          {orderBusy
                            ? '正在创建订单…'
                            : selectedPlan
                              ? (vip?.active ? '立即续费' : '立即开通') + ' ¥' + formatPrice(selectedPlan.priceCents)
                              : '请选择套餐'}
                        </button>
                      </div>
                    ) : (
                      <p className="single-meta vip-no-pay">暂无可用的在线支付方式，套餐暂不支持在线开通，请稍后再试或联系管理员。</p>
                    )}
                    {orderError ? <div className="form-error" role="alert">{orderError}</div> : null}
                    {payChannels.length > 0 && selectedPlan ? (
                      <p className="single-meta vip-pay-note">
                        支付完成后会员权益自动生效，云空间与 AI 可用量同步更新；未支付的订单不会扣款。
                      </p>
                    ) : null}
                  </>
                )}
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
      {payOrder ? (
        <PaymentDialog
          order={payOrder}
          onClose={() => setPayOrder(null)}
          onPaid={(order) => void handleOrderPaid(order)}
        />
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}