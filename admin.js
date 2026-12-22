
/* =========================================
   VANDAL ADMIN — COLOUR-BASED INVENTORY
   Sizes remain on the storefront.
   ========================================= */

const db = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

const loginSection = document.getElementById("login");
const dashboard = document.getElementById("dashboard");
const loginForm = document.getElementById("login-form");
const statusText = document.getElementById("status");
const inventoryList = document.getElementById("inventory-list");
const searchInput = document.getElementById("search");
const loadAllButton = document.getElementById("load-all-stock");

let inventoryRows = [];
let busy = false;

const PAGE_SIZE = 100;
const BATCH_SIZE = 100;
const SHARED_SIZE = "ALL";

const INDIVIDUAL_STICKERS = [
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vr-logo-red.png", label: "V-R Logo — Red" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vr-logo-white.png", label: "V-R Logo — White" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-ms-red.png", label: "MS — Red" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-ms-white.png", label: "MS — White" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vb.png", label: "VB" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vbs.png", label: "VBS" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vg1.png", label: "VG1" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vg2.png", label: "VG2" },
    { product_name: "INDIVIDUAL STICKER", color_file: "sticker-vg3.png", label: "VG3" }
];

/* =========================================
   STATUS AND SCREEN
   ========================================= */

function setStatus(message) {
    statusText.textContent = message;
}

function showLogin() {
    loginSection.classList.remove("admin-hidden");
    dashboard.classList.add("admin-hidden");
}

function showDashboard() {
    loginSection.classList.add("admin-hidden");
    dashboard.classList.remove("admin-hidden");
}

function setBusy(value, message) {
    busy = value;

    if (loadAllButton) {
        loadAllButton.disabled = value;
        loadAllButton.textContent = value
            ? "LOADING..."
            : "LOAD ALL STOCK";
    }

    if (message) {
        setStatus(message);
    }
}

/* =========================================
   PRODUCT AND COLOUR IDENTIFIERS
   ========================================= */

function stockKey(productName, colorFile) {
    return [
        String(productName || "").trim(),
        String(colorFile || "").trim()
    ].join("|");
}

function displayColorName(colorFile) {
    const sticker = INDIVIDUAL_STICKERS.find(
        item => item.color_file === colorFile
    );

    return sticker ? sticker.label : colorFile;
}

function displayProductName(row) {
    if (row.product_name === "INDIVIDUAL STICKER") {
        return "INDIVIDUAL STICKER — " +
            displayColorName(row.color_file);
    }

    return row.product_name + " — " + row.color_file;
}

/* =========================================
   GET EVERY PRODUCT/COLOUR VARIANT
   ========================================= */

function getAllColorVariants() {
    const products = window.PRODUCTS || [];
    const variants = new Map();

    for (const product of products) {
        if (
            !product.name ||
            !Array.isArray(product.colors)
        ) {
            continue;
        }

        for (const colorFile of product.colors) {
            const key = stockKey(product.name, colorFile);

            if (!variants.has(key)) {
                variants.set(key, {
                    product_name: product.name,
                    color_file: colorFile
                });
            }
        }
    }

    for (const sticker of INDIVIDUAL_STICKERS) {
        const key = stockKey(
            sticker.product_name,
            sticker.color_file
        );

        variants.set(key, {
            product_name: sticker.product_name,
            color_file: sticker.color_file
        });
    }

    return Array.from(variants.values());
}

/* =========================================
   READ ALL SUPABASE ROWS IN PAGES
   ========================================= */

async function readAllInventoryRows() {
    let allRows = [];
    let offset = 0;

    while (true) {
        const { data, error } = await db
            .from("inventory")
            .select("product_name,color_file,size,quantity")
            .order("product_name")
            .order("color_file")
            .order("size")
            .range(offset, offset + PAGE_SIZE - 1);

        if (error) {
            throw new Error(
                "Could not read inventory: " + error.message
            );
        }

        const page = data || [];
        allRows = allRows.concat(page);

        if (page.length < PAGE_SIZE) {
            break;
        }

        offset += PAGE_SIZE;
    }

    return allRows;
}

/* =========================================
   GROUP EXISTING STOCK BY PRODUCT + COLOUR
   ========================================= */

