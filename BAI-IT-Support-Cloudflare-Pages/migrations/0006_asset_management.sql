PRAGMA foreign_keys = ON;

-- BAI IT Asset Management: isolated asset domain; does not alter ticket tables.
CREATE TABLE IF NOT EXISTS asset_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_locations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  site TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_employees (
  id TEXT PRIMARY KEY,
  employee_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  position TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  location_id TEXT REFERENCES asset_locations(id),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_items (
  id TEXT PRIMARY KEY,
  asset_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  category_id TEXT NOT NULL REFERENCES asset_categories(id),
  asset_name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  serial_number TEXT DEFAULT NULL UNIQUE COLLATE NOCASE,
  specification TEXT NOT NULL DEFAULT '',
  acquisition_date TEXT,
  acquisition_value REAL,
  location_id TEXT REFERENCES asset_locations(id),
  employee_id TEXT REFERENCES asset_employees(id),
  status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available','Assigned','Maintenance','Damaged','Lost','Returned','Retired')),
  condition TEXT NOT NULL DEFAULT 'Good' CHECK(condition IN ('New','Good','Fair','Damaged')),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_asset_items_status ON asset_items(status);
CREATE INDEX IF NOT EXISTS idx_asset_items_employee ON asset_items(employee_id);
CREATE INDEX IF NOT EXISTS idx_asset_items_category ON asset_items(category_id);
CREATE TABLE IF NOT EXISTS asset_handovers (
  id TEXT PRIMARY KEY,
  handover_no TEXT NOT NULL UNIQUE,
  reference_type TEXT NOT NULL CHECK(reference_type IN ('Renewal','Additional','New MS','Project')),
  employee_id TEXT NOT NULL REFERENCES asset_employees(id),
  handed_over_by TEXT NOT NULL DEFAULT '',
  acknowledged_by TEXT NOT NULL DEFAULT '',
  handover_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_handover_items (
  id TEXT PRIMARY KEY,
  handover_id TEXT NOT NULL REFERENCES asset_handovers(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES asset_items(id),
  accessories TEXT NOT NULL DEFAULT '',
  condition_at_handover TEXT NOT NULL DEFAULT 'Good',
  UNIQUE(handover_id,asset_id)
);
CREATE TABLE IF NOT EXISTS asset_returns (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES asset_items(id),
  employee_id TEXT REFERENCES asset_employees(id),
  return_date TEXT NOT NULL,
  condition_on_return TEXT NOT NULL DEFAULT 'Good',
  accessories_returned TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  received_by TEXT NOT NULL DEFAULT '',
  acknowledged_by TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_maintenance (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES asset_items(id),
  reported_date TEXT NOT NULL,
  completed_date TEXT,
  issue TEXT NOT NULL,
  action_taken TEXT NOT NULL DEFAULT '',
  vendor TEXT NOT NULL DEFAULT '',
  cost REAL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','In Progress','Completed')),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_incidents (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES asset_items(id),
  incident_date TEXT NOT NULL,
  incident_type TEXT NOT NULL CHECK(incident_type IN ('Damage','Lost','Stolen','Other')),
  description TEXT NOT NULL,
  follow_up TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Investigating','Resolved')),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_history (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES asset_items(id),
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  event_data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_asset_history_asset ON asset_history(asset_id,created_at);
INSERT OR IGNORE INTO asset_locations(id,name,site) VALUES ('loc-mempawah','Plant / Mempawah','Mempawah, Kalimantan Barat'),('loc-jakarta','Head Office / Jakarta','Jakarta');
INSERT OR IGNORE INTO asset_categories(id,name,code) VALUES
 ('cat-laptop','Laptop','LTP'),('cat-desktop','Desktop / PC','PC'),
 ('cat-monitor','Monitor','MON'),('cat-printer','Printer / Scanner','PRN'),
 ('cat-network','Network Equipment','NET'),('cat-cctv','CCTV / Security','CCTV'),
 ('cat-server','Server / Storage','SRV'),('cat-meeting','Meeting Equipment','MTG'),
 ('cat-other','Other IT Equipment','OTH');
