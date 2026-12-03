"use strict";

function roundToTariff(input, available, axis, allowBelowFirst = false) {
  const value = input > 0 && (allowBelowFirst || input >= available[0])
    ? available.find(size => size >= input)
    : undefined;
  return {
    value,
    warn: value !== undefined && value !== input ? axis + ": de " + input + " a " + value + " mm." : "",
    outOfTable: value === undefined
  };
}

function formatEUR(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return "—";
  const decimals = Number.isInteger(value) ? 0 : 2;
  return new Intl.NumberFormat("es-ES", {
    style: "currency", currency: "EUR", minimumFractionDigits: decimals, maximumFractionDigits: decimals
  }).format(value);
}

const DEFAULT_LABEL_A = "Altura (A)";
const DEFAULT_LABEL_B = "Base (B)";

function getPrice(modelKey, thicknessUI, a, b) {
  const model = PRICE_TABLES[modelKey];
  if (!model) throw new Error("Modelo no válido.");

  const thicknessTable = model.tableByThickness[thicknessUI];
  const table = model.tablesByThickness[thicknessTable];
  if (!table) throw new Error("No hay tabla para ese espesor.");

  const { rows, columns } = table;
  const isHolder = modelKey === "portafiltros";
  const rowRes = roundToTariff(a, rows, model.labelA ?? DEFAULT_LABEL_A, isHolder);
  const colRes = roundToTariff(b, columns, model.labelB ?? DEFAULT_LABEL_B, isHolder);

  const outOfTable = rowRes.outOfTable || colRes.outOfTable;
  if (outOfTable) {
    return { price: null, note: "Medida fuera del intervalo de la tarifa. Consulta con Ventilación.", warnings: [] };
  }

  const directPrice = table.prices[rows.indexOf(rowRes.value)]?.[columns.indexOf(colRes.value)];
  const transposedPrice = isHolder && directPrice === null
    ? table.prices[rows.indexOf(colRes.value)]?.[columns.indexOf(rowRes.value)]
    : null;
  const price = directPrice ?? transposedPrice;
  if (price === null) {
    return { price, note: "Combinación sin precio en la tarifa. Consulta con Ventilación.", warnings: [] };
  }
  if (typeof price !== "number") throw new Error("No se encontró precio para la combinación.");

  return {
    price,
    roundedA: rowRes.value,
    roundedB: colRes.value,
    warnings: [rowRes.warn, colRes.warn].filter(Boolean),
    note: model.thicknessLabel ? "PVP sin IVA. Filtro no incluido." : "PVP sin IVA."
  };
}

/******************************************************************
 * UI
 ******************************************************************/
let selectedModelKey = null;
let selectedThickness = null;
let selectedFrame = 1;
const FRAME_TYPES = [
  { type: 1, supplement: 0, description: "Conducto liso, boca de máquina o junta elástica" },
  { type: 2, supplement: 10, description: "Montaje entre ángulos de chapa" },
  { type: 3, supplement: 10, description: "Boca lisa con fijación a pared o ángulo de chapa" },
  { type: 4, supplement: 10, description: "Conducto de fibra, Climaver o PIR" }
];

