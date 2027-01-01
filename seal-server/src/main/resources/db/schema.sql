-- 海豹办公云端库（MySQL 8.0，utf8mb4）
-- 由 Node SQLite 版一比一移植；主键与业务标识保持 TEXT(uuid)，时间戳为毫秒 BIGINT。
-- 见 docs/后端重构-接口契约.md 第九节。

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 0,
  autosave TINYINT NOT NULL DEFAULT 0,
  envelope MEDIUMTEXT,
  consent MEDIUMTEXT,
  vault_key MEDIUMTEXT,
  vault_revision BIGINT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  UNIQUE KEY uk_users_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS passwords (
  user_id VARCHAR(36) PRIMARY KEY,
  salt VARCHAR(64) NOT NULL,
  digest VARCHAR(128) NOT NULL,
  updated BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS password_attempts (
  `key` VARCHAR(190) NOT NULL,
  `window` BIGINT NOT NULL,
  count INT NOT NULL,
  PRIMARY KEY (`key`, `window`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  hash VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  expires BIGINT NOT NULL,
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS session_devices (
  session_hash VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  device_id VARCHAR(36) NOT NULL,
  device_name VARCHAR(80) NOT NULL,
  created BIGINT NOT NULL,
  last_seen BIGINT NOT NULL,
  KEY idx_devices_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS codes (
  phone VARCHAR(20) NOT NULL,
  purpose VARCHAR(32) NOT NULL,
  hash VARCHAR(64) NOT NULL,
  expires BIGINT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  PRIMARY KEY (phone, purpose)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sends (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  phone VARCHAR(20),
  ip VARCHAR(64),
  time BIGINT,
  KEY idx_sends_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS nodes (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  `parent` VARCHAR(36),
  kind VARCHAR(16) NOT NULL,
  meta MEDIUMTEXT NOT NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  current_blob VARCHAR(36),
  current_bytes BIGINT NOT NULL DEFAULT 0,
  content_created BIGINT,
  revision BIGINT NOT NULL DEFAULT 0,
  deleted TINYINT NOT NULL DEFAULT 0,
  updated BIGINT NOT NULL,
  KEY idx_nodes_user (user_id),
  KEY idx_nodes_parent (parent)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS versions (
  id VARCHAR(36) PRIMARY KEY,
  node_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  `version` BIGINT NOT NULL,
  `blob` VARCHAR(36) NOT NULL,
  bytes BIGINT NOT NULL,
  created BIGINT NOT NULL,
  upload_id VARCHAR(36),
  UNIQUE KEY uk_versions_node_version (node_id, `version`),
  KEY idx_versions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS uploads (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  node_id VARCHAR(36) NOT NULL,
  expected BIGINT NOT NULL,
  total BIGINT NOT NULL,
  received BIGINT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  automatic TINYINT NOT NULL DEFAULT 0,
  KEY idx_uploads_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS publications (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  node_id VARCHAR(36),
  kind VARCHAR(16) NOT NULL,
  title VARCHAR(300) NOT NULL,
  description MEDIUMTEXT NOT NULL,
  cover MEDIUMTEXT,
  category VARCHAR(100),
  `blob` VARCHAR(36) NOT NULL,
  bytes BIGINT NOT NULL,
  `text` MEDIUMTEXT,
  name VARCHAR(300) DEFAULT '',
  status VARCHAR(16) NOT NULL,
  created BIGINT NOT NULL,
  KEY idx_publications_user (user_id),
  KEY idx_publications_status (status, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id VARCHAR(64),
  action VARCHAR(64),
  time BIGINT,
  detail MEDIUMTEXT,
  KEY idx_audit_time (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shares (
  id VARCHAR(36) PRIMARY KEY,
  node_id VARCHAR(36) NOT NULL,
  owner_id VARCHAR(36) NOT NULL,
  recipient_id VARCHAR(36) NOT NULL,
  permission VARCHAR(16) NOT NULL,
  access_hash VARCHAR(64) NOT NULL,
  envelope MEDIUMTEXT NOT NULL,
  expires BIGINT NOT NULL,
  revoked TINYINT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  KEY idx_shares_owner (owner_id),
  KEY idx_shares_recipient (recipient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tags (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  meta MEDIUMTEXT NOT NULL,
  created BIGINT NOT NULL,
  KEY idx_tags_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS node_tags (
  user_id VARCHAR(36) NOT NULL,
  node_id VARCHAR(36) NOT NULL,
  tag_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (node_id, tag_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS share_links (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  node_id VARCHAR(36) NOT NULL,
  permission VARCHAR(8) NOT NULL DEFAULT 'ro',
  access_hash VARCHAR(64) NOT NULL,
  code_salt VARCHAR(64),
  code_digest VARCHAR(64),
  expires BIGINT,
  downloads BIGINT NOT NULL DEFAULT 0,
  revoked TINYINT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  KEY idx_share_links_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS teams (
  id VARCHAR(36) PRIMARY KEY,
  owner_id VARCHAR(36) NOT NULL,
  meta MEDIUMTEXT NOT NULL,
  created BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS team_members (
  team_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  role VARCHAR(16) NOT NULL,
  envelope MEDIUMTEXT NOT NULL,
  joined BIGINT NOT NULL,
  PRIMARY KEY (team_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS team_invites (
  id VARCHAR(36) PRIMARY KEY,
  team_id VARCHAR(36) NOT NULL,
  inviter_id VARCHAR(36) NOT NULL,
  recipient_id VARCHAR(36) NOT NULL,
  role VARCHAR(16) NOT NULL,
  access_hash VARCHAR(64) NOT NULL,
  envelope MEDIUMTEXT NOT NULL,
  expires BIGINT NOT NULL,
  revoked TINYINT NOT NULL DEFAULT 0,
  accepted TINYINT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS team_nodes (
  id VARCHAR(36) PRIMARY KEY,
  team_id VARCHAR(36) NOT NULL,
  `parent` VARCHAR(36),
  kind VARCHAR(16) NOT NULL,
  meta MEDIUMTEXT NOT NULL,
  `version` BIGINT NOT NULL DEFAULT 0,
  current_blob VARCHAR(36),
  current_bytes BIGINT NOT NULL DEFAULT 0,
  content_created BIGINT,
  revision BIGINT NOT NULL DEFAULT 0,
  updated BIGINT NOT NULL,
  KEY idx_team_nodes_team (team_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS team_versions (
  id VARCHAR(36) PRIMARY KEY,
  team_id VARCHAR(36) NOT NULL,
  node_id VARCHAR(36) NOT NULL,
  `version` BIGINT NOT NULL,
  `blob` VARCHAR(36) NOT NULL,
  bytes BIGINT NOT NULL,
  created BIGINT NOT NULL,
  actor_id VARCHAR(36) NOT NULL,
  UNIQUE KEY uk_team_versions_node_version (node_id, `version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS realtime_rooms (
  id VARCHAR(78) PRIMARY KEY,
  owner_id VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  scope_id VARCHAR(36) NOT NULL,
  node_id VARCHAR(36) NOT NULL,
  type VARCHAR(32) NOT NULL,
  seed MEDIUMTEXT NOT NULL,
  checkpoint MEDIUMTEXT,
  checkpoint_seq BIGINT NOT NULL DEFAULT 0,
  head BIGINT NOT NULL DEFAULT 0,
  `version` BIGINT NOT NULL,
  created BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS realtime_updates (
  room_id VARCHAR(78) NOT NULL,
  seq BIGINT NOT NULL,
  operation_id VARCHAR(64) NOT NULL,
  cipher MEDIUMTEXT NOT NULL,
  bytes BIGINT NOT NULL,
  actor_id VARCHAR(36) NOT NULL,
  created BIGINT NOT NULL,
  PRIMARY KEY (room_id, seq),
  UNIQUE KEY uk_updates_operation (room_id, operation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS realtime_receipts (
  room_id VARCHAR(78) NOT NULL,
  operation_id VARCHAR(64) NOT NULL,
  seq BIGINT NOT NULL,
  digest VARCHAR(64) NOT NULL,
  created BIGINT NOT NULL,
  PRIMARY KEY (room_id, operation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS realtime_presence (
  room_id VARCHAR(78) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  session_hash VARCHAR(64) NOT NULL,
  `reference` MEDIUMTEXT NOT NULL,
  cipher MEDIUMTEXT NOT NULL,
  updated BIGINT NOT NULL,
  PRIMARY KEY (room_id, client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS releases (
  id VARCHAR(36) PRIMARY KEY,
  platform VARCHAR(16) NOT NULL,
  `version` VARCHAR(64) NOT NULL,
  version_code BIGINT,
  channel VARCHAR(16) NOT NULL,
  mandatory TINYINT NOT NULL DEFAULT 0,
  min_version VARCHAR(64),
  notes MEDIUMTEXT,
  url VARCHAR(2048),
  sha256 VARCHAR(64),
  bytes BIGINT,
  published BIGINT NOT NULL,
  created_by VARCHAR(64),
  withdrawn TINYINT NOT NULL DEFAULT 0,
  asset_id VARCHAR(36),
  download_count BIGINT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_releases_pvc (platform, version, channel)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 管理授权（原 admin-rbac.sqlite 并入）
CREATE TABLE IF NOT EXISTS admin_profiles (
  admin_id VARCHAR(36) PRIMARY KEY,
  nickname VARCHAR(32) NOT NULL,
  avatar MEDIUMTEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admins (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(64) NOT NULL,
  salt VARCHAR(64) NOT NULL,
  digest VARCHAR(128) NOT NULL,
  enabled TINYINT NOT NULL,
  created BIGINT NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_admins_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS roles (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  permissions MEDIUMTEXT NOT NULL,
  created BIGINT NOT NULL,
  UNIQUE KEY uk_roles_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_roles (
  admin_id VARCHAR(36) NOT NULL,
  role_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (admin_id, role_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS menus (
  `key` VARCHAR(32) PRIMARY KEY,
  title VARCHAR(60) NOT NULL,
  visible TINYINT NOT NULL,
  sort INT NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS admin_audit (
  id VARCHAR(36) PRIMARY KEY,
  actor VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  detail MEDIUMTEXT NOT NULL,
  time BIGINT NOT NULL,
  KEY idx_admin_audit_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 短信服务独立模块：发送日志保留 90 天（sends 仅作 24 小时限频窗口）
CREATE TABLE IF NOT EXISTS sms_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  phone VARCHAR(20),
  ip VARCHAR(64),
  purpose VARCHAR(32),
  source VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL,
  error VARCHAR(200),
  request_id VARCHAR(80),
  time BIGINT NOT NULL,
  KEY idx_sms_logs_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 短信签名与模板的后台覆盖值；访问密钥仍只从服务环境文件读取
CREATE TABLE IF NOT EXISTS sms_settings (
  name VARCHAR(32) PRIMARY KEY,
  `value` VARCHAR(200) NOT NULL,
  updated BIGINT NOT NULL,
  updated_by VARCHAR(64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 运行概览更名为数据概览：只替换仍为旧默认名的覆盖行，保留管理员自定义标题
UPDATE menus SET title = '数据概览' WHERE `key` = 'overview' AND title = '运行概览';

-- 管理员本人修改密码（2.8.0）：内置超级管理员的密码覆盖值。登录时优先读取覆盖，
-- 无覆盖时回退服务环境变量 SEAL_ADMIN_PASSWORD_HASH；删除该行即可恢复环境变量初始密码。
CREATE TABLE IF NOT EXISTS admin_password_overrides (
  username VARCHAR(64) PRIMARY KEY,
  salt VARCHAR(64) NOT NULL,
  hash VARCHAR(128) NOT NULL,
  updated_at BIGINT NOT NULL,
  updated_by VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============================================================
-- 2.9.0 管理后台改造与 VIP / AI / 支付（仅新增表，不修改既有表结构）
-- ============================================================

CREATE TABLE IF NOT EXISTS ai_providers (
  id VARCHAR(36) PRIMARY KEY,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(80) NOT NULL,
  kind VARCHAR(32) NOT NULL DEFAULT 'preset',
  builtin TINYINT NOT NULL DEFAULT 0,
  protocol VARCHAR(32) NOT NULL DEFAULT 'openai',
  base_url VARCHAR(500) NOT NULL DEFAULT '',
  api_key_cipher MEDIUMTEXT,
  models_json MEDIUMTEXT NOT NULL,
  default_model VARCHAR(120) NOT NULL DEFAULT '',
  context_tokens INT NOT NULL DEFAULT 128000,
  thinking_param_mode VARCHAR(32) NOT NULL DEFAULT 'reasoning_effort',
  enabled TINYINT NOT NULL DEFAULT 0,
  is_default TINYINT NOT NULL DEFAULT 0,
  sort INT NOT NULL DEFAULT 100,
  updated_by VARCHAR(64),
  updated BIGINT NOT NULL DEFAULT 0,
  UNIQUE KEY uk_ai_providers_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ai_settings (
  id INT PRIMARY KEY,
  thinking_enabled TINYINT NOT NULL DEFAULT 1,
  thinking_level VARCHAR(16) NOT NULL DEFAULT 'medium',
  free_daily_limit INT NOT NULL DEFAULT 30,
  vip_daily_limit INT NOT NULL DEFAULT 500,
  quota_warn_threshold INT NOT NULL DEFAULT 20,
  benefit_multiplier_mode VARCHAR(16) NOT NULL DEFAULT 'auto',
  benefit_multiplier_text VARCHAR(100) NOT NULL DEFAULT '',
  updated_by VARCHAR(64),
  updated BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ai_daily_quota (
  user_id VARCHAR(36) NOT NULL,
  `day` VARCHAR(10) NOT NULL,
  used INT NOT NULL DEFAULT 0,
  reserved INT NOT NULL DEFAULT 0,
  updated BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, `day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  request_id VARCHAR(80) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  `day` VARCHAR(10) NOT NULL,
  provider_code VARCHAR(64),
  provider_name VARCHAR(80),
  model VARCHAR(120),
  source VARCHAR(16) NOT NULL DEFAULT 'seal',
  status VARCHAR(16) NOT NULL,
  error_code VARCHAR(64),
  duration_ms BIGINT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  UNIQUE KEY uk_ai_usage_request (request_id),
  KEY idx_ai_usage_user (user_id, `day`),
  KEY idx_ai_usage_time (created)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS vip_plans (
  id VARCHAR(36) PRIMARY KEY,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(60) NOT NULL,
  price_cents INT NOT NULL,
  duration_months INT NOT NULL DEFAULT 1,
  storage_bytes BIGINT NOT NULL,
  daily_ai_limit INT NOT NULL DEFAULT 500,
  benefit_ai_text VARCHAR(120) NOT NULL DEFAULT '',
  badge_name VARCHAR(60) NOT NULL DEFAULT 'VIP 尊贵名牌',
  badge_style VARCHAR(32) NOT NULL DEFAULT 'gold',
  enabled TINYINT NOT NULL DEFAULT 1,
  sort INT NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  updated BIGINT NOT NULL,
  UNIQUE KEY uk_vip_plans_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS vip_orders (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  plan_code VARCHAR(32) NOT NULL,
  plan_name VARCHAR(60) NOT NULL DEFAULT '',
  amount_cents INT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  channel VARCHAR(16) NOT NULL DEFAULT 'manual',
  channel_trade_no VARCHAR(128),
  paid_at BIGINT,
  created BIGINT NOT NULL,
  benefits_json MEDIUMTEXT,
  operator VARCHAR(64),
  reason VARCHAR(200),
  KEY idx_vip_orders_user (user_id),
  KEY idx_vip_orders_status (status, created)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS vip_memberships (
  user_id VARCHAR(36) PRIMARY KEY,
  plan_code VARCHAR(32) NOT NULL,
  plan_name VARCHAR(60) NOT NULL DEFAULT '',
  started_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  grace_until BIGINT,
  storage_bytes BIGINT NOT NULL,
  daily_ai_limit INT NOT NULL DEFAULT 500,
  badge_name VARCHAR(60) NOT NULL DEFAULT 'VIP 尊贵名牌',
  badge_style VARCHAR(32) NOT NULL DEFAULT 'gold',
  source VARCHAR(16) NOT NULL DEFAULT 'order',
  updated BIGINT NOT NULL,
  KEY idx_vip_memberships_status (status, expires_at),
  KEY idx_vip_memberships_grace (status, grace_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS vip_purge_records (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  before_bytes BIGINT NOT NULL DEFAULT 0,
  base_bytes BIGINT NOT NULL DEFAULT 0,
  after_bytes BIGINT NOT NULL DEFAULT 0,
  freed_bytes BIGINT NOT NULL DEFAULT 0,
  deleted_nodes MEDIUMTEXT NOT NULL,
  result VARCHAR(32) NOT NULL,
  started_at BIGINT NOT NULL,
  finished_at BIGINT,
  KEY idx_vip_purge_user (user_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pay_channels (
  channel VARCHAR(16) PRIMARY KEY,
  enabled TINYINT NOT NULL DEFAULT 0,
  configured TINYINT NOT NULL DEFAULT 0,
  config_cipher MEDIUMTEXT,
  last_test_at BIGINT,
  last_test_ok TINYINT NOT NULL DEFAULT 0,
  updated_by VARCHAR(64),
  updated BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pay_notify_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  channel VARCHAR(16) NOT NULL,
  order_no VARCHAR(64),
  channel_trade_no VARCHAR(128),
  raw_digest VARCHAR(64),
  result VARCHAR(64) NOT NULL,
  detail VARCHAR(300),
  created BIGINT NOT NULL,
  KEY idx_pay_notify_time (created)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 默认种子（幂等；不覆盖管理员后续修改）
INSERT IGNORE INTO ai_settings(id,thinking_enabled,thinking_level,free_daily_limit,vip_daily_limit,quota_warn_threshold,benefit_multiplier_mode,benefit_multiplier_text,updated) VALUES(1,1,'medium',30,500,20,'auto','',0);

INSERT IGNORE INTO ai_providers(id,code,name,kind,builtin,protocol,base_url,models_json,default_model,context_tokens,thinking_param_mode,enabled,is_default,sort) VALUES
('preset-seal','seal','海豹 AI','preset',1,'openai','','["deepseek-chat","deepseek-reasoner"]','deepseek-chat',128000,'reasoning_effort',1,1,1),
('preset-openai','openai','OpenAI','preset',1,'openai','https://api.openai.com/v1','["gpt-4.1-mini","gpt-4.1","o4-mini"]','gpt-4.1-mini',128000,'reasoning_effort',0,0,2),
('preset-anthropic','anthropic','Anthropic Claude','preset',1,'anthropic','https://api.anthropic.com/v1','["claude-sonnet-4-20250514","claude-opus-4-20250514"]','claude-sonnet-4-20250514',200000,'budget',0,0,3),
('preset-gemini','gemini','Google Gemini','preset',1,'gemini','https://generativelanguage.googleapis.com/v1beta','["gemini-2.5-pro","gemini-2.5-flash"]','gemini-2.5-pro',1000000,'budget',0,0,4),
('preset-xai','xai','xAI Grok','preset',1,'openai','https://api.x.ai/v1','["grok-4","grok-3-mini"]','grok-4',256000,'reasoning_effort',0,0,5),
('preset-mistral','mistral','Mistral AI','preset',1,'openai','https://api.mistral.ai/v1','["mistral-large-latest","mistral-small-latest"]','mistral-large-latest',128000,'reasoning_effort',0,0,6),
('preset-cohere','cohere','Cohere','preset',1,'openai','https://api.cohere.ai/compatibility/v1','["command-a-03-2025","command-r-plus"]','command-a-03-2025',128000,'none',0,0,7),
('preset-perplexity','perplexity','Perplexity','preset',1,'openai','https://api.perplexity.ai','["sonar-pro","sonar"]','sonar-pro',128000,'none',0,0,8),
('preset-deepseek','deepseek','DeepSeek','preset',1,'openai','https://api.deepseek.com/v1','["deepseek-chat","deepseek-reasoner"]','deepseek-chat',128000,'reasoning_effort',0,0,9),
('preset-qwen','qwen','通义千问 Qwen','preset',1,'openai','https://dashscope.aliyuncs.com/compatible-mode/v1','["qwen-max","qwen-plus"]','qwen-max',128000,'enable_thinking',0,0,10),
('preset-zhipu','zhipu','智谱 GLM','preset',1,'openai','https://open.bigmodel.cn/api/paas/v4','["glm-4-plus","glm-4-air"]','glm-4-plus',128000,'enable_thinking',0,0,11),
('preset-doubao','doubao','豆包（火山方舟）','preset',1,'openai','https://ark.cn-beijing.volces.com/api/v3','["doubao-1-5-pro-32k-250115","doubao-1-5-lite-32k-250115"]','doubao-1-5-pro-32k-250115',128000,'enable_thinking',0,0,12),
('preset-kimi','kimi','Kimi（月之暗面）','preset',1,'openai','https://api.moonshot.cn/v1','["kimi-k2-0711-preview","moonshot-v1-128k"]','kimi-k2-0711-preview',128000,'enable_thinking',0,0,13),
('preset-hunyuan','hunyuan','腾讯混元','preset',1,'openai','https://api.hunyuan.cloud.tencent.com/v1','["hunyuan-turbos-latest","hunyuan-large"]','hunyuan-turbos-latest',128000,'enable_thinking',0,0,14),
('preset-ernie','ernie','百度文心 ERNIE','preset',1,'openai','https://qianfan.baidubce.com/v2','["ernie-4.5-turbo-128k","ernie-4.5-8k-preview"]','ernie-4.5-turbo-128k',128000,'enable_thinking',0,0,15),
('preset-minimax','minimax','MiniMax','preset',1,'openai','https://api.minimax.chat/v1','["MiniMax-M2","MiniMax-Text-01"]','MiniMax-M2',128000,'enable_thinking',0,0,16),
('preset-spark','spark','讯飞星火','preset',1,'openai','https://spark-api-open.xf-yun.com/v1','["spark-x1","4.0Ultra"]','spark-x1',128000,'enable_thinking',0,0,17);

INSERT IGNORE INTO vip_plans(id,code,name,price_cents,duration_months,storage_bytes,daily_ai_limit,benefit_ai_text,badge_name,badge_style,enabled,sort,created,updated) VALUES
('plan-monthly','monthly','VIP 月卡',3900,1,1073741824,500,'','VIP 尊贵名牌','gold',1,1,0,0),
('plan-quarterly','quarterly','VIP 季卡',11900,3,1073741824,500,'','VIP 尊贵名牌','gold',1,2,0,0),
('plan-yearly','yearly','VIP 年卡',42800,12,2147483648,500,'','VIP 尊贵名牌','gold-plus',1,3,0,0);

INSERT IGNORE INTO pay_channels(channel,enabled,configured,config_cipher,last_test_at,last_test_ok,updated_by,updated) VALUES
('wechat',0,0,NULL,NULL,0,NULL,0),
('alipay',0,0,NULL,NULL,0,NULL,0);

INSERT IGNORE INTO menus(`key`,title,visible,sort,enabled) VALUES
('ai-config','AI 配置',1,1,1),
('ai-usage','AI 用量',1,2,1),
('vip-plans','VIP 套餐',1,3,1),
('vip-members','VIP 会员与订单',1,4,1),
('quota','额度与权益',1,5,1),
('pay','支付配置',1,6,1);

