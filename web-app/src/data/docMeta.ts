import type { DocType } from '../types';

export interface DocMeta {
  label: string;
  badge: string;
  color: string;
  route: string;
  newName: string;
}

export const DOC_META: Record<DocType, DocMeta> = {
  word: { label: '文字', badge: 'W', color: '#3a6ff7', route: '/doc', newName: '未命名文字文档' },
  sheet: { label: '表格', badge: 'S', color: '#12a879', route: '/sheet', newName: '未命名电子表格' },
  ppt: { label: '演示', badge: 'P', color: '#ee8236', route: '/slide', newName: '未命名演示文稿' },
  pdf: { label: 'PDF', badge: 'PDF', color: '#e55560', route: '/pdf', newName: '未命名 PDF 文档' },
  mind: { label: '脑图', badge: 'M', color: '#7a5cf5', route: '/doc', newName: '未命名脑图' },
  flow: { label: '流程图', badge: 'F', color: '#2fa7c9', route: '/doc', newName: '未命名流程图' },
  form: { label: '多维表格', badge: 'T', color: '#4c8df6', route: '/sheet', newName: '未命名多维表格' },
  design: { label: '设计', badge: 'D', color: '#e35b9a', route: '/slide', newName: '未命名设计稿' },
};
