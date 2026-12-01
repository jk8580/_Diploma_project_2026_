"use strict";
const SESSION_KEY = "DB_session";
const USER_KEY = "DB_currentUser";
const ROLE_KEY = "DB_userRole";
const authenticated =
    sessionStorage.getItem(SESSION_KEY) === "true";
const USER_NAME = String(
    sessionStorage.getItem(USER_KEY) || ""
).trim();
const USER_ROLE = String(
    sessionStorage.getItem(ROLE_KEY) || "user"
).trim().toLowerCase();

if (!authenticated || !USER_NAME) {
    window.location.replace("Login.html");
    throw new Error("Користувач не авторизований.");
}

const USER_ID = USER_NAME.toLowerCase();

const ALLOWED_ROLES = [
    "developer",
    "administrator",
    "user",
    "director",
    "deputy",
    "specialist",
    "розробник",
    "начальник відділу",
    "молодший спеціаліст",
    "старший спеціаліст"
];

if (!ALLOWED_ROLES.includes(USER_ROLE)) {
    window.location.replace("Login.html");
    throw new Error("Недопустима роль користувача.");
}

const STORAGE_KEY = "DB_" + USER_ID;
const grid = document.getElementById("bucketGrid");

const createModal = document.getElementById("createModal");

const passwordModal = document.getElementById(
    "databasePasswordModal"
);

let selectedDatabaseId = null;
function getSchedules() {

    try {

        const storedData = localStorage.getItem(STORAGE_KEY);

        if (storedData === null) {
            return [];
        }

        const data = JSON.parse(storedData);

        if (!Array.isArray(data)) {
            throw new Error("Некоректний формат сховища.");
        }

        return data
            .filter(item =>
                item &&
                typeof item === "object" &&
                (!item.ownerId || item.ownerId === USER_ID)
            )
            .map(item => ({
                ...item,
                ownerId: item.ownerId || USER_ID,
                ownerRole: item.ownerRole || USER_ROLE
            }));

    } catch (error) {

        console.error(
            "Помилка читання баз даних:",
            error
        );

        throw new Error(
            "Не вдалося прочитати збережені бази даних."
        );
    }
}

function saveSchedules(schedules) {

    try {

        if (!Array.isArray(schedules)) {
            throw new Error("Некоректний список баз даних.");
        }

        const safeSchedules = schedules.map(schedule => ({
            ...schedule,
            ownerId: USER_ID,
            ownerRole: schedule.ownerRole || USER_ROLE
        }));

        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(safeSchedules)
        );

        const verification = JSON.parse(
            localStorage.getItem(STORAGE_KEY)
        );

        if (
            !Array.isArray(verification) ||
            verification.length !== safeSchedules.length
        ) {
            throw new Error(
                "Перевірка збереження не пройдена."
            );
        }

        return true;

    } catch (error) {

        console.error(
            "Помилка збереження:",
            error
        );

        alert(
            "Не вдалося зберегти бази даних. " +
            "Перевірте доступне місце у сховищі браузера."
        );

        return false;
    }
}
function generateId() {

    if (
        window.crypto &&
        typeof window.crypto.randomUUID === "function"
    ) {
        return window.crypto.randomUUID();
    }

    return "DB-" +
        Date.now() +
        "-" +
        Math.random().toString(16).slice(2);
}
function generateSalt() {

    const salt = crypto.getRandomValues(
        new Uint8Array(16)
    );

    return btoa(
        String.fromCharCode(...salt)
    );
}

async function hashPassword(password, salt) {

    if (!crypto.subtle) {
        throw new Error(
            "Web Crypto API недоступний. " +
            "Використовуйте HTTPS або localhost."
        );
    }
    const encoder = new TextEncoder();

    const keyMaterial = await crypto.subtle.importKey(
        "raw",
        encoder.encode(password),
        "PBKDF2",
        false,
        ["deriveBits"]
    );

    const hash = await crypto.subtle.deriveBits(
        {
            name: "PBKDF2",

            salt: Uint8Array.from(
                atob(salt),
                char => char.charCodeAt(0)
            ),

            iterations: 310000,

            hash: "SHA-256"
        },

        keyMaterial,

        256
    );

    return btoa(
        String.fromCharCode(
            ...new Uint8Array(hash)
        )
    );
}


async function verifyPassword(password, schedule) {

    const calculatedHash = await hashPassword(
        password,
        schedule.passwordSalt
    );

    return calculatedHash === schedule.passwordHash;
}
const currentUserLabel =
    document.getElementById("currentUserLabel");

if (currentUserLabel) {

    currentUserLabel.textContent =
        USER_NAME.toLowerCase() === USER_ROLE
            ? USER_NAME
            : USER_NAME + " (" + USER_ROLE + ")";
}

