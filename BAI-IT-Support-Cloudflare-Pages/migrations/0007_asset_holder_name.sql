ALTER TABLE asset_items ADD COLUMN holder_name TEXT;
UPDATE asset_items SET holder_name=(SELECT full_name FROM asset_employees WHERE asset_employees.id=asset_items.employee_id) WHERE employee_id IS NOT NULL;