function combineInventoryByColor(databaseRows, variants) {
    const grouped = new Map();

    for (const row of databaseRows) {
        const key = stockKey(
            row.product_name,
            row.color_file
        );

        if (!grouped.has(key)) {
            grouped.set(key, {
                sharedRow: null,
                sizeTotal: 0
            });
        }

        const group = grouped.get(key);
        const quantity = Math.max(
            0,
            Math.floor(Number(row.quantity) || 0)
        );

        if (
            String(row.size || "").toUpperCase() === SHARED_SIZE
        ) {
            group.sharedRow = row;
        } else {
            group.sizeTotal += quantity;
        }
    }

    const result = new Map();

    /* Include every known product and colour */
    for (const variant of variants) {
        const key = stockKey(
            variant.product_name,
            variant.color_file
        );

        const group = grouped.get(key);

        let quantity = 0;

        if (group && group.sharedRow) {
            quantity = Math.max(
                0,
                Math.floor(
                    Number(group.sharedRow.quantity) || 0
                )
            );
        } else if (group) {
            quantity = group.sizeTotal;
        }

        result.set(key, {
            product_name: variant.product_name,
            color_file: variant.color_file,
            quantity
        });
    }

    /* Preserve database products not present in products.js */
    for (const [key, group] of grouped.entries()) {
        if (result.has(key)) {
            continue;
        }

        const row = group.sharedRow;

        result.set(key, {
            product_name: row
                ? row.product_name
                : key.split("|")[0],
            color_file: row
                ? row.color_file
                : key.split("|")[1],
            quantity: row
                ? Math.max(0, Math.floor(Number(row.quantity) || 0))
                : group.sizeTotal
        });
    }

    return Array.from(result.values()).sort((a, b) =>
        displayProductName(a).localeCompare(displayProductName(b))
    );
}

/* =========================================
   LOAD INVENTORY FOR DISPLAY
   ========================================= */

async function loadInventory() {
    if (busy) return;

    setBusy(true, "Loading all inventory...");

    inventoryList.replaceChildren();

    try {
        const [databaseRows] = await Promise.all([
            readAllInventoryRows()
        ]);

        inventoryRows = combineInventoryByColor(
            databaseRows,
            getAllColorVariants()
        );

        renderInventory();

        setStatus(
            "Loaded " + inventoryRows.length +
            " product/colour stock entries."
        );
    } catch (error) {
        console.error("VANDAL inventory error:", error);
        setStatus(error.message);
    } finally {
        setBusy(false);
    }
}

/* =========================================
   LOAD ALL STOCK
   Writes shared rows using size = ALL.
   ========================================= */

async function loadAllStock() {
    if (busy) return;

    const confirmed = window.confirm(
        "Load shared stock for every product and colour?\n\n" +
        "Existing size quantities will be combined when no shared " +
        "stock row exists. Review the resulting quantities before " +
        "using this stock for customer orders."
    );

    if (!confirmed) return;

    setBusy(true, "Reading existing stock...");
    inventoryList.replaceChildren();

    try {
        const databaseRows = await readAllInventoryRows();

        const combinedRows = combineInventoryByColor(
            databaseRows,
            getAllColorVariants()
        );

        const sharedRows = combinedRows.map(row => ({
            product_name: row.product_name,
            color_file: row.color_file,
            size: SHARED_SIZE,
            quantity: row.quantity
        }));

        let savedCount = 0;

        for (
            let start = 0;
            start < sharedRows.length;
            start += BATCH_SIZE
        ) {
            const batch = sharedRows.slice(
                start,
                start + BATCH_SIZE
            );

            setStatus(
                "Saving stock records: " +
                Math.min(start + batch.length, sharedRows.length) +
                " of " + sharedRows.length + "..."
            );

            const { error } = await db
                .from("inventory")
                .upsert(batch, {
                    onConflict: "product_name,color_file,size"
                });

            if (error) {
                throw new Error(
                    "Could not save stock batch: " + error.message +
                    ". " + savedCount +
                    " records were processed before the error."
                );
            }

            savedCount += batch.length;
        }

        inventoryRows = combinedRows;
        renderInventory();

        setStatus(
            "Loaded " + savedCount +
            " product/colour records. Review quantities before use."
        );
    } catch (error) {
        console.error("VANDAL bulk stock error:", error);
        setStatus(error.message);
    } finally {
        setBusy(false);
    }
}

