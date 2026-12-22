
/* ================================
   VANDAL LIVE INVENTORY
   ================================ */

const VANDAL_INVENTORY_URL =
    "https://hecnbzbjolppfamymvqu.supabase.co";

const VANDAL_INVENTORY_KEY =
    "sb_publishable_MaZPfZ7MWptfs-oQm3-_Pg_AK2-Vvhr";

const VANDAL_STOCK_LIMITS = {
    clothing: 300,
    stickers: 1500
};

let vandalInventory = new Map();
let vandalInventoryLoaded = false;
let vandalInventoryRequest = null;

/* Expose the loading status to product.html */
window.vandalInventoryLoaded = false;

function vandalInventoryKey(product, colorFile, size) {
    return [
        String(product || "").trim(),
        String(colorFile || "").trim(),
        String(size || "").trim()
    ].join("|");
}

function vandalMaxAllowed(productName) {
    return /sticker/i.test(String(productName || ""))
        ? VANDAL_STOCK_LIMITS.stickers
        : VANDAL_STOCK_LIMITS.clothing;
}

function getVandalStock(productName, colorFile, size) {
    if (!vandalInventoryLoaded) return 0;

    const key = vandalInventoryKey(
        productName,
        colorFile,
        size
    );

    return vandalInventory.has(key)
        ? vandalInventory.get(key)
        : 0;
}

function getVandalMaxQuantity(productName, colorFile, size) {
    return Math.min(
        getVandalStock(productName, colorFile, size),
        vandalMaxAllowed(productName)
    );
}

function isVandalQuantityAvailable(
    productName,
    colorFile,
    size,
    quantity
) {
    const requested = Number(quantity);

    return vandalInventoryLoaded &&
        Number.isInteger(requested) &&
        requested >= 1 &&
        requested <= getVandalMaxQuantity(
            productName,
            colorFile,
            size
        );
}

async function loadVandalInventory() {
    if (vandalInventoryRequest) {
        return vandalInventoryRequest;
    }

    vandalInventoryRequest = (async function () {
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
                throw new Error(
                    "Inventory request failed: " + response.status
                );
            }

            const rows = await response.json();
            const nextInventory = new Map();

            rows.forEach(function (row) {
                nextInventory.set(
                    vandalInventoryKey(
                        row.product_name,
                        row.color_file,
                        row.size
                    ),
                    Math.max(0, Number(row.quantity) || 0)
                );
            });

            vandalInventory = nextInventory;
            vandalInventoryLoaded = true;
            window.vandalInventoryLoaded = true;

            window.dispatchEvent(
                new CustomEvent("vandal-inventory-updated")
            );

            return true;
        } catch (error) {
            console.error("VANDAL inventory error:", error);

            // If inventory has never loaded successfully,
            // keep purchasing disabled until it can be verified.
            window.vandalInventoryLoaded = vandalInventoryLoaded;

            window.dispatchEvent(
                new CustomEvent("vandal-inventory-error")
            );

            return false;
        } finally {
            vandalInventoryRequest = null;
        }
    })();

    return vandalInventoryRequest;
}

function startVandalInventoryRefresh() {
    loadVandalInventory();

    window.addEventListener("focus", function () {
        loadVandalInventory();
    });

    document.addEventListener("visibilitychange", function () {
        if (!document.hidden) {
            loadVandalInventory();
        }
    });

    window.setInterval(function () {
        loadVandalInventory();
    }, 60000);
}

startVandalInventoryRefresh();
