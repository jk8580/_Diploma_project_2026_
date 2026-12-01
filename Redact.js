"use strict";
(function () {
if (sessionStorage.getItem("DB_session") !== "true") {
    window.location.replace("Login.html");
    return;
}

function getCurrentUser() {
    const keys = ["logisticDB_currentUser", "DB_currentUser", "currentUser", "loggedInUser", "user"];

    for (const storage of [sessionStorage, localStorage]) {
        for (const key of keys) {
            try {
                const v = storage.getItem(key);
                if (!v) continue;

                const p = JSON.parse(v);
                if (p && typeof p === "object") return p;
            } catch (e) {}
        }
    }

    return null;
}

const cu = getCurrentUser();

const USER_LOGIN = String(
    cu?.login || cu?.username || cu?.email || cu?.id ||
    sessionStorage.getItem("DB_userLogin") ||
    localStorage.getItem("DB_userLogin") ||
    "guest"
).trim() || "guest";

const OBJECTS_KEY = "DB_objects_" + USER_LOGIN;
const databaseKey = id => "DB_book_" + USER_LOGIN + "_" + id;
const FILES_SCOPE = "storage";

let currentDatabaseId = null;
let currentTableId = null;
let selectedRecordId = null;
let databaseData = null;
let saveTimer = null;
let previewUrl = null;
const $ = id => document.getElementById(id);

const generateId = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

function h(tag, props = {}, ...kids) {
    const e = document.createElement(tag);

    for (const [k, v] of Object.entries(props)) {
        if (k === "class") {
            e.className = v;
        } else if (k.startsWith("on")) {
            e.addEventListener(k.slice(2), v);
        } else {
            e.setAttribute(k, v);
        }
    }

    e.append(...kids.flat().filter(x => x != null));
    return e;
}

function readJSON(key, fb = null) {
    try {
        const v = localStorage.getItem(key);
        return v === null ? fb : JSON.parse(v);
    } catch (e) {
        return fb;
    }
}

function writeJSON(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (e) {
        alert("Не вдалося зберегти дані");
        return false;
    }
}

const getObjects = () => {
    const o = readJSON(OBJECTS_KEY, []);
    return Array.isArray(o)
        ? o.filter(i => i && i.ownerLogin === USER_LOGIN)
        : [];
};

const saveObjects = o => writeJSON(OBJECTS_KEY, o);

const openModal = id => {
    const m = $(id);
    if (m) {
        m.classList.add("active");
        m.setAttribute("aria-hidden", "false");
    }
};

const closeModal = id => {
    const m = $(id);
    if (m) {
        m.classList.remove("active");
        m.setAttribute("aria-hidden", "true");
    }
};

const setText = (id, t) => {
    const e = $(id);
    if (e) e.textContent = t;
};

const showMessage = t => setText("storageMessage", t);
const setStatus = t => setText("editorStatus", t);

const setSaveStatus = t => {
    setText("databaseSaveStatus", t);
    setText("tableSaveInfo", t);
};

const showFormError = (id, m) => {
    const e = $(id);
    if (e) {
        e.textContent = m;
        e.hidden = false;
    }
};

const clearFormError = id => {
    const e = $(id);
    if (e) {
        e.textContent = "";
        e.hidden = true;
    }
};

function on(id, ev, fn) {
    const e = $(id);

    if (e) {
        e.addEventListener(ev, fn);
    } else {
        console.warn("Не знайдено елемент:", id);
    }
}

function formatSize(b) {
    if (b < 1024) return b + " Б";
    if (b < 1048576) return (b / 1024).toFixed(1) + " КБ";
    return (b / 1048576).toFixed(1) + " МБ";
}

function createDefaultTables() {
    return [
        {
            id: "recipients",
            name: "Отримувачі",
            columns: [
                { id: "name", name: "ПІБ / Назва отримувача", type: "text" },
                { id: "address", name: "Адреса", type: "text" },
                { id: "phone", name: "Телефон", type: "text" },
                { id: "aid", name: "Вид допомоги", type: "text" },
                { id: "quantity", name: "Кількість", type: "number" },
                { id: "date", name: "Дата отримання", type: "date" },
                { id: "point", name: "Пункт доставки", type: "text" },
                { id: "status", name: "Статус", type: "text" }
            ],
            rows: []
        },
        {
            id: "points",
            name: "Пункти доставки",
            columns: [
                { id: "name", name: "Назва пункту", type: "text" },
                { id: "address", name: "Адреса", type: "text" },
                { id: "contact", name: "Контактна інформація", type: "text" }
            ],
            rows: []
        }
    ];
}

let idbPromise = null;

function idb() {
    if (!idbPromise) {
        idbPromise = new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error("IndexedDB недоступний у цьому браузері"));
                return;
            }

            const req = indexedDB.open("LogisticDB_files", 1);

            req.onupgradeneeded = () => {
                const s = req.result.createObjectStore("files", {
                    keyPath: "id"
                });

                s.createIndex("dbId", "dbId");
            };

            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    return idbPromise;
}

async function fileOp(mode, fn) {
    const db = await idb();

    return new Promise((resolve, reject) => {
        const tx = db.transaction("files", mode);
        const req = fn(tx.objectStore("files"));

        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

const putFile = r => fileOp("readwrite", s => s.put(r));
const getFile = id => fileOp("readonly", s => s.get(id));
const removeFile = id => fileOp("readwrite", s => s.delete(id));

async function listFiles() {
    const all = await fileOp(
        "readonly",
        s => s.index("dbId").getAll(FILES_SCOPE)
    );

    return (all || [])
        .filter(f => f.owner === USER_LOGIN)
        .sort((a, b) => b.date.localeCompare(a.date));
}

function injectExtras() {

    document.head.appendChild(h("style", {}, `

    #databaseList {
        width: 100%;
        margin-top: 22px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    .database-item {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 11px 14px;
        background: var(--light);
        border: 1px solid var(--border);
        border-radius: 7px;
        color: var(--dark);
    }

    .database-item .grow {
        flex: 1;
        font-weight: bold;
    }

    .database-list-title {
        color: #e0ebe4;
        font-size: 12px;
        margin-top: 22px;
        text-align: center;
    }

    #filesModal .modal {
        max-width: 1000px;
        height: 86vh;
        display: flex;
        flex-direction: column;
    }

    #filesModal .files-body {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(260px, 1fr) 2fr;
        gap: 12px;
        padding: 14px;
    }

    #filesModal .files-list,
    #filesModal .files-preview {
        overflow: auto;
        background: var(--white);
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 8px;
        min-height: 0;
    }

    #filesModal .file-row {
        padding: 8px 4px;
        border-bottom: 1px solid #e0e9e3;
    }

    #filesModal .file-row .meta {
        color: var(--muted);
        font-size: 11px;
        margin: 3px 0 6px;
    }

    #filesModal .file-row .btns {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
    }

    #filesModal .file-row button {
        min-height: 28px;
        padding: 0 9px;
        font-size: 11px;
    }

    #filesModal .files-preview img {
        max-width: 100%;
    }

    #filesModal .files-preview iframe {
        width: 100%;
        height: 100%;
        min-height: 60vh;
        border: 0;
    }

    #filesModal .files-preview pre {
        white-space: pre-wrap;
        word-break: break-word;
        margin: 0;
        font-size: 12px;
    }

    #filesModal .files-bar {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 23px;
        background: var(--light);
        border-bottom: 1px solid var(--border);
    }

    #filesModal.dragover .files-list {
        outline: 3px dashed var(--green);
    }

    @media(max-width: 700px) {
        #filesModal .files-body {
            grid-template-columns: 1fr;
            grid-template-rows: 1fr 1fr;
        }
    }

    `));


    if (!$("databaseList")) {
        const anchor = document.querySelector(".storage-actions");
        const list = h("div", { id: "databaseList" });

        if (anchor) {
            anchor.after(list);
        } else {
            document.body.appendChild(list);
        }
    }

    if (!$("filesModal")) {
        const modal = h(
            "div",
            {
                class: "modal-overlay",
                id: "filesModal",
                "aria-hidden": "true"
            },

            h("div", { class: "modal" },

                h("div", { class: "modal-header" },
                    h("div", {},
                        h("h2", {}, "Завантажені файли"),
                    ),

                    h("button", {
                        class: "close-button",
                        id: "closeFilesBtn",
                        type: "button",
                        "aria-label": "Закрити"
                    }, "×")
                ),

                h("div", { class: "files-bar" },
                    h("button", {
                        class: "primary-button",
                        id: "chooseFilesBtn",
                        type: "button"
                    }, "Вибрати файли"),

                    h("span", { id: "filesInfo" }, "")
                ),

                h("div", { class: "files-body" },
                    h("div", {
                        class: "files-list",
                        id: "filesList"
                    }),

                    h("div", {
                        class: "files-preview",
                        id: "filesPreview"
                    }, "Виберіть файл для перегляду.")
                )
            )
        );

        document.body.appendChild(modal);
    }
}
function renderDatabases() {
    const box = $("databaseList");
    if (!box) return;

    box.innerHTML = "";

    const objects = getObjects();

    objects.forEach(o => {
        box.appendChild(
            h("div", { class: "database-item" },

                h("span", { class: "grow" }, "▤ " + o.name),

                h("button", {
                    type: "button",
                    class: "primary-button",
                    onclick: () => openDatabase(o.id)
                }, "Відкрити"),

                h("button", {
                    type: "button",
                    class: "danger-button",
                    onclick: () => deleteDatabase(o.id)
                }, "Видалити")
            )
        );
    });
}
function openDatabase(id) {
    const object = getObjects().find(i => i.id === id);

    if (!object) {
        alert("Базу даних не знайдено.");
        return;
    }

    let structure = readJSON(databaseKey(id), null);

    if (!structure || !Array.isArray(structure.tables)) {
        structure = {
            version: 2,
            id,
            ownerLogin: USER_LOGIN,
            tables: createDefaultTables()
        };

        writeJSON(databaseKey(id), structure);
    }

    currentDatabaseId = id;
    databaseData = structure;
    currentTableId = structure.tables[0]?.id || null;
    selectedRecordId = null;

    setText("editorDatabaseName", object.name);

    if ($("dbSearch")) {
        $("dbSearch").value = "";
    }

    sessionStorage.setItem("DB_current_id", id);

    openModal("databaseModal");

    renderTableTabs();
    renderCurrentTable();
    updateEditorState();

    setStatus("Базу даних відкрито");
    setSaveStatus("Усі зміни збережено");
}

function resetOpenDatabase() {
    clearTimeout(saveTimer);
    saveTimer = null;

    closeModal("databaseModal");

    currentDatabaseId = null;
    currentTableId = null;
    selectedRecordId = null;
    databaseData = null;

    sessionStorage.removeItem("DB_current_id");

    if ($("databaseTableHead")) {
        $("databaseTableHead").innerHTML = "";
    }

    if ($("databaseTableBody")) {
        $("databaseTableBody").innerHTML = "";
    }

    updateEditorState();
}

function closeDatabase() {
    if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }

    if (databaseData && currentDatabaseId && !saveDatabase()) {
        if (!confirm("Не вдалося зберегти зміни. Закрити базу?")) {
            return;
        }
    }

    resetOpenDatabase();
    setStatus("Базу даних закрито");
}

function deleteDatabase(id) {
    const objects = getObjects();
    const object = objects.find(i => i.id === id);

    if (!object) return;

    if (!confirm(
        'Видалити базу даних "' + object.name +
        '"?\n\nУсі таблиці та записи буде видалено.'
    )) {
        return;
    }

    if (currentDatabaseId === id) {
        resetOpenDatabase();
    }

    if (!saveObjects(objects.filter(i => i.id !== id))) {
        return;
    }

    localStorage.removeItem(databaseKey(id));

    showMessage("Базу даних видалено.");
    renderDatabases();
}

function saveDatabase() {
    if (!databaseData || !currentDatabaseId) {
        return false;
    }
    const ok = writeJSON(
        databaseKey(currentDatabaseId),
        databaseData
    );

    setSaveStatus(
        ok ? "Усі зміни збережено" : "Помилка збереження"
    );

    if (ok) {
        setStatus("Дані збережено");
    }

    return ok;
}

function scheduleSave() {
    setSaveStatus("Збереження...");

    clearTimeout(saveTimer);

    saveTimer = setTimeout(() => {
        saveDatabase();
        saveTimer = null;
    }, 300);
}

function flushSave() {
    if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
        saveDatabase();
    }
}

const isDatabaseOpen = () =>
    Boolean(
        databaseData &&
        currentDatabaseId &&
        Array.isArray(databaseData.tables)
    );

const getCurrentTable = () =>
    databaseData?.tables.find(t => t.id === currentTableId) || null;

function updateEditorState() {
    const opened = isDatabaseOpen();

    [
        "addRecordBtn",
        "deleteRecordBtn",
        "createTableBtn",
        "addColumnBtn",
        "deleteColumnBtn",
        "deleteTableBtn",
        "refreshDatabaseBtn"
    ].forEach(id => {
        const e = $(id);
        if (e) e.disabled = !opened;
    });
}

function renderTableTabs() {
    const box = $("databaseTableTabs");
    if (!box) return;

    box.innerHTML = "";

    if (!databaseData) return;

    databaseData.tables.forEach(t => {
        box.appendChild(
            h("button", {
                type: "button",
                class:
                    "table-navigation-item" +
                    (t.id === currentTableId ? " active" : ""),

                onclick: () => {
                    flushSave();

                    currentTableId = t.id;
                    selectedRecordId = null;

                    if ($("dbSearch")) {
                        $("dbSearch").value = "";
                    }

                    renderTableTabs();
                    renderCurrentTable();

                    setStatus("Відкрито таблицю: " + t.name);
                }
            },
                h("span", {}, "▤"),
                h("span", {}, t.name)
            )
        );
    });
}

function createCellInput(column, value, recordId) {
    const input = document.createElement("input");

    if (column.type === "boolean") {
        input.type = "checkbox";
        input.checked = value === true || value === "true";
    } else {
        input.type = ["number", "date"].includes(column.type)
            ? column.type
            : "text";

        input.value = value ?? "";

        if (column.type === "number") {
            input.step = "any";
        }
    }

    input.className = "cell-editor";
    input.dataset.recordId = recordId;
    input.dataset.columnId = column.id;
    input.setAttribute("aria-label", column.name);

    return input;
}

function renderCurrentTable() {
    const head = $("databaseTableHead");
    const body = $("databaseTableBody");

    if (!head || !body) return;

    head.innerHTML = "";
    body.innerHTML = "";

    const table = getCurrentTable();

    if (!table) {
        setText("currentTableName", "Таблиця не вибрана");
        setText("recordCount", "0");

        if ($("emptyTableState")) {
            $("emptyTableState").hidden = false;
        }

        return;
    }

    table.columns = Array.isArray(table.columns)
        ? table.columns
        : [];

    table.rows = Array.isArray(table.rows)
        ? table.rows
        : [];

    setText("currentTableName", table.name);

    const hr = h("tr", {}, h("th", {}, "№"));

    table.columns.forEach(c => {
        hr.appendChild(h("th", {}, c.name));
    });

    head.appendChild(hr);

    const search = $("dbSearch")
        ? $("dbSearch").value.trim().toLowerCase()
        : "";

    const rows = table.rows.filter(r =>
        !search ||
        table.columns.some(c =>
            String(r.values?.[c.id] ?? "")
                .toLowerCase()
                .includes(search)
        )
    );

    rows.forEach((record, i) => {
        const tr = h(
            "tr",
            { "data-id": record.id },
            h("td", {}, String(i + 1))
        );

        if (record.id === selectedRecordId) {
            tr.classList.add("selected");
        }

        table.columns.forEach(c => {
            tr.appendChild(
                h(
                    "td",
                    {},
                    createCellInput(
                        c,
                        record.values?.[c.id] ?? "",
                        record.id
                    )
                )
            );
        });

        body.appendChild(tr);
    });

    setText("recordCount", String(rows.length));

    setText(
        "selectedRecordInfo",
        selectedRecordId ? "Запис вибрано" : "Запис не вибрано"
    );

    if ($("emptyTableState")) {
        $("emptyTableState").hidden = rows.length > 0;
    }
}

function updateCellValue(input) {
    const table = getCurrentTable();
    if (!table) return;

    const record = table.rows.find(
        r => r.id === input.dataset.recordId
    );

    const column = table.columns.find(
        c => c.id === input.dataset.columnId
    );

    if (!record || !column) return;

    const value = column.type === "boolean"
        ? input.checked
        : input.value;

    if (
        column.type === "number" &&
        value !== "" &&
        !Number.isFinite(Number(value))
    ) {
        alert("Введіть коректне число.");
        input.focus();
        return;
    }

    if (!record.values) {
        record.values = {};
    }

    record.values[column.id] = value;

    scheduleSave();
}

function addRecord() {
    const table = getCurrentTable();

    if (!table) {
        alert("Спочатку виберіть таблицю.");
        return;
    }

    const values = {};

    table.columns.forEach(c => {
        values[c.id] = c.type === "boolean" ? false : "";
    });

    const record = {
        id: generateId(),
        values
    };

    table.rows.push(record);

    if ($("dbSearch")) {
        $("dbSearch").value = "";
    }

    selectedRecordId = record.id;

    if (!saveDatabase()) {
        table.rows.pop();
        selectedRecordId = null;
        renderCurrentTable();
        return;
    }

    renderCurrentTable();

    const input = $("databaseTableBody").querySelector(
        `[data-record-id="${CSS.escape(record.id)}"]`
    );

    if (input) input.focus();

    setStatus("Новий запис додано");
}

function deleteRecord() {
    const table = getCurrentTable();

    if (!table || !selectedRecordId) {
        alert("Спочатку виберіть запис.");
        return;
    }

    if (!confirm("Видалити вибраний запис?")) {
        return;
    }

    const index = table.rows.findIndex(
        r => r.id === selectedRecordId
    );

    if (index === -1) return;

    const removed = table.rows.splice(index, 1)[0];

    if (!saveDatabase()) {
        table.rows.splice(index, 0, removed);
        renderCurrentTable();
        return;
    }

    selectedRecordId = null;

    renderCurrentTable();
    setStatus("Запис видалено");
}

function deleteColumn() {
    const table = getCurrentTable();

    if (!table || table.columns.length <= 1) {
        alert("У таблиці має залишитися хоча б одне поле.");
        return;
    }

    const names = table.columns
        .map((c, i) => `${i + 1}. ${c.name}`)
        .join("\n");

    const answer = prompt(
        "Введіть номер поля для видалення:\n\n" + names
    );

    if (answer === null) return;

    const index = Number(answer) - 1;

    if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= table.columns.length
    ) {
        alert("Неправильний номер поля.");
        return;
    }

    const column = table.columns[index];

    if (!confirm(
        `Видалити поле "${column.name}" разом із його даними?`
    )) {
        return;
    }

    const prev = table.rows.map(r => ({
        ...r,
        values: { ...r.values }
    }));

    table.columns.splice(index, 1);

    table.rows.forEach(r => {
        if (r.values) {
            delete r.values[column.id];
        }
    });

    if (!saveDatabase()) {
        table.columns.splice(index, 0, column);
        table.rows = prev;
    }

    renderCurrentTable();
    setStatus("Поле видалено");
}

function deleteTable() {
    if (!databaseData) return;

    const index = databaseData.tables.findIndex(
        t => t.id === currentTableId
    );

    if (index === -1) return;

    if (databaseData.tables.length <= 1) {
        alert("У базі даних має залишитися хоча б одна таблиця.");
        return;
    }

    const table = databaseData.tables[index];

    if (!confirm(
        `Видалити таблицю "${table.name}" разом з усіма записами?`
    )) {
        return;
    }

    databaseData.tables.splice(index, 1);

    if (!saveDatabase()) {
        databaseData.tables.splice(index, 0, table);
        return;
    }

    currentTableId = databaseData.tables[0]?.id || null;
    selectedRecordId = null;

    renderTableTabs();
    renderCurrentTable();

    setStatus("Таблицю видалено");
}

function clearPreview() {
    if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = null;
    }

    const p = $("filesPreview");

    if (p) {
        p.textContent = "Виберіть файл для перегляду.";
    }
}
async function renderFiles() {
    const box = $("filesList");
    if (!box) return;

    box.textContent = "Завантаження...";

    let files;

    try {
        files = await listFiles();
    } catch (e) {
        box.textContent = "Помилка сховища файлів: " + e.message;
        return;
    }
    box.innerHTML = "";
    setText("filesInfo", "Файлів: " + files.length);
    if (!files.length) {
        box.textContent = "Файлів поки немає.";
        return;
    }

    files.forEach(f => {
        const btns = h(
            "div",
            { class: "btns" },

            h("button", {
                type: "button",
                class: "secondary-button",
                onclick: () => previewFile(f.id)
            }, "Переглянути"),

            h("button", {
                type: "button",
                class: "secondary-button",
                onclick: () => downloadFile(f.id)
            }, "Скачати")
        );

        if (/\.(csv|tsv)$/i.test(f.name)) {
            btns.appendChild(
                h("button", {
                    type: "button",
                    class: "primary-button",
                    onclick: () => importCsv(f.id)
                }, "Створити базу з файлу")
            );
        }

        btns.appendChild(
            h("button", {
                type: "button",
                class: "danger-button",
                onclick: () => deleteFile(f.id, f.name)
            }, "Видалити")
        );

        box.appendChild(
            h("div", { class: "file-row" },
                h("strong", {}, f.name),

                h(
                    "div",
                    { class: "meta" },
                    formatSize(f.size) +
                    " · " +
                    new Date(f.date).toLocaleString("uk-UA")
                ),

                btns
            )
        );
    });
}

