CREATE TABLE IF NOT EXISTS guild_config (guild_id TEXT PRIMARY KEY, data TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS api_keys (api_key TEXT PRIMARY KEY, guild_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_emojis (name TEXT PRIMARY KEY, id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT, exp INTEGER);

CREATE TABLE IF NOT EXISTS users (
  guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0, total_charged INTEGER NOT NULL DEFAULT 0, total_spent INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (guild_id, user_id));

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, name TEXT NOT NULL,
  emoji TEXT, description TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, category_id INTEGER NOT NULL,
  name TEXT NOT NULL, price INTEGER NOT NULL, description TEXT, image TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_products_cat ON products (category_id);
CREATE TABLE IF NOT EXISTS stock (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, content TEXT NOT NULL, order_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_stock_free ON stock (product_id, order_id);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
  product_id INTEGER, product_name TEXT NOT NULL, qty INTEGER NOT NULL, total INTEGER NOT NULL,
  created_at INTEGER NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders (guild_id, user_id);

CREATE TABLE IF NOT EXISTS charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL,
  depositor TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  method TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, done_at INTEGER, done_by TEXT,
  log_channel TEXT, log_message TEXT);
CREATE INDEX IF NOT EXISTS idx_charges_pending ON charges (guild_id, status);

CREATE TABLE IF NOT EXISTS deposits (
  id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, pkg TEXT, text TEXT NOT NULL,
  created_at INTEGER NOT NULL, charge_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_deposits_free ON deposits (guild_id, charge_id, created_at);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, user_id TEXT NOT NULL,
  topic TEXT, status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, created_at INTEGER NOT NULL, closed_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets (guild_id, user_id, status);
CREATE INDEX IF NOT EXISTS idx_tickets_channel ON tickets (channel_id);

CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, title TEXT, content TEXT NOT NULL,
  created_at INTEGER NOT NULL, replies INTEGER NOT NULL DEFAULT 0, channel_id TEXT, message_id TEXT);

CREATE TABLE IF NOT EXISTS coupons (
  guild_id TEXT NOT NULL, code TEXT NOT NULL, type TEXT NOT NULL, value INTEGER NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 0, per_user INTEGER NOT NULL DEFAULT 1, used INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER, min_total INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, code));
CREATE TABLE IF NOT EXISTS coupon_uses (
  guild_id TEXT NOT NULL, code TEXT NOT NULL, user_id TEXT NOT NULL, order_id INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_coupon_uses ON coupon_uses (guild_id, code, user_id);
CREATE TABLE IF NOT EXISTS restock_subs (
  guild_id TEXT NOT NULL, product_id INTEGER NOT NULL, user_id TEXT NOT NULL, pending INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, product_id, user_id));
CREATE INDEX IF NOT EXISTS idx_restock_pending ON restock_subs (pending);
CREATE TABLE IF NOT EXISTS blacklist (
  guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT, created_by TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id));
CREATE TABLE IF NOT EXISTS depositors (
  guild_id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id));
