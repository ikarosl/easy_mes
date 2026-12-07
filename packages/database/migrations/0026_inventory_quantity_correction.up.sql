CREATE TABLE `inventory_quantity_correction` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `original_detail_type` VARCHAR(24) NOT NULL,
  `original_detail_id` BIGINT UNSIGNED NOT NULL,
  `from_quantity` INT UNSIGNED NOT NULL,
  `to_quantity` INT UNSIGNED NOT NULL,
  `reason` TEXT NOT NULL,
  `corrected_by` BIGINT UNSIGNED NOT NULL,
  `corrected_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_inventory_correction_original_detail` (`original_detail_type`, `original_detail_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
ALTER TABLE `inbound_detail`
  ADD COLUMN `effective_quantity` INT UNSIGNED DEFAULT NULL AFTER `quantity`,
  DROP INDEX `idx_inbound_detail_correction`,
  DROP COLUMN `corrects_transaction_id`,
  ADD KEY `idx_inbound_detail_batch` (`batch_id`, `id`);

-- @statement
ALTER TABLE `outbound_detail`
  ADD COLUMN `effective_quantity` INT UNSIGNED DEFAULT NULL AFTER `quantity`,
  DROP INDEX `idx_outbound_detail_correction`,
  DROP COLUMN `corrects_transaction_id`;
