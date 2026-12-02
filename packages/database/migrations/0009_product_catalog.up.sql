CREATE TABLE `item_categories` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `parent_id` bigint unsigned DEFAULT NULL,
  `category_code` varchar(64) NOT NULL,
  `category_name` varchar(100) NOT NULL,
  `item_kind` varchar(30) NOT NULL DEFAULT 'finished_product',
  `status` tinyint NOT NULL DEFAULT '1',
  `remark` text,
  `created_by` bigint unsigned NOT NULL,
  `updated_by` bigint unsigned NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `version` int unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_item_categories_code` (`category_code`),
  CONSTRAINT `chk_item_categories_status` CHECK ((`status` in (0,1)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `products` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `item_code` varchar(100) NOT NULL,
  `product_name` varchar(200) NOT NULL,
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
  UNIQUE KEY `uk_products_item_code` (`item_code`),
  KEY `idx_products_category` (`category_id`),
  CONSTRAINT `chk_products_status` CHECK ((`status` in (0,1)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
