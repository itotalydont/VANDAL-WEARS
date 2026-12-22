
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
      message: "Method not allowed"
    });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({
      success: false,
      message: "Server configuration is incomplete"
    });
  }

  try {
    const {
      reservation_token,
      product_name,
      color_file,
      quantity
    } = req.body || {};

    if (
      typeof reservation_token !== "string" ||
      reservation_token.length < 20 ||
      reservation_token.length > 200 ||
      typeof product_name !== "string" ||
      !product_name.trim() ||
      typeof color_file !== "string" ||
      !color_file.trim() ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 1500
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid reservation details"
      });
    }

    const response = await fetch(
      `${supabaseUrl}/rest/v1/rpc/reserve_vandal_stock`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": supabaseKey,
          "Authorization": `Bearer ${supabaseKey}`
        },
        body: JSON.stringify({
          p_reservation_token: reservation_token,
          p_product_name: product_name.trim(),
          p_color_file: color_file.trim(),
          p_quantity: quantity
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error("Reservation database error:", result);

      return res.status(500).json({
        success: false,
        message: "Could not reserve stock. Please try again."
      });
    }

    return res.status(200).json(result);
  } catch (error) {
    console.error("Reservation API error:", error);

    return res.status(500).json({
      success: false,
      message: "Reservation request failed. Please try again."
    });
  }
}
