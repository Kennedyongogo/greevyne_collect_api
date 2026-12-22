const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const { Goods } = require("../models");

async function loadGoodsCatalog() {
  // Catalog is DB-only — no hardcoded fallback
  const rows = await Goods.findAll({
    where: { is_active: true },
    order: [["name", "ASC"]],
  });
  return rows.map((r) => {
    const j = r.toJSON();
    return {
      id: j.id,
      name: j.name,
      category: j.category,
      subcategory: j.subcategory,
      aliases: j.aliases || [],
      typical_length_cm: Number(j.typical_length_cm),
      typical_width_cm: Number(j.typical_width_cm),
      typical_height_cm: Number(j.typical_height_cm),
      typical_weight_kg:
        j.typical_weight_kg != null ? Number(j.typical_weight_kg) : null,
      weight_min_kg: j.weight_min_kg != null ? Number(j.weight_min_kg) : null,
      weight_max_kg: j.weight_max_kg != null ? Number(j.weight_max_kg) : null,
      weight_method: j.weight_method || "reference",
      estimated_density:
        j.estimated_density != null ? Number(j.estimated_density) : null,
      density_unit: j.density_unit || "kg_per_m3",
      yolo_labels: j.yolo_labels || [],
    };
  });
}

function estimateCargoWithPython({
  item_name,
  quantity,
  image_path,
  declared_weight_kg,
  length_cm,
  width_cm,
  height_cm,
  density,
  diameter_mm,
  length_m,
  goods,
}) {
  return new Promise((resolve, reject) => {
    const pythonPath = process.env.PYTHON_BIN || "python";
    const scriptPath = path.join(__dirname, "..", "python", "cargo_estimator.py");
    const child = spawn(pythonPath, [scriptPath], { stdio: ["pipe", "pipe", "pipe"] });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(stderr || "Python estimator failed"));
      try {
        resolve(JSON.parse(stdout));
      } catch (_error) {
        reject(new Error("Invalid estimator output"));
      }
    });

    const absoluteImage =
      image_path && fs.existsSync(image_path) ? path.resolve(image_path) : null;

    child.stdin.write(
      JSON.stringify({
        item_name,
        quantity,
        image_path: absoluteImage,
        declared_weight_kg,
        length_cm,
        width_cm,
        height_cm,
        density,
        diameter_mm,
        length_m,
        goods: goods || undefined,
      })
    );
    child.stdin.end();
  });
}

async function estimateCargo(params) {
  const goods = params.goods || (await loadGoodsCatalog());
  return estimateCargoWithPython({ ...params, goods });
}

module.exports = {
  estimateCargoWithPython,
  estimateCargo,
  loadGoodsCatalog,
};