async function uploadFiles(fileList) {
    let saved = 0;

    for (const file of Array.from(fileList)) {
        try {
            await putFile({
                id: generateId(),
                dbId: FILES_SCOPE,
                owner: USER_LOGIN,
                name: file.name,
                type: file.type || "",
                size: file.size,
                date: new Date().toISOString(),
                blob: file
            });

            saved++;
        } catch (e) {
            alert(
                'Не вдалося зберегти "' +
                file.name +
                '": ' +
                (e && e.message ? e.message : e)
            );
        }
    }

    if ($("fileInput")) {
        $("fileInput").value = "";
    }

    if (saved) {
        showMessage("Завантажено файлів: " + saved);
    }

    await renderFiles();
}

async function previewFile(id) {
    const f = await getFile(id);
    const p = $("filesPreview");

    if (!f || !p) return;

    if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = null;
    }

    p.innerHTML = "";

    p.appendChild(
        h("h3", { style: "margin:0 0 8px" }, f.name)
    );

    const type = f.type || "";
    const name = f.name.toLowerCase();

    if (type.startsWith("image/")) {
        previewUrl = URL.createObjectURL(f.blob);

        p.appendChild(
            h("img", {
                src: previewUrl,
                alt: f.name
            })
        );

    } else if (
        type === "application/pdf" ||
        name.endsWith(".pdf")
    ) {
        previewUrl = URL.createObjectURL(f.blob);

        p.appendChild(
            h("iframe", {
                src: previewUrl
            })
        );

    } else if (
        type.startsWith("text/") ||
        /\.(txt|csv|tsv|json|xml|md|log|html?)$/.test(name)
    ) {
        const text = await f.blob.text();

        p.appendChild(
            h(
                "pre",
                {},
                text.length > 200000
                    ? text.slice(0, 200000) +
                      "\n\n... (показано перші 200 000 символів)"
                    : text
            )
        );

    } else {
        p.appendChild(
            h(
                "p",
                {},
                "Перегляд цього типу файлу недоступний. Натисніть «Скачати»."
            )
        );
    }
}

