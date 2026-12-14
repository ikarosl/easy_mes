ALTER TABLE inbound_detail
  ADD COLUMN received_at DATETIME(3) NULL,
  ADD COLUMN draft_storage_location TEXT NULL,
  ADD COLUMN draft_expires_on DATE NULL,
  ADD COLUMN draft_batch_parameter VARCHAR(50) NULL;

-- @statement
ALTER TABLE item_batch
  DROP INDEX idx_item_batch_price_purchase_line,
  DROP COLUMN price_purchase_order_line_id,
  ADD COLUMN storage_location TEXT NULL,
  ADD COLUMN expires_on DATE NULL,
  ADD COLUMN batch_parameter VARCHAR(50) NULL;
