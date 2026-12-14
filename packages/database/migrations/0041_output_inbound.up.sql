ALTER TABLE inbound_detail
  ADD COLUMN production_output_id BIGINT UNSIGNED NULL,
  ADD UNIQUE KEY uk_inbound_detail_production_output (production_output_id);
