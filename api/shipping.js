
export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Use POST to request shipping rates."
    });
  }

  try {
    const API_KEY = process.env.TERMINAL_API_KEY;
    const PICKUP_PHONE =
      process.env.TERMINAL_PICKUP_PHONE ||
      process.env.SHIPBUBBLE_SENDER_PHONE;

    if (!API_KEY) {
      return res.status(500).json({
        success: false,
        message: "Terminal Africa API key is not configured."
      });
    }

    if (!PICKUP_PHONE) {
      return res.status(500).json({
        success: false,
        message:
          "VANDAL's pickup phone is not configured. Add TERMINAL_PICKUP_PHONE in Vercel."
      });
    }

    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body;

    const name = String(body?.name || "").trim();
    const email = String(body?.email || "").trim();
    const phone = String(body?.phone || "").trim();
    const delivery = body?.delivery;
    const cart = body?.cart;

    if (
      !name ||
      !email ||
      !phone ||
      !delivery ||
      typeof delivery !== "object"
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide your contact and structured delivery details."
      });
    }

    const requiredAddressFields = [
      "line1",
      "city",
      "state",
      "country",
      "zip"
    ];

    for (const field of requiredAddressFields) {
      if (!String(delivery[field] || "").trim()) {
        return res.status(400).json({
          success: false,
          message:
            "Please provide your delivery " +
            field.replace("line1", "street address") +
            "."
        });
      }
    }

    const country = String(delivery.country).trim().toUpperCase();

    if (!/^[A-Z]{2}$/.test(country)) {
      return res.status(400).json({
        success: false,
        message: "Country must be a valid two-letter country code."
      });
    }

    if (!Array.isArray(cart) || cart.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty."
      });
    }

    const productWeights = {
      "VANDAL JERSEY": 0.4,
      "VANDAL TEE": 0.4,
      "KOM TEE": 0.4,
      "QUEEN BABY TEE": 0.4,
      "DOUBLE WAIST": 0.8,
      "VANDAL shorts V1": 0.8,
      "VANDAL shorts V2": 0.8,
      "MISCHIEF SWEATS": 0.8,
      "FEM FOLDOVER SWEATS": 0.8,
      "FEM SHORTS": 0.2,
      "BEANIE": 0.2,
      "VANDAL STICKER PACK": 0.1
    };

    const parcelItems = cart.map((item) => {
      const productName = String(item.name || "").trim();

      const isStickerPack =
        Boolean(item.isStickerPack) ||
        productName === "VANDAL STICKER PACK";

      const weight = isStickerPack
        ? 0.1
        : productWeights[productName];

      if (!weight) {
        throw new Error(
          "Shipping weight has not been set for " +
          (productName || "an item") +
          "."
        );
      }

      const quantity = Number(item.quantity || item.qty || 1);
      const value = Number(item.price);

      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error("Invalid quantity for " + productName + ".");
      }

      if (!Number.isFinite(value) || value <= 0) {
        throw new Error("Invalid item value for " + productName + ".");
      }

      let description = "VANDAL " + productName;

      if (isStickerPack) {
        description =
          "VANDAL Sticker Pack - " +
          String(item.packSize || "") +
          " stickers - " +
          (item.packMode === "pick"
            ? "Pick My Stickers"
            : "Randomised");
      }

      return {
        name: productName,
        description,
        type: "parcel",
        currency: "NGN",
        value,
        weight,
        quantity
      };
    });

    async function terminalRequest(path, options = {}) {
      const response = await fetch(
        "https://api.terminal.africa/v1" + path,
        {
          ...options,
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Authorization: "Bearer " + API_KEY,
            ...(options.headers || {})
          }
        }
      );

      const text = await response.text();
      let data;

      try {
        data = JSON.parse(text);
      } catch {
        console.error(
          "Terminal Africa returned non-JSON:",
          response.status,
          text.slice(0, 300)
        );

        throw new Error(
          "Terminal Africa returned an invalid response."
        );
      }

      if (!response.ok || data.status !== true) {
        console.error(
          "Terminal Africa request failed:",
          response.status,
          data
        );

        throw new Error(
          data.message ||
          data.error ||
          "Terminal Africa could not process the shipping request."
        );
      }

      return data;
    }

    const nameParts = name.split(/\s+/);
    const firstName = nameParts.shift() || "";
    const lastName = nameParts.join(" ") || firstName;

    const pickupPhone = String(PICKUP_PHONE).trim();

    const pickupAddress = {
      name: "Valntine Ashia",
      first_name: "Valntine",
      last_name: "Ashia",
      email: "wearsvandal@gmail.com",
      phone: pickupPhone,
      line1: "11B Shiro Street, Fadeyi",
      line2: "",
      city: "Lagos",
      state: "Lagos",
      country: "NG",
      zip: "100001",
      is_residential: false
    };

    const deliveryAddress = {
      name,
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      line1: String(delivery.line1).trim(),
      line2: String(delivery.line2 || "").trim(),
      city: String(delivery.city).trim(),
      state: String(delivery.state).trim(),
      country,
      zip: String(delivery.zip).trim(),
      is_residential: delivery.is_residential !== false
    };

    // Retrieve Terminal's default packaging.
    // This does not book a shipment.
    const packagingData = await terminalRequest(
      "/packaging/default/terminal",
      { method: "GET" }
    );

    const packaging = packagingData.data || {};
    const packagingId =
      packaging.packaging_id || packaging.id;

    if (!packagingId) {
      throw new Error(
        "Terminal Africa did not return a usable packaging ID."
      );
    }

    const parcel = {
      description: "VANDAL clothing and accessories",
      packaging_id: packagingId,
      weight_unit: "kg",
      items: parcelItems
    };

    // Persist the quote so its rate_id can be retained for
    // manual shipment arrangement after production.
    // This request does not arrange pickup or book a shipment.
    const quoteData = await terminalRequest(
      "/rates/shipment/quotes",
      {
        method: "POST",
        body: JSON.stringify({
          pickup_address: pickupAddress,
          delivery_address: deliveryAddress,
          parcel,
          currency: "NGN",
          persist_data: true
        })
      }
    );

    const rates = Array.isArray(quoteData.data)
      ? quoteData.data
      : [];

    const couriers = rates
      .filter((rate) => {
        return (
          rate &&
          Number.isFinite(Number(rate.amount)) &&
          Number(rate.amount) > 0 &&
          rate.rate_id
        );
      })
      .map((rate) => ({
        total: Number(rate.amount),
        courier_name: String(rate.carrier_name || "Courier"),
        service_type: String(
          rate.carrier_rate_description ||
          rate.carrier_slug ||
          "Standard Shipping"
        ),
        delivery_eta: String(
          rate.delivery_time ||
          (
            Number.isFinite(Number(rate.delivery_eta))
              ? Math.ceil(Number(rate.delivery_eta) / 1440) +
                " days"
              : "Estimated delivery time unavailable"
          )
        ),
        rate_id: String(rate.rate_id),
        currency: String(rate.currency || "NGN"),
        carrier_id: rate.carrier_id || null
      }));

    if (couriers.length === 0) {
      return res.status(422).json({
        success: false,
        message:
          "No shipping rates are available for this destination and parcel."
      });
    }

    couriers.sort((a, b) => a.total - b.total);

    return res.status(200).json({
      success: true,
      validated_address: {
        formatted_address: [
          deliveryAddress.line1,
          deliveryAddress.line2,
          deliveryAddress.city,
          deliveryAddress.state,
          deliveryAddress.country,
          deliveryAddress.zip
        ].filter(Boolean).join(", "),
        country: deliveryAddress.country,
        state: deliveryAddress.state,
        city: deliveryAddress.city
      },
      request_token: null,
      couriers,
      cheapest_courier: couriers[0],
      fastest_courier: null
    });
  } catch (error) {
    console.error("VANDAL Terminal shipping error:", error);

    return res.status(502).json({
      success: false,
      message:
        error.message || "Unable to calculate shipping rates."
    });
  }
}
