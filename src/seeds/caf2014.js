/** CAF2014 Coffee Agroforestry Model field questionnaire, expressed in the Greevyne Collect form format. */

const YEARS = [2020, 2021, 2022, 2023, 2024, 2025].map((y) => ({ value: String(y), label: String(y) }));

const when = (field, op, value) => ({ match: "all", rules: [{ field, op, value }] });
const whenYes = (field) => when(field, "equals", "yes");
const whenNo = (field) => when(field, "equals", "no");

const q = (key, label, type, extra = {}) => ({ key, label, type, ...extra });
const text = (key, label, extra) => q(key, label, "text", extra);
const longText = (key, label, extra) => q(key, label, "textarea", extra);
const int = (key, label, extra) => q(key, label, "integer", { min: 0, ...extra });
const dec = (key, label, extra) => q(key, label, "decimal", { min: 0, ...extra });
const pct = (key, label, extra) => dec(key, label, { unit: "%", max: 100, ...extra });
const date = (key, label, extra) => q(key, label, "date", extra);
const yesNo = (key, label, extra) => q(key, label, "yes_no", extra);
const choice = (key, label, options, extra) =>
  q(key, label, "select_one", { options: options.map(([value, optionLabel]) => ({ value, label: optionLabel })), ...extra });

const INTENSITY = [
  ["light", "Light"],
  ["moderate", "Moderate"],
  ["severe", "Severe"],
];
const UNIFORMITY = [
  ["uniform", "Uniform"],
  ["selective", "Selective"],
];
const SEVERITY = [
  ["none", "None"],
  ["low", "Low"],
  ["moderate", "Moderate"],
  ["high", "High"],
];
const PRODUCT_TYPES = [
  ["green_cherries", "Green cherries"],
  ["dried_cherries", "Dried cherries"],
  ["parchment", "Parchment"],
  ["green_beans", "Green beans"],
  ["other", "Other"],
];
const SOIL_TEXTURES = [
  ["sand", "Sand"],
  ["loamy_sand", "Loamy sand"],
  ["sandy_loam", "Sandy loam"],
  ["loam", "Loam"],
  ["silt_loam", "Silt loam"],
  ["silt", "Silt"],
  ["sandy_clay_loam", "Sandy clay loam"],
  ["clay_loam", "Clay loam"],
  ["silty_clay_loam", "Silty clay loam"],
  ["sandy_clay", "Sandy clay"],
  ["silty_clay", "Silty clay"],
  ["clay", "Clay"],
];

const yearly = (key, label, columns, extra = {}) =>
  q(key, label, "table", { table: { rows: { mode: "fixed", label: "Year", items: YEARS }, columns }, ...extra });