const modelGrid = document.getElementById("modelGrid");
const thicknessGroup = document.getElementById("thicknessGroup");
const frameField = document.getElementById("frameField");
const frameOptions = document.getElementById("frameOptions");
const efficiencyField = document.getElementById("efficiencyField");
const efficiency = document.getElementById("efficiency");
const resDescription = document.getElementById("resDescription");
const copyDescription = document.getElementById("copyDescription");
const copyStatus = document.getElementById("copyStatus");
const thicknessHint = document.getElementById("thicknessHint");
const thicknessLegend = document.getElementById("thicknessLegend");
const drawingHorizontal = document.getElementById("drawingHorizontal");
const drawingVertical = document.getElementById("drawingVertical");
const drawingCaption = document.getElementById("drawingCaption");
const drawingLimits = document.getElementById("drawingLimits");
const drawingLimitsTitle = document.getElementById("drawingLimitsTitle");
const drawingLimitA = document.getElementById("drawingLimitA");
const drawingLimitB = document.getElementById("drawingLimitB");
const labelA = document.getElementById("labelA");
const labelB = document.getElementById("labelB");
const selectedModelPill = document.getElementById("selectedModelPill");
const selectedModelName = document.getElementById("selectedModelName");
const alturaEl = document.getElementById("altura");
const baseEl = document.getElementById("base");
const calcBtn = document.getElementById("calcBtn");
const resetBtn = document.getElementById("resetBtn");
const statusMsg = document.getElementById("statusMsg");
const resModel = document.getElementById("resModel");
const resThickness = document.getElementById("resThickness");
const resInput = document.getElementById("resInput");
const resRounded = document.getElementById("resRounded");
const resPrice = document.getElementById("resPrice");
const resFrameRow = document.getElementById("resFrameRow");
const resFrame = document.getElementById("resFrame");
const resWarn = document.getElementById("resWarn");
const resWarnText = document.getElementById("resWarnText");
const resPriceNote = document.getElementById("resPriceNote");

function setStatus(message, kind = "info") {
  statusMsg.textContent = message;
  statusMsg.dataset.kind = kind;
}

function renderModels() {
  for (const [key, model] of Object.entries(PRICE_TABLES)) {
    const card = document.createElement("button");
    card.className = "model";
    card.type = "button";
    card.setAttribute("aria-pressed", "false");

    const photo = document.createElement("span");
    photo.className = "photo";
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.addEventListener("error", () => {
      image.hidden = true;
      photo.textContent = "Imagen no disponible";
    }, { once: true });
    image.src = model.image;
    photo.append(image);

    const description = document.createElement("span");
    description.className = "model-copy";
    const name = document.createElement("strong");
    name.textContent = model.name;
    const thickness = document.createElement("span");
    thickness.textContent = Object.keys(model.tableByThickness).join(" / ") + " mm";
    const details = document.createElement("span");
    details.textContent = model.description;
    description.append(name, thickness, details);
    card.append(photo, description);
    card.addEventListener("click", () => {
      if (selectedModelKey === key) return;
      if (labelA.textContent !== (model.labelA ?? DEFAULT_LABEL_A)) {
        alturaEl.value = "";
        baseEl.value = "";
      }
      selectedModelKey = key;
      selectedThickness = null;
      selectedFrame = 1;
      selectButton(modelGrid, card);
      renderThicknessOptions();
      updateFrameOptions();
      updateSelectedPill();
      invalidateResult();
    });
    modelGrid.append(card);
  }
}

function selectButton(group, selected) {
  for (const button of group.children) {
    button.setAttribute("aria-pressed", String(button === selected));
  }
}

function renderFrameOptions() {
  for (const { type, supplement, description } of FRAME_TYPES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "thickness frame-option";
    button.title = description;
    const name = document.createElement("strong");
    name.textContent = `Tipo ${type}`;
    const drawing = document.createElement("img");
    drawing.src = `assets/marco-${type}.svg`;
    drawing.alt = description;
    const note = document.createElement("small");
    note.textContent = supplement ? `+${supplement} %` : "Estándar";
    button.append(name, drawing, note);
    button.addEventListener("click", () => {
      if (selectedFrame === type) return;
      selectedFrame = type;
      selectButton(frameOptions, button);
      invalidateResult();
    });
    frameOptions.append(button);
  }
}

function updateFrameOptions() {
  frameField.hidden = selectedModelKey !== "portafiltros";
  selectButton(frameOptions, frameOptions.children[selectedFrame - 1]);
}

function updateSelectedPill() {
  if (!selectedModelKey) {
    selectedModelPill.hidden = true;
    selectedModelName.textContent = "";
    return;
  }
  selectedModelPill.hidden = false;
  selectedModelName.textContent = PRICE_TABLES[selectedModelKey].name;
}

