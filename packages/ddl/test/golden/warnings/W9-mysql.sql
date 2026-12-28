-- erd-js ddl: mysql

-- erd-js: column t.id — DEFAULT cannot be used with auto-increment; DEFAULT omitted
CREATE TABLE t (
  id INT AUTO_INCREMENT NOT NULL,
  PRIMARY KEY (id)
);
