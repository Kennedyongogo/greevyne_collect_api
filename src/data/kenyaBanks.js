/**
 * Common Kenyan banks for driver payout setup.
 * Codes align with Paystack List Banks (`country=kenya`) where known.
 * Refresh from Paystack when PAYSTACK_SECRET_KEY is configured.
 */
const KENYA_BANKS = [
  { name: "Absa Bank Kenya", code: "03" },
  { name: "Bank of Africa", code: "19" },
  { name: "Citibank N.A. Kenya", code: "16" },
  { name: "Co-operative Bank of Kenya", code: "11" },
  { name: "Diamond Trust Bank", code: "63" },
  { name: "Equity Bank Kenya", code: "68" },
  { name: "Family Bank", code: "70" },
  { name: "Gulf African Bank", code: "72" },
  { name: "Guardian Bank", code: "55" },
  { name: "I&M Bank", code: "57" },
  { name: "Kenya Commercial Bank", code: "01" },
  { name: "NCBA Bank Kenya", code: "07" },
  { name: "Prime Bank", code: "10" },
  { name: "Sidian Bank", code: "66" },
  { name: "Stanbic Bank Kenya", code: "31" },
  { name: "Standard Chartered Bank Kenya", code: "02" },
  { name: "UBA Kenya Bank", code: "76" },
].sort((a, b) => a.name.localeCompare(b.name));

function findKenyaBank(codeOrName) {
  const q = String(codeOrName || "").trim().toLowerCase();
  if (!q) return null;
  return (
    KENYA_BANKS.find((b) => b.code === String(codeOrName).trim()) ||
    KENYA_BANKS.find((b) => b.name.toLowerCase() === q) ||
    null
  );
}

module.exports = { KENYA_BANKS, findKenyaBank };
