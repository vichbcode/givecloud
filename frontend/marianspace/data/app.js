const sheetEl = document.getElementById("sheet");
const sheetTabs = document.getElementById("sheetTabs");
const addSheetBtn = document.getElementById("addSheetBtn");
const workbookName = document.getElementById("workbookName");
const newBtn = document.getElementById("newBtn");
const saveMwbBtn = document.getElementById("saveMwbBtn");
const loadMwbBtn = document.getElementById("loadMwbBtn");
const mwbInput = document.getElementById("mwbInput");
const addRowBtn = document.getElementById("addRowBtn");
const addColBtn = document.getElementById("addColBtn");
const delRowBtn = document.getElementById("delRowBtn");
const delColBtn = document.getElementById("delColBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const printBtn = document.getElementById("printBtn");
const nameBox = document.getElementById("nameBox");
const formulaInput = document.getElementById("formulaInput");
const boldBtn = document.getElementById("boldBtn");
const italicBtn = document.getElementById("italicBtn");
const underlineBtn = document.getElementById("underlineBtn");
const fontFamily = document.getElementById("fontFamily");
const fontSize = document.getElementById("fontSize");
const sumBtn = document.getElementById("sumBtn");
const avgBtn = document.getElementById("avgBtn");
const clearFmtBtn = document.getElementById("clearFmtBtn");
const toast = document.getElementById("toast");
const selectionInfo = document.getElementById("selectionInfo");

const MAX_FEUILLE_LIGNES = 1000;
const MAX_FEUILLE_COLONNES = 100;
const GIVECLOUD_TIMEOUT_MS = 20000;

let givecloudOrigine = "*";
let givecloudLie = false;
let givecloudNom = "";
let givecloudSeq = 0;
let givecloudAttente = null;

let sheets = [{ name: "Sheet1", rows: 26, cols: 12, data: creerGrille(26, 12) }];
let activeSheet = 0;
let rows = 26;
let cols = 12;
let data = sheets[0].data;
let selected = { r: 0, c: 0 };
let selectionRange = null;

function normaliserPoliceCellule(valeur) {
    if (!valeur) return "";
    if (window.MarianSpaceFontes && typeof window.MarianSpaceFontes.normaliser === "function") {
        return window.MarianSpaceFontes.normaliser(valeur);
    }
    const v = String(valeur).trim();
    return /^[\w\u00C0-\u017F][\w\u00C0-\u017F .,'"-]{0,140}$/.test(v) ? v : "";
}

function normaliserTailleCellule(valeur) {
    const n = parseFloat(valeur);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(Math.max(6, Math.min(96, n)) * 10) / 10;
}

function celluleVide() {
    return { value: "", formula: "", bold: false, italic: false, underline: false, align: "left", fontFamily: "", fontSize: 0 };
}

function creerGrille(r, c) {
    return Array(r).fill().map(() => Array(c).fill().map(() => celluleVide()));
}

function normaliserCellule(src) {
    const s = src && typeof src === "object" ? src : {};
    const align = s.align === "center" || s.align === "right" ? s.align : "left";
    return {
        value: s.value === undefined || s.value === null ? "" : String(s.value),
        formula: typeof s.formula === "string" ? s.formula : "",
        bold: !!s.bold,
        italic: !!s.italic,
        underline: !!s.underline,
        align,
        fontFamily: normaliserPoliceCellule(s.fontFamily),
        fontSize: normaliserTailleCellule(s.fontSize)
    };
}

function nomFeuilleUnique(nom, index, utilises) {
    const base = String(nom || "").trim().slice(0, 80) || ("Sheet" + (index + 1));
    let candidat = base;
    let n = 2;
    while (utilises.has(candidat.toLowerCase())) {
        candidat = base + " (" + n + ")";
        n++;
    }
    utilises.add(candidat.toLowerCase());
    return candidat;
}

function normaliserFeuille(src, index, utilises) {
    const s = src && typeof src === "object" ? src : {};
    const r = Math.max(1, Math.min(MAX_FEUILLE_LIGNES, parseInt(s.rows, 10) || 26));
    const c = Math.max(1, Math.min(MAX_FEUILLE_COLONNES, parseInt(s.cols, 10) || 12));
    const source = Array.isArray(s.data) ? s.data : [];
    const grid = Array(r).fill().map((_, ri) => Array(c).fill().map((__, ci) => {
        const ligne = source[ri];
        return normaliserCellule(Array.isArray(ligne) ? ligne[ci] : null);
    }));
    return { name: nomFeuilleUnique(s.name || ("Sheet" + (index + 1)), index, utilises), rows: r, cols: c, data: grid };
}

function chargerFeuilleActive() {
    const feuille = sheets[activeSheet];
    if (!feuille) return;
    rows = feuille.rows;
    cols = feuille.cols;
    data = feuille.data;
}

function ecrireFeuilleActive() {
    const feuille = sheets[activeSheet];
    if (!feuille) return;
    feuille.rows = rows;
    feuille.cols = cols;
    feuille.data = data;
}

function chargerClasseur(payload, fallbackName) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new Error("Classeur invalide");
    }
    let sourceSheets = null;
    if (Array.isArray(payload.sheets) && payload.sheets.length > 0) {
        sourceSheets = payload.sheets;
    } else if (Array.isArray(payload.data) || payload.rows || payload.cols) {
        sourceSheets = [payload];
    }
    if (!sourceSheets) throw new Error("Classeur vide");
    const utilises = new Set();
    sheets = sourceSheets.map((s, i) => normaliserFeuille(s, i, utilises));
    activeSheet = Math.max(0, Math.min(sheets.length - 1, parseInt(payload.active, 10) || 0));
    const nom = String(payload.name || fallbackName || "Untitled workbook").replace(/\.(mwb|xlsx|xlsm|xls|ods)$/i, "");
    workbookName.value = nom || "Untitled workbook";
    chargerFeuilleActive();
    selected = { r: 0, c: 0 };
    renderTabs();
    render();
    selectCell(0, 0);
    return true;
}

