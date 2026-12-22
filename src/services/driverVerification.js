const { DriverProfile, Transporter, Vehicle, VehicleDocument, sequelize } = require("../models");
const { evaluateCompliance } = require("./policy");

const VERIFICATION_STATUSES = ["pending", "verified", "rejected"];

function isVerifiedStatus(status) {
  return status === "verified";
}

async function getDriverProfileForUser(userId, options = {}) {
  return DriverProfile.findOne({
    where: { user_id: userId },
    ...options,
  });
}

async function assertDriverVerified(userId) {
  const profile = await getDriverProfileForUser(userId);
  if (!profile) {
    const error = new Error("Driver profile not found. Complete onboarding first.");
    error.status = 403;
    error.code = "DRIVER_ONBOARDING_REQUIRED";
    throw error;
  }
  if (!isVerifiedStatus(profile.verification_status)) {
    const error = new Error(
      profile.verification_status === "rejected"
        ? "Driver account was rejected. Contact support or update your setup for review."
        : "Driver account is pending admin verification."
    );
    error.status = 403;
    error.code = "DRIVER_VERIFICATION_REQUIRED";
    error.verification_status = profile.verification_status;
    throw error;
  }
  return profile;
}

/**
 * Verified drivers may still be blocked from jobs when a vehicle document has expired
 * (insurance, NTSA inspection, road licence) or the goods-carrier licence has lapsed.
 * Missing documents block only when REQUIRE_VEHICLE_DOCUMENTS=true.
 */
async function assertDriverCompliant(userId) {
  const profile = await assertDriverVerified(userId);

  const ownedTransporters = await Transporter.findAll({
    where: { owner_user_id: userId },
    attributes: ["id"],
  });
  const transporterIds = [
    ...new Set([profile.transporter_id, ...ownedTransporters.map((t) => t.id)].filter(Boolean)),
  ];

  const vehicles = transporterIds.length
    ? await Vehicle.findAll({ where: { transporter_id: transporterIds }, attributes: ["id"] })
    : [];
  const vehicleIds = vehicles.map((v) => v.id);

  const docs = vehicleIds.length
    ? await VehicleDocument.findAll({
        where: { vehicle_id: vehicleIds },
        attributes: ["vehicle_id", "document_type", "expires_at", "verification_status"],
        raw: true,
      })
    : [];

  const result = evaluateCompliance({
    vehicleIds,
    docs,
    goodsLicenseExpiresAt: profile.goods_license_expires_at,
    requireDocuments: String(process.env.REQUIRE_VEHICLE_DOCUMENTS || "false").toLowerCase() === "true",
  });

  if (!result.ok) {
    const error = new Error(
      `You cannot take jobs until these are fixed: ${result.problems.join("; ")}`
    );
    error.status = 403;
    error.code = "DRIVER_COMPLIANCE_REQUIRED";
    error.problems = result.problems;
    throw error;
  }
  return profile;
}

async function applyDriverVerificationStatus(profile, verificationStatus, { transaction } = {}) {
  if (!VERIFICATION_STATUSES.includes(verificationStatus)) {
    const error = new Error("verification_status must be pending, verified, or rejected");
    error.status = 400;
    throw error;
  }

  const tx = transaction || (await sequelize.transaction());
  const ownsTx = !transaction;

  try {
    await profile.update({ verification_status: verificationStatus }, { transaction: tx });

    const transporterIds = new Set();
    if (profile.transporter_id) transporterIds.add(profile.transporter_id);

    const owned = await Transporter.findAll({
      where: { owner_user_id: profile.user_id },
      attributes: ["id"],
      transaction: tx,
    });
    owned.forEach((row) => transporterIds.add(row.id));

    if (transporterIds.size) {
      const ids = [...transporterIds];
      await Transporter.update(
        { verification_status: verificationStatus },
        {
          where: { id: ids },
          transaction: tx,
        }
      );
      await Vehicle.update(
        { verification_status: verificationStatus },
        {
          where: { transporter_id: ids },
          transaction: tx,
        }
      );
    }

    if (ownsTx) await tx.commit();
    return profile;
  } catch (error) {
    if (ownsTx) await tx.rollback();
    throw error;
  }
}

/**
 * After a verified (or rejected) driver edits setup/account details, send them
 * back to pending so an admin must re-approve before jobs are allowed again.
 * No-op when already pending or no driver profile exists.
 */
async function markDriverForReReview(userId, { transaction } = {}) {
  if (!userId) return { changed: false, profile: null };

  const profile = await getDriverProfileForUser(userId, {
    ...(transaction ? { transaction } : {}),
  });
  if (!profile) return { changed: false, profile: null };
  if (profile.verification_status === "pending") {
    return { changed: false, profile };
  }

  await applyDriverVerificationStatus(profile, "pending", { transaction });
  return { changed: true, profile };
}

module.exports = {
  VERIFICATION_STATUSES,
  isVerifiedStatus,
  getDriverProfileForUser,
  assertDriverVerified,
  assertDriverCompliant,
  applyDriverVerificationStatus,
  markDriverForReReview,
};
