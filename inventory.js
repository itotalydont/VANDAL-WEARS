
/* =========================================
   VANDAL LIVE INVENTORY
   Shared stock by product + colour.
   Customer size selectors remain unchanged.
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
   Size is intentionally ignored.
   S, M, L and other sizes share colour stock.
   ========================================= */

function vandalInventoryKey(product, colorFile, size) {
    return [
        String(product || "").trim(),
        String(colorFile || "").trim(),
        VANDAL_SHARED_SIZE
    ].join("|");
}

/* =========================================
   STOCK LIMITS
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

/* =========================================
   VALIDATE QUANTITY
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
   FETCH ALL SHARED INVENTORY ROWS
   Supabase returns pages of 100 rows.
   ========================================= */

async function fetchAllVandalInventoryRows() {
    const allRows = [];
    let offset = 0;

    while (true) {
        const url =
            VANDAL_INVENTORY_URL +
            "/rest/v1/inventory" +
            "?select=product_name,color_file,size,quantity" +
            "&size=eq.ALL" +
            "&order=product_name.asc,color_file.asc" +
            "&limit=" + VANDAL_PAGE_SIZE +
            "&offset=" + offset;

        const response = await fetch(url, {
            method: "GET",
            headers: {
                apikey: VANDAL_INVENTORY_KEY,
                Accept: "application/json"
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
                "Supabase returned invalid inventory data."
            );
        }

        allRows.push(...rows);

        if (rows.length < VANDAL_PAGE_SIZE) {
            break;
        }

        offset += VANDAL_PAGE_SIZE;
    }

    return allRows;
}

/* =========================================
   LOAD SHARED STOCK
   ========================================= */

async function loadVandalInventory() {
    if (vandalInventoryRequest) {
        return vandalInventoryRequest;
    }

    vandalInventoryRequest = (async function() {
        try {
            const rows = await fetchAllVandalInventoryRows();
            const updatedInventory = new Map();

            rows.forEach(function(row) {
                if (
                    String(row.size || "").trim().toUpperCase()
                    !== VANDAL_SHARED_SIZE
                ) {
                    return;
                }

                const key = vandalInventoryKey(
                    row.product_name,
                    row.color_file,
                    VANDAL_SHARED_SIZE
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

            console.log(
                "VANDAL shared inventory loaded:",
                updatedInventory.size,
                "product-colour variants."
            );

            window.dispatchEvent(
                new CustomEvent("vandal-inventory-updated")
            );

            return true;

        } catch (error) {
            console.error(
                "VANDAL inventory error:",
                error
            );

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

    window.addEventListener("focus", function() {
        loadVandalInventory();
    });

    document.addEventListener("visibilitychange", function() {
        if (!document.hidden) {
            loadVandalInventory();
        }
    });

    window.setInterval(function() {
        loadVandalInventory();
    }, 60000);
}

/* =========================================
   START
   ========================================= */

startVandalInventoryRefresh();
