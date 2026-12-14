ALTER TABLE item_batch
  ADD COLUMN supplier_id BIGINT UNSIGNED NULL,
  ADD INDEX idx_item_batch_material_supplier (material_variant_id, supplier_id, batch_status, id);

-- @statement
UPDATE item_batch b
JOIN (
  SELECT d.batch_id, MIN(p.supplier_id) AS supplier_id
  FROM inbound_detail d
  JOIN inbound_order h ON h.id = d.inbound_id
  JOIN procurement_order_line l ON l.id = d.purchase_order_line_id
  JOIN procurement_order p ON p.id = l.purchase_order_id
  WHERE h.status = 'completed' AND h.item_kind = 'material'
    AND h.source_type IN ('purchase', 'other') AND d.is_removed = 0
  GROUP BY d.batch_id
  HAVING COUNT(DISTINCT p.supplier_id) = 1
) origin ON origin.batch_id = b.id
SET b.supplier_id = origin.supplier_id;