async function downloadFile(id) {
    const f = await getFile(id);
    if (!f) return;

    const url = URL.createObjectURL(f.blob);

    const a = h("a", {
        href: url,
        download: f.name
    });

    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function deleteFile(id, name) {
    if (!confirm('Видалити файл "' + name + '"?')) {
        return;
    }

    await removeFile(id);

    clearPreview();
    await renderFiles();
}

/* ---------- ІМПОРТ CSV ---------- */

function parseCSV(text) {
    text = text.replace(/^\uFEFF/, "");

    const first = text.split(/\r?\n/)[0] || "";

    const delim = [";", "\t", ","].reduce(
        (b, d) =>
            first.split(d).length > first.split(b).length
                ? d
                : b,
        ","
    );

    const rows = [];
    let row = [];
    let cell = "";
    let q = false;

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];

        if (q) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else {
                    q = false;
                }
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            q = true;
        } else if (ch === delim) {
            row.push(cell);
            cell = "";
        } else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && text[i + 1] === "\n") {
                i++;
            }

            row.push(cell);
            cell = "";

            if (row.some(c => c !== "")) {
                rows.push(row);
            }

            row = [];
        } else {
            cell += ch;
        }
    }

    row.push(cell);

    if (row.some(c => c !== "")) {
        rows.push(row);
    }

    return rows;
}

