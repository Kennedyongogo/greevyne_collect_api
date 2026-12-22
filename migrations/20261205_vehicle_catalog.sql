-- Kenya commercial vehicle catalog (makes → models → year specs)
-- Specs are typical market ranges for driver autofill; drivers may override.

CREATE TABLE IF NOT EXISTS vehicle_makes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  country VARCHAR(80),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicle_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  make_id UUID NOT NULL REFERENCES vehicle_makes(id) ON DELETE CASCADE,
  vehicle_type_code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  body_style VARCHAR(80),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (make_id, name)
);

CREATE INDEX IF NOT EXISTS vehicle_models_type_code_idx ON vehicle_models (vehicle_type_code);

CREATE TABLE IF NOT EXISTS vehicle_model_specs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id UUID NOT NULL REFERENCES vehicle_models(id) ON DELETE CASCADE,
  year_from INTEGER NOT NULL,
  year_to INTEGER NOT NULL,
  payload_kg NUMERIC(10, 2),
  cargo_volume_m3 NUMERIC(10, 3),
  fuel_type VARCHAR(20) NOT NULL DEFAULT 'diesel'
    CHECK (fuel_type IN ('petrol', 'diesel', 'electric', 'hybrid')),
  tank_liters NUMERIC(8, 2),
  fuel_consumption_km_per_liter NUMERIC(8, 3),
  length_m NUMERIC(6, 2),
  width_m NUMERIC(6, 2),
  height_m NUMERIC(6, 2),
  notes VARCHAR(255),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS vehicle_model_specs_model_years_idx
  ON vehicle_model_specs (model_id, year_from, year_to);
