CREATE TABLE `attachments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `file_name` varchar(255) NOT NULL,
  `original_name` varchar(255) NOT NULL,
  `storage_provider` varchar(32) NOT NULL,
  `bucket` varchar(128) NOT NULL,
  `object_key` varchar(500) NOT NULL,
  `mime_type` varchar(128) NOT NULL,
  `size_bytes` bigint unsigned NOT NULL,
  `checksum_sha256` char(64) NOT NULL,
  `file_type` varchar(64) NOT NULL,
  `version_no` varchar(64) DEFAULT NULL,
  `status` tinyint NOT NULL DEFAULT '1',
  `remark` varchar(255) DEFAULT NULL,
  `version` int unsigned NOT NULL DEFAULT '0',
  `cleanup_status` varchar(16) NOT NULL DEFAULT 'retained',
  `cleanup_started_at` datetime(3) DEFAULT NULL,
  `cleanup_completed_at` datetime(3) DEFAULT NULL,
  `cleanup_error_code` varchar(64) DEFAULT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `updated_by` bigint unsigned DEFAULT NULL,
  `deleted_by` bigint unsigned DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `is_deleted` tinyint NOT NULL DEFAULT '0',
  `deleted_at` datetime(3) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_attachments_object` (`storage_provider`,`bucket`,`object_key`),
  KEY `idx_attachments_lifecycle` (`is_deleted`,`cleanup_status`,`id`),
  KEY `idx_attachments_type` (`file_type`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- @statement
CREATE TABLE `attachment_references` (
  `attachment_id` bigint unsigned NOT NULL,
  `owner_type` varchar(64) NOT NULL,
  `owner_id` bigint unsigned NOT NULL,
  `slot` varchar(64) NOT NULL,
  `created_by` bigint unsigned DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`owner_type`,`owner_id`,`slot`,`attachment_id`),
  KEY `idx_attachment_references_file` (`attachment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
