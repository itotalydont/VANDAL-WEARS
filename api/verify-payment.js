
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Use POST to verify a payment."
    });
  }

  const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY;
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

  if (!FLW_SECRET_KEY) {
    return res.status(500).json({
      success: false,
      message: "Flutterwave secret key is not configured."
    });
  }

  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    return res.status(500).json({
      success: false,
      message: "Order database is not configured."
    });
  }

  try {
    const {
      transaction_id,
      tx_ref,
      expected_amount,
      expected_currency,
      order
    } = req.body || {};

    if (
      !transaction_id ||
      !tx_ref ||
      expected_amount === undefined ||
      !expected_currency ||
      !order ||
      typeof order !== "object" ||
      Array.isArray(order)
    ) {
      return res.status(400).json({
        success: false,
        message: "Missing payment or order information."
      });
    }

    const expectedAmount = Number(expected_amount);

    if (
      !Number.isFinite(expectedAmount) ||
      expectedAmount <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid expected payment amount."
      });
    }

    const allowedCurrencies = [
      "NGN",
      "USD",
      "GBP",
      "EUR",
      "CAD",
      "GHS"
    ];

    const expectedCurrency = String(expected_currency)
      .trim()
      .toUpperCase();

    if (!allowedCurrencies.includes(expectedCurrency)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment currency."
      });
    }

    const reservationToken = String(
      order.reservation_token || ""
    ).trim();

    if (
      reservationToken.length < 20 ||
      reservationToken.length > 200
    ) {
      return res.status(400).json({
        success: false,
        message:
          "The stock reservation token is missing or invalid. Do not retry payment. Contact VANDAL if you have already been charged."
      });
    }

    const items = Array.isArray(order.items)
      ? order.items
      : [];

    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your order contains no items."
      });
    }

    /* =========================
       VERIFY PAYMENT WITH FLUTTERWAVE
    ========================= */

    const flwResponse = await fetch(
      `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(
        transaction_id
      )}/verify`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${FLW_SECRET_KEY}`
        }
      }
    );

    const flwText = await flwResponse.text();

    let flutterwave;

    try {
      flutterwave = JSON.parse(flwText);
    } catch {
      return res.status(502).json({
        success: false,
        message: "Flutterwave returned an invalid response."
      });
    }

    if (
      !flwResponse.ok ||
      flutterwave.status !== "success" ||
      !flutterwave.data
    ) {
      return res.status(400).json({
        success: false,
        message:
          flutterwave.message ||
          "Flutterwave could not verify this transaction."
      });
    }

    const transaction = flutterwave.data;

    const actualAmount = Number(transaction.amount);

    const actualCurrency = String(
      transaction.currency || ""
    ).trim().toUpperCase();

    const verified =
      String(transaction.tx_ref) === String(tx_ref) &&
      transaction.status === "successful" &&
      actualCurrency === expectedCurrency &&
      Number.isFinite(actualAmount) &&
      actualAmount >= expectedAmount;

    if (!verified) {
      return res.status(400).json({
        success: false,
        message: "Payment details did not match this order."
      });
    }

    /* =========================
       VALIDATE CUSTOMER DETAILS
    ========================= */

    const customerName = String(
      order.customer_name || ""
    ).trim();

    const customerEmail = String(
      order.customer_email || ""
    ).trim();

    const customerPhone = String(
      order.customer_phone || ""
    ).trim();

    const deliveryAddress = String(
      order.delivery_address || ""
    ).trim();

    if (
      !customerName ||
      !customerEmail ||
      !customerPhone ||
      !deliveryAddress
    ) {
      return res.status(400).json({
        success: false,
        payment_verified: true,
        message:
          "Payment was verified, but customer details are incomplete. Do not pay again. Contact VANDAL with your transaction reference."
      });
    }

    /* =========================
       BUILD VERIFIED ORDER
    ========================= */

    const row = {
      order_ref: String(tx_ref),

      // Required by process_vandal_paid_order
      // to convert this customer's reservations.
      reservation_token: reservationToken,

      status: "Pending Production",

      customer_name: customerName,
      customer_email: customerEmail,
      customer_phone: customerPhone,
      delivery_address: deliveryAddress,

      items,

      stickers:
        order.stickers &&
        typeof order.stickers === "object"
          ? order.stickers
          : [],

      total_stickers:
        Number(order.total_stickers) || 0,

      free_stickers:
        Number(order.free_stickers) || 0,

      paid_stickers:
        Number(order.paid_stickers) || 0,

      sticker_charge:
        Number(order.sticker_charge) || 0,

      promo_code: order.promo_code
        ? String(order.promo_code)
        : null,

      discount_amount:
        Number(order.discount_amount) || 0,

      courier_name: order.courier_name
        ? String(order.courier_name)
        : null,

      courier_service: order.courier_service
        ? String(order.courier_service)
        : null,

      shipping_request_token:
        order.shipping_request_token
          ? String(order.shipping_request_token)
          : null,

      shipping_fee_ngn:
        Number(order.shipping_fee_ngn) || 0,

      shipping_fee_charged:
        Number(order.shipping_fee_charged) || 0,

      currency: actualCurrency,

      amount_paid: actualAmount,

      flutterwave_transaction_id:
        String(transaction.id),

      payment_status: "verified",

      made_to_order: true
    };

    /* =========================
       ATOMIC STOCK DEDUCTION
       + RESERVATION CONVERSION
       + SAVE ORDER IN SUPABASE
    ========================= */

    const dbResponse = await fetch(
      `${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/process_vandal_paid_order`,
      {
        method: "POST",
        headers: {
          apikey: SUPABASE_SECRET_KEY,
          Authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          p_order: row,
          p_items: items
        })
      }
    );

    const dbText = await dbResponse.text();

    let rpcResult = null;

    try {
      rpcResult = dbText ? JSON.parse(dbText) : null;
    } catch {
      rpcResult = null;
    }

    if (
      !dbResponse.ok ||
      !rpcResult ||
      rpcResult.success !== true
    ) {
      console.error(
        "VANDAL stock/order processing failed:",
        dbText
      );

      return res.status(409).json({
        success: false,
        payment_verified: true,
        message:
          "Payment was verified, but the order could not be completed. Do not pay again. Contact VANDAL with your transaction reference."
      });
    }

    /* =========================
       SUCCESS
    ========================= */

    return res.status(200).json({
      success: true,

      message: rpcResult.duplicate
        ? "This payment was already processed."
        : "Payment verified, stock updated, and order saved.",

      order_ref: tx_ref,

      saved: true,

      duplicate: Boolean(rpcResult.duplicate),

      order: rpcResult.order || null,

      transaction: {
        id: transaction.id,
        tx_ref: transaction.tx_ref,
        amount: actualAmount,
        currency: actualCurrency,
        status: transaction.status
      }
    });
  } catch (error) {
    console.error(
      "VANDAL payment verification error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to complete payment verification and order processing. If you have already been charged, do not pay again; contact VANDAL."
    });
  }
}
