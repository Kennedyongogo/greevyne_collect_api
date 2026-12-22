/**
 * Diagnoses why a driver did not receive a job offer.
 *
 * Usage (from d:\LODIT\lodit_api):
 *   node scripts/diagnose-offers.js
 *   node scripts/diagnose-offers.js --driver="driver 1"
 *
 * Prints the latest bookings with their transporter owner, job offers,
 * and the matching driver's verification and notification state.
 */
require("dotenv").config();

const {
  sequelize,
  Booking,
  Transporter,
  Vehicle,
  User,
  DriverProfile,
  JobOffer,
  Notification,
} = require("../src/models");

function getArg(name, fallback = null) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const fmt = (d) => (d ? new Date(d).toISOString() : "—");

async function describeUser(id) {
  if (!id) return "(none)";
  const u = await User.findByPk(id, {
    attributes: ["id", "full_name", "role", "is_active", "account_status", "last_location_at"],
  });
  if (!u) return `(user ${id} not found)`;
  const profile = await DriverProfile.findOne({
    where: { user_id: id },
    attributes: ["verification_status"],
  });
  return (
    `${u.full_name} [${u.role}] id=${u.id}\n` +
    `      is_active=${u.is_active} account_status=${u.account_status} ` +
    `verification=${profile?.verification_status || "NO DRIVER PROFILE"}\n` +
    `      last_location_at=${fmt(u.last_location_at)}`
  );
}

async function main() {
  const driverQuery = String(getArg("driver", "") || "").toLowerCase();

  console.log("=== Latest bookings ===");
  const bookings = await Booking.findAll({ order: [["created_at", "DESC"]], limit: 5 });
  if (!bookings.length) console.log("No bookings found.");

  for (const b of bookings) {
    console.log(`\nBooking ${b.booking_number} (${b.id})`);
    console.log(`  status=${b.status} created=${fmt(b.created_at)} total=${b.total_amount}`);

    const transporter = await Transporter.findByPk(b.transporter_id, {
      attributes: ["id", "display_name", "owner_user_id"],
    });
    console.log(`  transporter=${transporter?.display_name || "(missing)"} id=${b.transporter_id}`);
    console.log(`  offer recipient (transporter owner):\n      ${await describeUser(transporter?.owner_user_id)}`);

    const vehicle = b.vehicle_id
      ? await Vehicle.findByPk(b.vehicle_id, { attributes: ["registration_number", "transporter_id"] })
      : null;
    console.log(
      `  vehicle=${vehicle?.registration_number || "(missing)"} ` +
        `vehicle.transporter_id=${vehicle?.transporter_id || "—"}` +
        (vehicle && transporter && vehicle.transporter_id !== transporter.id
          ? "  <-- MISMATCH: booking transporter differs from vehicle transporter"
          : "")
    );

    const offers = await JobOffer.findAll({ where: { booking_id: b.id } });
    if (!offers.length) {
      console.log("  job offers: NONE created for this booking");
    } else {
      console.log(`  job offers: ${offers.length}`);
      for (const o of offers) {
        console.log(
          `    - driver=${o.driver_user_id} status=${o.status} expires=${fmt(o.expires_at)} responded=${fmt(o.responded_at)}`
        );
      }
    }
  }

  console.log("\n=== Drivers ===");
  const drivers = await User.findAll({
    where: { role: "driver" },
    attributes: ["id", "full_name", "is_active", "account_status", "last_location_at"],
    order: [["full_name", "ASC"]],
  });
  for (const d of drivers) {
    if (driverQuery && !d.full_name.toLowerCase().includes(driverQuery)) continue;
    const profile = await DriverProfile.findOne({
      where: { user_id: d.id },
      attributes: ["verification_status"],
    });
    const unread = await Notification.count({
      where: { user_id: d.id, type: "job_offer", read_at: null },
    });
    console.log(
      `- ${d.full_name} id=${d.id}\n` +
        `    active=${d.is_active} account=${d.account_status} verification=${profile?.verification_status || "NO PROFILE"}\n` +
        `    last_location_at=${fmt(d.last_location_at)} unread_offer_notifications=${unread}`
    );
  }
}

main()
  .catch((err) => {
    console.error("Diagnosis failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close().catch(() => {}));
