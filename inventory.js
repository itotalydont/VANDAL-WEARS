
/* =========================================
   VANDAL LIVE INVENTORY
   Shared stock by product + colour
   Customer size selection remains unchanged.
   ========================================= */

const VANDAL_INVENTORY_URL =
    "https://hecnbzbjolppfamymvqu.supabase.co";

const VANDAL_INVENTORY_KEY =
    "sb_publishable_MaZPfZ7MWptfs-oQm3-_Pg_AK2-Vvhr";

const VANDAL_STOCK_LIMITS = {
    clothing: 300,
    stickers: 1500
};

const VANDAL_SHARED_SIZE = "ALL";
const VANDAL_PAGE_SIZE = 100;

let vandalInventory = new Map();
let vandalInventoryLoaded = false;
let vandalInventoryRequest = null;

window.vandalInventoryLoaded = false;


/* =========================================
   INVENTORY KEY
   Stock is shared by product and colour.
   The size argument remains for compatibility.
   ========================================= */

function vandalInventoryKey(product, colorFile, size) {
    return [
        String(product || "").trim(),
        String(colorFile || "").trim(),
        VANDAL_SHARED_SIZE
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
   GET AVAILABLE SHARED STOCK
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

    return vandalInventory.has(key)
        ? vandalInventory.get(key)
        : 0;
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
   LOAD ALL INVENTORY PAGES
   Supabase REST responses are paginated.
   ========================================= */

async function fetchAllVandalInventoryRows() {
    const allRows = [];
    let offset = 0;

    while (true) {
        const url = new URL(
            VANDAL_INVENTORY_URL + "/rest/v1/inventory"
        );

        url.searchParams.set(
            "select",
            "product_name,color_file,size,quantity"
        );

        url.searchParams.set(
            "limit",
            String(VANDAL_PAGE_SIZE)
        );

        url.searchParams.set(
            "offset",
            String(offset)
        );

        const response = await fetch(url.toString(), {
            method: "GET",
            headers: {
                "apikey": VANDAL_INVENTORY_KEY,
                "Accept": "application/json"
            },
            cache: "no-store"
        });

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

        allRows.push(...rows);

        if (rows.length < VANDAL_PAGE_SIZE) {
            break;
        }

        offset += rows.length;
    }

    return allRows;
}


/* =========================================
   LOAD STOCK FROM SUPABASE
   Prefer shared ALL rows.
   Ignore old size-specific rows.
   ========================================= */

async function loadVandalInventory() {
    if (vandalInventoryRequest) {
        return vandalInventoryRequest;
    }

    vandalInventoryRequest = (async function () {
        try {
            const rows = await fetchAllVandalInventoryRows();
            const updatedInventory = new Map();

            rows.forEach(function (row) {
                const rowSize = String(row.size || "").trim();

                /*
                 * Only the new shared stock rows count.
                 * Old size-specific rows remain in the
                 * database but are not added to stock.
                 */
                if (rowSize.toUpperCase() !== VANDAL_SHARED_SIZE) {
                    return;
                }

                const key = vandalInventoryKey(
                    row.product_name,
                    row.color_file,
                    rowSize
                );

                const quantity = Number(row.quantity);

                updatedInventory.set(
                    key,
                    Number.isFinite(quantity)
                        ? Math.max(0, Math.floor(quantity))
                        : 0
                );
            });

            vandalInventory = updatedInventory;
            vandalInventoryLoaded = true;
            window.vandalInventoryLoaded = true;

            window.dispatchEvent(
                new CustomEvent("vandal-inventory-updated")
            );

            console.log(
                "VANDAL shared inventory loaded:",
                updatedInventory.size,
                "product-colour variants."
            );

            return true;

        } catch (error) {
            console.error("VANDAL inventory error:", error);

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


/* =========================================
   START
   ========================================= */

startVandalInventoryRefresh();