function escapeHTML(value) {

    return String(value ?? "").replace(
        /[&<>"']/g,
        character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[character]
    );
}
function render() {

    const schedules = getSchedules();

    if (!grid) {
        console.error("Елемент bucketGrid не знайдено.");
        return;
    }

    grid.innerHTML = "";

    let pointsTotal = 0;

    schedules.forEach(schedule => {

        const points = Array.isArray(schedule.points)
            ? schedule.points
            : [];

        pointsTotal += points.length;

        const card = document.createElement("article");
        card.className = "database-card";

        const description = String(
            schedule.description || ""
        ).trim();

        card.innerHTML = `
            <h3>${escapeHTML(schedule.name)}</h3>

            ${description
                ? `<p class="card-description">${escapeHTML(description)}</p>`
                : ""}

            <div class="card-actions">

                <button class="small edit" type="button">
                    Редагувати
                </button>

                <button class="small danger delete delete-database" type="button">
                    Видалити
                </button>

            </div>
        `;

        card.querySelector(".edit")
            .addEventListener("click", () => {
                openPasswordModal(schedule.id);
            });

        card.querySelector(".delete")
            .addEventListener("click", () => {
                deleteSchedule(schedule.id);
            });

        grid.appendChild(card);
    });

    const totalSchedules =
        document.getElementById("totalSchedules");

    if (totalSchedules) {
        totalSchedules.textContent = schedules.length;
    }

    const totalPoints =
        document.getElementById("totalPoints");

    if (totalPoints) {
        totalPoints.textContent = pointsTotal;
    }

    const storageStatus =
        document.getElementById("storageStatus");

    if (storageStatus) {
        storageStatus.textContent = "Активне";
    }
}
function openCreate() {

    document.getElementById("createForm").reset();

    document.getElementById("createError").textContent = "";

    createModal.classList.add("show");

    document.getElementById("scheduleName").focus();
}


function closeCreate() {

    createModal.classList.remove("show");
}


document.getElementById("openCreateModal")
    .addEventListener("click", openCreate);


document.getElementById("closeCreateModal")
    .addEventListener("click", closeCreate);


document.getElementById("cancelCreate")
    .addEventListener("click", closeCreate);


createModal.addEventListener("click", event => {

    if (event.target === createModal) {
        closeCreate();
    }

});
function openPasswordModal(id) {

    selectedDatabaseId = id;

    const schedule = getSchedules().find(
        item => item.id === id
    );

    if (!schedule) {

        alert("Базу даних не знайдено.");

        return;
    }

    document.getElementById("selectedDatabaseName")
        .textContent =
            "База даних: " + schedule.name +
            ". Введіть пароль для редагування.";

    document.getElementById("accessPassword").value = "";

    document.getElementById("passwordError").textContent = "";

    passwordModal.classList.add("show");

    document.getElementById("accessPassword").focus();
}


function closePasswordModal() {

    passwordModal.classList.remove("show");

    selectedDatabaseId = null;
}


document.getElementById("closePasswordModal")
    .addEventListener("click", closePasswordModal);


document.getElementById("cancelPassword")
    .addEventListener("click", closePasswordModal);


passwordModal.addEventListener("click", event => {

    if (event.target === passwordModal) {
        closePasswordModal();
    }

});

document.getElementById("databasePasswordForm")
    .addEventListener("submit", async event => {

        event.preventDefault();

        const error =
            document.getElementById("passwordError");

        const button = document.querySelector(
            "#databasePasswordForm button[type='submit']"
        );

        const password =
            document.getElementById("accessPassword").value;

        const id = selectedDatabaseId;

        error.textContent = "";

        if (!id || !password) {

            error.textContent = "Введіть пароль.";

            return;
        }

        let schedule;

        try {

            schedule = getSchedules().find(
                item => item.id === id
            );

        } catch (err) {

            error.textContent = err.message;

            return;
        }

        if (!schedule) {

            error.textContent = "Базу даних не знайдено.";

            return;
        }

        if (
            !schedule.passwordHash ||
            !schedule.passwordSalt
        ) {

            error.textContent =
                "Для цього сховища не встановлено пароль.";

            return;
        }

        try {

            button.disabled = true;

            button.textContent = "Перевірка...";

            const correct = await verifyPassword(
                password,
                schedule
            );

            if (!correct) {

                error.textContent = "Неправильний пароль.";

                return;
            }

            sessionStorage.setItem(
                "DB_access_" + USER_ID + "_" + id,
                "true"
            );

            sessionStorage.setItem(
                "DB_current_id",
                id
            );

            location.href =
                "Redact.html?id=" + encodeURIComponent(id);

        } catch (err) {

            console.error(
                "Помилка перевірки пароля:",
                err
            );

            error.textContent =
                "Не вдалося перевірити пароль: " +
                err.message;

        } finally {

            button.disabled = false;

            button.textContent = "Відкрити";
        }

    });

document.getElementById("createForm")
    .addEventListener("submit", async event => {

        event.preventDefault();

        const error =
            document.getElementById("createError");

        const submitButton = document.querySelector(
            "#createForm button[type='submit']"
        );

        error.textContent = "";

        const name = document
            .getElementById("scheduleName")
            .value.trim();

        const description = document
            .getElementById("databaseDescription")
            .value.trim();

        const password = document
            .getElementById("databasePassword")
            .value;

        if (!name) {

            error.textContent =
                "Введіть назву сховища";

            return;
        }

        if (password.length < 6) {

            error.textContent =
                "Пароль повинен містити щонайменше 6 символів.";

            return;
        }

        submitButton.disabled = true;

        submitButton.textContent = "Створення...";

        try {

            error.textContent =
                "Підготовка сховища...";

            const schedules = getSchedules();

            const duplicate = schedules.some(item =>
                String(item.name).trim().toLowerCase() ===
                name.toLowerCase()
            );

            if (duplicate) {

                error.textContent =
                    "Сховище із такою назвою вже існує.";

                return;
            }

            const passwordSalt = generateSalt();

            error.textContent =
                "Створення захисту паролем...";

            const passwordHash = await hashPassword(
                password,
                passwordSalt
            );


            const schedule = {

                id: generateId(),

                name: name,

                description: description,

                ownerId: USER_ID,

                ownerRole: USER_ROLE,

                date: "",

                base: {

                    name: "",

                    address: "",

                    lat: null,

                    lon: null
                },

                points: [],

                vehicleCount: 0,

                vehicleCapacity: 0,

                totalCargo: 0,

                optimizedRoute: null,

                passwordSalt: passwordSalt,

                passwordHash: passwordHash,

                createdAt: new Date().toISOString(),

                updatedAt: new Date().toISOString()
            };


            const updatedSchedules = getSchedules();


            const alreadyExists = updatedSchedules.some(item =>
                String(item.name).trim().toLowerCase() ===
                name.toLowerCase()
            );

            if (alreadyExists) {

                error.textContent =
                    "Сховище вже існує.";

                return;
            }
            updatedSchedules.push(schedule);
            error.textContent =
                "Збереження";

            const saved = saveSchedules(updatedSchedules);

            if (!saved) {

                error.textContent =
                    "Не вдалося зберегти ";

                return;
            }
            const verification = getSchedules();

            const createdDatabase = verification.find(
                item => item.id === schedule.id
            );

            if (!createdDatabase) {

                throw new Error(
                    "Сховище не знайдено"
                );
            }
            closeCreate();

            render();

            alert(
                "Сховище створен!\n\n" +
                "Назва: " + name + "\n\n" +
                "Введіть пароль."
            );

        } catch (err) {

            console.error(
                "Помилка",
                err
            );

            error.textContent =
                "Не вдалося створити сховище " +
                (err.message || "Помилка");

        } finally {

            submitButton.disabled = false;

            submitButton.textContent =
                "Створити сховище";
        }

    });


function deleteSchedule(id) {

    let schedules;

    try {

        schedules = getSchedules();

    } catch (error) {

        alert(
            "Не вдалося отримати список сховищ " +
            error.message
        );

        return;
    }

    const schedule = schedules.find(
        item => item.id === id
    );

    if (!schedule) {

        alert("Сховище не знайдено.");

        return;
    }

    const confirmed = confirm(
        `Видалити сховище «${schedule.name}»?\n\n` +
        "Цю дію неможливо скасувати."
    );

    if (!confirmed) {
        return;
    }

    const updatedSchedules = schedules.filter(
        item => item.id !== id
    );

    if (saveSchedules(updatedSchedules)) {

        sessionStorage.removeItem(
            "DB_access_" + USER_ID + "_" + id
        );

        if (
            sessionStorage.getItem("DB_current_id") === id
        ) {

            sessionStorage.removeItem(
                "DB_current_id"
            );
        }

        render();

        alert("Базу даних успішно видалено.");
    }
}

const logoutBtn =
    document.getElementById("logoutBtn");

if (logoutBtn) {

    logoutBtn.addEventListener("click", () => {

        const confirmed = confirm(
            "Вийти з облікового запису?"
        );

        if (!confirmed) {
            return;
        }

        sessionStorage.removeItem("DB_session");

        sessionStorage.removeItem("DB_currentUser");

        sessionStorage.removeItem("DB_userRole");

        sessionStorage.removeItem("DB_current_id");

        Object.keys(sessionStorage).forEach(key => {

            if (
                key.startsWith(
                    "DB_access_" + USER_ID + "_"
                )
            ) {

                sessionStorage.removeItem(key);
            }

        });

        window.location.replace("Login.html");
    });

}
document.addEventListener("keydown", event => {

    if (event.key === "Escape") {

        closeCreate();

        closePasswordModal();
    }

});

try {

    render();

} catch (error) {

    console.error(
        "Помилка завантаження",
        error
    );

    alert(
        "Не вдалося завантажити " +
        error.message
    );
}
