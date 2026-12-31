import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

/** 强制登录守卫：未登录用户不能使用任何文档页面（含分享页）。 */
export function RequireAuth() {
  const { account, user, ready } = useAuth();
  const location = useLocation();
  if (!ready) {
    return (
      <div className="app-loading" role="status">
        正在恢复登录状态…
      </div>
    );
  }
  if (!account || !user) {
    const returnTo = location.pathname + location.search;
    return <Navigate to={'/login?returnTo=' + encodeURIComponent(returnTo)} replace />;
  }
  return <Outlet />;
}
