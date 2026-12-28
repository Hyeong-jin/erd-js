-- erd-js ddl: sqlite

-- erd-js: column t.id — DEFAULT cannot be used with auto-increment; DEFAULT omitted
CREATE TABLE t (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL
);
