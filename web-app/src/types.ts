export type DocType = 'word' | 'sheet' | 'ppt' | 'pdf' | 'mind' | 'flow' | 'form' | 'design';

export type SpaceKey =
  | 'recent'
  | 'starred'
  | 'shared'
  | 'cloud'
  | 'team'
  | 'knowledge'
  | 'device'
  | 'recently'
  | 'tags'
  | 'trash';

export interface DocItem {
  id: string;
  name: string;
  type: DocType;
  location: string;
  owner: string;
  time: string;
  group: '今天' | '昨天' | '近 7 天' | '更早';
  starred: boolean;
  in: SpaceKey[];
  trashed?: boolean;
  collaborators?: string[];
  summary?: string;
}

export interface TemplateItem {
  id: string;
  title: string;
  category: string;
  desc: string;
  tone: 'blue' | 'green' | 'orange' | 'purple' | 'pink';
  type: DocType;
}
