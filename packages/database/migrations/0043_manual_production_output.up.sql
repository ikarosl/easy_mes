ALTER TABLE production_output
  MODIFY COLUMN card_id BIGINT UNSIGNED NULL,
  MODIFY COLUMN card_no VARCHAR(150) NULL,
  ADD COLUMN remark VARCHAR(500) NULL AFTER quantity,
  ADD CONSTRAINT chk_production_output_card CHECK ((card_id IS NULL) = (card_no IS NULL));