function colName(i) {
    let result = "";
    let n = i + 1;
    while (n > 0) {
        let rem = (n - 1) % 26;
        result = String.fromCharCode(65 + rem) + result;
        n = Math.floor((n - 1) / 26);
    }
    return result;
}

function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 1400);
}

function renderTabs() {
    if (!sheetTabs) return;
    sheetTabs.innerHTML = "";
    sheets.forEach((feuille, index) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sheet-tab" + (index === activeSheet ? " active" : "");
        btn.textContent = feuille.name;
        btn.title = feuille.name;
        btn.addEventListener("click", () => activerFeuille(index));
        sheetTabs.appendChild(btn);
    });
}

function activerFeuille(index) {
    const cible = Math.max(0, Math.min(sheets.length - 1, index));
    if (cible === activeSheet) return;
    ecrireFeuilleActive();
    activeSheet = cible;
    chargerFeuilleActive();
    selected = { r: 0, c: 0 };
    renderTabs();
    render();
    selectCell(0, 0);
}

function render() {
    sheetEl.innerHTML = "";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.className = "corner";
    headRow.appendChild(corner);
    for (let c = 0; c < cols; c++) {
        const th = document.createElement("th");
        th.textContent = colName(c);
        headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    sheetEl.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (let r = 0; r < rows; r++) {
        const tr = document.createElement("tr");
        const rh = document.createElement("th");
        rh.className = "row-header";
        rh.textContent = r + 1;
        tr.appendChild(rh);
        for (let c = 0; c < cols; c++) {
            const td = document.createElement("td");
            td.contentEditable = "true";
            td.dataset.r = r;
            td.dataset.c = c;
            td.className = cellClass(r, c);
            td.textContent = displayValue(r, c);
            appliquerStyleCellule(td, data[r][c]);
            tr.appendChild(td);
        }
        tbody.appendChild(tr);
    }
    sheetEl.appendChild(tbody);
    selectCell(selected.r, selected.c, false);
}

function cellClass(r, c) {
    const cell = data[r][c];
    let cls = [];
    if (cell.bold) cls.push("bold");
    if (cell.italic) cls.push("italic");
    if (cell.underline) cls.push("underline");
    if (cell.align && cell.align !== "left") cls.push("align-" + cell.align);
    return cls.join(" ");
}

function appliquerStyleCellule(td, cell) {
    if (!td || !cell) return;
    if (cell.fontFamily) td.style.fontFamily = cell.fontFamily;
    else td.style.removeProperty("font-family");
    if (cell.fontSize) td.style.fontSize = cell.fontSize + "pt";
    else td.style.removeProperty("font-size");
}

function synchroniserControlesFormat() {
    const cell = (data[selected.r] && data[selected.r][selected.c]) || celluleVide();
    if (fontFamily) {
        const valeur = cell.fontFamily || "";
        if (valeur && !Array.prototype.some.call(fontFamily.options, (o) => o.value === valeur)) {
            const option = document.createElement("option");
            option.value = valeur;
            option.textContent = window.MarianSpaceFontes
                ? window.MarianSpaceFontes.nomDepuisValeur(valeur)
                : valeur;
            try { option.style.fontFamily = valeur; } catch (e) { /* sans aperçu */ }
            fontFamily.appendChild(option);
        }
        fontFamily.value = valeur;
    }
    if (fontSize) {
        const taille = String(cell.fontSize || 0);
        if (!Array.prototype.some.call(fontSize.options, (o) => o.value === taille)) {
            const option = document.createElement("option");
            option.value = taille;
            option.textContent = (Number(cell.fontSize) || taille) + " pt";
            fontSize.appendChild(option);
        }
        fontSize.value = taille;
    }
}

function displayValue(r, c) {
    const cell = data[r][c];
    if (cell.formula && cell.formula.startsWith("=")) {
        const res = evalFormula(cell.formula, r, c);
        if (res === "#ERR" && cell.value !== "" && cell.value !== undefined && cell.value !== null) {
            return cell.value;
        }
        return res === undefined || res === null ? "" : res;
    }
    return cell.value || "";
}

function evalFormula(formula, sr, sc) {
    try {
        if (formula.indexOf("!") !== -1) return "#ERR";
        let expr = formula.slice(1);
        expr = expr.replace(/\bSUM\(([^()]+)\)/gi, (_, range) => sumRange(range, sr, sc));
        expr = expr.replace(/\bAVERAGE\(([^()]+)\)/gi, (_, range) => avgRange(range, sr, sc));
        expr = expr.replace(/([A-Z]+)(\d+)/g, (_, col, row) => {
            const c = colToIndex(col);
            const r = parseInt(row) - 1;
            if (r < 0 || r >= rows || c < 0 || c >= cols) return 0;
            const cell = data[r][c];
            if (cell.formula && cell.formula.startsWith("=")) {
                const v = evalFormula(cell.formula, r, c);
                return isNaN(v) ? 0 : v;
            }
            const num = parseFloat(cell.value);
            return isNaN(num) ? 0 : num;
        });
        if (!/^[0-9+\-*/().,%\s^]+$/.test(expr)) return "#ERR";
        const result = Function('"use strict"; return (' + expr + ')')();
        if (typeof result === "number" && isNaN(result)) return "#ERR";
        return result;
    } catch (e) {
        return "#ERR";
    }
}

function colToIndex(col) {
    let res = 0;
    for (let i = 0; i < col.length; i++) {
        res = res * 26 + (col.charCodeAt(i) - 65 + 1);
    }
    return res - 1;
}

function parseRange(range) {
    const parts = range.split(":");
    if (parts.length !== 2) return null;
    const m1 = parts[0].match(/([A-Z]+)(\d+)/i);
    const m2 = parts[1].match(/([A-Z]+)(\d+)/i);
    if (!m1 || !m2) return null;
    return { r1: parseInt(m1[2]) - 1, c1: colToIndex(m1[1].toUpperCase()), r2: parseInt(m2[2]) - 1, c2: colToIndex(m2[1].toUpperCase()) };
}

function sumRange(range) {
    const r = parseRange(range);
    if (!r) return 0;
    let s = 0;
    for (let i = Math.min(r.r1, r.r2); i <= Math.max(r.r1, r.r2); i++) {
        for (let j = Math.min(r.c1, r.c2); j <= Math.max(r.c1, r.c2); j++) {
            if (i < 0 || i >= rows || j < 0 || j >= cols) continue;
            const cell = data[i][j];
            let val = 0;
            if (cell.formula && cell.formula.startsWith("=")) {
                val = parseFloat(evalFormula(cell.formula, i, j)) || 0;
            } else {
                val = parseFloat(cell.value) || 0;
            }
            s += val;
        }
    }
    return s;
}

function avgRange(range) {
    const r = parseRange(range);
    if (!r) return 0;
    let s = 0, count = 0;
    for (let i = Math.min(r.r1, r.r2); i <= Math.max(r.r1, r.r2); i++) {
        for (let j = Math.min(r.c1, r.c2); j <= Math.max(r.c1, r.c2); j++) {
            if (i < 0 || i >= rows || j < 0 || j >= cols) continue;
            const cell = data[i][j];
            let val;
            if (cell.formula && cell.formula.startsWith("=")) {
                val = parseFloat(evalFormula(cell.formula, i, j));
            } else {
                val = parseFloat(cell.value);
            }
            if (!isNaN(val)) { s += val; count++; }
        }
    }
    return count ? s / count : 0;
}

function selectCell(r, c, updateInput = true) {
    document.querySelectorAll(".sheet td.selected").forEach(el => el.classList.remove("selected"));
    const td = document.querySelector(`.sheet td[data-r="${r}"][data-c="${c}"]`);
    if (td) td.classList.add("selected");
    selected = { r, c };
    nameBox.textContent = colName(c) + (r + 1);
    if (updateInput) {
        formulaInput.value = data[r][c].formula || data[r][c].value || "";
    }
    synchroniserControlesFormat();
    updateSelectionInfo();
}

sheetEl.addEventListener("click", (e) => {
    const td = e.target.closest("td[data-r]");
    if (!td) return;
    const r = parseInt(td.dataset.r);
    const c = parseInt(td.dataset.c);
    selectCell(r, c);
});

sheetEl.addEventListener("input", (e) => {
    const td = e.target.closest("td[data-r]");
    if (!td) return;
    const r = parseInt(td.dataset.r);
    const c = parseInt(td.dataset.c);
    const text = td.textContent;
    if (text.startsWith("=")) {
        data[r][c].formula = text;
        data[r][c].value = "";
    } else {
        data[r][c].formula = "";
        data[r][c].value = text;
    }
    formulaInput.value = data[r][c].formula || data[r][c].value || "";
    refreshAll();
});

function refreshAll() {
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const td = document.querySelector(`.sheet td[data-r="${r}"][data-c="${c}"]`);
            if (!td) continue;
            td.className = cellClass(r, c);
            td.textContent = displayValue(r, c);
            appliquerStyleCellule(td, data[r][c]);
        }
    }
    const td = document.querySelector(`.sheet td[data-r="${selected.r}"][data-c="${selected.c}"]`);
    if (td) td.classList.add("selected");
}

formulaInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        const text = formulaInput.value;
        if (text.startsWith("=")) {
            data[selected.r][selected.c].formula = text;
            data[selected.r][selected.c].value = "";
        } else {
            data[selected.r][selected.c].formula = "";
            data[selected.r][selected.c].value = text;
        }
        const td = document.querySelector(`.sheet td[data-r="${selected.r}"][data-c="${selected.c}"]`);
        if (td) {
            td.textContent = displayValue(selected.r, selected.c);
            td.className = cellClass(selected.r, selected.c);
            appliquerStyleCellule(td, data[selected.r][selected.c]);
            td.classList.add("selected");
        }
        refreshAll();
    }
});

boldBtn.addEventListener("click", () => { data[selected.r][selected.c].bold = !data[selected.r][selected.c].bold; refreshAll(); });
italicBtn.addEventListener("click", () => { data[selected.r][selected.c].italic = !data[selected.r][selected.c].italic; refreshAll(); });
underlineBtn.addEventListener("click", () => { data[selected.r][selected.c].underline = !data[selected.r][selected.c].underline; refreshAll(); });
if (window.MarianSpaceFontes) {
    window.MarianSpaceFontes.remplirSelect(fontFamily, { optionDefaut: "Default font" });
}
if (fontFamily) {
    fontFamily.addEventListener("change", () => {
        data[selected.r][selected.c].fontFamily = normaliserPoliceCellule(fontFamily.value);
        refreshAll();
    });
}
if (fontSize) {
    fontSize.addEventListener("change", () => {
        data[selected.r][selected.c].fontSize = normaliserTailleCellule(fontSize.value);
        refreshAll();
    });
}
document.querySelectorAll('.tool-btn[data-align]').forEach(btn => {
    btn.addEventListener("click", () => {
        data[selected.r][selected.c].align = btn.dataset.align;
        refreshAll();
    });
});

