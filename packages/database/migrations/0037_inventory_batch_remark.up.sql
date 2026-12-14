ALTER TABLE inbound_detail
  ADD COLUMN draft_batch_remark TEXT NULL;

-- @statement
ALTER TABLE item_batch
  ADD COLUMN batch_remark TEXT NULL;
