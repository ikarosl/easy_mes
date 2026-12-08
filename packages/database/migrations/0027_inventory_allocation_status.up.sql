ALTER TABLE `inventory_material_allocation`
  DROP COLUMN `released_quantity`,
  ADD COLUMN `status` VARCHAR(16) NOT NULL DEFAULT 'allocated' AFTER `allocated_quantity`;