clearFmtBtn.addEventListener("click", () => {
    const c = data[selected.r][selected.c];
    c.bold = false; c.italic = false; c.underline = false; c.align = "left";
    c.fontFamily = ""; c.fontSize = 0;
    refreshAll();
    synchroniserControlesFormat();
});

sumBtn.addEventListener("click", () => {
    formulaInput.value = "=SUM(" + colName(selected.c) + (selected.r + 1) + ":" + colName(selected.c) + (selected.r + 1) + ")";
    formulaInput.focus();
    formulaInput.select();
});

avgBtn.addEventListener("click", () => {
    formulaInput.value = "=AVERAGE(" + colName(selected.c) + (selected.r + 1) + ":" + colName(selected.c) + (selected.r + 1) + ")";
    formulaInput.focus();
    formulaInput.select();
});

addRowBtn.addEventListener("click", () => {
    rows++;
    data.push(Array(cols).fill().map(() => celluleVide()));
    render();
    showToast("Row added");
});

addColBtn.addEventListener("click", () => {
    cols++;
    for (let r = 0; r < rows; r++) {
        data[r].push(celluleVide());
    }
    render();
    showToast("Column added");
});

delRowBtn.addEventListener("click", () => {
    if (rows <= 1) return showToast("Cannot remove");
    rows--;
    data.pop();
    if (selected.r >= rows) selected.r = rows - 1;
    render();
    showToast("Last row removed");
});