function renderThicknessOptions() {
  thicknessGroup.replaceChildren();
  const model = PRICE_TABLES[selectedModelKey];
  const choices = model?.efficiencies ?? [];
  efficiencyField.hidden = choices.length < 2;
  efficiency.disabled = efficiencyField.hidden;
  efficiency.required = !efficiency.disabled;
  efficiency.replaceChildren();
  if (!efficiency.disabled) {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Selecciona la eficacia";
    efficiency.append(placeholder);
    for (const [iso, en] of choices) {
      const option = document.createElement("option");
      option.value = en;
      option.textContent = `${iso} / ${en}`;
      efficiency.append(option);
    }
  }
  efficiency.value = "";
  const isHolder = selectedModelKey === "portafiltros";
  thicknessLegend.textContent = `${model?.thicknessLabel ?? "Espesor"} (C)`;
  labelA.textContent = model?.labelA ?? DEFAULT_LABEL_A;
  labelB.textContent = model?.labelB ?? DEFAULT_LABEL_B;
  drawingHorizontal.textContent = isHolder ? "A" : "B";
  drawingVertical.textContent = isHolder ? "B" : "A";
  drawingCaption.textContent = isHolder
    ? "A · Base | B · Altura y apertura | C · Espesor del filtro"
    : "A · Altura | B · Base | C · Espesor";
  thicknessHint.textContent = "Selecciona un modelo para ver sus espesores.";
  drawingLimits.hidden = !model;
  if (!model) return;

  const { tableByThickness } = model;
  const firstTable = Object.values(tableByThickness)[0];
  showDrawingLimits(model.tablesByThickness[firstTable], isHolder);
  thicknessHint.textContent = "";
  for (const key of Object.keys(tableByThickness)) {
    const thickness = Number(key);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "thickness";
    button.textContent = thickness + " mm";
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      if (selectedThickness === thickness) return;
      selectedThickness = thickness;
      selectButton(thicknessGroup, button);
      showDrawingLimits(model.tablesByThickness[tableByThickness[key]], isHolder);
      invalidateResult();
    });
    thicknessGroup.append(button);
  }
}

function showDrawingLimits({ rows, columns }, isHolder) {
  drawingLimitsTitle.textContent = isHolder ? "Límites de tarifa" : "Límites de fabricación";
  drawingLimitA.textContent = isHolder
    ? `Máx. ${rows.at(-1)} × ${columns.at(-1)} mm`
    : `Mín. ${rows[0]} × ${columns[0]} mm (A × B)`;
  drawingLimitB.textContent = isHolder
    ? `Tramo mínimo de ${rows[0]} mm por cota`
    : `Máx. ${rows.at(-1)} × ${columns.at(-1)} mm (A × B)`;
}

function invalidateResult() {
  clearResult();
  setStatus("");
  updateCalcButtonState();
}

function clearResult() {
  resDescription.hidden = true;
  resDescription.textContent = "";
  copyDescription.hidden = true;
  copyStatus.textContent = "";
  resModel.textContent = "—";
  resThickness.textContent = "—";
  resInput.textContent = "—";
  resRounded.textContent = "—";
  resPrice.textContent = "—";
  resFrameRow.hidden = true;
  resFrame.textContent = "—";
  resPriceNote.textContent = "PVP sin IVA.";
  resWarn.hidden = true;
  resWarnText.textContent = "";
}

function updateCalcButtonState() {
  const a = alturaEl.valueAsNumber;
  const b = baseEl.valueAsNumber;
  calcBtn.disabled = !(selectedModelKey && selectedThickness && (efficiency.disabled || efficiency.value) && Number.isSafeInteger(a) && a > 0 && Number.isSafeInteger(b) && b > 0);
}

