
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

let inventoryRows = [];

const INDIVIDUAL_STICKERS = [
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vr-logo-red.png",
        size: "ONE SIZE",
        label: "V-R Logo — Red"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vr-logo-white.png",
        size: "ONE SIZE",
        label: "V-R Logo — White"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-ms-red.png",
        size: "ONE SIZE",
        label: "MS — Red"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-ms-white.png",
        size: "ONE SIZE",
        label: "MS — White"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vb.png",
        size: "ONE SIZE",
        label: "vb"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vbs.png",
        size: "ONE SIZE",
        label: "vbs"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vg1.png",
        size: "ONE SIZE",
        label: "vg1"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vg2.png",
        size: "ONE SIZE",
        label: "vg2"
    },
    {
        product_name: "INDIVIDUAL STICKER",
        color_file: "sticker-vg3.png",
        size: "ONE SIZE",
        label: "vg3"
    }
];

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

function getStickerLabel(row) {
    const sticker = INDIVIDUAL_STICKERS.find(item =>
        item.product_name === row.product_name &&
        item.color_file === row.color_file &&
        item.size === row.size
    );

    return sticker ? sticker.label : row.color_file;
}

function getProductVariants() {
    const products = window.PRODUCTS || [];
    const variants = [];

    for (const product of products) {
        if (!product.name || !Array.isArray(product.colors)) {
            continue;
        }

        for (const colorFile of product.colors) {
            let sizes = [];

            if (Array.isArray(product.packOptions)) {
                sizes = product.packOptions.map(option => {
                    const value =
                        option.size ??
                        option.stickers ??
                        option.count ??
                        option.quantity;

                    return `${value} stickers`;
                });
            } else if (typeof window.getSizes === "function") {
                sizes = window.getSizes(product);
            } else if (Array.isArray(product.sizes)) {
                sizes = product.sizes;
            } else {
                sizes = ["S", "M", "L", "XL", "XXL"];
            }

            for (const size of sizes) {
                variants.push({
                    product_name: product.name,
                    color_file: colorFile,
                    size: String(size)
                });
            }
        }
    }

    return variants;
}

function getAllVariants() {
    return [
        ...getProductVariants(),
        ...INDIVIDUAL_STICKERS.map(sticker => ({
            product_name: sticker.product_name,
            color_file: sticker.color_file,
            size: sticker.size
        }))
    ];
}

function getInventoryKey(row) {
    return `${row.product_name}|${row.color_file}|${row.size}`;
}

async function loadInventory() {
    setStatus("Loading inventory...");
    inventoryList.replaceChildren();

    const { data, error } = await db
        .from("inventory")
        .select("product_name,color_file,size,quantity")
        .order("product_name");

    if (error) {
        setStatus("Could not load stock: " + error.message);
        return;
    }

    const existing = new Map();

    for (const row of data || []) {
        existing.set(getInventoryKey(row), row);
    }

    for (const variant of getAllVariants()) {
        const key = getInventoryKey(variant);

        if (!existing.has(key)) {
            existing.set(key, {
                ...variant,
                quantity: 0
            });
        }
    }

    inventoryRows = Array.from(existing.values());

    renderInventory();

    setStatus(
        `Loaded ${inventoryRows.length} stock variants, including 9 individual stickers.`
    );
}

function renderInventory() {
    const query = searchInput.value.trim().toLowerCase();

    inventoryList.replaceChildren();

    const filtered = inventoryRows.filter(row => {
        const label =
            row.product_name === "INDIVIDUAL STICKER"
                ? getStickerLabel(row)
                : "";

        return [
            row.product_name,
            row.color_file,
            row.size,
            label
        ].join(" ").toLowerCase().includes(query);
    });

    if (filtered.length === 0) {
        inventoryList.textContent = "No matching products found.";
        return;
    }

    for (const row of filtered) {
        const wrapper = document.createElement("div");
        wrapper.className = "admin-row";

        const productLabel = document.createElement("span");

        productLabel.textContent =
            row.product_name === "INDIVIDUAL STICKER"
                ? `INDIVIDUAL STICKER — ${getStickerLabel(row)}`
                : `${row.product_name} — ${row.color_file}`;

        const sizeLabel = document.createElement("span");
        sizeLabel.textContent = row.size;

        const quantityInput = document.createElement("input");
        quantityInput.type = "number";
        quantityInput.min = "0";
        quantityInput.step = "1";
        quantityInput.value = row.quantity ?? 0;
        quantityInput.setAttribute(
            "aria-label",
            `Quantity for ${row.product_name}, ${row.color_file}, ${row.size}`
        );

        const saveButton = document.createElement("button");
        saveButton.type = "button";
        saveButton.textContent = "SAVE";

        saveButton.addEventListener("click", async () => {
            const rawQuantity = quantityInput.value.trim();
            const quantity = Number(rawQuantity);

            if (
                rawQuantity === "" ||
                !Number.isSafeInteger(quantity) ||
                quantity < 0
            ) {
                alert("Enter a whole number of zero or more.");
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
                            size: row.size,
                            quantity,
                            updated_at: new Date().toISOString()
                        },
                        {
                            onConflict: "product_name,color_file,size"
                        }
                    );

                if (error) {
                    alert("Stock was not saved: " + error.message);
                    setStatus("Save failed. Check your permissions.");
                    return;
                }

                row.quantity = quantity;

                setStatus(
                    `Saved ${row.product_name} — ${getStickerLabel(row)}: ${quantity} in stock.`
                );
            } catch (error) {
                alert("An unexpected error occurred while saving stock.");
                setStatus("Could not save stock.");
            } finally {
                saveButton.disabled = false;
                saveButton.textContent = "SAVE";
            }
        });

        wrapper.append(
            productLabel,
            sizeLabel,
            quantityInput,
            saveButton
        );

        inventoryList.appendChild(wrapper);
    }
}

loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    setStatus("Signing in...");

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
});

document.getElementById("logout").addEventListener("click", async () => {
    const { error } = await db.auth.signOut();

    if (error) {
        setStatus("Could not log out: " + error.message);
        return;
    }

    showLogin();
    setStatus("You have logged out.");
});

document.getElementById("refresh").addEventListener("click", loadInventory);

searchInput.addEventListener("input", renderInventory);

async function checkExistingSession() {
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
}

checkExistingSession();
