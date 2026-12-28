-- erd-js ddl: oracle

CREATE TABLE p (
  id NUMBER(10) NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE c (
  id NUMBER(10) NOT NULL,
  pid NUMBER(10),
  PRIMARY KEY (id)
);

-- erd-js: foreign key c(pid) -> p(id) — ON UPDATE CASCADE is not supported by Oracle; omitted
ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id) ON DELETE CASCADE;
