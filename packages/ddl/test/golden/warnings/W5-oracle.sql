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

-- erd-js: foreign key c(pid) -> p(id) — ON DELETE RESTRICT is not supported by Oracle; omitted
ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES p (id);
