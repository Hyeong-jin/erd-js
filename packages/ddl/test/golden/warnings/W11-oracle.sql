-- erd-js ddl: oracle

-- erd-js: table p"x — Oracle identifiers cannot contain '"'; removed
-- erd-js: column p"x.i"d — Oracle identifiers cannot contain '"'; removed
CREATE TABLE px (
  id NUMBER(10) NOT NULL,
  PRIMARY KEY (id)
);

-- erd-js: index p"x.i"x — Oracle identifiers cannot contain '"'; removed
CREATE INDEX ix ON px (id);

CREATE TABLE c (
  id NUMBER(10) NOT NULL,
  pid NUMBER(10),
  PRIMARY KEY (id)
);

ALTER TABLE c ADD FOREIGN KEY (pid) REFERENCES px (id);
