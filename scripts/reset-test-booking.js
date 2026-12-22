/**
 * Removes test bookings for a customer and clears notifications for a driver.
 *
 * Usage (from d:\LODIT\lodit_api):
 *   node scripts/reset-test-booking.js                       (customer 1 + driver 1)
 *   node scripts/reset-test-booking.js --customer="customer 1" --driver="driver 1"
 *   node scripts/reset-test-booking.js --dry-run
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
  Review,
  Invoice,
  Payment,
  Payout,
  LedgerEntry,
  Notification,
} = require("../src/models");

function getArg(name, fallback = null) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const hasFlag = (name) => process.argv.includes(`--${name}`);

function matches(user, query) {
  const q = String(query || "").trim().toLowerCase();
  return Boolean(user) && (user.full_name || "").toLowerCase().includes(q);
}

async function main() {
  setupAssociations();

  const customerQuery = getArg("customer", "customer 1");
  const driverQuery = getArg("driver", "driver 1");
  const dryRun = hasFlag("dry-run");

  const customers = (await User.findAll({ where: { role: "customer" }, attributes: ["id", "full_name"] })).filter(
    (u) => matches(u, customerQuery)
  );
  const drivers = (await User.findAll({ where: { role: "driver" }, attributes: ["id", "full_name"] })).filter((u) =>
    matches(u, driverQuery)
  );

  if (!customers.length) console.log(`No customer matches "${customerQuery}".`);
  if (!drivers.length) console.log(`No driver matches "${driverQuery}".`);

  const customerIds = customers.map((c) => c.id);
  const bookings = customerIds.length
    ? await Booking.findAll({ where: { customer_id: customerIds }, attributes: ["id", "booking_number"] })
    : [];
  const bookingIds = bookings.map((b) => b.id);
  const deliveries = bookingIds.length
    ? await Delivery.findAll({ where: { booking_id: bookingIds }, attributes: ["id"] })
    : [];
  const deliveryIds = deliveries.map((d) => d.id);
  const notifications = drivers.length
    ? await Notification.count({ where: { user_id: drivers.map((d) => d.id) } })
    : 0;

  console.log(`Customers: ${customers.map((c) => c.full_name).join(", ") || "(none)"}`);
  console.log(`Drivers: ${drivers.map((d) => d.full_name).join(", ") || "(none)"}`);
  console.log(`Bookings to delete: ${bookings.map((b) => b.booking_number).join(", ") || "(none)"}`);
  console.log(`Deliveries to delete: ${deliveryIds.length}`);
  console.log(`Notifications to clear for driver(s): ${notifications}`);

  if (dryRun) {
    console.log("Dry run, nothing deleted.");
    return;
  }

  await sequelize.transaction(async (t) => {
    if (drivers.length) {
      await Notification.destroy({ where: { user_id: drivers.map((d) => d.id) }, transaction: t });
    }
    if (bookingIds.length) {
      await TrackingEvent.destroy({ where: { booking_id: bookingIds }, transaction: t });
      if (deliveryIds.length) {
        await DeliveryProof.destroy({ where: { delivery_id: deliveryIds }, transaction: t });
        await TrackingEvent.destroy({ where: { delivery_id: deliveryIds }, transaction: t });
        await Dispute.destroy({ where: { delivery_id: deliveryIds }, transaction: t });
      }
      await Dispute.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await JobOffer.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await Delivery.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await Review.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await Invoice.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await Payment.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await Payout.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await LedgerEntry.destroy({ where: { booking_id: bookingIds }, transaction: t });
      await Booking.destroy({ where: { id: bookingIds }, transaction: t });
    }
  });

  console.log("Done.");
}

main()
  .catch((err) => {
    console.error("Reset failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close().catch(() => {}));
