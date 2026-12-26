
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
    const body =
      typeof req.body === "string" ? JSON.parse(req.body) : req.body;

    const name = String(body?.name || "").trim();
    const email = String(body?.email || "").trim();
    const phone = String(body?.phone || "").trim();
    const delivery = body?.delivery;
    const cart = body?.cart;

    if (!name || !email || !phone || !delivery ||
        typeof delivery !== "object") {
      return res.status(400).json({
        success: false,
        message: "Please provide your contact and delivery details."
      });
    }

    for (const field of ["line1", "city", "state", "country", "zip"]) {
      if (!String(delivery[field] || "").trim()) {
        return res.status(400).json({
          success: false,
          message: "Please provide your delivery " +
            field.replace("line1", "street address") + "."
        });
      }
    }

    if (!Array.isArray(cart) || cart.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty."
      });
    }

    const country = String(delivery.country).trim().toUpperCase();

    if (!/^[A-Z]{2}$/.test(country)) {
      return res.status(400).json({
        success: false,
        message: "Country must be a two-letter country code."
      });
    }

    // Clothing weights in kilograms, based on VANDAL's estimates.
    const productWeights = {
      "KOM TEE": 0.3,
      "QUEEN BABY TEE": 0.3,
      "VANDAL TEE": 0.3,
      "VANDAL JERSEY": 0.3,
      "VANDAL SHORTS V1": 0.45,
      "VANDAL SHORTS V2": 0.45,
      "FEM SHORTS": 0.2,
      "DOUBLE WAIST": 0.5,
      "MISCHIEF SWEATS": 0.5,
      "FEM FOLDOVER SWEATS": 0.5,
      "BEANIE": 0.2
    };

    const STICKER_WEIGHT_KG = 0.0015;
    const PACKAGING_WEIGHT_KG = 0.1;

    let itemWeight = 0;

    for (const item of cart) {
      const productName = String(item.name || "").trim();
      const normalizedName = productName.toUpperCase();
      const quantity = Number(item.quantity ?? item.qty ?? 1);

      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error("Invalid quantity for " + productName + ".");
      }

      const isStickerPack =
        Boolean(item.isStickerPack) ||
        normalizedName.includes("STICKER PACK");

      const isSticker =
        isStickerPack ||
        Boolean(item.isSticker) ||
        normalizedName.includes("STICKER");

      let unitWeight;

      if (isStickerPack) {
        const packSizeValue = String(item.packSize ?? "");
        const packSizeMatch = packSizeValue.match(/\d+/);
        const packSize = Number(
          packSizeMatch?.[0] ||
          productName.match(/\b(6|9|12|15|18|21)\b/)?.[0] ||
          0
        );

        if (![6, 9, 12, 15, 18, 21].includes(packSize)) {
          throw new Error(
            "Could not determine the sticker pack size for " +
            productName + "."
          );
        }

        unitWeight = STICKER_WEIGHT_KG * packSize;
      } else if (isSticker) {
        unitWeight = STICKER_WEIGHT_KG;
      } else {
        unitWeight = productWeights[normalizedName];
      }

      if (!Number.isFinite(unitWeight) || unitWeight <= 0) {
        throw new Error(
          "Shipping weight has not been set for " +
          (productName || "an item") + "."
        );
      }

      itemWeight += unitWeight * quantity;
    }

    // Packaging is added once per parcel, not once per item.
    const parcelWeight = itemWeight + PACKAGING_WEIGHT_KG;

    const city = String(delivery.city).trim();
    const state = String(delivery.state).trim();
    const addressLine = String(delivery.line1).trim();
    const addressLine2 = String(delivery.line2 || "").trim();

    let baseRate;
    let extraRate;
    let weightAllowance;
    let destination;

    if (country === "NG") {
      const normalizedState = state.toUpperCase()
        .replace(/\bSTATE\b/g, "")
        .trim();

      if (normalizedState === "LAGOS") {
        const fullAddress = [
          addressLine,
          addressLine2,
          city,
          state
        ].join(" ").toUpperCase();

        const islandAreas = [
          "VICTORIA ISLAND",
          "V.I.",
          "IKOYI",
          "LEKKI",
          "AJAH",
          "ETI-OSA",
          "LAGOS ISLAND",
          "EPE",
          "ONIRU",
          "CHEVRON",
          "OSAPA",
          "ADMIRALTY"
        ];

        const isIsland = islandAreas.some(area =>
          fullAddress.includes(area)
        );

        // Default to Mainland unless an Island area is identifiable.
        // The customer's actual area should be included in the address.
        destination = isIsland ? "Lagos Island" : "Lagos Mainland";
        baseRate = isIsland ? 8000 : 6000;
      } else {
        destination = "Other Nigerian states";
        baseRate = 10000;
      }

      weightAllowance = 2;
      extraRate = 2500;
    } else {
      // International base prices include the additional ₦5,000.
      const internationalRates = {
        GH: { name: "Ghana", base: 23000, extra: 7500 },
        GB: { name: "United Kingdom", base: 20000, extra: 7500 },
        US: { name: "United States", base: 45000, extra: 10000 },
        CA: { name: "Canada", base: 30000, extra: 7500 },
        FR: { name: "France", base: 25000, extra: 8500 },
        DE: { name: "Germany", base: 25000, extra: 8500 }
      };

      const rate = internationalRates[country];

      if (!rate) {
        return res.status(422).json({
          success: false,
          message:
            "Shipping prices are not configured for this country yet. " +
            "Please contact VANDAL before placing your order."
        });
      }

      destination = rate.name;
      baseRate = rate.base;
      extraRate = rate.extra;
      weightAllowance = 1;
    }

    // Charge one extra-weight increment for each started 0.5 kg
    // above the included weight allowance.
    const extraWeightSteps = parcelWeight > weightAllowance
      ? Math.ceil(
          (parcelWeight - weightAllowance) / 0.5 - 1e-9
        )
      : 0;

    const extraWeightCharge = extraWeightSteps * extraRate;
    const shippingTotal = baseRate + extraWeightCharge;

    const formattedWeight = Number(parcelWeight.toFixed(4));

    const courier = {
      total: shippingTotal,
      courier_name: "VANDAL Shipping",
      service_type: "Fixed Shipping Rate",
      delivery_eta: "Confirmed after dispatch",
      rate_id: null,
      currency: "NGN",
      carrier_id: null,
      destination,
      weight_kg: formattedWeight,
      included_weight_kg: weightAllowance,
      base_rate: baseRate,
      extra_weight_steps: extraWeightSteps,
      extra_weight_charge: extraWeightCharge,
      packaging_weight_kg: PACKAGING_WEIGHT_KG
    };

    return res.status(200).json({
      success: true,
      pricing_type: "vandal_fixed",
      validated_address: {
        formatted_address: [
          addressLine,
          addressLine2,
          city,
          state,
          country,
          String(delivery.zip).trim()
        ].filter(Boolean).join(", "),
        country,
        state,
        city
      },
      parcel_weight_kg: formattedWeight,
      request_token: null,
      couriers: [courier],
      cheapest_courier: courier,
      fastest_courier: null
    });
  } catch (error) {
    console.error("VANDAL fixed shipping error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Unable to calculate shipping."
    });
  }
}