delColBtn.addEventListener("click", () => {
    if (cols <= 1) return showToast("Cannot remove");
    cols--;
    for (let r = 0; r < rows; r++) data[r].pop();
    if (selected.c >= cols) selected.c = cols - 1;
    render();
    showToast("Last column removed");
});

if (addSheetBtn) {
    addSheetBtn.addEventListener("click", () => {
        ecrireFeuilleActive();
        const utilises = new Set(sheets.map((f) => f.name.toLowerCase()));
        let n = sheets.length + 1;
        let nom = "Sheet" + n;
        while (utilises.has(nom.toLowerCase())) {
            n++;
            nom = "Sheet" + n;
        }
        sheets.push({ name: nom, rows: 26, cols: 12, data: creerGrille(26, 12) });
        activeSheet = sheets.length - 1;
        chargerFeuilleActive();
        selected = { r: 0, c: 0 };
        renderTabs();
        render();
        selectCell(0, 0);
        showToast("Sheet added");
    });
}

newBtn.addEventListener("click", () => {
    if (confirm("New workbook? Unsaved content will be lost.")) {
        sheets = [{ name: "Sheet1", rows: 26, cols: 12, data: creerGrille(26, 12) }];
        activeSheet = 0;
        chargerFeuilleActive();
        workbookName.value = "Untitled workbook";
        selected = { r: 0, c: 0 };
        renderTabs();
        render();
        selectCell(0, 0);
        showToast("New workbook created");
    }
});

function construireClasseurPayload() {
    ecrireFeuilleActive();
    const nom = workbookName.value || "Untitled workbook";
    if (sheets.length === 1) {
        const feuille = sheets[0];
        return { version: 1, name: nom, rows: feuille.rows, cols: feuille.cols, data: feuille.data };
    }
    return {
        version: 2,
        name: nom,
        active: activeSheet,
        sheets: sheets.map((feuille) => ({
            name: feuille.name,
            rows: feuille.rows,
            cols: feuille.cols,
            data: feuille.data
        }))
    };
}

saveMwbBtn.addEventListener("click", async () => {
    const payload = construireClasseurPayload();
    if (givecloudLie && window.opener && !window.opener.closed) {
        saveMwbBtn.disabled = true;
        showToast("Saving to GiveCloud…");
        try {
            await sauvegarderDansGiveCloud(payload);
            showToast("Saved to GiveCloud");
        } catch (error) {
            console.error(error);
            showToast("Save failed: " + ((error && error.message) || "GiveCloud"));
        } finally {
            saveMwbBtn.disabled = false;
        }
        return;
    }
    const nom = payload.name || "Untitled workbook";
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safe = (nom).replace(/[^a-z0-9\u00C0-\u017F]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "marian-space-data";
    a.href = url;
    a.download = safe + ".mwb";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(".mwb file downloaded");
});

loadMwbBtn.addEventListener("click", () => {
    mwbInput.value = "";
    mwbInput.click();
});

mwbInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        try {
            const payload = JSON.parse(ev.target.result);
            chargerClasseur(payload, file.name.replace(/\.mwb$/i, ""));
            showToast(".mwb file loaded");
        } catch (err) {
            console.error(err);
            showToast("Invalid .mwb file");
        }
    };
    reader.readAsText(file);
});

