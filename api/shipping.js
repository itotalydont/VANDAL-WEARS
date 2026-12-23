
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
    var API_KEY = process.env.SHIPBUBBLE_API_KEY;

    if (!API_KEY) {
      return res.status(500).json({
        success: false,
        message: "Shipbubble API key is not configured."
      });
    }

    var headers = {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "Authorization": "Bearer " + API_KEY
    };

    var body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body;

    var name = body && body.name;
    var email = body && body.email;
    var phone = body && body.phone;
    var address = body && body.address;
    var cart = body && body.cart;

    if (!name || !email || !phone || !address) {
      return res.status(400).json({
        success: false,
        message: "Please enter your name, email, phone number and delivery address."
      });
    }

    if (!Array.isArray(cart) || cart.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Your cart is empty."
      });
    }

    var productWeights = {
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

    var packageItems = cart.map(function (item) {
      var productName = String(item.name || "").trim();

      var isStickerPack =
        item.isStickerPack ||
        productName === "VANDAL STICKER PACK";

      var weight = isStickerPack
        ? 0.1
        : productWeights[productName];

      if (!weight) {
        throw new Error(
          "Shipping weight has not been set for " +
          (productName || "an item") +
          "."
        );
      }

      var quantity = Number(item.quantity || item.qty || 1);
      var price = Number(item.price);

      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error("Invalid quantity for " + productName + ".");
      }

      if (!Number.isFinite(price) || price <= 0) {
        throw new Error("Invalid price for " + productName + ".");
      }

      var description = "VANDAL " + productName;

      if (isStickerPack) {
        description =
          "VANDAL Sticker Pack - " +
          (item.packSize || "") +
          " stickers - " +
          (item.packMode === "pick"
            ? "Pick My Stickers"
            : "Randomised");
      }

      return {
        name: productName,
        description: description,
        unit_weight: String(weight),
        unit_amount: String(price),
        quantity: String(quantity)
      };
    });

    async function shipbubbleRequest(url, options) {
      var response = await fetch(url, options);
      var responseText = await response.text();
      var data;

      try {
        data = JSON.parse(responseText);
      } catch (parseError) {
        console.error(
          "Shipbubble returned non-JSON:",
          response.status,
          responseText.slice(0, 400)
        );

        throw new Error(
          "Shipbubble returned an invalid response. HTTP " +
          response.status +
          "."
        );
      }

      if (!response.ok) {
        console.error(
          "Shipbubble request failed:",
          response.status,
          data
        );

        throw new Error(
          data.message ||
          data.error ||
          "Shipbubble request failed. HTTP " +
          response.status +
          "."
        );
      }

      return data;
    }

    // Validate the customer's delivery address.
    var receiverData = await shipbubbleRequest(
      "https://api.shipbubble.com/v1/shipping/address/validate",
      {
        method: "POST",
        headers: headers,
        body: JSON.stringify({
          name: name,
          email: email,
          phone: phone,
          address: address
        })
      }
    );

    if (
      receiverData.status !== "success" ||
      !receiverData.data ||
      !receiverData.data.address_code
    ) {
      return res.status(422).json({
        success: false,
        message:
          receiverData.message ||
          "Shipbubble could not validate the delivery address."
      });
    }

    var receiverAddressCode = receiverData.data.address_code;

    // Validate VANDAL's pickup address.
    var senderData = await shipbubbleRequest(
      "https://api.shipbubble.com/v1/shipping/address/validate",
      {
        method: "POST",
        headers: headers,
        body: JSON.stringify({
          name: "Valntine Ashia",
          email: "wearsvandal@gmail.com",
          phone: process.env.SHIPBUBBLE_SENDER_PHONE,
          address: "11B Shiro Street, Fadeyi, Lagos, Nigeria"
        })
      }
    );

    if (
      senderData.status !== "success" ||
      !senderData.data ||
      !senderData.data.address_code
    ) {
      return res.status(422).json({
        success: false,
        message:
          "VANDAL's pickup address could not be validated. Check the sender details in Vercel environment variables and Shipbubble."
      });
    }

    var senderAddressCode = senderData.data.address_code;

    // Retrieve package categories.
    var categoryData = await shipbubbleRequest(
      "https://api.shipbubble.com/v1/shipping/labels/categories",
      {
        method: "GET",
        headers: headers
      }
    );

    var categories = [];

    if (Array.isArray(categoryData.data)) {
      categories = categoryData.data;
    } else if (
      categoryData.data &&
      Array.isArray(categoryData.data.categories)
    ) {
      categories = categoryData.data.categories;
    }

    var fashionCategory = categories.find(function (item) {
      var categoryName = String(
        item.category || item.name || ""
      ).trim().toLowerCase();

      return categoryName.includes("fashion");
    });

    if (!fashionCategory) {
      console.error("Shipbubble category response:", categoryData);

      return res.status(502).json({
        success: false,
        message:
          "Could not find the Fashion wears package category in Shipbubble's response."
      });
    }

    var categoryId = Number(
      fashionCategory.category_id || fashionCategory.id
    );

    if (!Number.isFinite(categoryId)) {
      return res.status(502).json({
        success: false,
        message: "Shipbubble returned an invalid package category ID."
      });
    }

    // This date is for requesting rates, not booking an actual pickup.
    var pickupDate = new Date();
    pickupDate.setDate(pickupDate.getDate() + 1);

    var pickupDateString = pickupDate.toISOString().split("T")[0];

    // Request courier rates.
    var rateData = await shipbubbleRequest(
      "https://api.shipbubble.com/v1/shipping/fetch_rates",
      {
        method: "POST",
        headers: headers,
        body: JSON.stringify({
          sender_address_code: senderAddressCode,
          reciever_address_code: receiverAddressCode,
          pickup_date: pickupDateString,
          category_id: categoryId,
          package_items: packageItems,
          package_dimension: {
            length: 40,
            width: 12,
            height: 5
          }
        })
      }
    );

    if (rateData.status !== "success") {
      return res.status(502).json({
        success: false,
        message:
          rateData.message ||
          "Shipbubble could not calculate shipping rates."
      });
    }

    var ratePayload = rateData.data || {};

    var couriers = Array.isArray(ratePayload.couriers)
      ? ratePayload.couriers
      : [];

    if (couriers.length === 0) {
      console.error("Shipbubble rate response:", rateData);

      return res.status(502).json({
        success: false,
        message:
          "Shipbubble returned no available courier rates. Check the latest Vercel logs."
      });
    }

    return res.status(200).json({
      success: true,
      validated_address: {
        address_code: receiverAddressCode,
        formatted_address:
          receiverData.data.formatted_address || address,
        country: receiverData.data.country || null,
        state: receiverData.data.state || null,
        city: receiverData.data.city || null
      },
      category_used: {
        category:
          fashionCategory.category || fashionCategory.name || "Fashion wears",
        category_id: categoryId
      },
      request_token: ratePayload.request_token || null,
      couriers: couriers,
      cheapest_courier: ratePayload.cheapest_courier || null,
      fastest_courier: ratePayload.fastest_courier || null
    });
  } catch (error) {
    console.error("VANDAL shipping error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Unable to calculate shipping."
    });
  }
}
