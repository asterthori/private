-- 共同时间规划 D1 建表语句
-- 程序会在首次访问时自动执行，一般不需要手动运行。
-- 如需手动：npx wrangler d1 execute common-time-db --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS users (
  name    TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS slots (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user      TEXT    NOT NULL,
  date      TEXT    NOT NULL,      -- YYYY-MM-DD
  start_min INTEGER NOT NULL,      -- 0-1439，从 0 点开始的分钟数
  end_min   INTEGER NOT NULL       -- 1-1440
);

CREATE INDEX IF NOT EXISTS idx_slots_date ON slots(date);
CREATE INDEX IF NOT EXISTS idx_slots_user_date ON slots(user, date);