/* =========================================
   RENDER ADMIN INVENTORY
   No size column.
   ========================================= */

function renderInventory() {
    const query = searchInput.value.trim().toLowerCase();

    inventoryList.replaceChildren();

    const filtered = inventoryRows.filter(row =>
        (
            row.product_name + " " +
            row.color_file + " " +
            displayColorName(row.color_file)
        ).toLowerCase().includes(query)
    );

    if (filtered.length === 0) {
        inventoryList.textContent = "No matching products found.";
        return;
    }

    for (const row of filtered) {
        const wrapper = document.createElement("div");
        wrapper.className = "admin-row";

        const productLabel = document.createElement("span");
        productLabel.textContent = displayProductName(row);

        const quantityInput = document.createElement("input");
        quantityInput.type = "number";
        quantityInput.min = "0";
        quantityInput.step = "1";
        quantityInput.value = row.quantity;
        quantityInput.setAttribute(
            "aria-label",
            "Stock quantity for " + displayProductName(row)
        );

        const saveButton = document.createElement("button");
        saveButton.type = "button";
        saveButton.textContent = "SAVE";

        saveButton.addEventListener("click", async function () {
            const rawQuantity = quantityInput.value.trim();
            const quantity = Number(rawQuantity);

            const maximum = /sticker/i.test(row.product_name)
                ? 1500
                : 300;

            if (
                rawQuantity === "" ||
                !Number.isSafeInteger(quantity) ||
                quantity < 0 ||
                quantity > maximum
            ) {
                alert(
                    "Enter a whole number from 0 to " +
                    maximum + "."
                );
                return;
            }

            saveButton.disabled = true;
            saveButton.textContent = "SAVING...";

            try {
                const { error } = await db
                    .from("inventory")
                    .upsert(
                        {
                            product_name: row.product_name,
                            color_file: row.color_file,
                            size: SHARED_SIZE,
                            quantity
                        },
                        {
                            onConflict: "product_name,color_file,size"
                        }
                    );

                if (error) {
                    throw new Error(error.message);
                }

                row.quantity = quantity;

                setStatus(
                    "Saved " + displayProductName(row) +
                    ": " + quantity + " in stock."
                );
            } catch (error) {
                console.error("VANDAL stock save error:", error);
                alert("Stock was not saved: " + error.message);
                setStatus("Save failed. Check Supabase permissions.");
            } finally {
                saveButton.disabled = false;
                saveButton.textContent = "SAVE";
            }
        });

        wrapper.append(
            productLabel,
            quantityInput,
            saveButton
        );

        inventoryList.appendChild(wrapper);
    }
}

/* =========================================
   LOGIN
   ========================================= */

loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    setStatus("Signing in...");

    try {
        const { error } = await db.auth.signInWithPassword({
            email,
            password
        });

        if (error) {
            alert("Login failed: " + error.message);
            setStatus("Please check your login details.");
            return;
        }

        showDashboard();
        await loadInventory();
    } catch (error) {
        console.error(error);
        setStatus("Could not sign in. Please try again.");
    }
});

/* =========================================
   LOGOUT, REFRESH, SEARCH
   ========================================= */

document.getElementById("logout").addEventListener(
    "click",
    async function () {
        const { error } = await db.auth.signOut();

        if (error) {
            setStatus("Could not log out: " + error.message);
            return;
        }

        showLogin();
        setStatus("You have logged out.");
    }
);

document.getElementById("refresh").addEventListener(
    "click",
    loadInventory
);

loadAllButton.addEventListener("click", loadAllStock);

searchInput.addEventListener("input", renderInventory);

/* =========================================
   RESTORE EXISTING SESSION
   ========================================= */

async function checkExistingSession() {
    try {
        const { data, error } = await db.auth.getSession();

        if (error) {
            showLogin();
            setStatus("Could not check login session.");
            return;
        }

        if (data.session) {
            showDashboard();
            await loadInventory();
        } else {
            showLogin();
            setStatus("Sign in to manage VANDAL inventory.");
        }
    } catch (error) {
        console.error(error);
        showLogin();
        setStatus("Could not check login session.");
    }
}

checkExistingSession();