async function importCsv(fileId) {
    const f = await getFile(fileId);
    if (!f) return;

    const data = parseCSV(await f.blob.text());

    if (!data.length) {
        alert("Файл порожній.");
        return;
    }

    const used = new Set();

    const columns = data[0].map((raw, i) => {
        const base = String(raw).trim() || "Поле " + (i + 1);

        let name = base;
        let n = 2;

        while (used.has(name.toLowerCase())) {
            name = base + " (" + n++ + ")";
        }

        used.add(name.toLowerCase());

        return {
            id: generateId(),
            name,
            type: "text"
        };
    });

    const rows = data.slice(1).map(r => {
        const values = {};

        columns.forEach((c, i) => {
            values[c.id] = r[i] ?? "";
        });

        return {
            id: generateId(),
            values
        };
    });

    const objects = getObjects();

    const base = f.name.replace(/\.[^.]+$/, "") || "Імпорт";

    let dbName = base;
    let n = 2;

    while (
        objects.some(
            o => o.name.toLowerCase() === dbName.toLowerCase()
        )
    ) {
        dbName = base + " (" + n++ + ")";
    }

    const id = generateId();

    const structure = {
        version: 2,
        id,
        ownerLogin: USER_LOGIN,
        tables: [
            {
                id: generateId(),
                name: base,
                columns,
                rows
            }
        ]
    };

    if (!writeJSON(databaseKey(id), structure)) {
        return;
    }

    objects.push({
        id,
        name: dbName,
        type: "database",
        date: new Date().toISOString(),
        ownerLogin: USER_LOGIN
    });

    if (!saveObjects(objects)) {
        localStorage.removeItem(databaseKey(id));
        return;
    }

    closeModal("filesModal");
    clearPreview();

    renderDatabases();
    openDatabase(id);
}
function bindEvents() {
    on("homeBtn", "click", () => {
        flushSave();

        if (isDatabaseOpen() && !saveDatabase()) {
            alert("Не вдалося зберегти зміни");
            return;
        }

        window.location.href = "Data Base.html";
    });
    on("logoutBtn", "click", () => {
        if (!confirm("Ви дійсно хочете вийти з акаунту?")) {
            return;
        }
        flushSave();

        if (isDatabaseOpen() && !saveDatabase()) {
            alert("Не вдалося зберегти зміни. Вихід скасовано.");
            return;
        }

        sessionStorage.removeItem("DB_current_id");

        const authKeys = [
            "DB_session",
            "DB_currentUser",
            "DB_userRole",
            "DB_userLogin",
            "logisticDB_currentUser",
            "currentUser",
            "loggedInUser",
            "user"
        ];

        authKeys.forEach(key => {
            sessionStorage.removeItem(key);
            localStorage.removeItem(key);
        });

        window.location.replace("Login.html");
    });

    on("createDatabaseBtn", "click", () => {
        $("databaseName").value = "";

        clearFormError("createError");

        openModal("createModal");
        $("databaseName").focus();
    });

    on("closeCreateModalBtn", "click", () =>
        closeModal("createModal")
    );

    on("cancelCreateBtn", "click", () =>
        closeModal("createModal")
    );

    on("createDatabaseForm", "submit", e => {
        e.preventDefault();

        const name = $("databaseName").value.trim();

        if (!name) {
            showFormError(
                "createError",
                "Введіть назву бази даних."
            );
            return;
        }

        const objects = getObjects();

        if (
            objects.some(
                i => i.name.toLowerCase() === name.toLowerCase()
            )
        ) {
            showFormError(
                "createError",
                "База даних із такою назвою вже існує."
            );
            return;
        }

        const id = generateId();

        const structure = {
            version: 2,
            id,
            ownerLogin: USER_LOGIN,
            tables: createDefaultTables()
        };

        if (!writeJSON(databaseKey(id), structure)) {
            return;
        }

        objects.push({
            id,
            name,
            type: "database",
            date: new Date().toISOString(),
            ownerLogin: USER_LOGIN
        });

        if (!saveObjects(objects)) {
            localStorage.removeItem(databaseKey(id));
            return;
        }

        closeModal("createModal");

        showMessage("Базу даних створено.");

        renderDatabases();
        openDatabase(id);
    });

    on("closeDatabaseBtn", "click", closeDatabase);
    on("addRecordBtn", "click", addRecord);
    on("deleteRecordBtn", "click", deleteRecord);
    on("deleteColumnBtn", "click", deleteColumn);
    on("deleteTableBtn", "click", deleteTable);

    on("refreshDatabaseBtn", "click", () => {
        if (!currentDatabaseId) return;

        flushSave();

        const fresh = readJSON(
            databaseKey(currentDatabaseId),
            null
        );

        if (fresh && Array.isArray(fresh.tables)) {
            databaseData = fresh;

            if (!getCurrentTable()) {
                currentTableId = fresh.tables[0]?.id || null;
            }
        }

        selectedRecordId = null;

        renderTableTabs();
        renderCurrentTable();

        setStatus("Оновлено");
    });

    on("dbSearch", "input", () => {
        selectedRecordId = null;
        renderCurrentTable();
    });

    const body = $("databaseTableBody");

    if (body) {
        body.addEventListener("click", e => {
            const row = e.target.closest("tr");

            if (!row || !row.dataset.id) return;

            selectedRecordId = row.dataset.id;

            body.querySelectorAll("tr").forEach(r => {
                r.classList.toggle(
                    "selected",
                    r.dataset.id === selectedRecordId
                );
            });

            setText("selectedRecordInfo", "Запис вибрано");
        });

        body.addEventListener("change", e => {
            const input = e.target.closest(".cell-editor");

            if (input) {
                updateCellValue(input);
            }
        });

        body.addEventListener("keydown", e => {
            const input = e.target.closest(".cell-editor");

            if (input && e.key === "Enter") {
                e.preventDefault();
                input.blur();
            }
        });
    }

    on("createTableBtn", "click", () => {
        if (!isDatabaseOpen()) {
            alert("Спочатку відкрийте базу даних.");
            return;
        }

        $("newTableName").value = "";
        $("newTableFields").value = "";

        clearFormError("tableError");

        openModal("createTableModal");
        $("newTableName").focus();
    });

    on("closeTableModalBtn", "click", () =>
        closeModal("createTableModal")
    );

    on("cancelTableBtn", "click", () =>
        closeModal("createTableModal")
    );

    on("createTableForm", "submit", e => {
        e.preventDefault();

        if (!isDatabaseOpen()) return;

        const name = $("newTableName").value.trim();

        const fields = $("newTableFields")
            .value
            .split(/\r?\n/)
            .map(s => s.trim())
            .filter(Boolean);

        if (!name || !fields.length) {
            showFormError(
                "tableError",
                "Вкажіть назву таблиці та її поля."
            );
            return;
        }

        if (
            databaseData.tables.some(
                t => t.name.toLowerCase() === name.toLowerCase()
            )
        ) {
            showFormError(
                "tableError",
                "Таблиця з такою назвою вже існує."
            );
            return;
        }

        if (
            new Set(fields.map(f => f.toLowerCase())).size !== fields.length
        ) {
            showFormError(
                "tableError",
                "Назви полів не повинні повторюватися."
            );
            return;
        }

        const table = {
            id: generateId(),
            name,
            columns: fields.map(f => ({
                id: generateId(),
                name: f,
                type: "text"
            })),
            rows: []
        };

        databaseData.tables.push(table);

        if (!saveDatabase()) {
            databaseData.tables.pop();
            return;
        }

        currentTableId = table.id;
        selectedRecordId = null;

        closeModal("createTableModal");

        renderTableTabs();
        renderCurrentTable();

        setStatus("Створено таблицю: " + name);
    });

    on("addColumnBtn", "click", () => {
        if (!getCurrentTable()) {
            alert("Спочатку виберіть таблицю.");
            return;
        }

        $("newColumnName").value = "";
        $("newColumnType").value = "text";

        clearFormError("columnError");

        openModal("addColumnModal");
        $("newColumnName").focus();
    });

    on("closeColumnModalBtn", "click", () =>
        closeModal("addColumnModal")
    );

    on("cancelColumnBtn", "click", () =>
        closeModal("addColumnModal")
    );

    on("addColumnForm", "submit", e => {
        e.preventDefault();

        const table = getCurrentTable();
        if (!table) return;

        const name = $("newColumnName").value.trim();
        const type = $("newColumnType").value;

        if (!name) {
            showFormError(
                "columnError",
                "Введіть назву поля."
            );
            return;
        }

        if (!["text", "number", "date", "boolean"].includes(type)) {
            showFormError(
                "columnError",
                "Неправильний тип поля."
            );
            return;
        }

        if (
            table.columns.some(
                c => c.name.toLowerCase() === name.toLowerCase()
            )
        ) {
            showFormError(
                "columnError",
                "Поле з такою назвою вже існує."
            );
            return;
        }

        const column = {
            id: generateId(),
            name,
            type
        };

        table.columns.push(column);

        table.rows.forEach(r => {
            if (!r.values) r.values = {};

            r.values[column.id] =
                type === "boolean" ? false : "";
        });

        if (!saveDatabase()) {
            table.columns.pop();

            table.rows.forEach(r => {
                delete r.values[column.id];
            });

            return;
        }

        closeModal("addColumnModal");

        renderCurrentTable();

        setStatus("Додано поле: " + name);
    });

    on("uploadFileBtn", "click", () => {
        clearPreview();

        openModal("filesModal");
        renderFiles();
    });

    on("closeFilesBtn", "click", () => {
        clearPreview();
        closeModal("filesModal");
    });

    on("chooseFilesBtn", "click", () => {
        $("fileInput").click();
    });

    on("fileInput", "change", e => {
        if (e.target.files.length) {
            uploadFiles(e.target.files);
        }
    });


    const fm = $("filesModal");

    if (fm) {
        ["dragenter", "dragover"].forEach(ev => {
            fm.addEventListener(ev, e => {
                e.preventDefault();
                fm.classList.add("dragover");
            });
        });

        ["dragleave", "drop"].forEach(ev => {
            fm.addEventListener(ev, e => {
                e.preventDefault();
                fm.classList.remove("dragover");
            });
        });

        fm.addEventListener("drop", e => {
            if (e.dataTransfer?.files?.length) {
                uploadFiles(e.dataTransfer.files);
            }
        });
    }


    document.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;

        for (const id of [
            "addColumnModal",
            "createTableModal",
            "filesModal",
            "createModal"
        ]) {
            const m = $(id);

            if (m && m.classList.contains("active")) {
                closeModal(id);
                return;
            }
        }
    });


    window.addEventListener("beforeunload", flushSave);
}

function init() {
    injectExtras();

    bindEvents();

    updateEditorState();

    renderDatabases();

    const savedId = sessionStorage.getItem("DB_current_id");

    if (savedId && getObjects().some(i => i.id === savedId)) {
        openDatabase(savedId);
    } else {
        sessionStorage.removeItem("DB_current_id");
    }
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
} else {
    init();
}

})();