/**
 * Deletes ALL bookings and their related deliveries, job offers, tracking events,
 * proofs, disputes, reviews, invoices, payments, payouts, and ledger entries.
 *
 * Usage (from d:\LODIT\lodit_api):
 *   node scripts/clear-all-bookings.js
 */
require("dotenv").config();

const {
  sequelize,
  setupAssociations,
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
} = require("../src/models");

async function main() {
  setupAssociations();

  const total = await Booking.count();
  if (total === 0) {
    console.log("No bookings found.");
    return;
  }

  await sequelize.transaction(async (t) => {
    await TrackingEvent.destroy({ where: {}, transaction: t });
    await DeliveryProof.destroy({ where: {}, transaction: t });
    await Dispute.destroy({ where: {}, transaction: t });
    await JobOffer.destroy({ where: {}, transaction: t });
    await Delivery.destroy({ where: {}, transaction: t });
    await Review.destroy({ where: {}, transaction: t });
    await Invoice.destroy({ where: {}, transaction: t });
    await Payment.destroy({ where: {}, transaction: t });
    await Payout.destroy({ where: {}, transaction: t });
    await LedgerEntry.destroy({ where: {}, transaction: t });
    await Booking.destroy({ where: {}, transaction: t });
  });

  console.log(`Deleted all ${total} booking(s) and their related delivery/payment records.`);
}

main()
  .catch((err) => {
    console.error("Failed to clear bookings:", err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close().catch(() => {}));
