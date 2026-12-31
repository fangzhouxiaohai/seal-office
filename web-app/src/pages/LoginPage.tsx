import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Icon } from '../components/Icon';
import { errorMessage } from '../services/api';

type LoginMode = 'code' | 'password';

export function LoginPage() {
  const { account, loginWithCode, loginWithPassword, sendCode } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<LoginMode>('code');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const rawReturn = params.get('returnTo');
  const returnTo = rawReturn && rawReturn.startsWith('/') && !rawReturn.startsWith('//') ? rawReturn : '/home';

  useEffect(() => {
    if (account) navigate(returnTo, { replace: true });
  }, [account, navigate, returnTo]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((n) => Math.max(0, n - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const validPhone = /^1[3-9]\d{9}$/.test(phone.trim());

  const onSendCode = async () => {
    if (sending || countdown > 0) return;
    if (!validPhone) {
      setError('请输入正确的 11 位手机号');
      return;
    }
    setError('');
    setNotice('');
    setSending(true);
    try {
      const retry = await sendCode(phone.trim(), 'login');
      setCountdown(Math.max(1, retry || 60));
      setNotice('验证码已发送，请注意查收短信');
    } catch (sendError) {
      setError(errorMessage(sendError));
    } finally {
      setSending(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!validPhone) {
      setError('请输入正确的 11 位手机号');
      return;
    }
    if (mode === 'code' && !/^\d{4,8}$/.test(code.trim())) {
      setError('请输入短信验证码');
      return;
    }
    if (mode === 'password' && !password) {
      setError('请输入登录密码');
      return;
    }
    if (!agreed) {
      setError('请先阅读并同意服务协议与隐私政策');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'code') await loginWithCode(phone.trim(), code.trim());
      else await loginWithPassword(phone.trim(), password);
      navigate(returnTo, { replace: true });
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-visual">
        <div className="login-brand">
          <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" />
          <b>海豹办公</b>
        </div>
        <div className="login-copy">
          <h1>在线文档与协作，在浏览器里即刻开始</h1>
          <p>文字、表格、演示、PDF 与海豹 AI 全部在线可用，登录后自动同步你的云文档。</p>
          <ul>
            <li>
              <Icon name="cloud" size={18} /> 云端自动保存，多设备同步
            </li>
            <li>
              <Icon name="share" size={18} /> 链接分享，端到端加密
            </li>
            <li>
              <Icon name="sparkle" size={18} /> 海豹 AI 写作、改写与总结
            </li>
          </ul>
        </div>
        <div className="login-art" aria-hidden="true">
          <div className="login-sheet s1">
            <span style={{ background: '#3a6ff7' }}>W</span>
            <i />
            <i />
            <i style={{ width: '62%' }} />
          </div>
          <div className="login-sheet s2">
            <span style={{ background: '#12a879' }}>S</span>
            <div className="mini-grid">
              {Array.from({ length: 12 }).map((_, i) => (
                <em key={i} />
              ))}
            </div>
          </div>
          <div className="login-sheet s3">
            <span style={{ background: '#ee8236' }}>P</span>
            <i />
            <i style={{ width: '70%' }} />
          </div>
        </div>
        <div className="login-foot">© 2026 海豹办公 · 网页版</div>
      </div>

      <div className="login-panel">
        <form className="login-card" onSubmit={submit} noValidate>
          <h2>登录海豹办公</h2>
          <p className="login-sub">使用手机号登录，登录后即可使用全部在线文档功能</p>

          <div className="login-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'code'} className={mode === 'code' ? 'active' : ''} onClick={() => { setMode('code'); setError(''); setNotice(''); }}>
              验证码登录
            </button>
            <button type="button" role="tab" aria-selected={mode === 'password'} className={mode === 'password' ? 'active' : ''} onClick={() => { setMode('password'); setError(''); setNotice(''); }}>
              密码登录
            </button>
          </div>

          <label className="login-field">
            <span>手机号</span>
            <div className="login-input">
              <span className="cc">+86</span>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                placeholder="请输入手机号"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                aria-label="手机号"
              />
            </div>
          </label>

          {mode === 'code' ? (
            <label className="login-field">
              <span>验证码</span>
              <div className="login-input">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="请输入短信验证码"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  aria-label="验证码"
                />
                <button type="button" className="send-code" disabled={countdown > 0 || sending} onClick={onSendCode}>
                  {sending ? '发送中…' : countdown > 0 ? countdown + ' 秒后重发' : '获取验证码'}
                </button>
              </div>
            </label>
          ) : (
            <label className="login-field">
              <span>密码</span>
              <div className="login-input">
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="请输入登录密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-label="密码"
                />
              </div>
            </label>
          )}

          {error ? (
            <div className="login-error" role="alert">
              {error}
            </div>
          ) : null}
          {notice && !error ? <div className="login-notice" role="status">{notice}</div> : null}

          <label className="login-agree">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>
              我已阅读并同意 <a href="#terms" onClick={(e) => { e.preventDefault(); setNotice('登录即表示同意海豹办公服务协议与隐私政策'); }}>服务协议</a> 与 <a href="#privacy" onClick={(e) => { e.preventDefault(); setNotice('文档内容在浏览器内加密后上传，服务器只保存密文'); }}>隐私政策</a>
            </span>
          </label>

          <button className="btn btn-primary login-submit" type="submit" disabled={submitting}>
            {submitting ? '登录中…' : '登录'}
          </button>

          <div className="login-hint">
            <Icon name="help" size={14} />
            新手机号使用短信验证码登录会自动注册；已有密码的账号可直接使用密码登录
          </div>
        </form>
        <div className="login-panel-foot">未登录用户无法查看或创建文档 · 登录凭证仅保存在当前标签页会话中</div>
      </div>
    </div>
  );
}