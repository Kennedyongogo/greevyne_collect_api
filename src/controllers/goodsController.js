const { loadGoodsCatalog } = require("../services/cargoEstimatorService");

function publicGoodsRow(g) {
  return {
    name: g.name,
    category: g.category,
    subcategory: g.subcategory,
    aliases: g.aliases || [],
    typical_weight_kg: g.typical_weight_kg ?? null,
    weight_min_kg: g.weight_min_kg ?? null,
    weight_max_kg: g.weight_max_kg ?? null,
    typical_length_cm: g.typical_length_cm ?? null,
    typical_width_cm: g.typical_width_cm ?? null,
    typical_height_cm: g.typical_height_cm ?? null,
    estimated_density: g.estimated_density ?? null,
    weight_method: g.weight_method || "reference",
  };
}

function matchesQuery(g, q) {
  if (!q) return true;
  const hay = [g.name, g.category, g.subcategory, ...(g.aliases || [])]
    .join(" ")
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => hay.includes(token));
}

exports.listGoods = async (req, res, next) => {
  try {
    const goods = await loadGoodsCatalog();
    const q = String(req.query.q || "").trim();
    const category = String(req.query.category || "").trim().toLowerCase();

    let rows = goods
      .map(publicGoodsRow)
      .filter((g) => String(g.name).toLowerCase() !== "general cargo");

    if (category) {
      rows = rows.filter((g) => String(g.category || "").toLowerCase() === category);
    }
    if (q) {
      rows = rows.filter((g) => matchesQuery(g, q));
    }

    const categories = [...new Set(rows.map((g) => g.category).filter(Boolean))].sort();

    res.json({
      success: true,
      data: {
        items: rows,
        categories,
        count: rows.length,
      },
    });
  } catch (error) {
    next(error);
  }
};