function calculate() {
  try {
    setStatus("", "info");
    resWarn.hidden = true;
    resWarnText.textContent = "";

    if (!selectedModelKey) throw new Error("Selecciona un modelo.");
    if (!selectedThickness) throw new Error("Selecciona un espesor.");

    const a = alturaEl.valueAsNumber;
    const b = baseEl.valueAsNumber;
    if (!Number.isSafeInteger(a) || a <= 0) throw new Error(`Introduce una medida válida para ${labelA.textContent}.`);
    if (!Number.isSafeInteger(b) || b <= 0) throw new Error(`Introduce una medida válida para ${labelB.textContent}.`);

    const model = PRICE_TABLES[selectedModelKey];
    const result = getPrice(selectedModelKey, selectedThickness, a, b);
    const isHolder = selectedModelKey === "portafiltros";
    const frame = isHolder ? FRAME_TYPES[selectedFrame - 1] : null;
    const price = frame && result.price !== null
      ? result.price * (100 + frame.supplement) / 100
      : result.price;

    resModel.textContent = model.name;
    resThickness.textContent = `${selectedThickness} mm`;
    resInput.textContent = `${a} × ${b} mm`;
    resRounded.textContent = result.price === null ? "—" : `${result.roundedA} × ${result.roundedB} mm`;
    resFrameRow.hidden = !frame?.supplement;
    resFrame.textContent = frame?.supplement ? `Tipo ${frame.type} (+${frame.supplement} %)` : "—";
    const selectedEfficiency = model.efficiencies?.find(([, en]) => efficiency.disabled || en === efficiency.value);
    const dimensions = `${a}x${b}x${selectedThickness} MM`;
    const classification = selectedEfficiency
      ? ` ISO ${selectedEfficiency[0]} (${selectedEfficiency[1]})`
      : "";
    const filterName = ["plegafil", "plegafilM5"].includes(selectedModelKey) ? "PLEGAFIL" : model.name;
    const product = isHolder
      ? `PORTAFILTROS A MEDIDA${frame.supplement ? ` TIPO ${frame.type}` : ""}`
      : `FILTRO MUNDOFAN A MEDIDA ${filterName}${classification}`;
    resDescription.textContent = `ME87500 ${product.toLocaleUpperCase("es-ES")} ${dimensions}`;
    resDescription.hidden = false;
    copyDescription.hidden = false;
    copyStatus.textContent = "";
    resPrice.textContent = formatEUR(price);
    resPriceNote.textContent = frame?.supplement && price !== null
      ? `${result.note} Incluye el suplemento del ${frame.supplement} %.`
      : result.note;

    if (result.warnings.length) {
      resWarn.hidden = false;
      resWarnText.textContent = result.warnings.join(" ");
    }

    setStatus(result.price === null ? result.note : `Precio calculado: ${resPrice.textContent}.`);
  } catch (e) {
    clearResult();
    setStatus(e?.message || "Error al calcular.", "error");
  }
}

copyDescription.addEventListener("click", async () => {
  const description = resDescription.textContent;
  try {
    await navigator.clipboard.writeText(description);
    if (resDescription.textContent === description) copyStatus.textContent = "Descripción copiada.";
  } catch {
    if (resDescription.textContent !== description) return;
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(resDescription);
    selection.removeAllRanges();
    selection.addRange(range);
    copyStatus.textContent = document.execCommand("copy")
      ? "Descripción copiada."
      : "Descripción seleccionada. Pulsa Ctrl+C para copiarla.";
  }
});

function resetAll() {
  selectedModelKey = null;
  selectedThickness = null;
  selectedFrame = 1;
  alturaEl.value = "";
  baseEl.value = "";
  setStatus("", "info");
  clearResult();
  selectButton(modelGrid, null);
  renderThicknessOptions();
  updateFrameOptions();
  updateSelectedPill();
  updateCalcButtonState();
}

document.getElementById("calculator").addEventListener("submit", (event) => {
  event.preventDefault();
  calculate();
});
resetBtn.addEventListener("click", resetAll);
alturaEl.addEventListener("input", invalidateResult);
baseEl.addEventListener("input", invalidateResult);
efficiency.addEventListener("change", invalidateResult);

// Init
renderModels();
renderFrameOptions();
updateFrameOptions();
renderThicknessOptions();
updateSelectedPill();
clearResult();
updateCalcButtonState();
