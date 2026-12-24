(function () {
  const PRESETS = {
    estate: {
      areaGroupTitle: "Rooms or Areas",
      areaAddLabel: "+ Add area",
      areaHint: "Each room or area prints on its own sheet with a heading at the top.",
      saleGroupTitle: "Sale or Event",
      saleAddLabel: "+ Add sale",
      saleHint: "Give this batch a short name and code so tags from different sales stay organized.",
      countLabel: "Lots per room",
      unitWord: "lot",
      areas: [
        { name: "Living Room", code: "LR" },
        { name: "Kitchen", code: "KT" },
      ],
      sales: [{ name: "Oak Street Sale", code: "OAK" }],
      count: 6,
    },
    event: {
      areaGroupTitle: "Zones or Rooms",
      areaAddLabel: "+ Add zone",
      areaHint: "Each zone prints on its own sheet for door hosts, floor staff, and volunteers.",
      saleGroupTitle: "Event or Night",
      saleAddLabel: "+ Add event",
      saleHint: "Label each event clearly so table cards and check-in signs never get mixed up.",
      countLabel: "Tables or doors per zone",
      unitWord: "station",
      areas: [
        { name: "Main Floor", code: "MF" },
        { name: "Front Check-In", code: "DOOR" },
      ],
      sales: [{ name: "Saturday Showcase", code: "SAT" }],
      count: 8,
    },
    inventory: {
      areaGroupTitle: "Storage Areas or Racks",
      areaAddLabel: "+ Add area",
      areaHint: "Each rack, shelf, or closet prints on its own sheet ready to tape or laminate.",
      saleGroupTitle: "Kit or Collection",
      saleAddLabel: "+ Add kit",
      saleHint: "Group labels by kit, department, or van so everything returns to the right bin.",
      countLabel: "Labels per area",
      unitWord: "item",
      areas: [
        { name: "Audio Rack A", code: "AUD" },
        { name: "Lighting Cases", code: "LGT" },
      ],
      sales: [{ name: "Road Kit 1", code: "RK1" }],
      count: 6,
    },
  };

  let activePreset = "estate";
  let rowSeq = 10;

  const form = document.getElementById("qrCodeForm");
  const areaInputs = document.getElementById("areaInputs");
  const saleInputs = document.getElementById("saleInputs");
  const lotsPerRoomInput = document.getElementById("lotsPerRoom");
  const labelSizeSelect = document.getElementById("labelSize");
  const qrCodesContainer = document.getElementById("qrCodes");
  const outputBar = document.getElementById("outputBar");
  const outputSummary = document.getElementById("outputSummary");
  const batchCountEl = document.getElementById("batchCount");
  const statusNote = document.getElementById("statusNote");
  const sampleQrEl = document.getElementById("sampleQr");
  const previewSheetHead = document.getElementById("previewSheetHead");
  const previewLabelCode = document.getElementById("previewLabelCode");
  const previewLabelMeta = document.getElementById("previewLabelMeta");

  document.getElementById("addArea").addEventListener("click", () => addAreaRow("", ""));
  document.getElementById("addSale").addEventListener("click", () => addSaleRow("", ""));
  document.getElementById("printSheetsBtn").addEventListener("click", printSheets);
  document.getElementById("printTopBtn").addEventListener("click", printSheets);
  document.getElementById("clearSheetsBtn").addEventListener("click", clearSheets);
  form.addEventListener("submit", handleGenerate);
  form.addEventListener("input", updatePreview);
  labelSizeSelect.addEventListener("change", () => {
    applyDensityClass();
    updatePreview();
  });

  document.querySelectorAll(".preset-card").forEach((btn) => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
  });

  areaInputs.addEventListener("click", (e) => {
    const rm = e.target.closest(".removeArea");
    if (rm && areaInputs.querySelectorAll(".area-row").length > 1) {
      rm.closest(".area-row").remove();
      updatePreview();
    }
  });

  saleInputs.addEventListener("click", (e) => {
    const rm = e.target.closest(".removeSale");
    if (rm && saleInputs.querySelectorAll(".sale-row").length > 1) {
      rm.closest(".sale-row").remove();
      updatePreview();
    }
  });

  function createField(labelText, inputClass, value, placeholder, extraClass) {
    const id = inputClass + "-" + rowSeq++;
    const wrap = document.createElement("div");
    wrap.className = extraClass ? "field " + extraClass : "field";
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = labelText;
    const input = document.createElement("input");
    input.id = id;
    input.type = "text";
    input.className = inputClass;
    input.value = value;
    input.placeholder = placeholder;
    input.required = true;
    wrap.appendChild(label);
    wrap.appendChild(input);
    return wrap;
  }

  function addAreaRow(name, code, allowRemove = true) {
    const row = document.createElement("div");
    row.className = "item-row area-row";
    row.appendChild(createField("Area name", "areaName", name, "e.g. Dining Room", ""));
    row.appendChild(createField("Short code", "locationCode", code, "e.g. DR", "field-code"));
    if (allowRemove) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "btn-remove removeArea";
      rm.textContent = "Remove";
      row.appendChild(rm);
    }
    areaInputs.appendChild(row);
    updatePreview();
  }

  function addSaleRow(name, code, allowRemove = true) {
    const row = document.createElement("div");
    row.className = "item-row sale-row";
    row.appendChild(createField("Name", "saleName", name, "e.g. Spring Market", ""));
    row.appendChild(createField("Short code", "saleID", code, "e.g. SPR", "field-code"));
    if (allowRemove) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "btn-remove removeSale";
      rm.textContent = "Remove";
      row.appendChild(rm);
    }
    saleInputs.appendChild(row);
    updatePreview();
  }

  function applyPreset(key) {
    const preset = PRESETS[key];
    if (!preset) return;
    activePreset = key;

    document.querySelectorAll(".preset-card").forEach((card) => {
      card.classList.toggle("active", card.dataset.preset === key);
    });

    document.getElementById("areaGroupTitle").textContent = preset.areaGroupTitle;
    document.getElementById("addArea").textContent = preset.areaAddLabel;
    document.getElementById("areaHint").textContent = preset.areaHint;
    document.getElementById("saleGroupTitle").textContent = preset.saleGroupTitle;
    document.getElementById("addSale").textContent = preset.saleAddLabel;
    document.getElementById("saleHint").textContent = preset.saleHint;
    document.getElementById("countLabel").textContent = preset.countLabel;

    areaInputs.innerHTML = "";
    preset.areas.forEach((a, idx) => addAreaRow(a.name, a.code, idx > 0));

    saleInputs.innerHTML = "";
    preset.sales.forEach((s, idx) => addSaleRow(s.name, s.code, idx > 0));

    lotsPerRoomInput.value = String(preset.count);
    statusNote.textContent = "Loaded the " + preset.saleGroupTitle.toLowerCase() + " template. Edit any row, then generate your sheets.";
    updatePreview();
  }

  function readEntries() {
    const areaRows = Array.from(areaInputs.querySelectorAll(".area-row"));
    const saleRows = Array.from(saleInputs.querySelectorAll(".sale-row"));

    const areas = areaRows.flatMap((row) => {
      const names = row.querySelector(".areaName").value.split(",").map((s) => s.trim()).filter(Boolean);
      const codes = row.querySelector(".locationCode").value.split(",").map((s) => s.trim()).filter(Boolean);
      const len = Math.max(names.length, codes.length, 1);
      const out = [];
      for (let i = 0; i < len; i++) {
        const name = names[i] || names[0] || "";
        const code = codes[i] || codes[0] || "";
        if (name || code) out.push({ name: name || code, code: code || name });
      }
      return out;
    });

    const sales = saleRows.flatMap((row) => {
      const names = row.querySelector(".saleName").value.split(",").map((s) => s.trim()).filter(Boolean);
      const codes = row.querySelector(".saleID").value.split(",").map((s) => s.trim()).filter(Boolean);
      const len = Math.max(names.length, codes.length, 1);
      const out = [];
      for (let i = 0; i < len; i++) {
        const name = names[i] || names[0] || "";
        const code = codes[i] || codes[0] || "";
        if (name || code) out.push({ name: name || code, code: code || name });
      }
      return out;
    });

    const rawCount = parseInt(lotsPerRoomInput.value, 10);
    const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.min(rawCount, 500) : 0;
    return { areas, sales, count };
  }

  function buildTagData(sale, area, num) {
    const sequenceCode = String(num).padStart(3, "0");
    return {
      saleID: sale.code,
      locationCode: area.code,
      sequenceCode,
      itemID: area.code + "-" + sequenceCode + "-" + sale.code,
    };
  }

  function qrPixelSize() {
    const density = labelSizeSelect.value;
    if (density === "compact") return 104;
    if (density === "large") return 172;
    return 132;
  }

  function applyDensityClass() {
    qrCodesContainer.classList.remove("size-standard", "size-compact", "size-large");
    qrCodesContainer.classList.add("size-" + labelSizeSelect.value);
  }

  function renderQr(container, metadata, size) {
    if (typeof QRCode === "undefined") return;
    new QRCode(container, {
      text: JSON.stringify(metadata),
      width: size,
      height: size,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H,
    });
  }

  function updatePreview() {
    const { areas, sales, count } = readEntries();
    const sheetCount = areas.length * sales.length;
    const totalLabels = sheetCount * count;
    batchCountEl.textContent =
      totalLabels + " label" + (totalLabels === 1 ? "" : "s") +
      " · " + sheetCount + " sheet" + (sheetCount === 1 ? "" : "s");

    const firstArea = areas[0] || { name: "Sample Area", code: "RM" };
    const firstSale = sales[0] || { name: "Sample Batch", code: "JOB" };
    const sampleMeta = buildTagData(firstSale, firstArea, 1);
    const unit = (PRESETS[activePreset] && PRESETS[activePreset].unitWord) || "item";

    previewSheetHead.textContent = firstArea.name + " · " + firstSale.name;
    previewLabelCode.textContent = sampleMeta.locationCode + "-" + sampleMeta.sequenceCode + "-" + firstSale.name;
    previewLabelMeta.textContent = firstSale.code + " · " + unit.charAt(0).toUpperCase() + unit.slice(1) + " 001";

    sampleQrEl.innerHTML = "";
    renderQr(sampleQrEl, sampleMeta, 116);
  }

  function handleGenerate(e) {
    e.preventDefault();
    const { areas, sales, count } = readEntries();
    if (!areas.length || !sales.length || count < 1) {
      statusNote.textContent = "Please add at least one area, one sale or event, and a label count of 1 or more.";
      return;
    }

    qrCodesContainer.innerHTML = "";
    applyDensityClass();
    const size = qrPixelSize();
    const unit = (PRESETS[activePreset] && PRESETS[activePreset].unitWord) || "item";
    let total = 0;
    let sheets = 0;

    sales.forEach((sale) => {
      areas.forEach((area) => {
        sheets += 1;
        const container = document.createElement("section");
        container.className = "location-container";

        const header = document.createElement("div");
        header.className = "location-header";
        const title = document.createElement("span");
        title.className = "location-header-title";
        title.textContent = area.name + " — " + sale.name;
        const sub = document.createElement("span");
        sub.className = "location-header-sub";
        sub.textContent = area.code + " · " + count + " " + unit + (count === 1 ? "" : "s");
        header.appendChild(title);
        header.appendChild(sub);
        container.appendChild(header);

        for (let i = 1; i <= count; i++) {
          const metadata = buildTagData(sale, area, i);
          const card = document.createElement("div");
          card.className = "qrCode";

          const qrHolder = document.createElement("div");
          renderQr(qrHolder, metadata, size);
          card.appendChild(qrHolder);

          const label = document.createElement("p");
          label.className = "qr-label-main";
          label.textContent = area.code + "-" + metadata.sequenceCode + "-" + sale.name;
          card.appendChild(label);

          const subLabel = document.createElement("p");
          subLabel.className = "qr-label-sub";
          subLabel.textContent = sale.code + " · #" + metadata.sequenceCode;
          card.appendChild(subLabel);

          container.appendChild(card);
          total += 1;
        }

        qrCodesContainer.appendChild(container);
      });
    });

    outputSummary.textContent =
      "Ready to print: " + total + " label" + (total === 1 ? "" : "s") +
      " across " + sheets + " sheet" + (sheets === 1 ? "" : "s") + ".";
    outputBar.hidden = false;
    statusNote.textContent = "Generated " + total + " labels. Scroll down to review or press Print Sheets.";
    outputBar.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function printSheets() {
    if (!qrCodesContainer.children.length) {
      handleGenerate({ preventDefault() {} });
    }
    if (qrCodesContainer.children.length) {
      window.print();
    }
  }

  function clearSheets() {
    qrCodesContainer.innerHTML = "";
    outputBar.hidden = true;
    statusNote.textContent = "Sheets cleared. Edit your rows and generate a fresh batch anytime.";
  }

  updatePreview();
})();
