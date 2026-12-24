-- 迁移前已核对两表只含空规格表。规格书、备注及档案修改时间保持不变。
ALTER TABLE products MODIFY COLUMN spec_values TEXT NOT NULL;

-- @statement
UPDATE products SET spec_values = '', updated_at = updated_at
WHERE CAST(spec_values AS JSON) = JSON_OBJECT('columns', JSON_ARRAY(), 'rows', JSON_ARRAY());

-- @statement
ALTER TABLE materials MODIFY COLUMN spec_values TEXT NOT NULL;

-- @statement
UPDATE materials SET spec_values = '', updated_at = updated_at
WHERE CAST(spec_values AS JSON) = JSON_OBJECT('columns', JSON_ARRAY(), 'rows', JSON_ARRAY());
