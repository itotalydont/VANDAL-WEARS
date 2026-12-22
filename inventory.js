
/* =========================================
   VANDAL LIVE INVENTORY
   Clothing limit: 300 per variant
   Sticker limit: 1,500 per variant
========================================= */

const VANDAL_STOCK_LIMITS = {
    clothing: 300,
    stickers: 1500
};

const VANDAL_INVENTORY_URL =
    "https://hecnbzbjolppfamymvqu.supabase.co";

const VANDAL_INVENTORY_KEY =
    "sb_publishable_MaZPfZ7MWptfs-oQm3-_Pg_AK2-Vvhr";

let vandalInventory = new Map();
let vandalInventoryLoaded = false;

function vandalInventoryKey(product, colorFile, size) {
    return [
        String(product).trim(),
        String(colorFile).trim(),
        String(size).trim()
    ].join("|");
}

function vandalIsSticker(item) {
    return /sticker/i.test(String(item || ""));
}

function vandalMaxAllowed(productName) {
    return vandalIsSticker(productName)
        ? VANDAL_STOCK_LIMITS.stickers
        : VANDAL_STOCK_LIMITS.clothing;
}

/* Fetch actual stock from Supabase. */

async function loadVandalInventory() {
    try {
        const response = await fetch(
            VANDAL_INVENTORY_URL +
            "/rest/v1/inventory?select=product_name,color_file,size,quantity",
            {
                headers: {
                    apikey: VANDAL_INVENTORY_KEY,
                    Accept: "application/json"
                },
                cache: "no-store"
            }
        );

        if (!response.ok) {
            throw new Error("Inventory request failed.");
        }

        const rows = await response.json();

        const nextInventory = new Map();

        for (const row of rows) {
            nextInventory.set(
                vandalInventoryKey(
                    row.product_name,
                    row.color_file,
                    row.size
                ),
                Math.max(0, Number(row.quantity) || 0)
            );
        }

        vandalInventory = nextInventory;
        vandalInventoryLoaded = true;

        window.dispatchEvent(
            new CustomEvent("vandal-inventory-updated")
        );

        return true;
    } catch (error) {
        console.error("VANDAL inventory error:", error);

        vandalInventoryLoaded = false;

        return false;
    }
}

/* Return stock for an exact product, colour and size.
   A missing database row is treated as unavailable. */

function getVandalStock(productName, colorFile, size) {
    if (!vandalInventoryLoaded) {
        return 0;
    }

    const key = vandalInventoryKey(
        productName,
        colorFile,
        size
    );

    if (!vandalInventory.has(key)) {
        return 0;
    }

    return vandalInventory.get(key);
}

/* Return the maximum quantity the customer can select. */

function getVandalMaxQuantity(
    productName,
    colorFile,
    size
) {
    return Math.min(
        getVandalStock(productName, colorFile, size),
        vandalMaxAllowed(productName)
    );
}

/* Check whether the requested quantity is available. */

function isVandalQuantityAvailable(
    productName,
    colorFile,
    size,
    quantity
) {
    const requested = Number(quantity);

    return (
        vandalInventoryLoaded &&
        Number.isInteger(requested) &&
        requested >= 1 &&
        requested <= getVandalMaxQuantity(
            productName,
            colorFile,
            size
        )
    );
}

/* Refresh stock periodically while the page is open. */

function startVandalInventoryRefresh() {
    loadVandalInventory();

    window.addEventListener("focus", loadVandalInventory);

    document.addEventListener("visibilitychange", function() {
        if (!document.hidden) {
            loadVandalInventory();
        }
    });

    window.setInterval(loadVandalInventory, 15000);
}

startVandalInventoryRefresh();
