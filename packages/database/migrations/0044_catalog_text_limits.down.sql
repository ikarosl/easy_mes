ALTER TABLE products MODIFY item_code VARCHAR(100) NOT NULL, MODIFY product_name VARCHAR(200) NOT NULL;

-- @statement
ALTER TABLE materials MODIFY material_code VARCHAR(100) NOT NULL, MODIFY material_name VARCHAR(200) NOT NULL;

-- @statement
ALTER TABLE material_variants MODIFY variant_code VARCHAR(122) NOT NULL;
