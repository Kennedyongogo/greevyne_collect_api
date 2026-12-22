const { DriverPaymentAccount, DriverProfile } = require("../models");
const { KENYA_BANKS, findKenyaBank } = require("../data/kenyaBanks");
const { bustDriverPublicCaches } = require("../middleware/cache");
const { normalizeKenyanPhone } = require("../services/policy");

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function maskAccountNumber(value) {
  const digits = String(value || "").replace(/\s+/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(digits.length - 4, 0))}${digits.slice(-4)}`;
}

function serializeAccount(row, { reveal = false } = {}) {
  if (!row) return null;
  const plain = typeof row.toJSON === "function" ? row.toJSON() : row;
  return {
    id: plain.id,
    provider: plain.provider,
    account_type: plain.account_type,
    business_name: plain.business_name,
    account_name: plain.account_name,
    bank_name: plain.bank_name,
    bank_code: plain.bank_code,
    account_number: reveal ? plain.account_number : undefined,
    account_number_masked: maskAccountNumber(plain.account_number),
    account_email: plain.account_email,
    account_phone: plain.account_phone,
    subaccount_code: plain.subaccount_code,
    recipient_code: plain.recipient_code,
    verification_status: plain.verification_status,
    verification_message: plain.verification_message,
    is_active: plain.is_active,
    updated_at: plain.updated_at || plain.updatedAt,
  };
}

function cleanAccountNumber(raw) {
  return String(raw || "").replace(/[\s-]/g, "").trim();
}

/** GET /api/drivers/me/payment-account */
exports.getMyPaymentAccount = async (req, res, next) => {
  try {
    const row = await DriverPaymentAccount.findOne({
      where: { driver_user_id: req.userId, is_active: true },
    });
    res.json({
      success: true,
      data: {
        account: serializeAccount(row, { reveal: true }),
        banks: KENYA_BANKS,
      },
    });
  } catch (error) {
    next(error);
  }
};

/** GET /api/drivers/payment-banks */
exports.listPaymentBanks = async (_req, res, next) => {
  try {
    res.json({ success: true, data: { banks: KENYA_BANKS } });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/drivers/me/payment-account
 * Upserts the driver's payout bank details (Paystack-ready; subaccount created later).
 */
exports.upsertMyPaymentAccount = async (req, res, next) => {
  try {
    const profile = await DriverProfile.findOne({ where: { user_id: req.userId } });
    if (!profile) {
      throw httpError(409, "Complete driver onboarding before adding payout details");
    }

    const accountType =
      String(req.body.account_type || "individual").toLowerCase() === "business"
        ? "business"
        : "individual";
    const businessName = String(req.body.business_name || "").trim();
    const accountName = String(req.body.account_name || "").trim();
    const bankCode = String(req.body.bank_code || "").trim();
    const accountNumber = cleanAccountNumber(req.body.account_number);
    const accountEmail = String(req.body.account_email || "").trim() || null;
    const accountPhoneRaw = String(req.body.account_phone || "").trim();
    const accountPhone = accountPhoneRaw
      ? normalizeKenyanPhone(accountPhoneRaw) || accountPhoneRaw
      : null;

    if (!businessName) {
      throw httpError(
        400,
        accountType === "business"
          ? "Enter the registered business name"
          : "Enter your full legal name"
      );
    }
    if (!accountName) throw httpError(400, "Enter the bank account holder name");
    if (!bankCode) throw httpError(400, "Select your bank");
    if (!/^\d{5,20}$/.test(accountNumber)) {
      throw httpError(400, "Enter a valid bank account number (digits only)");
    }

    const bank = findKenyaBank(bankCode);
    if (!bank) throw httpError(400, "Select a supported Kenyan bank");

    const existing = await DriverPaymentAccount.findOne({
      where: { driver_user_id: req.userId },
    });

    const detailsChanged =
      !existing ||
      existing.bank_code !== bank.code ||
      existing.account_number !== accountNumber ||
      existing.account_name !== accountName ||
      existing.business_name !== businessName;

    const payload = {
      driver_user_id: req.userId,
      provider: "paystack",
      account_type: accountType,
      business_name: businessName.slice(0, 160),
      account_name: accountName.slice(0, 160),
      bank_name: bank.name,
      bank_code: bank.code,
      account_number: accountNumber,
      account_email: accountEmail ? accountEmail.slice(0, 160) : null,
      account_phone: accountPhone ? String(accountPhone).slice(0, 30) : null,
      is_active: true,
      // Subaccount/recipient are created later when Paystack payouts go live.
      verification_status: detailsChanged ? "pending" : existing.verification_status,
      verification_message: detailsChanged
        ? "Saved. Paystack subaccount will be created when payouts are enabled."
        : existing.verification_message,
      metadata_json: {
        ...(existing?.metadata_json || {}),
        last_saved_at: new Date().toISOString(),
      },
    };

    let row;
    if (existing) {
      // Changing bank details invalidates any previous Paystack codes.
      if (detailsChanged) {
        payload.subaccount_code = null;
        payload.recipient_code = null;
      }
      await existing.update(payload);
      row = existing;
    } else {
      row = await DriverPaymentAccount.create(payload);
    }

    await bustDriverPublicCaches(req.userId);

    res.json({
      success: true,
      message: "Payout bank details saved",
      data: {
        account: serializeAccount(row, { reveal: true }),
      },
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    next(error);
  }
};

exports.serializePaymentAccount = serializeAccount;
exports.maskAccountNumber = maskAccountNumber;
