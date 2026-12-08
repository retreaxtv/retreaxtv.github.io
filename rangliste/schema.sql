-- Rangliste fürs Cover-Rätsel
CREATE TABLE IF NOT EXISTS players (
  name_key   TEXT PRIMARY KEY,   -- Name klein und ohne Leerzeichen, damit "Max" und "max" derselbe ist
  name       TEXT NOT NULL,      -- Name wie eingegeben
  token_hash TEXT NOT NULL,      -- Hash des Zufallsschlüssels aus dem Browser, dem der Name gehört
  created    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS scores (
  day        TEXT NOT NULL,      -- JJJJ-MM-TT
  month      TEXT NOT NULL,      -- JJJJ-MM
  name_key   TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  points     INTEGER NOT NULL,
  tries      INTEGER NOT NULL,
  created    INTEGER NOT NULL,
  PRIMARY KEY (day, name_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS scores_one_per_browser ON scores (day, token_hash);
CREATE INDEX IF NOT EXISTS scores_month ON scores (month);
CREATE TABLE IF NOT EXISTS days (
  day     TEXT PRIMARY KEY,
  answers TEXT NOT NULL          -- richtige Antworten des Tages (beim ersten Eintrag gemerkt)
);
