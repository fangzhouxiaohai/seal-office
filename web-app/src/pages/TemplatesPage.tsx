import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { DOC_META } from '../data/docMeta';
import { MOCK_TEMPLATES, TEMPLATE_CATEGORIES } from '../data/mock';
import type { TemplateItem } from '../types';
import { useCloud } from '../cloud/CloudContext';
import { buildTemplateContent } from '../cloud/content';
import { errorMessage } from '../services/api';

const TONE_BG: Record<TemplateItem['tone'], string> = {
  blue: 'linear-gradient(140deg, #e7f0ff, #f7faff)',
  green: 'linear-gradient(140deg, #e4f7ef, #f7fdfa)',
  orange: 'linear-gradient(140deg, #fdf0e3, #fffaf5)',
  purple: 'linear-gradient(140deg, #efeaff, #faf8ff)',
  pink: 'linear-gradient(140deg, #fdeaf1, #fff8fb)',
};

function routeFor(type: TemplateItem['type']): string | null {
  if (type === 'word') return '/doc/';
  if (type === 'sheet') return '/sheet/';
  if (type === 'ppt') return '/slide/';
  if (type === 'pdf') return '/pdf/';
  return null;
}

export function TemplatesPage() {
  const navigate = useNavigate();
  const { status, createDoc, enableSpace, error: cloudError } = useCloud();
  const [category, setCategory] = useState('推荐');
  const [q, setQ] = useState('');
  const [toast, setToast] = useState('');
  const [busyId, setBusyId] = useState('');
  const [enabling, setEnabling] = useState(false);

  const list = useMemo(() => {
    return MOCK_TEMPLATES.filter((t) => {
      const matchCat =
        category === '推荐'
          ? t.category === '推荐'
          : category === '文字' || category === '表格' || category === '演示'
            ? t.type === (category === '文字' ? 'word' : category === '表格' ? 'sheet' : 'ppt')
            : t.category === category;
      const matchQ = !q.trim() || (t.title + t.desc).toLowerCase().includes(q.trim().toLowerCase());
      return matchCat && matchQ;
    });
  }, [category, q]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2600);
  };

  const handleEnable = async () => {
    if (enabling) return;
    setEnabling(true);
    try {
      await enableSpace();
      showToast('云空间已开通，可以开始使用模板');
    } catch (enableError) {
      showToast(errorMessage(enableError));
    } finally {
      setEnabling(false);
    }
  };

  const useTemplate = async (tpl: TemplateItem) => {
    if (busyId) return;
    const route = routeFor(tpl.type);
    if (!route) {
      showToast('该模板类型暂不支持在网页版创建');
      return;
    }
    if (status === 'locked') {
      showToast('请先开通云空间后再使用模板');
      return;
    }
    if (status !== 'ready') {
      showToast(status === 'loading' ? '云空间正在加载，请稍候' : '云文档同步失败，请返回首页重试');
      return;
    }
    setBusyId(tpl.id);
    try {
      const content = buildTemplateContent(tpl.type, tpl.title, tpl.desc);
      const doc = await createDoc(tpl.type, {
        name: tpl.title,
        content,
        meta: { template: tpl.id, category: tpl.category, description: tpl.desc },
      });
      navigate(route + doc.id);
    } catch (createError) {
      showToast(errorMessage(createError));
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="wbody">
      <aside className="wside is-templates">
        <div className="wnav-sec" style={{ marginTop: 4 }}>模板分类</div>
        <nav className="wnav" style={{ marginTop: 4 }} aria-label="模板分类">
          {TEMPLATE_CATEGORIES.map((c) => (
            <button key={c} type="button" className={'wnav-item' + (category === c ? ' active' : '')} onClick={() => setCategory(c)}>
              <Icon name={c === '推荐' ? 'starFill' : c === '文字' ? 'docWord' : c === '表格' ? 'docSheet' : c === '演示' ? 'docPpt' : c === '会议纪要' ? 'notes' : 'template'} size={17} />
              <span>{c}</span>
            </button>
          ))}
        </nav>
      </aside>

      <main className="wpanel">
        <div className="wpanel-head">
          <div className="wtitle-row">
            <h1>模板库</h1>
            <span className="sub">精选模板 · 一键创建到我的云文档</span>
            <div className="right">
              <div className="wsearch" style={{ width: 240, height: 32, fontSize: 12.5 }}>
                <Icon name="search" size={15} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索模板" aria-label="搜索模板" />
              </div>
            </div>
          </div>
          <div className="wfilters">
            <span className="wfilter strong">
              <Icon name="template" size={15} />
              {category}
            </span>
            <span className="wfilter">{list.length} 个模板</span>
            <span className="sp" />
            <span className="wfilter">
              <Icon name="sort" size={15} />
              最热
            </span>
          </div>
        </div>

        <div className="wpanel-body">
          {status === 'locked' ? (
            <div className="cloud-state" style={{ padding: '26px 20px', background: '#fff', borderRadius: 12, marginBottom: 16 }}>
              <span className="cs-ic"><Icon name="cloud" size={22} /></span>
              <b>使用模板前需先开通云空间</b>
              <p>模板会创建为一份新的加密云文档，并保存在你的云空间中。</p>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => void handleEnable()} disabled={enabling}>
                {enabling ? '开通中…' : '开通云空间'}
              </button>
            </div>
          ) : status === 'error' ? (
            <div className="form-error" role="alert">云空间同步失败：{cloudError || '请返回首页重试'}</div>
          ) : null}
          {status !== 'ready' && status !== 'locked' && status !== 'error' ? (
            <div className="cloud-state" style={{ padding: '24px 20px' }}>
              <span className="cloud-spin" aria-hidden="true" />
              <b>正在加载模板与云空间…</b>
            </div>
          ) : null}
          {list.length === 0 ? (
            <div className="wempty">
              <b>没有找到模板</b>
              换个分类或关键词试试
            </div>
          ) : (
            <div className="tpl-grid">
              {list.map((tpl) => {
                const supported = Boolean(routeFor(tpl.type));
                const busy = busyId === tpl.id;
                return (
                  <article key={tpl.id} className="tpl-card">
                    <button
                      type="button"
                      className="tpl-cover"
                      style={{ background: TONE_BG[tpl.tone], opacity: supported ? 1 : 0.6 }}
                      onClick={() => void useTemplate(tpl)}
                      disabled={Boolean(busyId)}
                      aria-label={'使用模板 ' + tpl.title}
                    >
                      <span className="tpl-paper">
                        <i />
                        <i />
                        <i style={{ width: '68%' }} />
                        {tpl.type === 'sheet' ? (
                          <span className="tpl-gridline">
                            {Array.from({ length: 6 }).map((_, i) => (
                              <em key={i} />
                            ))}
                          </span>
                        ) : null}
                        {tpl.type === 'ppt' ? <span className="tpl-slide" /> : null}
                      </span>
                      <span className="tpl-actions">
                        <span className="btn btn-primary btn-sm">{busy ? '创建中…' : supported ? '使用模板' : '暂不支持'}</span>
                      </span>
                    </button>
                    <div className="tpl-meta">
                      <b>{tpl.title}</b>
                      <p>{tpl.desc}</p>
                      <span className="pill gray">{DOC_META[tpl.type].label}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>
      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}