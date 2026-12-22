const {
  User,
  DriverProfile,
  Transporter,
  TransporterMember,
  Vehicle,
  VehicleType,
  VehicleCostProfile,
  VehicleDocument,
  sequelize,
} = require("../models");
const {
  VERIFICATION_STATUSES,
  applyDriverVerificationStatus,
  markDriverForReReview,
} = require("../services/driverVerification");
const { cacheRead, cacheWrite, bustDriverPublicCaches } = require("../middleware/cache");
const {
  ensureVehicleCatalogSeeded,
  ensureVehicleTypesReady,
} = require("../services/vehicleCatalogService");

function bustDriverSetupBootstrapCache(userId) {
  return bustDriverPublicCaches(userId);
}

/**
 * Deep nested includes (user -> transporters -> vehicles -> cost_profile) truncate
 * long Postgres/Sequelize column aliases (63-char limit), so fields like
 * fuel_consumption_km_per_liter become fuel_consumption_km_pe and disappear in the UI.
 * Load cost profiles in a separate query and attach them.
 */
async function attachVehicleCostProfiles(userOrUsers) {
  const users = (Array.isArray(userOrUsers) ? userOrUsers : [userOrUsers]).filter(Boolean);
  const vehicles = users.flatMap((user) =>
    (user.owned_transporters || []).flatMap((t) => t.vehicles || [])
  );
  if (!vehicles.length) return userOrUsers;

  const vehicleIds = [...new Set(vehicles.map((v) => v.id).filter(Boolean))];
  if (!vehicleIds.length) return userOrUsers;

  const profiles = await VehicleCostProfile.findAll({
    where: { vehicle_id: vehicleIds },
  });
  // Attach plain objects so nested toJSON() keeps full field names
  // (model instances set via setDataValue serialize incorrectly).
  const byVehicleId = new Map(
    profiles.map((p) => [p.vehicle_id, p.get({ plain: true })])
  );

  for (const vehicle of vehicles) {
    const profile = byVehicleId.get(vehicle.id) || null;
    if (typeof vehicle.setDataValue === "function") {
      vehicle.setDataValue("cost_profile", profile);
      // hasOne accessor ignores setDataValue when the association was not included;
      // keep dataValues + a direct own-property so v.cost_profile and toJSON both work.
      if (vehicle.dataValues) vehicle.dataValues.cost_profile = profile;
      try {
        Object.defineProperty(vehicle, "cost_profile", {
          configurable: true,
          enumerable: true,
          writable: true,
          value: profile,
        });
      } catch {
        vehicle.cost_profile = profile;
      }
    } else {
      vehicle.cost_profile = profile;
    }
  }

  return userOrUsers;
}

async function loadDriverBundle(userId, { lean = false } = {}) {
  const vehicleTypeInclude = {
    model: VehicleType,
    as: "vehicle_type",
  };
  const documentInclude = {
    model: VehicleDocument,
    as: "documents",
  };
  const vehicleInclude = {
    model: Vehicle,
    as: "vehicles",
    include: [vehicleTypeInclude, documentInclude],
  };
  const transporterInclude = {
    model: Transporter,
    as: "transporter",
  };
  const ownedTransporterInclude = {
    model: Transporter,
    as: "owned_transporters",
    include: [vehicleInclude],
  };

  if (lean) {
    vehicleTypeInclude.attributes = ["id", "code", "name"];
    documentInclude.attributes = [
      "id",
      "document_type",
      "document_url",
      "expires_at",
      "document_number",
    ];
    vehicleInclude.attributes = [
      "id",
      "transporter_id",
      "vehicle_type_id",
      "registration_number",
      "make",
      "model",
      "year",
      "color",
      "fuel_type",
      "payload_kg",
      "cargo_volume_m3",
      "image_url",
      "verification_status",
      "is_active",
    ];
    transporterInclude.attributes = [
      "id",
      "legal_name",
      "display_name",
      "registration_number",
      "tax_pin",
      "type",
    ];
    ownedTransporterInclude.attributes = [
      "id",
      "legal_name",
      "display_name",
      "registration_number",
      "tax_pin",
      "type",
      "owner_user_id",
    ];
  }

  const bundle = await User.findByPk(userId, {
    attributes: lean
      ? [
          "id",
          "full_name",
          "email",
          "phone",
          "role",
          "whatsapp_phone",
          "kra_pin",
          "national_id_number",
          "profile_image_url",
        ]
      : { exclude: ["password_hash"] },
    include: [
      {
        model: DriverProfile,
        as: "driver_profile",
        include: [transporterInclude],
      },
      ownedTransporterInclude,
    ],
  });

  await attachVehicleCostProfiles(bundle);
  return bundle;
}

