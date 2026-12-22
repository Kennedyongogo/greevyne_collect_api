/**
 * Default LODIT knowledge the assistant answers from. Admins can edit these
 * rows later in the database (knowledge_articles). Review the wording before
 * launch, especially cancellation and refund text.
 */
const KNOWLEDGE_ARTICLES = [
  {
    slug: "booking_how_to",
    audience: "customer",
    title: "How to book a move",
    keywords: "book, booking, how to book, make a booking, new delivery, request transport, send my cargo",
    content:
      "To book a move, open Book a move, enter the pickup and drop-off locations, describe your cargo (weight, size and type), choose one of the quotes, and confirm. Your booking gets a booking number such as LB-1234567890. Paying with M-Pesa confirms the booking, and the driver you chose receives the job offer.",
  },
  {
    slug: "pricing",
    audience: "customer",
    title: "How prices are calculated",
    keywords: "price, prices, cost, how much, quote, quotation, estimate, fare, charge, rate",
    content:
      "Prices depend on distance, vehicle type, cargo weight and volume, current fuel prices and any loading or offloading charges. You see the full price breakdown before you pay. VAT at 16% is included in the total. For an exact quote, use Book a move and enter your cargo details.",
  },
  {
    slug: "cargo_insurance",
    audience: "customer",
    title: "Cargo insurance",
    keywords: "insurance, insure, insured, cover, covered, bima, damage cover, lost cargo",
    content:
      "Optional cargo insurance covers damage or loss of your goods. The premium is 1.5% of the declared value, with a minimum of KES 500 and a maximum of KES 2,000,000. Select it while booking. If insured cargo is damaged or lost, report it under My deliveries and our team will review the claim.",
  },
  {
    slug: "payments",
    audience: "customer",
    title: "Paying for your booking",
    keywords: "pay, payment, mpesa, m-pesa, paid, lipa, malipo, deducted, stk, balance",
    content:
      "Pay with M-Pesa from My deliveries: tap Pay now and approve the M-Pesa prompt on your phone. Your booking is confirmed once the payment is recorded. If money was deducted but the payment does not show, tell me here and I will pass it to our payments team.",
  },
  {
    slug: "invoices",
    audience: "customer",
    title: "VAT invoices and receipts",
    keywords: "invoice, receipt, vat, tax, etims, kra",
    content:
      "A VAT invoice (16%) is issued for each paid booking. You can open it from My deliveries. Each invoice has a unique invoice number, the subtotal, the VAT amount and the total.",
  },
  {
    slug: "cancellation",
    audience: "customer",
    title: "Cancelling a booking",
    keywords: "cancel, cancellation, ghairi, reschedule, change booking",
    content:
      "To cancel a booking, type your booking number here and ask to cancel. Cancellations and any refunds are handled by our support team under LODIT's refund policy, so I will connect you to an agent.",
  },
  {
    slug: "tracking",
    audience: "customer",
    title: "Tracking your delivery",
    keywords: "track, tracking, where is my, location, eta, arrive, status, progress, live",
    content:
      "Track your delivery live on the Live map, and see its status in My deliveries. Booking statuses are: Awaiting payment, Confirmed, In transit, Completed and Cancelled.",
  },
  {
    slug: "contact_support",
    audience: "both",
    title: "Contacting a human",
    keywords: "human, agent, support, complaint, problem, help, person",
    content:
      "Type \"talk to a human\" at any time to reach our support team. Your conversation and details are saved, so you will not need to repeat yourself.",
  },
  {
    slug: "driver_jobs",
    audience: "driver",
    title: "Job offers and your workspace",
    keywords: "job, jobs, offer, accept, decline, assignment, workspace, kazi",
    content:
      "New job offers appear in Driver Jobs. Offers are sent to the driver the customer chose and expire after 5 minutes, so respond quickly. Accepted jobs appear in your Workspace, where you can open the route and update each step.",
  },
  {
    slug: "driver_delivery_steps",
    audience: "driver",
    title: "Delivery steps",
    keywords: "picked up, pickup, on the way, otp, proof, photo, deliver, delivered, could not deliver",
    content:
      "Update each step in your Workspace: Picked up when you collect the cargo, On the way when you start the trip, and Delivered when you hand the cargo over. Delivery needs the receiver's 6-digit OTP and a proof photo. If you cannot deliver, choose Could not deliver and enter the reason.",
  },
  {
    slug: "driver_documents",
    audience: "driver",
    title: "Driver and vehicle documents",
    keywords: "document, documents, licence, license, expiry, expire, ntsa, inspection, insurance, verification, verify, register, registration, setup",
    content:
      "Keep your driver licence, goods licence, vehicle NTSA inspection and vehicle insurance up to date in Driver setup. Your Home dashboard warns you 30 days before a document expires. LODIT verifies your details after you submit them.",
  },
  {
    slug: "driver_earnings",
    audience: "driver",
    title: "Your earnings",
    keywords: "earn, earnings, payout, paid out, income, rate, per km, loading fee, offloading fee",
    content:
      "Your earnings come from completed deliveries and are shown on your Home dashboard for today, this week, this month and all time. Your rate per km, loading fee and offloading fee are set in Driver setup.",
  },
];

module.exports = { KNOWLEDGE_ARTICLES };