CREATE TABLE IF NOT EXISTS giveaways (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, message_id TEXT, prize TEXT NOT NULL,
  winners INTEGER NOT NULL DEFAULT 1, reward INTEGER NOT NULL DEFAULT 0, ends_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  winner_ids TEXT, created_by TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_giveaways_open ON giveaways (status, ends_at);
CREATE TABLE IF NOT EXISTS giveaway_entries (
  giveaway_id INTEGER NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (giveaway_id, user_id));

CREATE TABLE IF NOT EXISTS profiles (user_id TEXT PRIMARY KEY, name TEXT, avatar TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS refunds (
  order_id INTEGER PRIMARY KEY, guild_id TEXT NOT NULL, amount INTEGER NOT NULL, restocked INTEGER NOT NULL DEFAULT 0,
  created_by TEXT, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS invite_codes (
  code TEXT PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_invite_codes_user ON invite_codes (guild_id, user_id);
CREATE TABLE IF NOT EXISTS invite_joins (
  guild_id TEXT NOT NULL, member_id TEXT NOT NULL, inviter_id TEXT NOT NULL, code TEXT, status TEXT NOT NULL, reason TEXT,
  joined_at INTEGER NOT NULL, left_at INTEGER, checked_at INTEGER, PRIMARY KEY (guild_id, member_id));
CREATE INDEX IF NOT EXISTS idx_invite_joins_inviter ON invite_joins (guild_id, inviter_id, status);
CREATE TABLE IF NOT EXISTS invite_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, seq INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  order_id INTEGER, item TEXT, created_at INTEGER NOT NULL, UNIQUE (guild_id, user_id, seq));

CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, order_id INTEGER, days INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unclaimed', channel_id TEXT, name TEXT, emoji TEXT, created_at INTEGER NOT NULL,
  activated_at INTEGER, expires_at INTEGER, notified INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_banners_active ON banners (status, expires_at);

CREATE TABLE IF NOT EXISTS boost_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, token TEXT NOT NULL, months INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'free', order_id INTEGER, created_at INTEGER NOT NULL, UNIQUE (guild_id, token));
CREATE INDEX IF NOT EXISTS idx_boost_accounts_free ON boost_accounts (guild_id, months, status);

CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, invite TEXT, guild_ref TEXT, guild_name TEXT, guild_icon TEXT,
  members INTEGER, online INTEGER, intro TEXT, status TEXT NOT NULL DEFAULT 'pending', emoji TEXT, name TEXT, channel_id TEXT,
  webhook TEXT, hook_channel TEXT, log_channel TEXT, log_message TEXT, reviewed_by TEXT, reviewed_at INTEGER,
  activated_at INTEGER, last_post_at INTEGER, fails INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_partners_status ON partners (guild_id, status);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, order_id INTEGER NOT NULL UNIQUE, user_id TEXT NOT NULL,
  product_id INTEGER, product_name TEXT, stars INTEGER NOT NULL, content TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews (guild_id, product_id, hidden);

CREATE TABLE IF NOT EXISTS resellers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  discount INTEGER NOT NULL DEFAULT 10, note TEXT, key_hash TEXT, key_prefix TEXT, key_at INTEGER, last_used_at INTEGER,
  approved_at INTEGER, approved_by TEXT, created_at INTEGER NOT NULL, UNIQUE (guild_id, user_id));
CREATE UNIQUE INDEX IF NOT EXISTS idx_resellers_key ON resellers (key_hash);
CREATE TABLE IF NOT EXISTS reseller_orders (
  order_id INTEGER PRIMARY KEY, reseller_id INTEGER NOT NULL, idem TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_reseller_orders ON reseller_orders (reseller_id, order_id);

CREATE TABLE IF NOT EXISTS reseller_pass (
  reseller_id INTEGER PRIMARY KEY, expires_at INTEGER, notified INTEGER NOT NULL DEFAULT 0, order_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_reseller_pass_exp ON reseller_pass (expires_at);

CREATE TABLE IF NOT EXISTS deco_ai (
  sku TEXT PRIMARY KEY, name TEXT, name_ko TEXT, tags TEXT, cat TEXT, vec TEXT, updated_at INTEGER NOT NULL);

-- 서버 보안 백업 (역할 · 채널 · 권한 구조)
CREATE TABLE IF NOT EXISTS guard_backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, data TEXT NOT NULL,
  roles INTEGER NOT NULL DEFAULT 0, channels INTEGER NOT NULL DEFAULT 0, by TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guard_backups ON guard_backups (guild_id, id);

-- 차액 계산기: 주문 원가 · 부분 환불 / 미리 입고한 재고 원가
CREATE TABLE IF NOT EXISTS order_costs (order_id INTEGER PRIMARY KEY, guild_id TEXT NOT NULL, cost INTEGER NOT NULL DEFAULT 0, refund INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS stock_costs (stock_id INTEGER PRIMARY KEY, cost INTEGER NOT NULL);

-- 잔액 점검: 관리자 수동 잔액 변경 기록 · 사용자별 기준점
CREATE TABLE IF NOT EXISTS balance_log (id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, delta INTEGER NOT NULL, actor TEXT, reason TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_balance_log ON balance_log (guild_id, user_id);
CREATE TABLE IF NOT EXISTS balance_audit (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, base INTEGER NOT NULL DEFAULT 0, last_diff INTEGER NOT NULL DEFAULT 0, checked_at INTEGER, PRIMARY KEY (guild_id, user_id));

-- 서버 부스트 대리 지급 주문 (부스트 로그)
CREATE TABLE IF NOT EXISTS boost_manual (order_id INTEGER PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, months INTEGER NOT NULL, count INTEGER NOT NULL, invite TEXT, server_id TEXT, server_name TEXT, status TEXT NOT NULL DEFAULT 'pending', msg_channel TEXT, msg_id TEXT, created_at INTEGER NOT NULL, done_at INTEGER, done_by TEXT);
CREATE INDEX IF NOT EXISTS idx_boost_manual ON boost_manual (guild_id, status);

-- 서버 로그: 지운 · 고친 메시지의 원래 내용 (7일 보관)
CREATE TABLE IF NOT EXISTS msg_cache (id TEXT PRIMARY KEY, guild_id TEXT, channel_id TEXT, author_id TEXT, author_name TEXT, content TEXT, files TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_msg_cache_at ON msg_cache (created_at);
