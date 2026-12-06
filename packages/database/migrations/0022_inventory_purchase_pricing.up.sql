ALTER TABLE inbound_detail
  ADD INDEX idx_inbound_detail_purchase_line (purchase_order_line_id, id),
  ADD INDEX idx_inbound_detail_receipt_line (procurement_receipt_line_id, id);

-- @statement
ALTER TABLE item_batch
  ADD COLUMN price_purchase_order_line_id BIGINT UNSIGNED DEFAULT NULL,
  ADD COLUMN manual_unit_price VARCHAR(100) DEFAULT NULL,
  ADD COLUMN price_source VARCHAR(16) DEFAULT NULL,
  ADD INDEX idx_item_batch_price_purchase_line (price_purchase_order_line_id, id);

-- @statement
ALTER TABLE inbound_order MODIFY COLUMN reason TEXT NULL;
