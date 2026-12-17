-- 仅由 db:seed:demo 在开发或测试库执行。命令设置 @demo_actor 并负责事务和审计。
INSERT INTO item_categories (category_code, category_name, item_kind, created_by, updated_by)
VALUES ('DEMO-FINISHED', '演示成品', 'finished_product', @demo_actor, @demo_actor);

-- @statement
SET @finished_category = LAST_INSERT_ID(), @empty_spec = '{"columns":[],"rows":[]}';

-- @statement
INSERT INTO products
  (item_code, product_name, category_id, unit, acquire_method, spec_values, created_by, updated_by)
VALUES
  ('HMCYE50T130G-MB', 'SMT Microstrip Circulator', @finished_category, 'pcs', 'self_made', @empty_spec, @demo_actor, @demo_actor);

-- @statement
SET @demo_product = LAST_INSERT_ID();

-- @statement
INSERT INTO item_categories (category_code, category_name, item_kind, created_by, updated_by)
VALUES ('DEMO-MATERIAL', '演示物料', 'material', @demo_actor, @demo_actor);

-- @statement
SET @material_category = LAST_INSERT_ID();

-- @statement
INSERT INTO materials
  (material_code, material_name, category_id, unit, acquire_method, spec_values, created_by, updated_by)
VALUES
  ('HZ7.778.025', '底板',         @material_category, 'pcs', 'purchased', @empty_spec, @demo_actor, @demo_actor),
  ('HZ7.771.011', '微电路',       @material_category, 'pcs', 'purchased', @empty_spec, @demo_actor, @demo_actor),
  ('HZ7.774.009', '陶瓷片',       @material_category, 'pcs', 'purchased', @empty_spec, @demo_actor, @demo_actor),
  ('HZ7.770.011', '永磁体',       @material_category, 'pcs', 'purchased', @empty_spec, @demo_actor, @demo_actor),
  ('HZ7.772.007', '屏蔽罩',       @material_category, 'pcs', 'purchased', @empty_spec, @demo_actor, @demo_actor),
  ('DEMO-PIN',    '演示用定位销', @material_category, '件',  'purchased', @empty_spec, @demo_actor, @demo_actor);

-- @statement
INSERT INTO product_bom_line (product_id, material_id, quantity_per_unit)
SELECT @demo_product, id, 1
FROM materials
WHERE category_id = @material_category
ORDER BY id;
