ALTER TABLE materials
  ADD COLUMN specification_file_ids JSON NULL AFTER spec_values,
  ADD COLUMN compatibility_group_id BIGINT UNSIGNED NULL DEFAULT NULL COMMENT '预留兼容分组' AFTER specification_file_ids;

-- @statement
ALTER TABLE procurement_order_line
  RENAME COLUMN material_variant_id TO material_id,
  MODIFY material_code_snapshot VARCHAR(50) NOT NULL,
  DROP COLUMN variant_code_snapshot,
  RENAME INDEX uk_procurement_order_variant TO uk_procurement_order_material;

-- @statement
ALTER TABLE production_material_demand
  RENAME COLUMN material_variant_id TO material_id,
  CHANGE COLUMN variant_code material_code VARCHAR(50) NOT NULL,
  RENAME INDEX uk_material_demand_request_variant TO uk_material_demand_request_material,
  RENAME INDEX idx_material_demand_variant_status TO idx_material_demand_material_status;

-- @statement
ALTER TABLE inbound_detail RENAME COLUMN material_variant_id TO material_id;

-- @statement
ALTER TABLE outbound_detail RENAME COLUMN material_variant_id TO material_id;

-- @statement
ALTER TABLE item_batch
  RENAME COLUMN material_variant_id TO material_id,
  RENAME INDEX idx_item_batch_material_variant TO idx_item_batch_material;

-- @statement
ALTER TABLE inventory_material_variant_balance
  DROP PRIMARY KEY,
  DROP COLUMN material_variant_id,
  ADD PRIMARY KEY (material_id, stock_status, batch_status),
  RENAME TO inventory_material_balance;

-- @statement
DROP TABLE production_work_order_bom_line, material_variants;

-- @statement
DELETE FROM identity_role_permission
WHERE permission_code IN ('product:material-variants:create', 'product:material-variants:change-status');