const schema = {
  sections: [
    {
      id: "a",
      title: "A. Farm and plot identification",
      fields: [
        text("a01_county", "County", { required: true }),
        text("a02_subcounty", "Sub-county", { required: true }),
        text("a03_ward_village", "Ward / village"),
        q("a04_location", "Plot location (latitude / longitude)", "gps", {
          required: true,
          hint: "Stand in the coffee plot and capture GPS. Altitude is recorded when the device provides it.",
        }),
        dec("a06_elevation", "Elevation", { unit: "m a.s.l.", max: 6000 }),
        dec("a07_farm_area", "Total farm area", { unit: "ha" }),
        dec("a08_coffee_plot_area", "Coffee plot area", { unit: "ha" }),
        dec("a09_harvested_area", "Area actually harvested for coffee", { unit: "ha" }),
        choice("a10_production_system", "Coffee production system", [
          ["full_sun", "Full sun"],
          ["shaded", "Shaded"],
          ["mixed", "Mixed"],
        ]),
        choice("a11_species", "Coffee species", [
          ["arabica", "Arabica"],
          ["robusta", "Robusta"],
          ["other", "Other"],
        ]),
        text("a11_species_other", "Specify other coffee species", { relevant: when("a11_species", "equals", "other") }),
        yesNo("a12_homogeneous", "Is the plot homogeneous in management and planting structure?"),
        longText("a13_zones", "Describe the different management or planting zones", { relevant: whenNo("a12_homogeneous") }),
      ],
    },
    {
      id: "b",
      title: "B. Coffee crop characteristics",
      fields: [
        text("b01_cultivar", "Coffee cultivar / variety"),
        int("b02_year_established", "Year of coffee establishment", { min: 1900, max: 2100 }),
        int("b03_plant_age", "Approximate age of coffee plants", { unit: "years", max: 150 }),
        dec("b04_planting_density", "Coffee planting density", { unit: "plants ha⁻¹" }),
        dec("b05_row_spacing", "Row spacing", { unit: "m" }),
        dec("b06_plant_spacing", "Plant spacing within rows", { unit: "m" }),
        int("b07_plants_total", "Number of coffee plants in the plot"),
        int("b08_plants_productive", "Number of productive coffee plants"),
        int("b09_plants_nonproductive", "Number of non-productive coffee plants"),
        int("b10_plants_missing", "Number of missing or dead coffee plants"),
        dec("b11_plant_height", "Current coffee plant height", { unit: "m" }),
        dec("b12_stem_diameter", "Average coffee stem diameter", { unit: "cm" }),
        dec("b13_canopy_diameter", "Average coffee canopy diameter", { unit: "m" }),
        yearly("b19_replanting", "B19. Coffee replanting and rejuvenation — yearly record", [
          yesNo("replanted", "Were coffee trees replaced or replanted?"),
          int("replanted_count", "Number replanted", { relevant: whenYes("replanted") }),
          yesNo("stumped", "Was coffee stumping/rejuvenation practised?"),
          int("stumped_count", "Number of plants affected", { relevant: whenYes("stumped") }),
          text("details", "Frequency / details"),
        ]),
      ],
    },
    {
      id: "c",
      title: "C. Coffee pruning and crop management",
      fields: [
        yesNo("c01_pruning", "Is coffee pruning practised?", { required: true }),
        text("c02_pruning_type", "What type of pruning is practised?", { relevant: whenYes("c01_pruning") }),
        text("c03_pruning_timing", "When does coffee pruning normally occur?", { relevant: whenYes("c01_pruning") }),
        date("c04_first_pruning", "Exact or approximate first pruning date", { relevant: whenYes("c01_pruning") }),
        int("c05_prunings_per_year", "How many times is coffee pruned per year?", { relevant: whenYes("c01_pruning") }),
        yesNo("c06_pruned_every_year", "Is pruning done every year?", { relevant: whenYes("c01_pruning") }),
        dec("c07_pruning_interval", "Pruning interval", {
          unit: "years",
          relevant: {
            match: "all",
            rules: [
              { field: "c01_pruning", op: "equals", value: "yes" },
              { field: "c06_pruned_every_year", op: "equals", value: "no" },
            ],
          },
        }),
        choice("c08_pruning_intensity", "Is pruning light, moderate or severe?", INTENSITY, { relevant: whenYes("c01_pruning") }),
        pct("c09_fraction_removed", "Fraction of coffee biomass or canopy removed", { relevant: whenYes("c01_pruning") }),
        choice("c10_uniformity", "Is pruning applied uniformly or selectively?", UNIFORMITY, { relevant: whenYes("c01_pruning") }),
        yearly("c11_pruning_history", "Coffee pruning — yearly record", [
          yesNo("pruned", "Was coffee pruned?"),
          text("pruning_type", "Type of pruning", { relevant: whenYes("pruned") }),
          int("events", "Number of pruning events", { relevant: whenYes("pruned") }),
          choice("intensity", "Intensity", INTENSITY, { relevant: whenYes("pruned") }),
          pct("fraction_removed", "Fraction of biomass/canopy removed", { relevant: whenYes("pruned") }),
          choice("uniformity", "Uniform or selective", UNIFORMITY, { relevant: whenYes("pruned") }),
          text("notes", "Notes / changes from previous year"),
        ]),
      ],
    },
    {
      id: "d",
      title: "D. Shade-tree characteristics",
      fields: [
        yesNo("d01_shade_present", "Are shade trees present in the coffee plot?", { required: true }),
        text("d02_main_species", "Main shade-tree species", { relevant: whenYes("d01_shade_present") }),
        int("d03_year_established", "Year shade trees were established", {
          min: 1900,
          max: 2100,
          relevant: whenYes("d01_shade_present"),
        }),
        int("d04_tree_age", "Approximate shade-tree age", { unit: "years", relevant: whenYes("d01_shade_present") }),
        int("d05_tree_count", "Number of shade trees in the plot", { relevant: whenYes("d01_shade_present") }),
        dec("d06_tree_density", "Shade-tree density", { unit: "trees ha⁻¹", relevant: whenYes("d01_shade_present") }),
        choice(
          "d07_arrangement",
          "Are shade trees planted in rows or scattered?",
          [
            ["rows", "In rows"],
            ["scattered", "Scattered"],
            ["mixed", "Mixed"],
          ],
          { relevant: whenYes("d01_shade_present") }
        ),
        dec("d08_tree_spacing", "Shade-tree spacing", { unit: "m", relevant: whenYes("d01_shade_present") }),
        yesNo("d09_multiple_species", "Are there multiple shade-tree species?", { relevant: whenYes("d01_shade_present") }),
        q("d10_trees_per_species", "Number of trees per species", "table", {
          relevant: {
            match: "all",
            rules: [
              { field: "d01_shade_present", op: "equals", value: "yes" },
              { field: "d09_multiple_species", op: "equals", value: "yes" },
            ],
          },
          table: {
            rows: { mode: "repeat", label: "Species", max: 50 },
            columns: [text("species", "Species name", { required: true }), int("tree_count", "Number of trees")],
          },
        }),
        dec("d11_tree_height", "Average shade-tree height", { unit: "m", relevant: whenYes("d01_shade_present") }),
        dec("d12_stem_diameter", "Average stem diameter", { unit: "cm", relevant: whenYes("d01_shade_present") }),
        pct("d13_shade_coverage", "Approximate shade coverage", { relevant: whenYes("d01_shade_present") }),
        yearly("d18_shade_history", "D18. Shade-tree replacement and density change — yearly record", [
          yesNo("replaced", "Were shade trees replaced?"),
          int("replaced_count", "Number replaced", { relevant: whenYes("replaced") }),
          text("replaced_species", "Species replaced", { relevant: whenYes("replaced") }),
          dec("density", "Shade-tree density", { unit: "trees ha⁻¹" }),
          pct("coverage", "Shade coverage"),
          text("notes", "Notes / change from previous year"),
        ]),
      ],
    },
    {
      id: "e",
      title: "E. Shade-tree pruning and thinning",
      fields: [
        yesNo("e01_pruned", "Are shade trees pruned?", { required: true }),
        text("e02_pruning_type", "What type of pruning is practised?", { relevant: whenYes("e01_pruned") }),
        q("e03_first_pruning_month", "Date or month of first pruning", "month", { relevant: whenYes("e01_pruned") }),
        int("e04_events_per_year", "Number of pruning events per year", { relevant: whenYes("e01_pruned") }),
        dec("e05_interval", "Pruning interval", { unit: "years", relevant: whenYes("e01_pruned") }),
        yesNo("e06_every_year", "Is pruning carried out every year?", { relevant: whenYes("e01_pruned") }),
        choice("e07_intensity", "Is pruning light, moderate or severe?", INTENSITY, { relevant: whenYes("e01_pruned") }),
        pct("e08_fraction_removed", "Fraction of tree biomass removed", { relevant: whenYes("e01_pruned") }),
        choice("e09_uniformity", "Is pruning uniform or selective?", UNIFORMITY, { relevant: whenYes("e01_pruned") }),
        choice(
          "e10_pruned_parts",
          "Are individual branches, whole crowns or selected trees pruned?",
          [
            ["branches", "Individual branches"],
            ["crowns", "Whole crowns"],
            ["selected_trees", "Selected trees"],
          ],
          { relevant: whenYes("e01_pruned") }
        ),
        q("e_thinning_note", "Current thinning practice", "note"),
        yesNo("e11_thinned", "Are shade trees thinned?", { required: true }),
        date("e12_first_thinning", "Date of first thinning", { relevant: whenYes("e11_thinned") }),
        int("e13_thinning_events", "Number of thinning events", { relevant: whenYes("e11_thinned") }),
        yesNo("e14_regular_intervals", "Is thinning repeated at regular intervals?", { relevant: whenYes("e11_thinned") }),
        int("e15_trees_removed", "Number of trees removed per event", { relevant: whenYes("e11_thinned") }),
        choice(
          "e16_thinning_selection",
          "Is thinning selective by species or tree size?",
          [
            ["species", "By species"],
            ["size", "By tree size"],
            ["both", "Both"],
            ["not_selective", "Not selective"],
          ],
          { relevant: whenYes("e11_thinned") }
        ),
        yearly("e19_pruning_thinning_history", "E19. Shade-tree pruning and thinning history — yearly record", [
          yesNo("pruned", "Was pruning done?"),
          text("pruning_type", "Pruning type", { relevant: whenYes("pruned") }),
          int("pruning_events", "Number of pruning events", { relevant: whenYes("pruned") }),
          choice("intensity", "Pruning intensity", INTENSITY, { relevant: whenYes("pruned") }),
          pct("fraction_removed", "Fraction of biomass removed", { relevant: whenYes("pruned") }),
          yesNo("thinned", "Was thinning done?"),
          int("trees_removed", "Number of trees removed", { relevant: whenYes("thinned") }),
          yesNo("thinning_selective", "Thinning selective?", { relevant: whenYes("thinned") }),
          text("notes", "Notes / changes from previous year"),
        ]),
      ],
    },
    {
      id: "f",
      title: "F. Fertilizer and soil fertility management",
      fields: [
        yesNo("f01_fertilizer", "Is fertilizer applied to coffee?", { required: true }),
        text("f02_product", "Fertilizer product name", { relevant: whenYes("f01_fertilizer") }),
        text("f03_formulation", "Fertilizer formulation / NPK ratio", {
          hint: "e.g. 17:17:17 or 20:10:10",
          relevant: whenYes("f01_fertilizer"),
        }),
        pct("f04_n_content", "Nitrogen content", { relevant: whenYes("f01_fertilizer") }),
        pct("f05_p_content", "Phosphorus content", { relevant: whenYes("f01_fertilizer") }),
        pct("f06_k_content", "Potassium content", { relevant: whenYes("f01_fertilizer") }),
        dec("f08_total_quantity", "Total fertilizer quantity applied per year", { unit: "kg", relevant: whenYes("f01_fertilizer") }),
        dec("f09_quantity_per_ha", "Fertilizer quantity applied per hectare", { unit: "kg ha⁻¹", relevant: whenYes("f01_fertilizer") }),
        dec("f10_n_per_ha", "Estimated nitrogen applied per hectare", { unit: "kg N ha⁻¹", relevant: whenYes("f01_fertilizer") }),
        int("f11_applications", "Number of fertilizer applications per year", { relevant: whenYes("f01_fertilizer") }),
        date("f12_first_application", "Date of first fertilizer application", { relevant: whenYes("f01_fertilizer") }),
        date("f13_second_application", "Date of second application", { relevant: whenYes("f01_fertilizer") }),
        date("f14_third_application", "Date of third application", { relevant: whenYes("f01_fertilizer") }),
        text("f15_other_applications", "Date of other applications", { relevant: whenYes("f01_fertilizer") }),
        choice(
          "f16_method",
          "Is fertilizer applied uniformly or around individual plants?",
          [
            ["uniform", "Uniformly"],
            ["per_plant", "Around individual plants"],
          ],
          { relevant: whenYes("f01_fertilizer") }
        ),
        choice(
          "f17_target",
          "Is fertilizer applied to coffee only or also to shade trees?",
          [
            ["coffee_only", "Coffee only"],
            ["coffee_and_shade", "Coffee and shade trees"],
          ],
          { relevant: whenYes("f01_fertilizer") }
        ),
        yearly("f18_fertilizer_history", "F18. Fertilizer use history — yearly record", [
          yesNo("applied", "Was fertilizer applied?"),
          text("product", "Product name", { relevant: whenYes("applied") }),
          text("formulation", "Formulation / NPK", { hint: "e.g. 17:17:17", relevant: whenYes("applied") }),
          dec("total_kg", "Total quantity applied", { unit: "kg", relevant: whenYes("applied") }),
          dec("kg_per_ha", "Quantity per ha", { unit: "kg ha⁻¹", relevant: whenYes("applied") }),
          dec("n_per_ha", "Estimated N per ha", { unit: "kg N ha⁻¹", relevant: whenYes("applied") }),
          int("applications", "Number of applications", { relevant: whenYes("applied") }),
          text("dates", "Application dates", { relevant: whenYes("applied") }),
          choice(
            "method",
            "Uniform or per-plant",
            [
              ["uniform", "Uniform"],
              ["per_plant", "Per plant"],
            ],
            { relevant: whenYes("applied") }
          ),
          choice(
            "target",
            "Applied to coffee only or also shade trees",
            [
              ["coffee_only", "Coffee only"],
              ["coffee_and_shade", "Coffee and shade trees"],
            ],
            { relevant: whenYes("applied") }
          ),
        ]),
        yearly("f26_irrigation", "F26–F27. Irrigation — yearly record", [
          yesNo("irrigated", "Was irrigation used?"),
          text("dates", "Irrigation dates", { relevant: whenYes("irrigated") }),
          text("frequency", "Frequency", { relevant: whenYes("irrigated") }),
          text("water_quantity", "Water quantity applied", { hint: "Include the unit, e.g. 20 L/plant", relevant: whenYes("irrigated") }),
          text("notes", "Notes"),
        ]),
        yesNo("f28_other_fertility", "Is any other soil fertility management practised?"),
        longText("f29_other_fertility_details", "Describe the other soil fertility management", {
          hint: "e.g. manure, compost, mulching, lime",
          relevant: whenYes("f28_other_fertility"),
        }),
      ],
    },
    {
      id: "g",
      title: "G. Soil sampling and soil characteristics",
      fields: [
        text("g01_soil_type", "Soil type / classification"),
        q("g02_sampling_location", "Soil sampling location coordinates", "gps"),
        date("g03_sampling_date", "Sampling date"),
        dec("g04_sampling_depth", "Sampling depth", { unit: "cm" }),
        dec("g05_soil_depth", "Soil depth", { unit: "cm" }),
        choice("g06_texture", "Soil texture", SOIL_TEXTURES),
        pct("g07_sand", "Sand content"),
        pct("g08_silt", "Silt content"),
        pct("g09_clay", "Clay content"),
        dec("g10_bulk_density", "Bulk density", { unit: "g cm⁻³", max: 3 }),
        pct("g11_soc", "Soil organic carbon"),
        dec("g12_soc_stock", "Soil organic carbon stock", { unit: "t C ha⁻¹" }),
        pct("g13_total_n", "Total soil nitrogen"),
        dec("g14_n_stock", "Total soil nitrogen stock", { unit: "t N ha⁻¹" }),
        dec("g15_ph", "Soil pH", { max: 14 }),
        yearly("g16_soil_history", "Soil sampling — yearly record", [
          yesNo("sampled", "Was soil sampled?"),
          date("sampling_date", "Sampling date", { relevant: whenYes("sampled") }),
          dec("sampling_depth", "Sampling depth", { unit: "cm", relevant: whenYes("sampled") }),
          choice("texture", "Soil texture", SOIL_TEXTURES, { relevant: whenYes("sampled") }),
          pct("sand", "Sand", { relevant: whenYes("sampled") }),
          pct("silt", "Silt", { relevant: whenYes("sampled") }),
          pct("clay", "Clay", { relevant: whenYes("sampled") }),
          dec("bulk_density", "Bulk density", { unit: "g cm⁻³", max: 3, relevant: whenYes("sampled") }),
          pct("soc", "SOC", { relevant: whenYes("sampled") }),
          dec("soc_stock", "SOC stock", { unit: "t C ha⁻¹", relevant: whenYes("sampled") }),
          pct("total_n", "Total N", { relevant: whenYes("sampled") }),
          dec("n_stock", "Total N stock", { unit: "t N ha⁻¹", relevant: whenYes("sampled") }),
          dec("ph", "pH", { max: 14, relevant: whenYes("sampled") }),
          text("notes", "Notes"),
        ]),
      ],
    },
    {
      id: "j",
      title: "J. Coffee flowering, fruit development and yield",
      fields: [
        date("j01_first_flowering", "First flowering date"),
        text("j02_main_flowering_period", "Main flowering period", { hint: "e.g. March–April" }),
        int("j03_flowering_events", "Number of flowering events per year"),
        date("j04_fruit_set", "Approximate date of fruit set"),
        text("j05_berry_development", "Main berry development period"),
        date("j06_first_harvest", "First harvest date"),
        date("j07_last_harvest", "Last harvest date"),
        int("j08_harvests_per_year", "Number of harvests per year"),
        choice("j09_product_type", "Product type used in yield records", PRODUCT_TYPES),
        text("j09_product_type_other", "Specify other product type", { relevant: when("j09_product_type", "equals", "other") }),
        pct("j10_moisture", "Moisture content of harvested product"),
        yearly("j11_harvest_records", "Harvest records — yearly", [
          date("harvest_date", "Harvest date"),
          dec("green_cherries_kg", "Total harvested green coffee cherries", { unit: "kg" }),
          dec("green_cherry_yield", "Green cherry yield per ha", { unit: "kg ha⁻¹" }),
          dec("dried_cherries_kg", "Dried cherries", { unit: "kg" }),
          dec("beans_kg", "Processed coffee beans", { unit: "kg" }),
          choice("product_type", "Product type", PRODUCT_TYPES),
          pct("moisture", "Moisture content"),
          text("notes", "Notes"),
        ]),
        yearly("j12_annual_yield", "Annual coffee yield — yearly record", [
          dec("green_cherries_kg", "Total green cherries", { unit: "kg" }),
          dec("green_cherry_yield", "Green cherry yield", { unit: "kg ha⁻¹" }),
          dec("dried_cherries_kg", "Dried cherries", { unit: "kg" }),
          dec("beans_kg", "Processed beans", { unit: "kg" }),
          choice("product_type", "Product type", PRODUCT_TYPES),
          pct("moisture", "Moisture content"),
          text("notes", "Notes"),
        ]),
        yesNo("j18_alternating_yield", "Were there high-yield and low-yield alternating years?"),
        longText("j19_alternating_pattern", "Describe the pattern", { relevant: whenYes("j18_alternating_yield") }),
        int("j20_productive_plants", "Number of productive coffee plants"),
        int("j21_harvested_plants", "Number of harvested plants"),
        dec("j22_yield_per_plant", "Average yield per productive plant", { unit: "kg plant⁻¹" }),
      ],
    },
    {
      id: "k",
      title: "K. Pest, disease and other yield constraints",
      fields: [
        yearly("k01_leaf_rust", "K1–K3. Coffee leaf rust — yearly record", [
          yesNo("occurred", "Coffee leaf rust occurred?"),
          choice("severity", "Severity", SEVERITY, { relevant: whenYes("occurred") }),
          text("notes", "Notes"),
        ]),
        yearly("k04_berry_disease", "K4–K6. Coffee berry disease — yearly record", [
          yesNo("occurred", "Coffee berry disease occurred?"),
          choice("severity", "Severity", SEVERITY, { relevant: whenYes("occurred") }),
          text("notes", "Notes"),
        ]),
        yearly("k07_other_pests", "K7. Other coffee pests or diseases — yearly record", [
          text("name", "Pest / disease name"),
          yesNo("occurred", "Occurred?"),
          choice("severity", "Severity", SEVERITY, { relevant: whenYes("occurred") }),
          text("notes", "Notes"),
        ]),
        yearly("k08_climate", "K8–K13. Climate and weather constraints — yearly record", [
          yesNo("drought", "Drought affected production?"),
          yesNo("waterlogging", "Waterlogging affected production?"),
          yesNo("heat", "Severe heat affected production?"),
          yesNo("cold", "Severe cold affected production?"),
          yesNo("storm", "Major storm/hail/weather damage?"),
          longText("description", "Description / severity"),
        ]),
      ],
    },
  ],
};

module.exports = {
  code: "CAF2014",
  title: "CAF2014 Coffee Agroforestry Model: Field Data Collection Questionnaire",
  description: "Farm, crop, shade, management, soil, yield and constraint data for CAF2014 coffee agroforestry modelling (2020–2025).",
  schema,
};
