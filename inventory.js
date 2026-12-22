
/* =========================================
   VANDAL LIVE INVENTORY
   Supabase stock control for VANDAL
   ========================================= */

const VANDAL_INVENTORY_URL =
    "https://hecnbzbjolppfamymvqu.supabase.co";

const VANDAL_INVENTORY_KEY =
    "sb_publishable_MaZPfZ7MWptfs-oQm3-_Pg_AK2-Vvhr";

/* Maximum quantity a customer may order per variant */
const VANDAL_STOCK_LIMITS = {
    clothing: 300,
    stickers: 1500
};

/* Inventory storage */
let vandalInventory = new Map();
let vandalInventoryLoaded = false;
let vandalInventoryRequest = null;

/* Make the loading state accessible to product.html */
window.vandalInventoryLoaded = false;


/* =========================================
   INVENTORY KEY
   ========================================= */

function vandalInventoryKey(product, colorFile, size) {
    return [
        String(product || "").trim(),
        String(colorFile || "").trim(),
        String(size || "").trim()
    ].join("|");
}


/* =========================================
   MAXIMUM ORDER QUANTITY
   ========================================= */

function vandalMaxAllowed(productName) {
    return /sticker/i.test(String(productName || ""))
        ? VANDAL_STOCK_LIMITS.stickers
        : VANDAL_STOCK_LIMITS.clothing;
}


/* =========================================
   GET AVAILABLE STOCK
   ========================================= */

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


/* =========================================
   GET MAXIMUM SELECTABLE QUANTITY
   ========================================= */

function getVandalMaxQuantity(productName, colorFile, size) {
    return Math.min(
        getVandalStock(productName, colorFile, size),
        vandalMaxAllowed(productName)
    );
}


/* =========================================
   VALIDATE ORDER QUANTITY
   ========================================= */

function isVandalQuantityAvailable(
    productName,
    colorFile,
    size,
    quantity
) {
    const requested = Number(quantity);

    if (!vandalInventoryLoaded) {
        return false;
    }

    if (!Number.isInteger(requested) || requested < 1) {
        return false;
    }

    return requested <= getVandalMaxQuantity(
        productName,
        colorFile,
        size
    );
}


/* =========================================
   LOAD STOCK FROM SUPABASE
   ========================================= */

async function loadVandalInventory() {
    /* Reuse an active request */
    if (vandalInventoryRequest) {
        return vandalInventoryRequest;
    }

    vandalInventoryRequest = (async function () {
        try {
            const response = await fetch(
                VANDAL_INVENTORY_URL +
                "/rest/v1/inventory?select=product_name,color_file,size,quantity",
                {
                    method: "GET",
                    headers: {
                        "apikey": VANDAL_INVENTORY_KEY,
                        "Accept": "application/json"
                    },
                    cache: "no-store"
                }
            );

            if (!response.ok) {
                throw new Error(
                    "Supabase inventory request failed: HTTP " +
                    response.status
                );
            }

            const rows = await response.json();

            if (!Array.isArray(rows)) {
                throw new Error(
                    "Supabase returned an invalid inventory response."
                );
            }

            const updatedInventory = new Map();

            rows.forEach(function (row) {
                const key = vandalInventoryKey(
                    row.product_name,
                    row.color_file,
                    row.size
                );

                const quantity = Number(row.quantity);

                updatedInventory.set(
                    key,
                    Number.isFinite(quantity)
                        ? Math.max(0, Math.floor(quantity))
                        : 0
                );
            });

            /* Replace the local inventory with current database stock */
            vandalInventory = updatedInventory;

            /* Update BOTH loading-state variables */
            vandalInventoryLoaded = true;
            window.vandalInventoryLoaded = true;

            /* Notify product.html and other listeners */
            window.dispatchEvent(
                new CustomEvent("vandal-inventory-updated")
            );

            console.log(
                "VANDAL inventory loaded successfully.",
                updatedInventory.size,
                "stock variants."
            );

            return true;

        } catch (error) {
            console.error(
                "VANDAL inventory error:",
                error
            );

            /*
             * Never enable purchasing if stock has not
             * been successfully verified at least once.
             */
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


/* =========================================
   AUTOMATIC INVENTORY REFRESH
   ========================================= */

function startVandalInventoryRefresh() {
    /* Load stock when the page starts */
    loadVandalInventory();

    /* Refresh when the customer returns to the page */
    window.addEventListener("focus", function () {
        loadVandalInventory();
    });

    /* Refresh when the customer returns to the tab */
    document.addEventListener(
        "visibilitychange",
        function () {
            if (!document.hidden) {
                loadVandalInventory();
            }
        }
    );

    /* Periodically synchronize stock */
    window.setInterval(function () {
        loadVandalInventory();
    }, 60000);
}


/* =========================================
   START
   ========================================= */

startVandalInventoryRefresh();
