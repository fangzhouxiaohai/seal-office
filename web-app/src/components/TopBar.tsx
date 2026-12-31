import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Icon } from './Icon';

export function TopBar() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [q, setQ] = useState(params.get('q') ?? '');

  useEffect(() => {
    setQ(params.get('q') ?? '');
  }, [params, location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('global-search-input')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = q.trim();
    navigate(next ? '/home?q=' + encodeURIComponent(next) : '/home');
  };

  return (
    <header className="wtop">
      <Link className="wbrand" to="/home" aria-label="海豹办公首页">
        <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" />
        <b>海豹办公</b>
        <span>| 海豹云文档</span>
      </Link>
      <form className="wsearch" onSubmit={submit} role="search">
        <Icon name="search" size={17} />
        <input
          id="global-search-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="通过文件名、正文、创建者搜索文档"
          aria-label="搜索文档"
        />
        <span className="kbd">Ctrl K</span>
      </form>
      <div className="wtop-right">
        <Link className="wlink accent" to="/settings">
          个人中心
        </Link>
        <Link className="wlink btn" to="/templates">
          <Icon name="template" size={16} />
          模板库
        </Link>
        <span className="wdivider" />
        <Link className="wavatar" to="/settings" aria-label="个人中心" title={user ? user.plan + ' · ' + user.phone : '个人中心'}>
          {user?.initial ?? '海'}
        </Link>
      </div>
    </header>
  );
}