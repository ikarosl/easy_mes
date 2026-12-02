CREATE TABLE `materials` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `material_code` varchar(100) NOT NULL,
  `material_name` varchar(200) NOT NULL,
  `category_id` bigint unsigned NOT NULL,
  `unit` varchar(20) NOT NULL,
  `acquire_method` varchar(32) NOT NULL,
  `spec_values` json NOT NULL,
  `status` tinyint NOT NULL DEFAULT '1',
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `updated_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_materials_code` (`material_code`),
  KEY `idx_materials_category` (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `material_variants` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `material_id` bigint unsigned NOT NULL,
  `major_version` int unsigned NOT NULL,
  `minor_version` int unsigned NOT NULL,
  `variant_code` varchar(122) NOT NULL,
  `specification_file_ids` json DEFAULT NULL,
  `status` tinyint NOT NULL DEFAULT '1',
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `updated_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_material_variants_code` (`variant_code`),
  UNIQUE KEY `uk_material_variants_version` (`material_id`,`major_version`,`minor_version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
