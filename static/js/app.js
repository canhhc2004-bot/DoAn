/* ==========================================================================
   RicePest AI — Frontend Controller
   ========================================================================== */

(() => {
  "use strict";

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  const state = {
    info: null,
    classes: [],
    enabledClasses: new Set(),
    imgsz: 640,
    viewMode: "annotated", // 'annotated' | 'original' | 'compare'
    compareSplit: 50,
    selectedDetId: null,
    hoveredDetId: null,

    // Current image session item
    currentFile: null,
    currentImageEl: null,
    currentResult: null,
    history: [], // { id, file, dataUrl, imageEl, result }
    activeHistoryId: null,

    // Video state
    selectedVideoFile: null,
    videoPollTimer: null,

    // Webcam state
    camStream: null,
    camRunning: false,
    camInFlight: false,
    camLastDetections: [],
    camLastFpsTs: 0,
    camFpsSmooth: 0,
  };

  // -------------------------------------------------------------------------
  // DOM Shortcuts
  // -------------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  const els = {
    // Header
    modelStatusText: $("modelStatusText"),

    // Controls
    weightSelect: $("weightSelect"),
    confRange: $("confRange"),
    confValue: $("confValue"),
    iouRange: $("iouRange"),
    iouValue: $("iouValue"),
    imgszControl: $("imgszControl"),
    toggleVnLabel: $("toggleVnLabel"),
    toggleConfLabel: $("toggleConfLabel"),
    toggleFillBox: $("toggleFillBox"),
    classFilterList: $("classFilterList"),
    toggleAllClassesBtn: $("toggleAllClassesBtn"),
    resetParamsBtn: $("resetParamsBtn"),
    rerunBtn: $("rerunBtn"),

    // Image viewer
    viewModeGroup: $("viewModeGroup"),
    imageFileInput: $("imageFileInput"),
    uploadTriggerBtn: $("uploadTriggerBtn"),
    browseHeroBtn: $("browseHeroBtn"),
    downloadPngBtn: $("downloadPngBtn"),
    exportCsvBtn: $("exportCsvBtn"),
    exportJsonBtn: $("exportJsonBtn"),
    dropZone: $("dropZone"),
    dropzoneEmpty: $("dropzoneEmpty"),
    canvasWrapper: $("canvasWrapper"),
    canvasStack: $("canvasStack"),
    resultCanvas: $("resultCanvas"),
    originalCanvas: $("originalCanvas"),
    compareOverlay: $("compareOverlay"),
    compareHandle: $("compareHandle"),
    compareTagLeft: $("compareTagLeft"),
    compareTagRight: $("compareTagRight"),
    loadingOverlay: $("loadingOverlay"),
    imageMetaText: $("imageMetaText"),

    // History
    historyPanel: $("historyPanel"),
    historyCount: $("historyCount"),
    historyStrip: $("historyStrip"),
    clearHistoryBtn: $("clearHistoryBtn"),

    // Results
    resultStatusBadge: $("resultStatusBadge"),
    kpiTotal: $("kpiTotal"),
    kpiSpecies: $("kpiSpecies"),
    kpiAvgConf: $("kpiAvgConf"),
    kpiSpeed: $("kpiSpeed"),
    speciesBars: $("speciesBars"),
    detectionList: $("detectionList"),
    clearSelectionBtn: $("clearSelectionBtn"),
    adviceSection: $("adviceSection"),
    adviceList: $("adviceList"),

    // Video
    videoDropZone: $("videoDropZone"),
    videoFileInput: $("videoFileInput"),
    browseVideoBtn: $("browseVideoBtn"),
    videoFileName: $("videoFileName"),
    videoConfRange: $("videoConfRange"),
    videoConfVal: $("videoConfVal"),
    videoStrideSelect: $("videoStrideSelect"),
    startVideoBtn: $("startVideoBtn"),
    videoProgressCard: $("videoProgressCard"),
    videoProgressLabel: $("videoProgressLabel"),
    videoProgressPct: $("videoProgressPct"),
    videoProgressFill: $("videoProgressFill"),
    videoProgressSub: $("videoProgressSub"),
    downloadVideoBtn: $("downloadVideoBtn"),
    videoEmptyResult: $("videoEmptyResult"),
    resultVideoPlayer: $("resultVideoPlayer"),
    videoSummaryList: $("videoSummaryList"),

    // Camera
    startCamBtn: $("startCamBtn"),
    stopCamBtn: $("stopCamBtn"),
    snapshotCamBtn: $("snapshotCamBtn"),
    camFpsPill: $("camFpsPill"),
    camLatencyPill: $("camLatencyPill"),
    camPlaceholder: $("camPlaceholder"),
    webcamVideo: $("webcamVideo"),
    webcamCanvas: $("webcamCanvas"),
    camLiveBadge: $("camLiveBadge"),
    camConfRange: $("camConfRange"),
    camConfVal: $("camConfVal"),
    camDetectionsList: $("camDetectionsList"),

    // Analytics
    modelSpecPills: $("modelSpecPills"),
    metricMap50: $("metricMap50"),
    metricBestMap50: $("metricBestMap50"),
    metricPrecision: $("metricPrecision"),
    metricRecall: $("metricRecall"),
    metricMap5095: $("metricMap5095"),
    plotTabs: $("plotTabs"),
    activePlotCaption: $("activePlotCaption"),
    activePlotImg: $("activePlotImg"),
    pestGuideGrid: $("pestGuideGrid"),
    plotLightbox: $("plotLightbox"),
    lightboxImg: $("lightboxImg"),
    closeLightboxBtn: $("closeLightboxBtn"),

    toastContainer: $("toastContainer"),
  };

  // -------------------------------------------------------------------------
  // Utilities
  // -------------------------------------------------------------------------
  function showToast(message, isError = false) {
    const el = document.createElement("div");
    el.className = `toast${isError ? " error" : ""}`;
    el.textContent = message;
    els.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateX(14px)";
      el.style.transition = "all 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || "#0F8A5F").replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) || 15;
    const g = parseInt(clean.slice(2, 4), 16) || 138;
    const b = parseInt(clean.slice(4, 6), 16) || 95;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  // -------------------------------------------------------------------------
  // Initialization: Load Model Info & Populate UI
  // -------------------------------------------------------------------------
  async function loadAppInfo() {
    try {
      const res = await fetch("/api/info");
      if (!res.ok) throw new Error("Không thể tải thông tin mô hình.");
      const data = await res.json();
      state.info = data;
      state.classes = data.classes || [];
      state.enabledClasses = new Set(state.classes.map((c) => c.class_name));

      // Weights dropdown
      if (data.weights && data.weights.length) {
        els.weightSelect.innerHTML = data.weights
          .map((w) => `<option value="${w.name}">${w.label}</option>`)
          .join("");
      }

      // Header status
      const tr = data.training || {};
      const map50Text = tr.map50 ? `${tr.map50.toFixed(1)}%` : "95.8%";
      els.modelStatusText.textContent = `best.pt • mAP@50 ${map50Text} • ${tr.device || "CPU"}`;

      // Render class filters
      renderClassFilters();

      // Populate Analytics Tab
      populateAnalytics(data);
    } catch (err) {
      showToast(err.message || "Lỗi kết nối máy chủ.", true);
    }
  }

  function renderClassFilters(countsMap = {}) {
    els.classFilterList.innerHTML = state.classes
      .map((cls) => {
        const active = state.enabledClasses.has(cls.class_name);
        const cnt = countsMap[cls.class_name] || 0;
        return `
          <div class="class-chip ${active ? "" : "inactive"}" data-cls="${cls.class_name}">
            <div class="class-chip-left">
              <span class="color-dot" style="background:${cls.color}"></span>
              <span class="class-chip-name" title="${cls.class_name}">${cls.vn_name}</span>
            </div>
            <span class="class-chip-count">${cnt}</span>
          </div>
        `;
      })
      .join("");

    els.classFilterList.querySelectorAll(".class-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const clsName = chip.dataset.cls;
        if (state.enabledClasses.has(clsName)) {
          state.enabledClasses.delete(clsName);
        } else {
          state.enabledClasses.add(clsName);
        }
        renderClassFilters(getCurrentCountsMap());
        renderActiveImageAndResults();
      });
    });
  }

  function getCurrentCountsMap() {
    const map = {};
    if (state.currentResult && state.currentResult.detections) {
      for (const d of state.currentResult.detections) {
        map[d.class_name] = (map[d.class_name] || 0) + 1;
      }
    }
    return map;
  }

  function populateAnalytics(data) {
    const tr = data.training || {};
    if (tr.map50 != null) els.metricMap50.textContent = `${tr.map50.toFixed(2)}%`;
    if (tr.best_map50 != null) {
      els.metricBestMap50.textContent = `Đỉnh: ${tr.best_map50.toFixed(2)}% (Epoch ${tr.best_map50_epoch})`;
    }
    if (tr.precision != null) els.metricPrecision.textContent = `${tr.precision.toFixed(2)}%`;
    if (tr.recall != null) els.metricRecall.textContent = `${tr.recall.toFixed(2)}%`;
    if (tr.map50_95 != null) els.metricMap5095.textContent = `${tr.map50_95.toFixed(2)}%`;

    els.modelSpecPills.innerHTML = [
      tr.architecture || "YOLO11n + EIoU",
      `${tr.epochs || 100} Epochs`,
      `Optimizer: ${tr.optimizer || "AdamW"}`,
      `Ảnh vào: ${tr.imgsz || 640}×${tr.imgsz || 640}`,
      `Thiết bị suy luận: ${tr.device || "CPU"}`,
    ]
      .map((s) => `<span>${s}</span>`)
      .join("");

    // Training Plots
    const plots = data.plots || [];
    if (plots.length) {
      els.plotTabs.innerHTML = plots
        .map(
          (p, i) =>
            `<button class="plot-tab-btn ${i === 0 ? "active" : ""}" data-url="${p.url}" data-title="${p.title}">${p.title}</button>`
        )
        .join("");

      const selectPlot = (btn) => {
        els.plotTabs.querySelectorAll(".plot-tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        els.activePlotImg.src = btn.dataset.url;
        els.activePlotCaption.textContent = btn.dataset.title;
      };

      els.plotTabs.querySelectorAll(".plot-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => selectPlot(btn));
      });
      selectPlot(els.plotTabs.querySelector(".plot-tab-btn"));
    }

    // 6-Pest Guide Cards
    els.pestGuideGrid.innerHTML = state.classes
      .map(
        (cls) => `
        <article class="pest-card">
          <div class="pest-card-accent" style="background:${cls.color}"></div>
          <div class="pest-card-body">
            <div class="pest-card-top">
              <div>
                <h3>${cls.vn_name}</h3>
                <span class="pest-sci">${cls.scientific_name || cls.class_name}</span>
              </div>
              <span class="pest-class-tag" style="background:${cls.bg_tint};color:${cls.color}">${cls.class_name}</span>
            </div>
            <p class="pest-damage">${cls.damage}</p>
            <ul class="pest-tips">
              ${(cls.advice || []).map((tip) => `<li>${tip}</li>`).join("")}
            </ul>
          </div>
        </article>
      `
      )
      .join("");
  }

  // -------------------------------------------------------------------------
  // Navigation Tabs
  // -------------------------------------------------------------------------
  document.querySelectorAll(".nav-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      const target = tabBtn.dataset.tab;
      document.querySelectorAll(".nav-tab").forEach((b) => {
        b.classList.toggle("active", b === tabBtn);
        b.setAttribute("aria-selected", b === tabBtn ? "true" : "false");
      });
      document.querySelectorAll(".tab-panel").forEach((panel) => {
        panel.classList.toggle("active", panel.id === `tab-${target}`);
      });

      if (target !== "camera" && state.camRunning) {
        stopWebcam();
      }
    });
  });

  // -------------------------------------------------------------------------
  // Image Upload, Inference & Rendering
  // -------------------------------------------------------------------------
  function readFileAsImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => resolve({ img, dataUrl: reader.result });
        img.onerror = () => reject(new Error("Không thể đọc định dạng ảnh."));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error("Lỗi đọc tệp từ máy tính."));
      reader.readAsDataURL(file);
    });
  }

  async function detectImageFile(file, addToHistory = true) {
    els.loadingOverlay.classList.remove("hidden");
    try {
      const { img, dataUrl } = await readFileAsImage(file);

      const formData = new FormData();
      formData.append("file", file);
      formData.append("conf", els.confRange.value);
      formData.append("iou", els.iouRange.value);
      formData.append("imgsz", String(state.imgsz));
      formData.append("weight", els.weightSelect.value);

      const res = await fetch("/api/detect", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Nhận diện thất bại.");

      state.currentFile = file;
      state.currentImageEl = img;
      state.currentResult = data;
      state.selectedDetId = null;
      state.hoveredDetId = null;

      if (addToHistory) {
        const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        state.history.unshift({
          id: itemId,
          file,
          dataUrl,
          imageEl: img,
          result: data,
        });
        if (state.history.length > 20) state.history.pop();
        state.activeHistoryId = itemId;
      } else if (state.activeHistoryId) {
        const existing = state.history.find((h) => h.id === state.activeHistoryId);
        if (existing) existing.result = data;
      }

      els.dropzoneEmpty.classList.add("hidden");
      els.canvasWrapper.classList.remove("hidden");
      els.rerunBtn.disabled = false;
      els.downloadPngBtn.disabled = false;
      els.exportCsvBtn.disabled = false;
      els.exportJsonBtn.disabled = false;

      renderClassFilters(getCurrentCountsMap());
      renderActiveImageAndResults();
      renderHistoryStrip();

      showToast(
        data.total_detections > 0
          ? `Đã phát hiện ${data.total_detections} đối tượng sâu hại (${data.inference_ms} ms)`
          : `Hoàn tất phân tích — Không phát hiện sâu hại (${data.inference_ms} ms)`
      );
    } catch (err) {
      showToast(err.message || "Có lỗi xảy ra khi phân tích ảnh.", true);
    } finally {
      els.loadingOverlay.classList.add("hidden");
    }
  }

  async function handleIncomingFiles(fileList) {
    const images = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
    if (!images.length) {
      showToast("Vui lòng chọn tệp hình ảnh hợp lệ (JPG, PNG, WEBP, BMP).", true);
      return;
    }
    for (const file of images) {
      await detectImageFile(file, true);
    }
  }

  function getFilteredDetections() {
    if (!state.currentResult) return [];
    return state.currentResult.detections.filter((d) => state.enabledClasses.has(d.class_name));
  }

  function drawDetectionsOnCanvas(canvas, imgEl, detections, opts = {}) {
    const w = imgEl.naturalWidth || imgEl.videoWidth || imgEl.width;
    const h = imgEl.naturalHeight || imgEl.videoHeight || imgEl.height;
    if (!w || !h) return;

    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(imgEl, 0, 0, w, h);

    if (opts.originalOnly) return;

    const showVn = els.toggleVnLabel.checked;
    const showConf = els.toggleConfLabel.checked;
    const fillBox = els.toggleFillBox.checked;
    const focusId = opts.focusId ?? null;

    const baseStroke = Math.max(2.5, Math.round(Math.min(w, h) / 260));
    const fontSize = Math.max(13, Math.round(Math.min(w, h) / 42));

    for (const det of detections) {
      const [x1, y1, x2, y2] = det.bbox;
      const bw = x2 - x1;
      const bh = y2 - y1;
      const isFocused = focusId !== null && det.id === focusId;
      const isDimmed = focusId !== null && det.id !== focusId;

      ctx.save();
      if (isDimmed) ctx.globalAlpha = 0.32;

      // Subtle translucent box fill
      if (fillBox || isFocused) {
        ctx.fillStyle = hexToRgba(det.color, isFocused ? 0.24 : 0.11);
        drawRoundedRect(ctx, x1, y1, bw, bh, 5);
        ctx.fill();
      }

      // Crisp bounding box stroke
      ctx.strokeStyle = det.color;
      ctx.lineWidth = isFocused ? baseStroke * 1.65 : baseStroke;
      drawRoundedRect(ctx, x1, y1, bw, bh, 5);
      ctx.stroke();

      // Label pill
      const namePart = showVn ? det.vn_name : det.class_name;
      const confPart = showConf ? ` ${det.confidence_pct.toFixed(1)}%` : "";
      const label = `#${det.id} ${namePart}${confPart}`;

      ctx.font = `600 ${fontSize}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
      const textMetrics = ctx.measureText(label);
      const padX = Math.round(fontSize * 0.55);
      const padY = Math.round(fontSize * 0.32);
      const pillW = textMetrics.width + padX * 2;
      const pillH = fontSize + padY * 2;

      let pillX = x1;
      let pillY = y1 - pillH - 4;
      if (pillY < 4) pillY = y1 + 4;
      if (pillX + pillW > w - 4) pillX = Math.max(4, w - pillW - 4);

      ctx.fillStyle = det.color;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
      ctx.fill();

      ctx.fillStyle = "#FFFFFF";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pillX + padX, pillY + pillH / 2 + 0.5);

      ctx.restore();
    }
  }

  function renderActiveImageAndResults() {
    if (!state.currentImageEl || !state.currentResult) return;

    const filtered = getFilteredDetections();
    const focusId = state.hoveredDetId ?? state.selectedDetId;

    // Render canvases based on viewMode
    if (state.viewMode === "original") {
      drawDetectionsOnCanvas(els.resultCanvas, state.currentImageEl, [], { originalOnly: true });
      toggleCompareElements(false);
    } else if (state.viewMode === "compare") {
      drawDetectionsOnCanvas(els.resultCanvas, state.currentImageEl, filtered, { focusId });
      drawDetectionsOnCanvas(els.originalCanvas, state.currentImageEl, [], { originalOnly: true });
      toggleCompareElements(true);
      applyCompareSplit(state.compareSplit);
    } else {
      drawDetectionsOnCanvas(els.resultCanvas, state.currentImageEl, filtered, { focusId });
      toggleCompareElements(false);
    }

    // Update footer metadata
    const r = state.currentResult;
    els.imageMetaText.textContent = `${r.filename || "Ảnh đã tải"} • ${r.width} × ${r.height} px • Trọng số: ${r.weight}`;

    // KPIs
    const uniqueSet = new Set(filtered.map((d) => d.class_name));
    const avgConf = filtered.length
      ? (filtered.reduce((s, d) => s + d.confidence_pct, 0) / filtered.length).toFixed(1)
      : "0.0";

    els.kpiTotal.textContent = String(filtered.length);
    els.kpiSpecies.textContent = String(uniqueSet.size);
    els.kpiAvgConf.textContent = filtered.length ? `${avgConf}%` : "—";
    els.kpiSpeed.textContent = `${r.inference_ms} ms`;

    els.resultStatusBadge.textContent = filtered.length > 0 ? "Phát hiện sâu hại" : "Không có sâu hại";
    els.resultStatusBadge.className = `badge-soft${filtered.length > 0 ? " success" : ""}`;

    // Species distribution bars
    const countsByClass = {};
    for (const d of filtered) {
      countsByClass[d.class_name] = (countsByClass[d.class_name] || 0) + 1;
    }

    if (!filtered.length) {
      els.speciesBars.innerHTML = `<div class="empty-note">Không có đối tượng nào thỏa ngưỡng hiện tại (${els.confRange.value})</div>`;
      els.detectionList.innerHTML = `<div class="empty-note">Thử giảm ngưỡng tin cậy (Confidence) nếu sâu nhỏ hoặc mờ</div>`;
      els.adviceSection.classList.add("hidden");
      els.clearSelectionBtn.classList.add("hidden");
      return;
    }

    const sortedSummary = (r.class_summary || []).filter((s) => countsByClass[s.class_name]);
    els.speciesBars.innerHTML = sortedSummary
      .map((s) => {
        const cnt = countsByClass[s.class_name] || 0;
        const pct = Math.round((cnt / filtered.length) * 100);
        return `
          <div class="species-bar-item">
            <div class="species-bar-top">
              <span class="species-bar-name">
                <span class="color-dot" style="background:${s.color}"></span>
                ${s.vn_name}
              </span>
              <span class="species-bar-count">${cnt} (${pct}%)</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${pct}%;background:${s.color}"></div>
            </div>
          </div>
        `;
      })
      .join("");

    // Detection list
    els.clearSelectionBtn.classList.toggle("hidden", state.selectedDetId === null);
    els.detectionList.innerHTML = filtered
      .map((d) => {
        const isSel = state.selectedDetId === d.id;
        return `
          <div class="detection-item ${isSel ? "selected" : ""}" data-det-id="${d.id}">
            <div class="det-left">
              <span class="det-index" style="background:${d.color}">${d.id}</span>
              <div class="det-names">
                <div class="det-vn">${d.vn_name}</div>
                <div class="det-en">${d.class_name} • Diện tích ${d.area_pct}%</div>
              </div>
            </div>
            <span class="det-score" style="background:${d.bg_tint};color:${d.color}">${d.confidence_pct.toFixed(1)}%</span>
          </div>
        `;
      })
      .join("");

    els.detectionList.querySelectorAll(".detection-item").forEach((item) => {
      const id = Number(item.dataset.detId);
      item.addEventListener("mouseenter", () => {
        state.hoveredDetId = id;
        drawDetectionsOnCanvas(els.resultCanvas, state.currentImageEl, filtered, { focusId: id });
      });
      item.addEventListener("mouseleave", () => {
        state.hoveredDetId = null;
        drawDetectionsOnCanvas(els.resultCanvas, state.currentImageEl, filtered, { focusId: state.selectedDetId });
      });
      item.addEventListener("click", () => {
        state.selectedDetId = state.selectedDetId === id ? null : id;
        renderActiveImageAndResults();
      });
    });

    // Smart Agronomic Advice
    els.adviceSection.classList.remove("hidden");
    els.adviceList.innerHTML = sortedSummary
      .map(
        (s) => `
        <div class="advice-card">
          <div class="advice-card-title">
            <span style="color:${s.color}">${s.vn_name}</span>
            <span class="badge-soft">Mức độ: ${s.severity}</span>
          </div>
          <p>${s.damage}</p>
          <ul>
            ${(s.advice || []).map((a) => `<li>${a}</li>`).join("")}
          </ul>
        </div>
      `
      )
      .join("");
  }

  function renderHistoryStrip() {
    if (!state.history.length) {
      els.historyPanel.classList.add("hidden");
      return;
    }
    els.historyPanel.classList.remove("hidden");
    els.historyCount.textContent = String(state.history.length);
    els.historyStrip.innerHTML = state.history
      .map(
        (h) => `
        <div class="history-item ${h.id === state.activeHistoryId ? "active" : ""}" data-hid="${h.id}" title="${h.file.name}">
          <img src="${h.dataUrl}" alt="${h.file.name}" />
          <span class="history-badge">${h.result.total_detections}</span>
        </div>
      `
      )
      .join("");

    els.historyStrip.querySelectorAll(".history-item").forEach((el) => {
      el.addEventListener("click", () => {
        const item = state.history.find((h) => h.id === el.dataset.hid);
        if (!item) return;
        state.activeHistoryId = item.id;
        state.currentFile = item.file;
        state.currentImageEl = item.imageEl;
        state.currentResult = item.result;
        state.selectedDetId = null;
        renderClassFilters(getCurrentCountsMap());
        renderActiveImageAndResults();
        renderHistoryStrip();
      });
    });
  }

  // -------------------------------------------------------------------------
  // Split Compare Slider
  // -------------------------------------------------------------------------
  function toggleCompareElements(show) {
    els.compareOverlay.classList.toggle("hidden", !show);
    els.compareHandle.classList.toggle("hidden", !show);
    els.compareTagLeft.classList.toggle("hidden", !show);
    els.compareTagRight.classList.toggle("hidden", !show);
  }

  function applyCompareSplit(pct) {
    const clamped = Math.max(2, Math.min(98, pct));
    state.compareSplit = clamped;
    els.compareOverlay.style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
    els.compareHandle.style.left = `${clamped}%`;
  }

  let draggingCompare = false;
  function updateCompareFromClientX(clientX) {
    const rect = els.canvasStack.getBoundingClientRect();
    if (!rect.width) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    applyCompareSplit(pct);
  }

  els.compareHandle.addEventListener("mousedown", (e) => {
    draggingCompare = true;
    e.preventDefault();
  });
  window.addEventListener("mousemove", (e) => {
    if (draggingCompare) updateCompareFromClientX(e.clientX);
  });
  window.addEventListener("mouseup", () => {
    draggingCompare = false;
  });
  els.compareHandle.addEventListener("touchstart", () => {
    draggingCompare = true;
  });
  window.addEventListener("touchmove", (e) => {
    if (draggingCompare && e.touches[0]) updateCompareFromClientX(e.touches[0].clientX);
  });
  window.addEventListener("touchend", () => {
    draggingCompare = false;
  });

  // -------------------------------------------------------------------------
  // Controls & Event Bindings (Image Tab)
  // -------------------------------------------------------------------------
  els.confRange.addEventListener("input", () => {
    els.confValue.textContent = Number(els.confRange.value).toFixed(2);
  });
  els.iouRange.addEventListener("input", () => {
    els.iouValue.textContent = Number(els.iouRange.value).toFixed(2);
  });

  els.imgszControl.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.imgszControl.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.imgsz = Number(btn.dataset.size);
    });
  });

  [els.toggleVnLabel, els.toggleConfLabel, els.toggleFillBox].forEach((cb) => {
    cb.addEventListener("change", () => renderActiveImageAndResults());
  });

  els.toggleAllClassesBtn.addEventListener("click", () => {
    const allEnabled = state.enabledClasses.size === state.classes.length;
    if (allEnabled) {
      state.enabledClasses.clear();
    } else {
      state.enabledClasses = new Set(state.classes.map((c) => c.class_name));
    }
    renderClassFilters(getCurrentCountsMap());
    renderActiveImageAndResults();
  });

  els.resetParamsBtn.addEventListener("click", () => {
    els.confRange.value = "0.25";
    els.confValue.textContent = "0.25";
    els.iouRange.value = "0.45";
    els.iouValue.textContent = "0.45";
    state.imgsz = 640;
    els.imgszControl.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("active", b.dataset.size === "640");
    });
    els.toggleVnLabel.checked = true;
    els.toggleConfLabel.checked = true;
    els.toggleFillBox.checked = true;
    state.enabledClasses = new Set(state.classes.map((c) => c.class_name));
    renderClassFilters(getCurrentCountsMap());
    if (state.currentFile) detectImageFile(state.currentFile, false);
  });

  els.rerunBtn.addEventListener("click", () => {
    if (state.currentFile) detectImageFile(state.currentFile, false);
  });

  els.viewModeGroup.querySelectorAll(".view-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.viewModeGroup.querySelectorAll(".view-mode-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.viewMode = btn.dataset.mode;
      renderActiveImageAndResults();
    });
  });

  els.clearSelectionBtn.addEventListener("click", () => {
    state.selectedDetId = null;
    renderActiveImageAndResults();
  });

  els.clearHistoryBtn.addEventListener("click", () => {
    state.history = [];
    state.activeHistoryId = null;
    renderHistoryStrip();
  });

  // Upload triggers
  els.uploadTriggerBtn.addEventListener("click", () => els.imageFileInput.click());
  els.browseHeroBtn.addEventListener("click", () => els.imageFileInput.click());
  els.imageFileInput.addEventListener("change", (e) => {
    if (e.target.files && e.target.files.length) {
      handleIncomingFiles(e.target.files);
      e.target.value = "";
    }
  });

  // Drag & Drop
  ["dragenter", "dragover"].forEach((ev) => {
    els.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropZone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    els.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.dropZone.classList.remove("dragover");
    });
  });
  els.dropZone.addEventListener("drop", (e) => {
    if (e.dataTransfer && e.dataTransfer.files.length) {
      handleIncomingFiles(e.dataTransfer.files);
    }
  });

  // Clipboard Paste (Ctrl+V)
  window.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const it of items) {
      if (it.type.startsWith("image/")) {
        const f = it.getAsFile();
        if (f) files.push(new File([f], `clipboard_${Date.now()}.png`, { type: f.type }));
      }
    }
    if (files.length) {
      handleIncomingFiles(files);
    }
  });

  // Downloads & Exports
  els.downloadPngBtn.addEventListener("click", () => {
    if (!state.currentImageEl || !state.currentResult) return;
    const exportCanvas = document.createElement("canvas");
    drawDetectionsOnCanvas(exportCanvas, state.currentImageEl, getFilteredDetections());
    const link = document.createElement("a");
    const baseName = (state.currentFile?.name || "result").replace(/\.[^.]+$/, "");
    link.download = `${baseName}_detected.png`;
    link.href = exportCanvas.toDataURL("image/png");
    link.click();
  });

  els.exportJsonBtn.addEventListener("click", () => {
    if (!state.currentResult) return;
    const payload = {
      ...state.currentResult,
      detections: getFilteredDetections(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    const baseName = (state.currentFile?.name || "result").replace(/\.[^.]+$/, "");
    link.download = `${baseName}_detections.json`;
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
  });

  els.exportCsvBtn.addEventListener("click", () => {
    if (!state.currentResult) return;
    const rows = [
      ["ID", "Ten_Tieng_Viet", "Ten_Lop", "Do_Tin_Cay_%", "x1", "y1", "x2", "y2", "Dien_Tich_%"],
      ...getFilteredDetections().map((d) => [
        d.id,
        `"${d.vn_name}"`,
        d.class_name,
        d.confidence_pct,
        d.bbox[0],
        d.bbox[1],
        d.bbox[2],
        d.bbox[3],
        d.area_pct,
      ]),
    ];
    const csv = "\uFEFF" + rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const baseName = (state.currentFile?.name || "result").replace(/\.[^.]+$/, "");
    link.download = `${baseName}_detections.csv`;
    link.href = URL.createObjectURL(blob);
    link.click();
    URL.revokeObjectURL(link.href);
  });

  // -------------------------------------------------------------------------
  // Video Detection Tab
  // -------------------------------------------------------------------------
  els.videoConfRange.addEventListener("input", () => {
    els.videoConfVal.textContent = Number(els.videoConfRange.value).toFixed(2);
  });

  els.browseVideoBtn.addEventListener("click", () => els.videoFileInput.click());
  els.videoFileInput.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) selectVideoFile(f);
  });

  ["dragenter", "dragover"].forEach((ev) => {
    els.videoDropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.videoDropZone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    els.videoDropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      els.videoDropZone.classList.remove("dragover");
    });
  });
  els.videoDropZone.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f && f.type.startsWith("video/")) selectVideoFile(f);
  });

  function selectVideoFile(file) {
    state.selectedVideoFile = file;
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    els.videoFileName.textContent = `${file.name} (${sizeMb} MB)`;
    els.startVideoBtn.disabled = false;
  }

  els.startVideoBtn.addEventListener("click", async () => {
    if (!state.selectedVideoFile) return;
    els.startVideoBtn.disabled = true;
    els.videoProgressCard.classList.remove("hidden");
    els.videoProgressFill.style.width = "4%";
    els.videoProgressPct.textContent = "0%";
    els.videoProgressLabel.textContent = "Đang tải video lên máy chủ...";
    els.videoProgressSub.textContent = "Vui lòng giữ tab mở trong khi xử lý";

    try {
      const form = new FormData();
      form.append("file", state.selectedVideoFile);
      form.append("conf", els.videoConfRange.value);
      form.append("iou", els.iouRange.value);
      form.append("imgsz", String(state.imgsz));
      form.append("weight", els.weightSelect.value);
      form.append("stride", els.videoStrideSelect.value);

      const res = await fetch("/api/detect-video", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xử lý video.");

      pollVideoStatus(data.job_id);
    } catch (err) {
      showToast(err.message || "Lỗi tải video.", true);
      els.startVideoBtn.disabled = false;
    }
  });

  function pollVideoStatus(jobId) {
    if (state.videoPollTimer) clearInterval(state.videoPollTimer);
    state.videoPollTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/video-status/${jobId}`);
        const job = await res.json();
        if (!res.ok) throw new Error(job.error || "Lỗi trạng thái video");

        els.videoProgressFill.style.width = `${job.progress || 0}%`;
        els.videoProgressPct.textContent = `${job.progress || 0}%`;
        els.videoProgressSub.textContent = `Đã xử lý ${job.processed_frames || 0} / ${job.total_frames || "?"} khung hình`;

        if (job.status === "completed") {
          clearInterval(state.videoPollTimer);
          els.videoProgressLabel.textContent = `Hoàn tất trong ${job.elapsed_sec}s!`;
          els.startVideoBtn.disabled = false;

          els.videoEmptyResult.classList.add("hidden");
          els.resultVideoPlayer.classList.remove("hidden");
          els.resultVideoPlayer.src = `${job.output_url}?t=${Date.now()}`;
          els.downloadVideoBtn.href = job.output_url;
          els.downloadVideoBtn.download = job.output_filename || "detected_video.mp4";
          els.downloadVideoBtn.classList.remove("hidden");

          renderVideoSummary(job.class_summary || []);
          showToast("Phân tích video hoàn tất!");
        } else if (job.status === "error") {
          clearInterval(state.videoPollTimer);
          els.videoProgressLabel.textContent = "Xử lý thất bại";
          els.startVideoBtn.disabled = false;
          showToast(job.error || "Có lỗi khi xử lý video.", true);
        } else {
          els.videoProgressLabel.textContent = "Đang nhận diện từng khung hình...";
        }
      } catch (err) {
        clearInterval(state.videoPollTimer);
        els.startVideoBtn.disabled = false;
        showToast(err.message, true);
      }
    }, 650);
  }

  function renderVideoSummary(summary) {
    if (!summary.length) {
      els.videoSummaryList.innerHTML = `<div class="empty-note">Không phát hiện sâu hại trong video với ngưỡng hiện tại.</div>`;
      return;
    }
    const maxFrames = Math.max(...summary.map((s) => s.frames_detected), 1);
    els.videoSummaryList.innerHTML = summary
      .map((s) => {
        const pct = Math.round((s.frames_detected / maxFrames) * 100);
        return `
          <div class="species-bar-item">
            <div class="species-bar-top">
              <span class="species-bar-name">
                <span class="color-dot" style="background:${s.color}"></span>
                ${s.vn_name}
              </span>
              <span class="species-bar-count">${s.frames_detected} khung • Tối đa ${s.max_in_frame}/khung</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${pct}%;background:${s.color}"></div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // Live Webcam Tab
  // -------------------------------------------------------------------------
  const camCaptureCanvas = document.createElement("canvas");

  els.camConfRange.addEventListener("input", () => {
    els.camConfVal.textContent = Number(els.camConfRange.value).toFixed(2);
  });

  els.startCamBtn.addEventListener("click", startWebcam);
  els.stopCamBtn.addEventListener("click", stopWebcam);
  els.snapshotCamBtn.addEventListener("click", () => {
    if (!state.camRunning) return;
    const link = document.createElement("a");
    link.download = `webcam_pest_${Date.now()}.png`;
    link.href = els.webcamCanvas.toDataURL("image/png");
    link.click();
    showToast("Đã lưu ảnh chụp từ Camera!");
  });

  async function startWebcam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Trình duyệt không hỗ trợ truy cập Camera.", true);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: "environment" },
        audio: false,
      });
      state.camStream = stream;
      state.camRunning = true;
      state.camLastDetections = [];
      state.camLastFpsTs = performance.now();

      els.webcamVideo.srcObject = stream;
      await els.webcamVideo.play();

      els.camPlaceholder.classList.add("hidden");
      els.webcamCanvas.classList.remove("hidden");
      els.startCamBtn.classList.add("hidden");
      els.stopCamBtn.classList.remove("hidden");
      els.snapshotCamBtn.disabled = false;
      els.camLiveBadge.textContent = "Đang hoạt động";
      els.camLiveBadge.className = "badge-soft success";

      requestAnimationFrame(webcamRenderLoop);
      webcamInferenceLoop();
    } catch (err) {
      showToast("Không thể bật Camera: Vui lòng kiểm tra quyền truy cập thiết bị.", true);
    }
  }

  function stopWebcam() {
    state.camRunning = false;
    if (state.camStream) {
      state.camStream.getTracks().forEach((t) => t.stop());
      state.camStream = null;
    }
    els.webcamVideo.srcObject = null;
    els.webcamCanvas.classList.add("hidden");
    els.camPlaceholder.classList.remove("hidden");
    els.startCamBtn.classList.remove("hidden");
    els.stopCamBtn.classList.add("hidden");
    els.snapshotCamBtn.disabled = true;
    els.camLiveBadge.textContent = "Ngoại tuyến";
    els.camLiveBadge.className = "badge-soft";
    els.camFpsPill.textContent = "FPS: —";
    els.camLatencyPill.textContent = "Độ trễ: —";
    els.camDetectionsList.innerHTML = `<div class="empty-note">Bật camera để bắt đầu theo dõi</div>`;
  }

  function webcamRenderLoop() {
    if (!state.camRunning) return;
    if (els.webcamVideo.readyState >= 2) {
      drawDetectionsOnCanvas(els.webcamCanvas, els.webcamVideo, state.camLastDetections);
    }
    requestAnimationFrame(webcamRenderLoop);
  }

  async function webcamInferenceLoop() {
    while (state.camRunning) {
      if (els.webcamVideo.readyState >= 2 && !state.camInFlight) {
        state.camInFlight = true;
        try {
          const vw = els.webcamVideo.videoWidth;
          const vh = els.webcamVideo.videoHeight;
          camCaptureCanvas.width = vw;
          camCaptureCanvas.height = vh;
          camCaptureCanvas.getContext("2d").drawImage(els.webcamVideo, 0, 0, vw, vh);
          const jpegB64 = camCaptureCanvas.toDataURL("image/jpeg", 0.78);

          const t0 = performance.now();
          const res = await fetch("/api/detect-frame", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              image: jpegB64,
              conf: Number(els.camConfRange.value),
              iou: Number(els.iouRange.value),
              imgsz: 640,
              weight: els.weightSelect.value,
            }),
          });

          if (res.ok) {
            const data = await res.json();
            state.camLastDetections = data.detections || [];
            const now = performance.now();
            const dt = now - state.camLastFpsTs;
            state.camLastFpsTs = now;
            const instFps = dt > 0 ? 1000 / dt : 0;
            state.camFpsSmooth = state.camFpsSmooth ? state.camFpsSmooth * 0.7 + instFps * 0.3 : instFps;

            els.camFpsPill.textContent = `FPS: ${state.camFpsSmooth.toFixed(1)}`;
            els.camLatencyPill.textContent = `Độ trễ: ${data.inference_ms} ms`;
            renderCameraList(state.camLastDetections);
          }
        } catch {
          // Ignore transient single-frame errors
        } finally {
          state.camInFlight = false;
        }
      }
      await new Promise((r) => setTimeout(r, 90));
    }
  }

  function renderCameraList(detections) {
    if (!detections.length) {
      els.camDetectionsList.innerHTML = `<div class="empty-note">Chưa phát hiện sâu hại trong khung hình</div>`;
      return;
    }
    els.camDetectionsList.innerHTML = detections
      .map(
        (d) => `
        <div class="detection-item">
          <div class="det-left">
            <span class="det-index" style="background:${d.color}">${d.id}</span>
            <div class="det-names">
              <div class="det-vn">${d.vn_name}</div>
              <div class="det-en">${d.class_name}</div>
            </div>
          </div>
          <span class="det-score" style="background:${d.bg_tint};color:${d.color}">${d.confidence_pct.toFixed(1)}%</span>
        </div>
      `
      )
      .join("");
  }

  // -------------------------------------------------------------------------
  // Lightbox for Training Plots
  // -------------------------------------------------------------------------
  els.activePlotImg.addEventListener("click", () => {
    if (!els.activePlotImg.src) return;
    els.lightboxImg.src = els.activePlotImg.src;
    els.plotLightbox.classList.remove("hidden");
  });
  els.closeLightboxBtn.addEventListener("click", () => {
    els.plotLightbox.classList.add("hidden");
  });
  els.plotLightbox.addEventListener("click", (e) => {
    if (e.target === els.plotLightbox) els.plotLightbox.classList.add("hidden");
  });

  // Boot
  loadAppInfo();
})();
