-- 재고 관리 시스템 (PostgreSQL)
CREATE TABLE warehouse (
  warehouse_id SERIAL PRIMARY KEY,
  code VARCHAR(10) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  address VARCHAR(300)
);

CREATE TABLE supplier (
  supplier_id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  business_no CHAR(10) NOT NULL UNIQUE,
  phone VARCHAR(20)
);

CREATE TABLE item (
  item_id BIGSERIAL PRIMARY KEY,
  sku VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  unit VARCHAR(10) NOT NULL DEFAULT 'EA',
  supplier_id INTEGER REFERENCES supplier(supplier_id) ON DELETE SET NULL
);

CREATE TABLE stock (
  warehouse_id INTEGER NOT NULL REFERENCES warehouse(warehouse_id),
  item_id BIGINT NOT NULL REFERENCES item(item_id),
  quantity INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (warehouse_id, item_id)
);

CREATE TABLE purchase_order (
  po_id BIGSERIAL PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES supplier(supplier_id),
  warehouse_id INTEGER NOT NULL REFERENCES warehouse(warehouse_id),
  ordered_at TIMESTAMP NOT NULL,
  status VARCHAR(20) NOT NULL
);

CREATE TABLE purchase_order_line (
  po_id BIGINT NOT NULL REFERENCES purchase_order(po_id) ON DELETE CASCADE,
  line_no SMALLINT NOT NULL,
  item_id BIGINT NOT NULL REFERENCES item(item_id),
  quantity INTEGER NOT NULL,
  unit_cost NUMERIC(12,2) NOT NULL,
  PRIMARY KEY (po_id, line_no)
);

CREATE TABLE stock_movement (
  movement_id BIGSERIAL PRIMARY KEY,
  warehouse_id INTEGER NOT NULL,
  item_id BIGINT NOT NULL,
  kind VARCHAR(10) NOT NULL,
  quantity INTEGER NOT NULL,
  moved_at TIMESTAMP NOT NULL,
  po_id BIGINT REFERENCES purchase_order(po_id),
  FOREIGN KEY (warehouse_id, item_id) REFERENCES stock(warehouse_id, item_id)
);

CREATE INDEX ix_movement_item_time ON stock_movement (item_id, moved_at);
COMMENT ON TABLE stock_movement IS '입출고 이력';
