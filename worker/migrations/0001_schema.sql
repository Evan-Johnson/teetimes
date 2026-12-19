CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sync_hash TEXT NOT NULL UNIQUE
);
CREATE TABLE tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE
);
CREATE INDEX tokens_user ON tokens(user_id);
CREATE TABLE favorites (
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  course_id TEXT NOT NULL,
  PRIMARY KEY(user_id, course_id)
);
CREATE TABLE trackers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  course_id TEXT NOT NULL,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  players INTEGER NOT NULL CHECK(players BETWEEN 1 AND 4),
  last_checked_at INTEGER,
  expired_at INTEGER,
  FOREIGN KEY(user_id,course_id) REFERENCES favorites ON DELETE CASCADE,
  UNIQUE(user_id,course_id,date,start_time,end_time,players)
);
CREATE INDEX tracker_schedule ON trackers(expired_at,course_id,date,last_checked_at);
CREATE TABLE tracker_hits (
  tracker_id INTEGER NOT NULL REFERENCES trackers ON DELETE CASCADE,
  time TEXT NOT NULL,
  PRIMARY KEY(tracker_id,time)
);
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL
);
CREATE INDEX devices ON push_subscriptions(user_id);
CREATE TABLE zip_cache (
  zip TEXT PRIMARY KEY, lat REAL NOT NULL, lon REAL NOT NULL
);
CREATE TABLE availability_cache (
  course_id TEXT NOT NULL, date TEXT NOT NULL,
  expires INTEGER NOT NULL, lease TEXT, data TEXT,
  PRIMARY KEY(course_id,date)
);
CREATE INDEX cache_cleanup ON availability_cache(expires);
CREATE TABLE course_health (
  course_id TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0,
  attempted INTEGER NOT NULL
);
CREATE TABLE rate_limits (
  ip TEXT PRIMARY KEY, resets INTEGER NOT NULL, attempts INTEGER NOT NULL
);
CREATE INDEX limits_cleanup ON rate_limits(resets);
CREATE TABLE demo_openings (
  course_id TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL,
  spots INTEGER NOT NULL, PRIMARY KEY(course_id,date,time)
);
