-- erd-js ddl: mssql

-- erd-js: column t.id — DEFAULT cannot be used with auto-increment; DEFAULT omitted
CREATE TABLE t (
  id int IDENTITY(1,1) NOT NULL,
  PRIMARY KEY (id)
);