exports.loadDriverBundle = loadDriverBundle;
exports.attachVehicleCostProfiles = attachVehicleCostProfiles;
exports.setupSummary = setupSummary;

function vehicleCostProfile(vehicle) {
  if (!vehicle) return null;
  if (typeof vehicle.get === "function") {
    const viaGet = vehicle.get("cost_profile");
    if (viaGet) return viaGet;
  }
  return vehicle.cost_profile || vehicle.dataValues?.cost_profile || null;
}

async function hasActivePaymentAccount(userId) {
  if (!userId) return false;
  const { DriverPaymentAccount } = require("../models");
  const row = await DriverPaymentAccount.findOne({
    where: { driver_user_id: userId, is_active: true },
    attributes: ["id"],
  });
  return Boolean(row);
}

function setupSummary(bundle, { hasPaymentAccount = false } = {}) {
  const profile = bundle?.driver_profile || null;
  const vehicles = (bundle?.owned_transporters || []).flatMap((t) => t.vehicles || []);
  const hasCost = vehicles.some((v) => Boolean(vehicleCostProfile(v)));
  const hasImage = vehicles.some((v) => Boolean(v.image_url));
  const hasDocuments = vehicles.some((v) => (v.documents || []).length > 0);
  const hasProfilePhoto = Boolean(bundle?.profile_image_url);
  const setupComplete =
    Boolean(profile?.license_number) &&
    hasProfilePhoto &&
    vehicles.length > 0 &&
    hasCost &&
    hasImage &&
    hasDocuments &&
    hasPaymentAccount;

  return {
    has_driver_profile: Boolean(profile),
    has_profile_photo: hasProfilePhoto,
    has_vehicle: vehicles.length > 0,
    has_cost_profile: hasCost,
    has_vehicle_image: hasImage,
    has_vehicle_documents: hasDocuments,
    has_payment_account: Boolean(hasPaymentAccount),
    setup_complete: setupComplete,
    verification_status: profile?.verification_status || null,
    driver_verified: profile?.verification_status === "verified",
    awaiting_admin_verification:
      setupComplete && profile?.verification_status === "pending",
  };
}

async function buildSetupSummary(bundle) {
  const userId = bundle?.id || bundle?.user_id || null;
  const hasPaymentAccount = await hasActivePaymentAccount(userId);
  return setupSummary(bundle, { hasPaymentAccount });
}

exports.buildSetupSummary = buildSetupSummary;

