/**
 * Deletes test delivery records between a customer and a driver.
 *
 * Usage (from d:\LODIT\lodit_api):
 *   node scripts/delete-test-delivery.js
 *   node scripts/delete-test-delivery.js --dry-run
 *   node scripts/delete-test-delivery.js --customer="customer 1" --driver="driver 1"
 *   node scripts/delete-test-delivery.js --with-booking
 */
require("dotenv").config();

const {
  sequelize,
  setupAssociations,
  User,
  Booking,
  Delivery,
  DeliveryProof,
  TrackingEvent,
  JobOffer,
  Dispute,
  Payment,
  Invoice,
  Review,
  Payout,
  LedgerEntry,
} = require("../src/models");

function getArg(name, fallback = null) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const hasFlag = (name) => process.argv.includes(`--${name}`);

function matchesUser(user, query) {
  if (!user) return false;
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  const hay = [user.full_name, user.email, user.phone]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

async function main() {
  setupAssociations();

  const customerQuery = getArg("customer", "customer 1");
  const driverQuery = getArg("driver", "driver 1");
  const dryRun = hasFlag("dry-run");
  const withBooking = hasFlag("with-booking");

  const deliveries = await Delivery.findAll({
    include: [
      {
        model: Booking,
        as: "booking",
        include: [{ model: User, as: "customer", attributes: ["id", "full_name", "email", "phone"] }],
      },
      {
        model: User,
        as: "driver",
        attributes: ["id", "full_name", "email", "phone"],
      },
    ],
    order: [["created_at", "DESC"]],
  });

  const matched = deliveries.filter(
    (d) => matchesUser(d.booking?.customer, customerQuery) && matchesUser(d.driver, driverQuery)
  );

  if (!matched.length) {
    console.log(
      `No deliveries found matching customer="${customerQuery}" and driver="${driverQuery}".`
    );
    if (deliveries.length) {
      console.log("Existing deliveries:");
      for (const d of deliveries) {
        console.log(
          `  - delivery=${d.id} status=${d.status} customer="${d.booking?.customer?.full_name || "?"}" driver="${d.driver?.full_name || "?"}"`
        );
      }
    }
    return;
  }

  console.log(`Found ${matched.length} matching delivery(s):`);
  for (const d of matched) {
    console.log(
      `  - delivery=${d.id} booking=${d.booking_id} status=${d.status} customer="${d.booking?.customer?.full_name}" driver="${d.driver?.full_name}"`
    );
  }

  if (dryRun) {
    console.log("Dry run — nothing deleted.");
    return;
  }

  await sequelize.transaction(async (t) => {
    for (const d of matched) {
      await TrackingEvent.destroy({ where: { delivery_id: d.id }, transaction: t });
      await DeliveryProof.destroy({ where: { delivery_id: d.id }, transaction: t });
      await Dispute.destroy({ where: { delivery_id: d.id }, transaction: t });
      await JobOffer.destroy({ where: { booking_id: d.booking_id }, transaction: t });
      await Delivery.destroy({ where: { id: d.id }, transaction: t });

      if (withBooking && d.booking_id) {
        await TrackingEvent.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await Dispute.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await Review.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await Invoice.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await Payment.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await Payout.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await LedgerEntry.destroy({ where: { booking_id: d.booking_id }, transaction: t });
        await Booking.destroy({ where: { id: d.booking_id }, transaction: t });
      }
    }
  });

  console.log(
    `Deleted ${matched.length} delivery(s) and their job offers, tracking events, proofs, and disputes${
      withBooking ? " (and their bookings)" : ""
    }.`
  );
}

main()
  .catch((err) => {
    console.error("Failed to delete test delivery:", err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close().catch(() => {}));
