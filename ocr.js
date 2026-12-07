(function () {
  "use strict";

  const inlinePanel = document.getElementById("ocrInline");
  const detectedTarget = document.getElementById("ocrDetectedTarget");
  const pasteZone = document.getElementById("ocrPasteZone");
  const emptyNode = document.getElementById("ocrEmpty");
  const attachmentsNode = document.getElementById("ocrAttachments");
  const dropMask = document.getElementById("ocrDropMask");
  const fileInput = document.getElementById("ocrFileInput");
  const browseButton = document.getElementById("ocrBrowse");
  const sendButton = document.getElementById("ocrSend");
  const statusNode = document.getElementById("ocrStatus");
  const progressNode = document.getElementById("ocrProgress");
  const resultsNode = document.getElementById("ocrResults");
  const resultSummary = document.getElementById("ocrResultSummary");
  const candidatesNode = document.getElementById("ocrCandidates");
  const mappingNode = document.getElementById("ocrMapping");
  const rawTextNode = document.getElementById("ocrRawText");
  const applyAllButton = document.getElementById("ocrApplyAll");
  const targetSelect = document.getElementById("ocrTargetSelect");

  let workerPromise = null;
  let isBusy = false;
  let hoveredInput = null;
  let hoveredSection = null;
  let targetRefreshFrame = 0;
  const session = {
    files: [],
    explicitInput: null,
    target: null,
    candidates: [],
    mappings: [],
    recognizedText: "",
  };

  function refreshTargets() {
    const previous = targetSelect.value;
    const sections = Array.from(
      document.querySelectorAll("#content .sheet-section"),
    );
    const groups = sections
      .map((section, index) => ({
        value: `group:${index}`,
        label:
          section.querySelector(".section-head h3")?.textContent?.trim() ||
          section.querySelector("summary h3")?.textContent?.trim() ||
          `步骤 ${index + 1}`,
        section,
      }))
      .filter((item) => item.label);
    const fields = Array.from(
      document.querySelectorAll("#content [data-path]"),
    )
      .filter((input) => input.type === "number")
      .map((input) => ({
        value: `field:${input.dataset.path}`,
        label: getInputLabel(input),
        input,
      }));

    targetSelect.innerHTML = `
      <option value="__auto__">自动匹配：指针所在字段或当前步骤</option>
      <optgroup label="整组识别">
        ${groups
          .map(
            (group) =>
              `<option value="${group.value}">${escapeHtml(group.label)} · 整组</option>`,
          )
          .join("")}
      </optgroup>
      <optgroup label="单个字段">
        ${fields
          .map(
            (field) =>
              `<option value="${escapeHtml(field.value)}">${escapeHtml(field.label)}</option>`,
          )
          .join("")}
      </optgroup>`;
    targetSelect.value = Array.from(targetSelect.options).some(
      (option) => option.value === previous,
    )
      ? previous
      : "__auto__";
    updateDetectedTarget();
  }

  function resolveTarget(explicitInput) {
    const selected = targetSelect.value;
    if (selected.startsWith("group:")) {
      const sections = Array.from(
        document.querySelectorAll("#content .sheet-section"),
      );
      const section = sections[Number(selected.split(":")[1])];
      return {
        type: "group",
        root: section,
        inputs: section
          ? Array.from(section.querySelectorAll("[data-path]")).filter(
              (input) => input.type === "number",
            )
          : [],
        label: section ? getSectionLabel(section) : "当前步骤",
      };
    }
    if (selected.startsWith("field:")) {
      const input = findInput(selected.slice(6));
      return input
        ? {
            type: "field",
            input,
            inputs: [input],
            label: getInputLabel(input),
          }
        : null;
    }

    const preferredInput =
      explicitInput?.type === "number"
        ? explicitInput
        : hoveredInput?.isConnected
          ? hoveredInput
          : null;
    if (preferredInput) {
      return {
        type: "field",
        input: preferredInput,
        inputs: [preferredInput],
        label: getInputLabel(preferredInput),
      };
    }

    const section = getCurrentSection();
    return {
      type: "group",
      root: section,
      inputs: section
        ? Array.from(section.querySelectorAll("[data-path]")).filter(
            (input) => input.type === "number",
          )
        : [],
      label: section ? getSectionLabel(section) : "当前步骤",
    };
  }

  function groupTargetForSection(section) {
    if (!section) return null;
    return {
      type: "group",
      root: section,
      inputs: Array.from(section.querySelectorAll("[data-path]")).filter(
        (input) => input.type === "number",
      ),
      label: getSectionLabel(section),
    };
  }

  function getCurrentSection() {
    if (hoveredSection?.isConnected) return hoveredSection;
    const sections = Array.from(
      document.querySelectorAll("#content .sheet-section"),
    );
    if (!sections.length) return null;
    const viewportCenter = window.innerHeight / 2;
    return sections
      .map((section) => {
        const rect = section.getBoundingClientRect();
        const center = rect.top + rect.height / 2;
        return {
          section,
          distance:
            rect.top <= viewportCenter && rect.bottom >= viewportCenter
              ? 0
              : Math.abs(center - viewportCenter),
        };
      })
      .sort((a, b) => a.distance - b.distance)[0].section;
  }

  function getSectionLabel(section) {
    return (
      section.querySelector(".section-head h3")?.textContent?.trim() ||
      section.querySelector("summary h3")?.textContent?.trim() ||
      "当前步骤"
    );
  }

  function updateDetectedTarget() {
    window.cancelAnimationFrame(targetRefreshFrame);
    targetRefreshFrame = window.requestAnimationFrame(() => {
      const target = resolveTarget();
      detectedTarget.textContent = target
        ? `${target.label} · ${target.type === "field" ? "单字段" : "整组"}`
        : "未找到输入位置";
    });
  }

  function findInput(path) {
    return Array.from(document.querySelectorAll("[data-path]")).find(
      (input) => input.dataset.path === path,
    );
  }

  function getInputLabel(input) {
    return (
      input.getAttribute("aria-label") ||
      input.closest(".decision-row")?.querySelector(".row-label span")
        ?.textContent ||
      input.closest("tr")?.querySelector("th")?.textContent ||
      input.dataset.path ||
      "输入值"
    ).trim();
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function setProgress(text, value) {
    statusNode.textContent = text;
    const progress = Math.max(0, Math.min(1, Number(value) || 0));
    progressNode.classList.toggle("is-active", progress > 0 && progress < 1);
    progressNode.querySelector("i").style.width = `${progress * 100}%`;
  }

  function clearAttachment(keepStatus) {
    session.files.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    session.files = [];
    attachmentsNode.innerHTML = "";
    attachmentsNode.hidden = true;
    emptyNode.hidden = false;
    fileInput.value = "";
    session.explicitInput = null;
    sendButton.disabled = true;
    sendButton.textContent = "发送";
    sendButton.classList.remove("is-loading");
    if (!keepStatus) setProgress("等待粘贴图片", 0);
  }

  function resetResults() {
    resultsNode.hidden = true;
    mappingNode.innerHTML = "";
    candidatesNode.innerHTML = "";
    rawTextNode.textContent = "";
    applyAllButton.hidden = true;
    resultSummary.textContent = "尚未识别";
    session.target = null;
    session.candidates = [];
    session.mappings = [];
    session.recognizedText = "";
  }

  function resetRecognition(keepTarget) {
    clearAttachment(false);
    resetResults();
    if (!keepTarget) targetSelect.value = "__auto__";
  }

  function attachFiles(files, explicitInput) {
    const imageFiles = Array.from(files || []).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (imageFiles.length === 0) {
      setProgress("请粘贴或选择图片文件", 0);
      return;
    }
    if (isBusy) return;

    if (session.files.length === 0) resetResults();
    session.explicitInput =
      explicitInput || session.explicitInput || null;
    imageFiles.forEach((file, index) => {
      session.files.push({
        id: `ocr-file-${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    });
    renderAttachments();
    emptyNode.hidden = true;
    sendButton.disabled = false;
    sendButton.textContent =
      session.files.length > 1
        ? `发送 (${session.files.length})`
        : "发送";
    setProgress(
      `已添加 ${session.files.length} 张图片，点击发送开始识别`,
      0,
    );
    window.requestAnimationFrame(() =>
      attachmentsNode.scrollTo({
        top: attachmentsNode.scrollHeight,
        behavior: "smooth",
      }),
    );
    updateDetectedTarget();
  }

  function renderAttachments() {
    attachmentsNode.hidden = session.files.length === 0;
    attachmentsNode.innerHTML = session.files
      .map(
        (item, index) => `
          <div class="ocr-attachment">
            <img src="${escapeHtml(item.previewUrl)}"
              alt="第${index + 1}张待发送截图">
            <div>
              <strong>${index + 1}. ${escapeHtml(item.file.name || "粘贴的截图")}</strong>
              <span>${formatFileSize(item.file.size)}</span>
            </div>
            <button class="ocr-attachment-remove" type="button"
              data-remove-attachment="${escapeHtml(item.id)}"
              aria-label="移除第${index + 1}张图片">×</button>
          </div>`,
      )
      .join("");
  }

  function removeAttachment(id) {
    if (isBusy) return;
    const index = session.files.findIndex((item) => item.id === id);
    if (index < 0) return;
    URL.revokeObjectURL(session.files[index].previewUrl);
    session.files.splice(index, 1);
    renderAttachments();
    emptyNode.hidden = session.files.length > 0;
    sendButton.disabled = session.files.length === 0;
    sendButton.textContent =
      session.files.length > 1
        ? `发送 (${session.files.length})`
        : "发送";
    setProgress(
      session.files.length
        ? `已添加 ${session.files.length} 张图片，点击发送开始识别`
        : "等待粘贴图片",
      0,
    );
  }

  async function sendImage() {
    if (session.files.length === 0 || isBusy) return;
    const fileItems = session.files.slice();
    resetResults();
    session.target = resolveTarget(session.explicitInput);
    if (
      fileItems.length > 1 &&
      session.target?.type === "field"
    ) {
      session.target = groupTargetForSection(
        session.target.input.closest(".sheet-section"),
      );
    }
    if (!isVisible(inlinePanel)) {
      inlinePanel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    detectedTarget.textContent = session.target
      ? `${session.target.label} · ${session.target.type === "field" ? "单字段" : "整组"}`
      : "未找到输入位置";
    if (!session.target || session.target.inputs.length === 0) {
      setProgress("当前页面没有可填入的输入项", 0);
      return;
    }

    try {
      isBusy = true;
      browseButton.disabled = true;
      sendButton.disabled = true;
      sendButton.classList.add("is-loading");
      const worker = await getWorker();
      await worker.setParameters({
        tessedit_char_whitelist: "0123456789.,%-+",
        tessedit_pageseg_mode:
          session.target?.type === "field"
            ? window.Tesseract.PSM.SINGLE_LINE
            : window.Tesseract.PSM.SPARSE_TEXT,
        preserve_interword_spaces: "1",
      });

      const allCandidates = [];
      const textParts = [];
      let imageErrorCount = 0;
      for (let index = 0; index < fileItems.length; index += 1) {
        const item = fileItems[index];
        setProgress(
          `正在识别第 ${index + 1} / ${fileItems.length} 张图片`,
          0.06 + (index / fileItems.length) * 0.82,
        );
        try {
          const processed = await preprocessImage(item.file);
          let result = await worker.recognize(processed);
          let text = normalizeRecognizedText(result.data.text || "");
          let candidates = extractNumericCandidates(text);
          if (candidates.length === 0) {
            result = await worker.recognize(item.file);
            text = normalizeRecognizedText(result.data.text || "");
            candidates = extractNumericCandidates(text);
          }
          textParts.push(`【图片 ${index + 1}】\n${text || "（无文本）"}`);
          allCandidates.push(...candidates);
        } catch (imageError) {
          imageErrorCount += 1;
          console.error(`第 ${index + 1} 张图片识别失败`, imageError);
          textParts.push(`【图片 ${index + 1}】识别失败`);
        }
      }

      session.recognizedText = textParts.join("\n\n");
      session.candidates =
        session.target?.type === "field"
          ? deduplicateCandidates(allCandidates)
          : allCandidates;
      setProgress(
        session.candidates.length
          ? `识别完成，共找到 ${session.candidates.length} 个数字`
          : imageErrorCount
            ? `${imageErrorCount} 张图片识别失败`
            : "未识别出数字",
        1,
      );
      renderResults();
      if (session.target.type === "field") {
        if (session.candidates.length === 1) {
          clearAttachment(true);
          setProgress(
            `发送成功，已填入：${session.target.label}`,
            1,
          );
        } else {
          clearAttachment(true);
          setProgress(
            session.candidates.length
              ? "发送成功，识别到多个数字，请选择一个"
              : "发送成功，但图片中没有识别到数字",
            1,
          );
        }
      } else if (session.mappings.length > 0) {
        applyAllMappings();
        clearAttachment(true);
        setProgress(
          `发送成功，已自动填入 ${session.mappings.length} 项`,
          1,
        );
      } else {
        clearAttachment(true);
        setProgress("发送成功，但图片中没有识别到数字", 0);
      }
    } catch (error) {
      console.error(error);
      workerPromise = null;
      const fileMode = window.location.protocol === "file:";
      setProgress(
        fileMode
          ? "请通过“启动测算台.bat”打开后再识别"
          : "识别失败，请缩小截图范围后重试",
        0,
      );
      resultSummary.textContent =
        fileMode
          ? "本地文件模式限制 OCR 加载"
          : error.message || "OCR 识别失败";
      resultsNode.hidden = false;
    } finally {
      isBusy = false;
      browseButton.disabled = false;
      sendButton.classList.remove("is-loading");
      sendButton.disabled = session.files.length === 0;
      sendButton.textContent =
        session.files.length > 1
          ? `发送 (${session.files.length})`
          : "发送";
    }
  }

  function formatFileSize(size) {
    if (!Number.isFinite(size) || size <= 0) return "图片";
    if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  }

  async function preprocessImage(file) {
    const bitmap = await createImageBitmap(file);
    const maxWidth = 2400;
    const scale = Math.min(3, Math.max(1, 1400 / bitmap.width));
    const width = Math.min(maxWidth, Math.round(bitmap.width * scale));
    const height = Math.round((bitmap.height * width) / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const pixels = image.data;
    const luminance = new Uint8Array(width * height);
    let min = 255;
    let max = 0;

    for (let index = 0; index < pixels.length; index += 4) {
      const value = Math.round(
        pixels[index] * 0.299 +
          pixels[index + 1] * 0.587 +
          pixels[index + 2] * 0.114,
      );
      luminance[index / 4] = value;
      if (value < min) min = value;
      if (value > max) max = value;
    }

    const threshold = Math.max(70, Math.min(205, (min + max) / 2));
    for (let index = 0; index < pixels.length; index += 4) {
      const normalized =
        max > min
          ? ((luminance[index / 4] - min) / (max - min)) * 255
          : luminance[index / 4];
      const value = normalized >= threshold ? 255 : 0;
      pixels[index] = value;
      pixels[index + 1] = value;
      pixels[index + 2] = value;
      pixels[index + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    bitmap.close?.();

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("无法处理图片")),
        "image/png",
      );
    });
  }

  async function getWorker() {
    if (!window.Tesseract) throw new Error("OCR 组件未加载");
    if (!workerPromise) {
      const base = new URL("vendor/tesseract/", window.location.href);
      const corePath = new URL(".", base).href.replace(/\/$/, "");
      workerPromise = window.Tesseract.createWorker("eng", 1, {
        workerPath: new URL("worker.min.js", base).href,
        corePath,
        langPath: new URL("lang", base).href,
        logger: (message) => {
          const progress =
            message.progress > 0 && message.progress < 1
              ? 0.05 + message.progress * 0.24
              : 0.03;
          const labels = {
            "loading tesseract core": "正在加载识别引擎",
            "initializing tesseract": "正在初始化识别引擎",
            "loading language traineddata": "正在加载数字识别模型",
            "initializing api": "正在准备识别",
            "recognizing text": "正在识别图片中的数字",
          };
          setProgress(labels[message.status] || "正在准备识别", progress);
        },
      });
    }
    return workerPromise;
  }

  function normalizeRecognizedText(text) {
    return text
      .replace(/[，]/g, ",")
      .replace(/[。]/g, ".")
      .replace(/[−–—]/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractNumericCandidates(text) {
    const candidates = [];
    const regex =
      /([+-]?\d[\d,]*(?:\.\d+)?)\s*(亿元|万元|亿|万|千元|千|元|%)?/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const raw = match[1].replace(/[\s,]/g, "");
      if (!raw || raw === "-" || raw === ".") continue;
      let value = Number(raw);
      if (!Number.isFinite(value)) continue;
      const unit = match[2] || "";
      if (unit === "亿" || unit === "亿元") value *= 100000000;
      if (unit === "万" || unit === "万元") value *= 10000;
      if (unit === "千" || unit === "千元") value *= 1000;
      const evidenceStart = Math.max(0, match.index - 12);
      const evidenceEnd = Math.min(text.length, regex.lastIndex + 8);
      candidates.push({
        value: Math.abs(value),
        valueText: formatEditableValue(Math.abs(value)),
        original: `${raw}${unit}`,
        unit,
        context: text.slice(evidenceStart, evidenceEnd).trim(),
        confidence: estimateCandidateConfidence(raw, unit),
      });
    }
    return candidates;
  }

  function estimateCandidateConfidence(raw, unit) {
    let confidence = 78;
    if (raw.includes(".")) confidence -= 2;
    if (raw.length >= 4) confidence += 6;
    if (raw.length > 12) confidence -= 20;
    if (unit) confidence += 4;
    return Math.max(35, Math.min(96, confidence));
  }

  function formatEditableValue(value) {
    return Number.isInteger(value)
      ? String(value)
      : String(Number(value.toFixed(4)));
  }

  function deduplicateCandidates(candidates) {
    const seen = new Set();
    return candidates.filter((candidate) => {
      if (seen.has(candidate.valueText)) return false;
      seen.add(candidate.valueText);
      return true;
    });
  }

  function renderResults() {
    resultsNode.hidden = false;
    rawTextNode.textContent = session.recognizedText || "（无文本）";
    const candidates = session.candidates;
    resultSummary.textContent = candidates.length
      ? session.target?.type === "group"
        ? `${candidates.length} 个数字，将按当前步骤输入顺序匹配`
        : `${candidates.length} 个数字`
      : "未识别到数字";

    if (session.target?.type === "group") {
      renderGroupMapping();
      return;
    }

    candidatesNode.innerHTML = candidates
      .map(
        (candidate, index) => `
          <button class="ocr-candidate" type="button"
            data-candidate-index="${index}">
            <strong>${escapeHtml(candidate.valueText)}</strong>
            <span>${escapeHtml(candidate.original)} · 参考${candidate.confidence}%</span>
            <small>${escapeHtml(candidate.context)}</small>
          </button>`,
      )
      .join("");

    if (candidates.length === 1 && session.target?.input) {
      applyValueToInput(session.target.input, candidates[0].valueText);
      setProgress(
        `识别完成，已填入：${session.target.label}`,
        1,
      );
    } else if (candidates.length > 1) {
      setProgress("识别到多个数字，请点选正确结果", 1);
    }
  }

  function renderGroupMapping() {
    const targets = session.target?.inputs || [];
    session.mappings = session.candidates
      .slice(0, targets.length)
      .map((candidate, index) => ({
        input: targets[index],
        candidate,
      }));
    mappingNode.innerHTML = session.mappings
      .map(
        (mapping, index) => `
          <label class="ocr-mapping-row">
            <span>${index + 1}. ${escapeHtml(getInputLabel(mapping.input))}</span>
            <input type="number" data-mapping-index="${index}"
              value="${escapeHtml(mapping.candidate.valueText)}"
              aria-label="${escapeHtml(getInputLabel(mapping.input))}识别值">
          </label>`,
      )
      .join("");
    applyAllButton.hidden = session.mappings.length === 0;
    if (session.candidates.length > targets.length) {
      resultSummary.textContent += `；仅有前 ${targets.length} 个可匹配`;
    }
  }

  function applyValueToInput(input, value) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.classList.add("is-ocr-filled");
    window.setTimeout(() => input.classList.remove("is-ocr-filled"), 1600);
    input.focus({ preventScroll: true });
  }

  function applyAllMappings() {
    session.mappings.forEach((mapping, index) => {
      const editor = mappingNode.querySelector(
        `[data-mapping-index="${index}"]`,
      );
      applyValueToInput(
        mapping.input,
        editor ? editor.value : mapping.candidate.valueText,
      );
    });
    setProgress(`已按顺序填入 ${session.mappings.length} 项`, 1);
  }

  function handlePaste(event) {
    if (inlinePanel.hidden) return;
    const items = Array.from(event.clipboardData?.items || []);
    const imageFiles = items
      .filter((item) => item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (imageFiles.length === 0) return;
    event.preventDefault();
    const pasteInput =
      event.target.closest?.("[data-path]") || hoveredInput || null;
    attachFiles(imageFiles, pasteInput);
  }

  function handleDrop(event) {
    event.preventDefault();
    dropMask.classList.remove("is-visible");
    const files = Array.from(event.dataTransfer?.files || []).filter((item) =>
      item.type.startsWith("image/"),
    );
    if (files.length) attachFiles(files);
  }

  let targetFrame = 0;
  function scheduleTargetUpdate(input, section) {
    if (input !== undefined) hoveredInput = input;
    if (section !== undefined) hoveredSection = section;
    window.cancelAnimationFrame(targetFrame);
    targetFrame = window.requestAnimationFrame(updateDetectedTarget);
  }

  document.addEventListener("paste", handlePaste);
  document.addEventListener(
    "pointerover",
    (event) => {
      const input = event.target.closest?.("[data-path]") || null;
      const section = event.target.closest?.(".sheet-section") || null;
      scheduleTargetUpdate(input, section);
    },
    { passive: true },
  );
  window.addEventListener("scroll", updateDetectedTarget, { passive: true });
  document.addEventListener("focusin", updateDetectedTarget);

  pasteZone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    dropMask.classList.add("is-visible");
  });
  pasteZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropMask.classList.add("is-visible");
  });
  pasteZone.addEventListener("dragleave", (event) => {
    if (!pasteZone.contains(event.relatedTarget)) {
      dropMask.classList.remove("is-visible");
    }
  });
  pasteZone.addEventListener("drop", handleDrop);
  browseButton.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    const files = Array.from(fileInput.files || []);
    if (files.length) attachFiles(files);
    fileInput.value = "";
  });
  attachmentsNode.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-attachment]");
    if (button) removeAttachment(button.dataset.removeAttachment);
  });
  sendButton.addEventListener("click", sendImage);
  candidatesNode.addEventListener("click", (event) => {
    const button = event.target.closest("[data-candidate-index]");
    if (!button) return;
    const candidate = session.candidates[Number(button.dataset.candidateIndex)];
    if (candidate && session.target?.input) {
      applyValueToInput(session.target.input, candidate.valueText);
      setProgress(
        `已填入 ${session.target.label}：${candidate.valueText}`,
        1,
      );
    }
  });
  applyAllButton.addEventListener("click", applyAllMappings);
  targetSelect.addEventListener("change", updateDetectedTarget);

  window.LowCarbonOCR = {
    refreshTargets,
    clear: () => resetRecognition(false),
  };

  window.requestAnimationFrame(() => {
    refreshTargets();
    pasteZone.focus({ preventScroll: true });
  });
})();