/** After login: become a driver with license details. */
exports.onboardDriver = async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const {
      license_number,
      license_class,
      license_expiry_date,
      id_number,
      years_experience,
      emergency_contact_name,
      emergency_contact_phone,
      whatsapp_phone,
      kra_pin,
      national_id_number,
      create_individual_transporter = true,
      transporter_legal_name,
      transporter_display_name,
      transporter_registration_number,
      transporter_tax_pin,
    } = req.body;

    if (!license_number) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: "license_number is required" });
    }

    const existingProfile = await DriverProfile.findOne({
      where: { user_id: req.userId },
      transaction,
    });
    if (existingProfile) {
      await transaction.rollback();
      return res.status(409).json({ success: false, message: "Driver profile already exists" });
    }

    const licenseTaken = await DriverProfile.findOne({
      where: { license_number: String(license_number).trim() },
      transaction,
    });
    if (licenseTaken) {
      await transaction.rollback();
      return res.status(409).json({ success: false, message: "license_number already in use" });
    }

    const user = await User.findByPk(req.userId, { transaction });
    if (!user) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: "User not found" });
    }

    if (user.role === "admin") {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: "Admin accounts cannot become drivers" });
    }

    const resolvedNationalId =
      national_id_number != null && String(national_id_number).trim()
        ? String(national_id_number).trim()
        : id_number
          ? String(id_number).trim()
          : null;

    await user.update(
      {
        role: "driver",
        whatsapp_phone:
          whatsapp_phone != null && String(whatsapp_phone).trim()
            ? String(whatsapp_phone).trim()
            : user.whatsapp_phone,
        kra_pin:
          kra_pin != null && String(kra_pin).trim() ? String(kra_pin).trim() : user.kra_pin,
        national_id_number: resolvedNationalId || user.national_id_number,
      },
      { transaction }
    );

    let transporter = null;
    if (create_individual_transporter) {
      transporter = await Transporter.create(
        {
          type: "individual",
          legal_name: transporter_legal_name || user.full_name,
          display_name: transporter_display_name || transporter_legal_name || user.full_name,
          registration_number: transporter_registration_number || null,
          tax_pin: transporter_tax_pin || null,
          owner_user_id: user.id,
          support_phone: user.phone,
          support_email: user.email,
          verification_status: "pending",
          is_active: true,
        },
        { transaction }
      );

      await TransporterMember.create(
        {
          transporter_id: transporter.id,
          user_id: user.id,
          member_role: "owner",
          is_active: true,
        },
        { transaction }
      );
    }

    const profile = await DriverProfile.create(
      {
        user_id: user.id,
        transporter_id: transporter ? transporter.id : null,
        license_number: String(license_number).trim(),
        license_class: license_class || null,
        license_expiry_date: license_expiry_date || null,
        id_number: id_number || null,
        years_experience: years_experience || null,
        emergency_contact_name: emergency_contact_name || null,
        emergency_contact_phone: emergency_contact_phone || null,
        verification_status: "pending",
        is_active: true,
      },
      { transaction }
    );

    await transaction.commit();
    await bustDriverSetupBootstrapCache(user.id);

    const bundle = await loadDriverBundle(user.id);
    return res.status(201).json({
      success: true,
      message: "Driver onboarding started. Add vehicles next, then await admin verification.",
      data: {
        user: bundle,
        driver_profile: profile,
        transporter,
        setup: await buildSetupSummary(bundle),
      },
    });
  } catch (error) {
    await transaction.rollback();
    return next(error);
  }
};