exportCsvBtn.addEventListener("click", () => {
    let csv = [];
    for (let r = 0; r < rows; r++) {
        let line = [];
        for (let c = 0; c < cols; c++) {
            let val = displayValue(r, c);
            if (typeof val === "number") val = val.toString();
            val = (val + "").replace(/"/g, '""');
            if (val.includes(",") || val.includes("\n") || val.includes('"')) val = '"' + val + '"';
            line.push(val);
        }
        csv.push(line.join(","));
    }
    const blob = new Blob([csv.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safe = (workbookName.value || "workbook").replace(/[^a-z0-9\u00C0-\u017F]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "marian-space-data";
    a.href = url;
    a.download = safe + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("CSV exported");
});

printBtn.addEventListener("click", () => window.print());

function updateSelectionInfo() {
    const suffixe = sheets.length > 1 && sheets[activeSheet] ? " — " + sheets[activeSheet].name : "";
    selectionInfo.textContent = colName(selected.c) + (selected.r + 1) + " selected" + suffixe;
}

// ── GiveCloud integration: receive a workbook via postMessage ──
function annoncerPretGiveCloud() {
    if (!window.opener || window.opener.closed) return;
    try {
        window.opener.postMessage({
            type: "marian-space:ready",
            app: "data",
            version: 1
        }, "*");
    } catch (error) {
        console.error(error);
    }
}

function sauvegarderDansGiveCloud(payload) {
    if (!window.opener || window.opener.closed) {
        givecloudLie = false;
        return Promise.reject(new Error("GiveCloud window is closed"));
    }
    return new Promise((resolve, reject) => {
        const id = "data-" + Date.now() + "-" + (++givecloudSeq);
        const minuterie = setTimeout(() => {
            if (givecloudAttente && givecloudAttente.id === id) givecloudAttente = null;
            reject(new Error("GiveCloud did not respond"));
        }, GIVECLOUD_TIMEOUT_MS);
        givecloudAttente = { id, resolve, reject, minuterie };
        try {
            window.opener.postMessage({
                type: "givecloud:save-data",
                app: "data",
                id,
                name: workbookName.value || "Untitled workbook",
                workbook: payload
            }, givecloudOrigine || "*");
        } catch (error) {
            clearTimeout(minuterie);
            givecloudAttente = null;
            reject(error);
        }
    });
}

function traiterResultatSauvegardeGiveCloud(data) {
    if (!givecloudAttente) return;
    if (data.id && givecloudAttente.id && data.id !== givecloudAttente.id) return;
    const attente = givecloudAttente;
    givecloudAttente = null;
    clearTimeout(attente.minuterie);
    if (data.ok) attente.resolve(data);
    else attente.reject(new Error(data.error || "Enregistrement impossible"));
}

window.addEventListener("message", (event) => {
    if (!window.opener || event.source !== window.opener) return;
    const donnees = event.data;
    if (!donnees || typeof donnees !== "object") return;
    if (donnees.type === "givecloud:save-result") {
        if (donnees.app && donnees.app !== "data") return;
        traiterResultatSauvegardeGiveCloud(donnees);
        return;
    }
    if (donnees.type !== "givecloud:open-data") return;
    if (donnees.app && donnees.app !== "data") return;
    let ok = false;
    const nom = typeof donnees.name === "string" ? donnees.name : "";
    try {
        chargerClasseur(donnees.workbook || {}, nom.replace(/\.[^/.]+$/, ""));
        showToast(`Opened "${nom || workbookName.value}"`);
        ok = true;
    } catch (error) {
        console.error(error);
        showToast("Invalid workbook");
    }
    if (ok) {
        givecloudLie = !donnees.readOnly;
        givecloudOrigine = event.origin && event.origin !== "null" ? event.origin : "*";
        givecloudNom = nom;
    }
    try {
        window.opener.postMessage({
            type: "marian-space:data-loaded",
            app: "data",
            ok,
            name: nom,
            error: ok ? "" : "Classeur invalide"
        }, event.origin && event.origin !== "null" ? event.origin : "*");
    } catch (error) {
        console.error(error);
    }
});

renderTabs();
render();
selectCell(0, 0);
annoncerPretGiveCloud();
