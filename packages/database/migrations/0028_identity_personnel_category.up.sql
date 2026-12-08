ALTER TABLE `identity_personnel`
  ADD COLUMN `category` varchar(20) NOT NULL DEFAULT 'operator' AFTER `name`;