exports.getMyDriverProfile = async (req, res, next) => {
  try {
    const bundle = await loadDriverBundle(req.userId);
    if (!bundle?.driver_profile) {
      return res.status(404).json({
        success: false,
        message: "Driver profile not found. Complete onboarding first.",
        code: "DRIVER_ONBOARDING_REQUIRED",
      });
    }
    return res.json({
      success: true,
      data: bundle,
      setup: await buildSetupSummary(bundle),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/drivers/setup-bootstrap
 * One first-load payload for driver setup: vehicle types + catalog makes +
 * driver/setup state. Catalog is shared-cached; driver slice is per-user.
 */
exports.getSetupBootstrap = async (req, res, next) => {
  try {
    const catalogKey = "setup-bootstrap:catalog";
    const driverKey = `setup-bootstrap:driver:${req.userId}`;

    // Read both cache slices in parallel (remote Redis/DB latency stacks otherwise).
    let [catalog, driverPayload] = await Promise.all([
      cacheRead(catalogKey),
      cacheRead(driverKey),
    ]);

    const fillCatalog = async () => {
      // Prefer a fast types query; only sync/seed tables if none exist.
      let vehicleTypes = await VehicleType.findAll({
        where: { is_active: true },
        attributes: ["id", "code", "name", "min_payload_kg", "max_payload_kg"],
        order: [["name", "ASC"]],
      });
      if (!vehicleTypes.length) {
        await ensureVehicleTypesReady();
        vehicleTypes = await VehicleType.findAll({
          where: { is_active: true },
          attributes: ["id", "code", "name", "min_payload_kg", "max_payload_kg"],
          order: [["name", "ASC"]],
        });
      }
      // Kick catalog seed in background — never block bootstrap on it.
      void ensureVehicleCatalogSeeded({ force: false }).catch(() => {});

      const next = {
        vehicle_types: vehicleTypes.map((row) =>
          typeof row.toJSON === "function" ? row.toJSON() : row
        ),
        makes: [],
      };
      await cacheWrite(catalogKey, next, 300);
      return next;
    };

    const fillDriver = async () => {
      const bundle = await loadDriverBundle(req.userId, { lean: true });
      let next;
      if (!bundle?.driver_profile) {
        next = {
          onboarding_required: true,
          driver: null,
          setup: null,
        };
      } else {
        const plain =
          typeof bundle.toJSON === "function" ? bundle.toJSON() : bundle;
        next = {
          onboarding_required: false,
          driver: plain,
          setup: await buildSetupSummary(bundle),
        };
      }
      await cacheWrite(driverKey, next, 45);
      return next;
    };

    const work = [];
    if (!catalog) {
      work.push(
        fillCatalog().then((value) => {
          catalog = value;
          res.setHeader("X-Cache-Catalog", "MISS");
        })
      );
    } else {
      res.setHeader("X-Cache-Catalog", "HIT");
    }
    if (!driverPayload) {
      work.push(
        fillDriver().then((value) => {
          driverPayload = value;
          res.setHeader("X-Cache-Driver", "MISS");
        })
      );
    } else {
      res.setHeader("X-Cache-Driver", "HIT");
    }
    if (work.length) await Promise.all(work);

    return res.json({
      success: true,
      data: {
        vehicle_types: catalog.vehicle_types || [],
        catalog: { makes: catalog.makes || [] },
        driver: driverPayload.driver,
        setup: driverPayload.setup,
        onboarding_required: Boolean(driverPayload.onboarding_required),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/** Admin: list drivers, optionally filter by verification_status. */
exports.listDrivers = async (req, res, next) => {
  try {
    const status = req.query.verification_status
      ? String(req.query.verification_status).trim()
      : null;

    if (status && !VERIFICATION_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "verification_status must be pending, verified, or rejected",
      });
    }

    const rows = await User.findAll({
      where: { role: "driver" },
      attributes: { exclude: ["password_hash"] },
      include: [
        {
          model: DriverProfile,
          as: "driver_profile",
          required: true,
          ...(status ? { where: { verification_status: status } } : {}),
          include: [{ model: Transporter, as: "transporter" }],
        },
        {
          model: Transporter,
          as: "owned_transporters",
          include: [
            {
              model: Vehicle,
              as: "vehicles",
              include: [
                { model: VehicleType, as: "vehicle_type" },
                // cost_profile loaded separately — see attachVehicleCostProfiles
                { model: VehicleDocument, as: "documents" },
              ],
            },
          ],
        },
      ],
      order: [["created_at", "DESC"]],
    });

    await attachVehicleCostProfiles(rows);

    const data = await Promise.all(
      rows.map(async (row) => ({
        ...row.toJSON(),
        setup: await buildSetupSummary(row),
      }))
    );

    return res.json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
};

/** Admin: approve or reject a driver after setup. */
exports.updateDriverVerification = async (req, res, next) => {
  try {
    const verificationStatus = String(req.body.verification_status || "").trim();
    if (!VERIFICATION_STATUSES.includes(verificationStatus)) {
      return res.status(400).json({
        success: false,
        message: "verification_status must be pending, verified, or rejected",
      });
    }

    const notes = req.body.reason != null || req.body.notes != null
      ? String(req.body.reason || req.body.notes || "").trim()
      : "";

    if (verificationStatus === "rejected" && notes.length < 3) {
      return res.status(400).json({
        success: false,
        message: "A reason of at least 3 characters is required to reject a driver",
      });
    }

    const user = await User.findByPk(req.params.id);
    if (!user || user.role !== "driver") {
      return res.status(404).json({ success: false, message: "Driver not found" });
    }

    const profile = await DriverProfile.findOne({ where: { user_id: user.id } });
    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Driver profile not found. Driver must complete setup first.",
      });
    }

    const bundleBefore = await loadDriverBundle(user.id);
    const setup = await buildSetupSummary(bundleBefore);
    if (verificationStatus === "verified" && !setup.setup_complete) {
      return res.status(400).json({
        success: false,
        message: "Driver setup is incomplete. Review uploads and vehicle details before activating.",
        setup,
      });
    }

    await applyDriverVerificationStatus(profile, verificationStatus);
    await profile.update({
      verification_notes: verificationStatus === "verified" ? null : notes || profile.verification_notes,
    });

    if (verificationStatus === "verified") {
      await user.update({
        account_status: "active",
        is_active: true,
        status_reason: null,
        status_changed_at: new Date(),
      });
    } else if (verificationStatus === "rejected") {
      await user.update({
        account_status: "suspended",
        is_active: false,
        status_reason: notes,
        status_changed_at: new Date(),
      });
    }

    await bustDriverSetupBootstrapCache(user.id);
    const bundle = await loadDriverBundle(user.id);

    return res.json({
      success: true,
      message:
        verificationStatus === "verified"
          ? "Driver verified and activated"
          : verificationStatus === "rejected"
            ? "Driver verification rejected"
            : "Driver verification set to pending",
      data: bundle,
      setup: await buildSetupSummary(bundle),
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    return next(error);
  }
};

/** Admin: full driver setup detail for review. */
exports.getDriverById = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user || user.role !== "driver") {
      return res.status(404).json({ success: false, message: "Driver not found" });
    }
    const bundle = await loadDriverBundle(user.id);
    if (!bundle?.driver_profile) {
      return res.status(404).json({
        success: false,
        message: "Driver profile not found. Driver must complete setup first.",
      });
    }
    return res.json({
      success: true,
      data: bundle,
      setup: await buildSetupSummary(bundle),
    });
  } catch (error) {
    return next(error);
  }
};

exports.updateMyDriverProfile = async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const profile = await DriverProfile.findOne({
      where: { user_id: req.userId },
      transaction,
    });
    if (!profile) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: "Driver profile not found" });
    }

    const user = await User.findByPk(req.userId, { transaction });
    if (!user) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const allowed = [
      "license_class",
      "license_expiry_date",
      "id_number",
      "years_experience",
      "emergency_contact_name",
      "emergency_contact_phone",
      "goods_license_expires_at",
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    if (req.body.license_number && req.body.license_number !== profile.license_number) {
      const taken = await DriverProfile.findOne({
        where: { license_number: String(req.body.license_number).trim() },
        transaction,
      });
      if (taken) {
        await transaction.rollback();
        return res.status(409).json({ success: false, message: "license_number already in use" });
      }
      updates.license_number = String(req.body.license_number).trim();
    }

    const userUpdates = {};
    if (req.body.whatsapp_phone !== undefined) {
      userUpdates.whatsapp_phone = req.body.whatsapp_phone
        ? String(req.body.whatsapp_phone).trim()
        : null;
    }
    if (req.body.kra_pin !== undefined) {
      userUpdates.kra_pin = req.body.kra_pin ? String(req.body.kra_pin).trim() : null;
    }
    if (req.body.national_id_number !== undefined || req.body.id_number !== undefined) {
      const national =
        req.body.national_id_number !== undefined
          ? req.body.national_id_number
          : req.body.id_number;
      userUpdates.national_id_number = national ? String(national).trim() : null;
      if (updates.id_number === undefined && national != null) {
        updates.id_number = national ? String(national).trim() : null;
      }
    }

    let materialChange = Object.keys(updates).length > 0 || Object.keys(userUpdates).length > 0;

    if (Object.keys(userUpdates).length) {
      await user.update(userUpdates, { transaction });
    }

    if (profile.transporter_id) {
      const transporter = await Transporter.findByPk(profile.transporter_id, { transaction });
      if (transporter) {
        const transporterUpdates = {};
        if (req.body.transporter_legal_name !== undefined) {
          transporterUpdates.legal_name = req.body.transporter_legal_name
            ? String(req.body.transporter_legal_name).trim()
            : transporter.legal_name;
        }
        if (req.body.transporter_display_name !== undefined) {
          transporterUpdates.display_name = req.body.transporter_display_name
            ? String(req.body.transporter_display_name).trim()
            : transporter.display_name;
        }
        if (req.body.transporter_registration_number !== undefined) {
          transporterUpdates.registration_number = req.body.transporter_registration_number
            ? String(req.body.transporter_registration_number).trim()
            : null;
        }
        if (req.body.transporter_tax_pin !== undefined) {
          transporterUpdates.tax_pin = req.body.transporter_tax_pin
            ? String(req.body.transporter_tax_pin).trim()
            : null;
        }
        if (Object.keys(transporterUpdates).length) {
          materialChange = true;
          await transporter.update(transporterUpdates, { transaction });
        }
      }
    }

    if (Object.keys(updates).length) {
      await profile.update(updates, { transaction });
    }

    let reviewRequired = false;
    if (materialChange) {
      const reReview = await markDriverForReReview(req.userId, { transaction });
      reviewRequired = Boolean(reReview.changed);
    }

    await transaction.commit();
    await bustDriverSetupBootstrapCache(req.userId);

    const bundle = await loadDriverBundle(req.userId);
    return res.json({
      success: true,
      data: bundle,
      setup: await buildSetupSummary(bundle),
      review_required: reviewRequired,
      message: reviewRequired
        ? "Profile updated. Your account is pending admin review again before you can receive jobs."
        : undefined,
    });
  } catch (error) {
    await transaction.rollback();
    return next(error);
  }
};
