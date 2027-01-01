import { Link } from 'react-router-dom';
import { Icon } from './Icon';
import type { SpaceKey } from '../types';
import { clampPercent, formatStorageSize } from '../lib/format';

interface NavItem {
  key: SpaceKey;
  label: string;
  icon: string;
}

const PRIMARY: NavItem[] = [
  { key: 'recent', label: '最近', icon: 'clock' },
  { key: 'starred', label: '星标', icon: 'star' },
  { key: 'shared', label: '共享', icon: 'share' },
  { key: 'cloud', label: '我的云文档', icon: 'folderOpen' },
  { key: 'team', label: '团队文档', icon: 'team' },
  { key: 'knowledge', label: '知识库', icon: 'knowledge' },
  { key: 'device', label: '我的设备', icon: 'device' },
  { key: 'recently', label: '常用', icon: 'starFill' },
  { key: 'tags', label: '标签', icon: 'tag' },
  { key: 'trash', label: '回收站', icon: 'trash' },
];

interface SidebarProps {
  active: SpaceKey;
  counts: Partial<Record<SpaceKey, number>>;
  open: boolean;
  usage: number;
  quota: number;
  enabled: boolean;
  onNavigate: (space: SpaceKey) => void;
  onNew: () => void;
  onImport: () => void;
  onTemplates: () => void;
  onAi: () => void;
}

export function Sidebar({ active, counts, open, usage, quota, enabled, onNavigate, onNew, onImport, onTemplates, onAi }: SidebarProps) {
  const percent = clampPercent(usage, quota);
  return (
    <aside className={'wside' + (open ? ' open' : '')}>
      <button className="wnew" type="button" onClick={onNew}>
        <Icon name="plus" size={17} />
        新建
      </button>
      <button className="wimport" type="button" onClick={onImport}>
        <Icon name="cloudUpload" size={16} />
        导入
      </button>

      <nav className="wnav" aria-label="文档空间">
        {PRIMARY.map((item) => (
          <button
            key={item.key}
            type="button"
            className={'wnav-item' + (active === item.key ? ' active' : '')}
            onClick={() => onNavigate(item.key)}
            aria-current={active === item.key ? 'page' : undefined}
          >
            <Icon name={item.icon} size={17} />
            <span>{item.label}</span>
            {typeof counts[item.key] === 'number' && counts[item.key]! > 0 ? <span className="cnt">{counts[item.key]}</span> : null}
          </button>
        ))}
      </nav>

      <div className="wnav-sec">模板与工具</div>
      <nav className="wnav" style={{ marginTop: 0 }} aria-label="模板与工具">
        <button type="button" className="wnav-item" onClick={onTemplates}>
          <Icon name="template" size={17} />
          <span>模板库</span>
        </button>
        <button type="button" className="wnav-item" onClick={onAi}>
          <Icon name="sparkle" size={17} />
          <span>海豹 AI</span>
        </button>
      </nav>

      <div className="wnav-sp" />
      <div className="wside-cards">
        <Link className="venter" to="/settings">
          <span className="badge-ic">
            <Icon name="shield" size={15} />
          </span>
          <b>{enabled ? '云空间已加密保护' : '开通云空间'}</b>
          <span className="up">{enabled ? '管理' : '开通'}</span>
        </Link>
        <div className="wquota">
          <div className="row">
            <span>云空间：</span>
            <b>{enabled ? formatStorageSize(usage) : '未开通'}</b>
            {enabled ? <span>/ {formatStorageSize(quota)}</span> : null}
          </div>
          <div className="bar">
            <i style={{ width: (enabled ? percent : 0) + '%' }} />
          </div>
          <div className="tip">{enabled ? '已使用 ' + percent + '% · 内容在浏览器内加密后上传' : '开通后即可新建与同步云文档'}</div>
        </div>
      </div>
    </aside>
  );
}