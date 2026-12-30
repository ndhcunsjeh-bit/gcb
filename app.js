(function () {
  "use strict";

  const Model = window.LowCarbonModel;
  const STORAGE_KEY = "low-carbon-operations-calculator-v1";
  const DEPARTMENTS = [
    { key: "overview", label: "总经办", short: "总" },
    { key: "procurement", label: "采购部", short: "采" },
    { key: "production", label: "生产研发部", short: "产" },
    { key: "market", label: "市场部", short: "市" },
    { key: "logistics", label: "物流部", short: "物" },
    { key: "hr", label: "人力资源部", short: "人" },
    { key: "finance", label: "财务部", short: "财" },
    { key: "carbon", label: "碳管理部", short: "碳" },
  ];
  let state = loadState();
  let project = Model.calculateProject(state);
  let activeQuarter = 1;
  let activeView = "calculator";
  let activeDepartment = "overview";
  let saveTimer = null;

  const elements = {
    companyName: document.getElementById("companyName"),
    quarterTabs: document.getElementById("quarterTabs"),
    viewTabs: document.getElementById("viewTabs"),
    departmentTabs: document.getElementById("departmentTabs"),
    content: document.getElementById("content"),
    saveStatus: document.getElementById("saveStatus"),
    topMetrics: document.getElementById("topMetrics"),
    ocrInline: document.getElementById("ocrInline"),
  };

  function loadState() {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) return Model.normalizeState(JSON.parse(saved));
    } catch (error) {
      console.warn("无法读取本地草稿，将使用示例数据。", error);
    }
    return Model.createDefaultState();
  }

  function persist() {
    window.clearTimeout(saveTimer);
    elements.saveStatus.textContent = "正在保存…";
    saveTimer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        elements.saveStatus.textContent = "草稿已保存";
      } catch (error) {
        elements.saveStatus.textContent = "本地保存失败";
        console.warn(error);
      }
    }, 220);
    window.SharedWorkspace?.localChanged(state);
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function numberInput(path, value, options) {
    const settings = options || {};
    const min = settings.min === undefined ? 0 : settings.min;
    const step = settings.step === undefined ? 1 : settings.step;
    const label = settings.label || "输入值";
    return `<input class="sheet-input" type="number" inputmode="decimal"
      data-path="${escapeHtml(path)}"
      value="${escapeHtml(value)}"
      min="${escapeHtml(min)}"
      step="${escapeHtml(step)}"
      aria-label="${escapeHtml(label)}">`;
  }

  function money(value, decimals) {
    return Model.formatMoney(value, decimals);
  }

  function wan(value, decimals) {
    return Model.formatWan(value, decimals);
  }

  function count(value) {
    return Model.formatCount(value);
  }

  function quarterIndex() {
    return Math.max(0, activeQuarter - 1);
  }

  function currentResult() {
    return activeQuarter === 0
      ? null
      : project.results[quarterIndex()];
  }

  function render() {
    elements.companyName.textContent = state.settings.companyName || "低碳运营模拟企业";
    renderQuarterTabs();
    renderViewTabs();
    renderDepartmentTabs();
    renderTopMetrics();
    if (activeView === "calculator") {
      elements.content.innerHTML =
        activeQuarter === 0 ? renderSetupView() : renderCalculatorView();
    } else if (activeView === "projection") {
      elements.content.innerHTML = renderProjectionView();
    } else {
      elements.content.innerHTML = renderRulesView();
    }
    elements.ocrInline.hidden = activeView !== "calculator";
    elements.departmentTabs.hidden = activeView !== "calculator";
    window.LowCarbonOCR?.refreshTargets();
  }

  function renderQuarterTabs() {
    elements.quarterTabs.innerHTML = Array.from(
      { length: Model.QUARTER_COUNT + 1 },
      (_, quarter) => `
        <button class="quarter-tab ${activeQuarter === quarter ? "is-active" : ""}"
          data-quarter="${quarter}" type="button">
          ${quarter === 0 ? "第0季筹备" : `第${quarter}季`}
        </button>`,
    ).join("");
  }

  function renderViewTabs() {
    const tabs = [
      ["calculator", "本季测算"],
      ["projection", "八季预测"],
      ["rules", "规则口径"],
    ];
    elements.viewTabs.innerHTML = tabs
      .map(
        ([key, label]) => `
          <button class="view-tab ${activeView === key ? "is-active" : ""}"
            data-view="${key}" type="button">${label}</button>`,
      )
      .join("");
  }

  function renderDepartmentTabs() {
    const effectiveDepartment =
      activeQuarter === 0 ? "overview" : activeDepartment;
    const departmentButtons = DEPARTMENTS.map(
      (department) => `
        <button class="department-tab ${effectiveDepartment === department.key ? "is-active" : ""}"
          type="button"
          data-department="${department.key}"
          ${activeQuarter === 0 && department.key !== "overview" ? "disabled" : ""}>
          <span>${escapeHtml(department.short)}</span>
          <strong>${escapeHtml(department.label)}</strong>
        </button>`,
    ).join("");
    const quarterOptions = Array.from(
      { length: Model.QUARTER_COUNT + 1 },
      (_, quarter) => `
        <option value="${quarter}" ${activeQuarter === quarter ? "selected" : ""}>
          ${quarter === 0 ? "第0季筹备" : `第${quarter}季`}
        </option>`,
    ).join("");
    elements.departmentTabs.innerHTML = `
      <div class="department-tab-scroll">${departmentButtons}</div>
      <label class="quarter-picker">
        <span>选择季度</span>
        <select data-quarter-select aria-label="快速选择季度">
          ${quarterOptions}
        </select>
      </label>
    `;
  }

  function renderTopMetrics() {
    if (activeQuarter === 0) {
      const setup = project.setup;
      elements.topMetrics.innerHTML = [
        metricCard("第0季筹备预算", wan(setup.totalBudget), "含采购、产线、研发、人员", emphasisClass(setup.overBudget)),
        metricCard("筹备上限余额", wan(setup.capRemaining), `上限 ${wan(setup.budgetCap)}`, setup.overBudget ? "is-danger" : "is-good"),
        metricCard("进入第1季现金", wan(setup.remainingCash), "筹备支出后的现金", ""),
        metricCard("初始可用原材料", count(setup.rawQty), "单位", ""),
      ].join("");
      return;
    }

    const result = currentResult();
    if (!result) return;
    elements.topMetrics.innerHTML = [
      metricCard("本季采购预算", wan(result.budgets.procurementBudget), "含原料、产线、低碳与碳资产", "is-blue"),
      metricCard("本季总现金支出", wan(result.cashFlow.cashOutflow), "含经营、税费与偿还", result.cashFlow.newAbnormalLiability > 0 ? "is-danger" : ""),
      metricCard("实际生产量", count(result.production.actual), `计划 ${count(result.production.plan)}`, result.production.deviation >= 10 ? "is-warning" : "is-good"),
      metricCard("预计净利润", wan(result.incomeStatement.netProfit), "按当前预计销量", result.incomeStatement.netProfit < 0 ? "is-danger" : "is-good"),
      metricCard("期末现金", wan(result.cashFlow.endingCash), result.cashFlow.newAbnormalLiability > 0 ? `非正常负债 ${wan(result.cashFlow.newAbnormalLiability)}` : "未触发非正常负债", result.cashFlow.newAbnormalLiability > 0 ? "is-danger" : "is-good"),
      metricCard("碳履约缺口", Model.formatCarbon(result.carbon.unsettled), `免费配额 ${count(result.carbon.freeAllocation)}`, result.carbon.unsettled > 0.5 ? "is-danger" : "is-good"),
    ].join("");
  }

  function metricCard(label, value, note, className) {
    return `<article class="metric-card ${className || ""}">
      <span class="metric-label">${escapeHtml(label)}</span>
      <strong class="metric-value">${escapeHtml(value)}</strong>
      <span class="metric-note">${escapeHtml(note)}</span>
    </article>`;
  }

  function emphasisClass(active) {
    return active ? "is-danger" : "";
  }

  function renderSetupView() {
    const setup = project.setup;
    return `
      <div class="sheet-title-row">
        <div>
          <p class="eyebrow">SETUP · QUARTER 0</p>
          <h2>公司筹建预算</h2>
          <p>第0季不能贷款。生产线、原材料、员工工资、招聘培训与研发投入合计不得超过 ${wan(state.settings.setupBudgetCap)}。</p>
        </div>
        <span class="status-stamp ${setup.overBudget ? "is-danger" : "is-good"}">
          ${setup.overBudget ? "预算超限" : "预算可用"}
        </span>
      </div>

      <div class="workspace-grid setup-grid">
        <div class="sheet-stack">
          ${section("采购部决策", "第0季原材料单价固定为 1.5 元；生产线下一季启用。", `
            ${inputRow("生产线采购数量", "setup.linePurchase", state.setup.linePurchase, 1, "每条固定资产 50 万 + 订购费 10 万", money(setup.lineCost))}
            ${inputRow("原材料采购数量", "setup.rawQty", state.setup.rawQty, 1000, "第0季单价 1.5 元 / 单位", money(setup.rawCost))}
            ${inputRow("原材料单价", "setup.rawPrice", state.setup.rawPrice, 0.01, "规则固定值", "1.50 元")}
          `)}
          ${section("生产研发与人事", "新招聘技术与市场人员经过第0季后，可在第1季正式上岗。", `
            ${inputRow("研发投入", "setup.rnd", state.setup.rnd, 10000, "规则要求至少 50 万", money(setup.rnd))}
            ${inputRow("招聘技术工人", "setup.hireTechnicians", state.setup.hireTechnicians, 1, "每条产线至少 3 人", count(state.setup.hireTechnicians) + " 人")}
            ${inputRow("招聘市场人员", "setup.hireSalesStaff", state.setup.hireSalesStaff, 1, "每 10 万预计销量约需 1 人", count(state.setup.hireSalesStaff) + " 人")}
            ${inputRow("其他筹备支出", "setup.otherSetupCost", state.setup.otherSetupCost, 10000, "仅用于预算预留", money(setup.otherSetupCost))}
          `)}
          ${renderSettingsPanel()}
        </div>
        <aside class="result-stack">
          ${renderSetupBudget(setup)}
          ${renderNextQuarterPanel()}
          ${renderWarnings(setup.warnings)}
        </aside>
      </div>
    `;
  }

  function renderSetupBudget(setup) {
    const rows = [
      ["生产线投资及订购费", setup.lineCost],
      ["原材料采购", setup.rawCost],
      ["研发投入", setup.rnd],
      ["招聘费", setup.hiringCost],
      ["培训费", setup.trainingCost],
      ["筹备期人员工资", setup.setupWages],
      ["其他筹备支出", setup.otherSetupCost],
    ];
    return `
      <section class="result-panel">
        <div class="result-panel-head">
          <div>
            <span class="panel-kicker">筹备预算表</span>
            <h3>${money(setup.totalBudget)}</h3>
          </div>
          <span class="result-badge ${setup.overBudget ? "danger" : "good"}">
            ${setup.overBudget ? "超出 " + wan(-setup.capRemaining) : "余 " + wan(setup.capRemaining)}
          </span>
        </div>
        <div class="budget-table">
          ${rows.map(([label, value]) => budgetRow(label, value)).join("")}
          ${budgetRow("筹备支出合计", setup.totalBudget, true)}
          ${budgetRow("筹备上限", setup.budgetCap, true)}
        </div>
        <div class="setup-summary">
          <div><span>第1季可用生产线</span><strong>${count(setup.lines)} 条</strong></div>
          <div><span>第1季基础产能</span><strong>${count(setup.capacity)}</strong></div>
          <div><span>第1季可用技术工人</span><strong>${count(setup.technicians)} 人</strong></div>
          <div><span>第1季可用市场人员</span><strong>${count(setup.salesStaff)} 人</strong></div>
          <div><span>筹备后现金</span><strong>${money(setup.remainingCash)}</strong></div>
        </div>
      </section>
    `;
  }

  function renderCalculatorView() {
    const qIndex = quarterIndex();
    const q = state.quarters[qIndex];
    const result = currentResult();
    const department =
      DEPARTMENTS.find((item) => item.key === activeDepartment) ||
      DEPARTMENTS[0];
    const procurementSection = section(
      "采购部决策",
      "采购预算会随数量、价格及生产线投资上限同步变化。",
      `
        ${inputRow("正常原材料采购量", `quarters.${qIndex}.normalRawQty`, q.normalRawQty, 1000, "下一季进入可用库存", `<span data-live="normalRawPurchaseCash">${money(result.rawMaterials.normalPurchaseCash)}</span>`)}
        ${inputRow("本期原料价格", `quarters.${qIndex}.rawPrice`, q.rawPrice, 0.01, "按平台当期行情填写", `<span data-live="rawOrderFee">${money(result.rawMaterials.orderFee)} 订购费</span>`)}
        ${inputRow("非正常急采量", `quarters.${qIndex}.urgentRawQty`, q.urgentRawQty, 1000, "当季可用；按（本期价 + 1 元）/ 单位付款", `<span data-live="urgentRawPurchaseCash">${money(result.rawMaterials.urgentPurchaseCash)}</span>`)}
        ${staticRow("本季采购原料可生产", `<span data-live-purchased-production>${count(Math.floor((result.rawMaterials.normalOrderQty + result.rawMaterials.urgentQty) / Model.MATERIALS_PER_PRODUCT))} 个</span>`, "按正常采购与急采合计 ÷ 1.35")}
        ${staticRow("采购后总原材料量", `<span data-live-post-purchase-raw>${count(result.rawMaterials.endingQty)}</span>`, "当前生产结算后的库存 + 本季正常采购")}
        ${staticRow("采购后总原料可生产", `<span data-live-post-purchase-production>${count(Math.floor(result.rawMaterials.endingQty / Model.MATERIALS_PER_PRODUCT))} 个</span>`, "采购结算后下季总原材料量 ÷ 1.35，向下取整")}
        ${inputRow("生产线采购数量", `quarters.${qIndex}.linePurchase`, q.linePurchase, 1, "50 万 / 条 + 10 万订购费；下一季启用", `<span data-live="linePurchaseCost">${money(result.cashFlow.lineInvestment + result.budgets.lineOrderCost)}</span>`)}
        ${staticRow("节能降碳改造生产线数", `<span data-live-retrofit-count>${count(result.production.retrofitCount)} 条</span>`, `在生产研发部勾选改造线路；单线 10 万，预计 ${money(result.budgets.retrofit)}`)}
      `,
    );
    const productionSection = section(
      "生产研发部决策",
      "实际产量受计划、熟练技工、产能和原料库存共同限制。",
      `
        ${inputRow("生产计划量", `quarters.${qIndex}.productionPlan`, q.productionPlan, 1000, "计划与实际相差 ≥ 10 会扣 1 分", `<span data-live="actualProduction">${count(result.production.actual)} / ${count(result.production.max)}</span>`)}
        ${inputRow("研发投入", `quarters.${qIndex}.rnd`, q.rnd, 10000, "20% 本季生效，80% 下一季生效", money(q.rnd))}
        ${staticRow("可用生产线 / 产能", `<span data-live-line-summary>${count(result.lines.staffed)} / ${count(result.lines.enabled)} 条启用 · ${count(result.capacity.staffed)}</span>`, "自动")}
        ${staticRow("最大可生产量", `<span data-live-production-max>${count(result.production.max)}</span>`, "自动")}
        ${renderProductionLinePanel(qIndex, q, result)}
      `,
    );
    const marketSection = renderMarketSection(qIndex, q, result);
    const logisticsSection = renderLogisticsSection(qIndex, q, result);
    const humanResourcesSection = section(
      "人力资源部决策",
      "新招人员本季培训，下一季转为正式员工；解聘立即发生。",
      `
        ${inputRow("新招技术工人", `quarters.${qIndex}.hireTechnicians`, q.hireTechnicians, 1, "招聘费 500 + 培训费 1,000 + 季薪 3,750", `<span data-live="techEnding">${count(result.humanResources.endingTechnicians)} 人</span>`)}
        ${inputRow("解聘技术工人", `quarters.${qIndex}.fireTechnicians`, q.fireTechnicians, 1, "一次性安置费 5,000 / 人", `<span data-live="activeTech">${count(result.technicians.active)} 人在岗</span>`)}
        ${inputRow("新招市场人员", `quarters.${qIndex}.hireSalesStaff`, q.hireSalesStaff, 1, "招聘费 500 + 培训费 1,000 + 季薪 4,500", `<span data-live="salesStaffEnding">${count(result.humanResources.endingSalesStaff)} 人</span>`)}
        ${inputRow("解聘市场人员", `quarters.${qIndex}.fireSalesStaff`, q.fireSalesStaff, 1, "一次性安置费 6,000 / 人", `<span data-live="activeSalesStaff">${count(result.humanResources.activeSalesStaff)} 人在岗</span>`)}
        ${staticRow("本季人力预算", money(result.humanResources.total), "含工资、招聘、培训、安置")}
      `,
    );
    const financeSection = section(
      "财务部决策",
      "借款与还款不能同时发生；当季销售收入的 50% 可在本季使用。",
      `
        ${inputRow("本季正常借款", `quarters.${qIndex}.loan`, q.loan, 10000, "季初到账，可直接使用", `<span data-live="cashGap">${money(result.cashFlow.cashGapBeforeLoan)} 缺口</span>`)}
        ${inputRow("本季还款", `quarters.${qIndex}.repay`, q.repay, 10000, "只能从账面剩余现金支付", `<span data-live="liability">${money(result.cashFlow.endingLiability)}</span>`)}
        ${inputRow("红利发放", `quarters.${qIndex}.dividend`, q.dividend, 10000, "所有者权益须超过 800 万", money(q.dividend))}
      `,
    );
    const carbonSection = renderCarbonSection(qIndex, q, result);
    const departmentSections = {
      procurement: procurementSection,
      production: productionSection,
      market: marketSection,
      logistics: logisticsSection,
      hr: humanResourcesSection,
      finance: financeSection,
      carbon: carbonSection,
    };
    const departmentDescriptions = {
      overview: "汇总本季采购预算、生产、利润、现金与碳履约风险，并快速进入各部门。",
      procurement: "填写原料、生产线及低碳改造采购，查看采购预算和现金影响。",
      production: "填写生产计划，分配各生产线产量并核对原料和碳排放。",
      market: "填写各市场售价、预计销量与营销投入；投放量由物流部决定。",
      logistics: "决定东、西、南、北市场投放量，并安排市场间紧急调拨。",
      hr: "处理技术工人和市场人员的招聘、培训、解聘与工资。",
      finance: "填写借款、还款和分红，查看利润、现金及负债结果。",
      carbon: "填写碳排放参数和 CEA/CCER 采购，查看履约缺口。",
    };
    const leftContent =
      activeDepartment === "overview"
        ? renderOverviewDepartment(result, qIndex)
        : departmentSections[activeDepartment] || "";
    return `
      <div class="sheet-title-row department-heading">
        <div>
          <p class="eyebrow">DEPARTMENT DECISION · QUARTER ${activeQuarter}</p>
          <h2>第${activeQuarter}季 · ${escapeHtml(department.label)}</h2>
          <p>${escapeHtml(departmentDescriptions[activeDepartment])}</p>
        </div>
        <div class="period-ribbon">
          <span>期初现金</span>
          <strong>${wan(result.opening.cash)}</strong>
        </div>
      </div>

      <div class="workspace-grid department-workspace">
        <div class="sheet-stack">
          ${leftContent}
        </div>
        <aside class="result-stack">
          ${renderDepartmentResults(result)}
          ${renderNextQuarterPanel()}
          ${renderWarnings(result.warnings)}
          ${activeDepartment === "overview" ? renderActions() : ""}
        </aside>
      </div>
    `;
  }

  function renderOverviewDepartment(result, qIndex) {
    return `
      <section class="sheet-section department-overview-sheet">
        <div class="section-head">
          <div><h3>总经办汇总</h3><p>跨部门结果汇总与快速入口。</p></div>
          <span>MANAGEMENT VIEW</span>
        </div>
        <div class="department-kpi-grid">
          <div><span>本季采购预算</span><strong>${money(result.budgets.procurementBudget)}</strong></div>
          <div><span>实际生产量</span><strong>${count(result.production.actual)}</strong></div>
          <div><span>预计净利润</span><strong>${money(result.incomeStatement.netProfit)}</strong></div>
          <div><span>期末现金</span><strong>${money(result.cashFlow.endingCash)}</strong></div>
          <div><span>期末负债</span><strong>${money(result.cashFlow.endingLiability)}</strong></div>
          <div><span>碳履约缺口</span><strong>${Model.formatCarbon(result.carbon.unsettled)}</strong></div>
        </div>
        <div class="department-jump-grid">
          ${DEPARTMENTS.filter((item) => item.key !== "overview")
            .map(
              (item) => `
                <button type="button" data-department="${item.key}">
                  <span>${escapeHtml(item.short)}</span>
                  <strong>${escapeHtml(item.label)}</strong>
                </button>`,
            )
            .join("")}
        </div>
        ${renderSettingsPanel()}
      </section>
    `;
  }

  function renderDepartmentResults(result) {
    if (activeDepartment === "procurement") {
      return renderBudgetPanel(result);
    }
    if (activeDepartment === "logistics") {
      return `
        <section class="result-panel department-result-panel">
          <div class="result-panel-head compact">
            <div><span class="panel-kicker">物流结果</span><h3>${money(result.markets.transferCost)}</h3></div>
            <span class="result-badge blue">紧急调拨费用</span>
          </div>
          <div class="result-list">
            ${resultLine("计划生产量", count(result.production.plan))}
            ${resultLine("已分配投放量", count(result.markets.allocation))}
            ${resultLine(
              result.markets.allocation > result.production.plan
                ? "超出计划量"
                : "未分配数量",
              count(
                Math.abs(
                  result.production.plan - result.markets.allocation,
                ),
              ),
            )}
            ${resultLine("运输费用", money(result.markets.transportCost))}
            ${resultLine("紧急调拨费用", money(result.markets.transferCost))}
            ${resultLine("预计销量合计", count(result.markets.expectedSales))}
          </div>
        </section>
      `;
    }
    if (activeDepartment === "hr") {
      return `
        <section class="result-panel department-result-panel">
          <div class="result-panel-head compact">
            <div><span class="panel-kicker">人力结果</span><h3>${money(result.humanResources.total)}</h3></div>
            <span class="result-badge blue">本季人力预算</span>
          </div>
          <div class="result-list">
            ${resultLine("在岗技术工人", `${count(result.technicians.active)} 人`)}
            ${resultLine("在岗市场人员", `${count(result.humanResources.activeSalesStaff)} 人`)}
            ${resultLine("招聘与培训", money(result.humanResources.recruitmentCost + result.humanResources.trainingCost))}
            ${resultLine("工资", money(result.humanResources.salaryCost))}
            ${resultLine("解聘安置", money(result.humanResources.severanceCost))}
          </div>
        </section>
      `;
    }
    if (activeDepartment === "carbon") {
      return `
        <section class="result-panel department-result-panel">
          <div class="result-panel-head compact">
            <div><span class="panel-kicker">碳履约结果</span><h3>${Model.formatCarbon(result.carbon.unsettled)}</h3></div>
            <span class="result-badge ${result.carbon.unsettled > 0.5 ? "danger" : "good"}">履约缺口</span>
          </div>
          <div class="result-list">
            ${resultLine("实际碳排放", Model.formatCarbon(result.carbon.emissions))}
            ${resultLine("免费配额", count(result.carbon.freeAllocation))}
            ${resultLine("CCER 可抵销量", Model.formatCarbon(result.carbon.ccerOffsetLimit))}
            ${resultLine("CEA / CCER 采购", money(result.carbon.ceaSpend + result.carbon.ccerSpend))}
          </div>
        </section>
      `;
    }
    return renderOperatingPanel(result);
  }

  function section(title, note, body) {
    return `
      <section class="sheet-section">
        <div class="section-head">
          <div><h3>${escapeHtml(title)}</h3><p>${note}</p></div>
          <span>INPUT → CALC</span>
        </div>
        <div class="decision-table">${body}</div>
      </section>
    `;
  }

  function inputRow(label, path, value, step, note, resultHtml) {
    return `
      <div class="decision-row">
        <div class="row-label">
          <span>${escapeHtml(label)}</span>
          <small>${escapeHtml(note)}</small>
        </div>
        ${numberInput(path, value, { step, label })}
        <div class="row-result">${resultHtml}</div>
      </div>
    `;
  }

  function staticRow(label, value, note) {
    return `
      <div class="decision-row is-static">
        <div class="row-label">
          <span>${escapeHtml(label)}</span>
          <small>${escapeHtml(note)}</small>
        </div>
        <div class="static-value">${value}</div>
        <div class="row-result">自动</div>
      </div>
    `;
  }

  function renderProductionLinePanel(qIndex, q, result) {
    const lines = [...(result.production.lineAllocations || [])].sort(
      (a, b) => b.id - a.id,
    );
    const openingCanProduce = Math.floor(
      result.rawMaterials.openingQty / Model.MATERIALS_PER_PRODUCT,
    );
    const afterPurchaseCanProduce = Math.floor(
      result.rawMaterials.endingQty / Model.MATERIALS_PER_PRODUCT,
    );
    const belowRawCapacity =
      result.production.plan > 0 &&
      result.production.plan <
        result.rawMaterials.openingQty / Model.MATERIALS_PER_PRODUCT - 0.5;
    return `
      <div class="production-details">
        <div class="production-details-head">
          <div>
            <h4>生产线明细与原料可生产量</h4>
            <p>勾选启用与需要改造的生产线；改造效果按 15% 降幅在下一季更新碳因子。</p>
          </div>
          <span data-live-enabled-lines>${count(result.lines.enabled)} 条启用 / ${count(result.lines.staffed)} 条可运行</span>
        </div>

        <div class="raw-resource-strip" data-live-raw-strip>
          <div><span>期初现有原材料</span><strong data-live-raw-opening>${count(result.rawMaterials.openingQty)}</strong></div>
          <div><span>期初库存可生产</span><strong data-live-raw-opening-products>${count(openingCanProduce)}</strong></div>
          <div><span>本季正常采购</span><strong data-live-raw-normal>${count(result.rawMaterials.normalOrderQty)}</strong></div>
          <div><span>本季非正常急采</span><strong data-live-raw-urgent>${count(result.rawMaterials.urgentQty)}</strong></div>
          <div><span>采购后下季可用原料</span><strong data-live-raw-ending>${count(result.rawMaterials.endingQty)}</strong></div>
          <div><span>采购后可生产</span><strong data-live-raw-ending-products>${count(afterPurchaseCanProduce)}</strong></div>
        </div>

        <div class="raw-surplus-note" data-live-raw-surplus ${belowRawCapacity ? "" : "hidden"}>
          <strong>计划产量低于期初原材料可生产量</strong>
          <span data-live-raw-surplus-detail>计划 ${count(result.production.plan)} 个，期初原料约可生产 ${count(openingCanProduce)} 个，请评估是否提高计划或减少下一季采购。</span>
        </div>

        <div class="allocation-rule-note">
          <strong data-live-allocation-rule>${escapeHtml(result.production.allocationRule.label)}</strong>
          <span data-live-allocation-rule-detail>${escapeHtml(result.production.allocationRule.detail)}</span>
        </div>

        <div class="table-scroll">
          <table class="line-production-table">
            <thead>
              <tr>
                <th>启用</th>
                <th>编号</th>
                <th>产能</th>
                <th>碳排放因子<br><small>吨/千个产品</small></th>
                <th>本季改造</th>
                <th>运行状态</th>
                <th>本季产量</th>
                <th>碳排放量<br><small>吨</small></th>
                <th>改造后下季因子</th>
              </tr>
            </thead>
            <tbody>
              ${lines
                .map(
                  (line) => {
                    const configuredIndex = q.productionLines.findIndex(
                      (item) => Number(item.id) === Number(line.id),
                    );
                    const lineIndex =
                      configuredIndex >= 0
                        ? configuredIndex
                        : Math.max(0, line.id - 1);
                    return `
                <tr class="${line.enabled ? "" : "is-disabled"}">
                  <td>
                    <input class="line-enabled-input" type="checkbox"
                      data-path="quarters.${qIndex}.productionLines.${lineIndex}.enabled"
                      ${line.enabled ? "checked" : ""}
                      aria-label="启用生产线${line.id}">
                  </td>
                  <th>${line.id}</th>
                  <td>${numberInput(`quarters.${qIndex}.productionLines.${lineIndex}.capacity`, Math.round(line.capacity), { step: 1, label: `生产线${line.id}产能` })}</td>
                  <td class="calc-cell" data-live-line-factor="${line.id}">${line.carbonFactor.toFixed(2)}</td>
                  <td>
                    <input class="line-enabled-input" type="checkbox"
                      data-path="quarters.${qIndex}.productionLines.${lineIndex}.retrofitting"
                      ${line.retrofitting ? "checked" : ""}
                      ${!line.canRetrofit && !line.retrofitting ? "disabled" : ""}
                      aria-label="本季改造生产线${line.id}"
                      title="${line.canRetrofit ? "单线改造费用 10 万，效果下一季生效" : "距上次改造不足 2 个季度"}">
                  </td>
                  <td class="calc-cell" data-live-line-status="${line.id}">${line.operating ? "运行" : !line.enabled ? "未启用" : !line.runnable ? "技工不足" : "待机"}</td>
                  <td class="calc-cell" data-live-line-production="${line.id}">${count(line.production)}</td>
                  <td class="calc-cell emissions-cell" data-live-line-emissions="${line.id}">${line.emissions.toFixed(3)}</td>
                  <td class="calc-cell next-factor-cell" data-live-line-next-factor="${line.id}">${(line.nextCarbonFactor ?? line.carbonFactor).toFixed(2)}</td>
                </tr>`;
                  },
                )
                .join("")}
            </tbody>
            <tfoot>
              <tr>
                <th colspan="6">合计</th>
                <td data-live-line-production-total>${count(result.production.actual)}</td>
                <td data-live-line-emissions-total>${result.production.emissions.toFixed(3)}</td>
                <td>—</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  }

  function renderMarketSection(qIndex, q, result) {
    return `
      <section class="sheet-section section-market">
        <div class="section-head">
          <div><h3>市场部决策</h3><p>价格区间 ${'\u005b'}5 元，9 元${'\u005d'}；各市场投放量请在物流部填写。</p></div>
          <span>4 MARKETS</span>
        </div>
        <div class="table-scroll">
          <table class="input-table">
            <thead>
              <tr><th>市场</th><th>单价</th><th>预计销量</th><th>营销投入</th><th>物流投放量</th><th>所需人员</th></tr>
            </thead>
            <tbody>
              ${q.markets
                .map(
                  (market, marketIndex) => `
                <tr>
                  <th>${escapeHtml(market.name)}部</th>
                  <td>${numberInput(`quarters.${qIndex}.markets.${marketIndex}.price`, market.price, { step: 0.1, label: market.name + "单价" })}</td>
                  <td>${numberInput(`quarters.${qIndex}.markets.${marketIndex}.expectedSales`, market.expectedSales, { step: 1000, label: market.name + "预计销量" })}</td>
                  <td>${numberInput(`quarters.${qIndex}.markets.${marketIndex}.marketing`, market.marketing, { step: 1000, label: market.name + "营销费用" })}</td>
                  <td class="calc-cell">${count(result.markets.details[marketIndex].allocation)}</td>
                  <td class="calc-cell">${count(result.markets.details[marketIndex].requiredStaff)} 人</td>
                </tr>`,
                )
                .join("")}
            </tbody>
            <tfoot>
              <tr>
                <th>合计</th>
                <td>—</td>
                <td>${count(result.markets.expectedSales)}</td>
                <td>${money(result.markets.marketingCost)}</td>
                <td>${count(result.markets.allocation)}</td>
                <td class="calc-cell">${count(result.markets.requiredStaff)} 人</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    `;
  }

  function renderLogisticsSection(qIndex, q, result) {
    const allocated = result.markets.allocation;
    const plan = result.production.plan;
    const remaining = plan - allocated;
    return `
      <section class="sheet-section section-logistics-plan">
        <div class="section-head">
          <div>
            <h3>产品投放计划</h3>
            <p>物流部决定各市场投放量；四个市场投放量合计应等于计划生产量。</p>
          </div>
          <span>LOGISTICS PLAN</span>
        </div>
        <div class="logistics-plan-body">
          <div class="logistics-plan-reference">
            <span>本季计划生产量</span>
            <strong data-live-logistics-plan>${count(plan)}</strong>
            <small>投放量由物流部填写</small>
          </div>
          <div class="market-allocation-grid">
            ${q.markets
              .map(
                (market, marketIndex) => `
                <label class="market-allocation-card">
                  <span>${escapeHtml(market.name)}部市场</span>
                  <div>
                    ${numberInput(`quarters.${qIndex}.markets.${marketIndex}.allocation`, market.allocation, { step: 1000, label: market.name + "部投放量" })}
                    <small>预计销量 ${count(result.markets.details[marketIndex].expectedSales)}</small>
                  </div>
                </label>`,
              )
              .join("")}
          </div>
          <div class="logistics-allocation-summary">
            <div><span>已分配投放量</span><strong data-live-logistics-allocated>${count(allocated)}</strong></div>
            <div><span>计划生产量</span><strong data-live-logistics-plan-summary>${count(plan)}</strong></div>
            <div class="${remaining === 0 ? "is-good" : "is-warning"}">
              <span data-live-logistics-remaining-label>${remaining >= 0 ? "尚未分配" : "超过计划"}</span>
              <strong data-live-logistics-remaining>${count(Math.abs(remaining))}</strong>
            </div>
            <div><span>运输费用</span><strong data-live-logistics-transport>${money(result.markets.transportCost)}</strong></div>
          </div>
        </div>
      </section>
      ${renderTransferSection(qIndex, q, result)}
    `;
  }

  function renderTransferSection(qIndex, q, result) {
    return `
      <details class="sheet-section section-logistics">
        <summary>
          <div><h3>紧急调拨（可选）</h3><p>每条有量的调拨线路收取 10,000 元固定费，另按线路加收变动费。</p></div>
          <strong>${money(result.markets.transferCost)}</strong>
        </summary>
        <div class="transfer-grid">
          ${Object.keys(Model.TRANSFER_RATES)
            .map(
              (route) => `
              <label class="mini-field">
                <span>${escapeHtml(route)} <small>${Model.TRANSFER_RATES[route]} 元/单位</small></span>
                ${numberInput(`quarters.${qIndex}.emergencyTransfers.${route}`, q.emergencyTransfers[route], { step: 1000, label: route + "调拨量" })}
              </label>`,
            )
            .join("")}
        </div>
      </details>
    `;
  }

  function renderCarbonSection(qIndex, q, result) {
    const carbon = result.carbon;
    return section("碳管理部决策", "免费配额按实际产量计算；CCER 最多抵销当季排放的一部分。", `
      ${renderCarbonLineTable(qIndex, q, result)}
      ${staticRow("加权平均碳排放因子", `<span data-live-carbon-factor>${carbon.averageFactor.toFixed(3)} 吨 / 千个</span>`, "由生产线明细自动汇总")}
      ${inputRow("碳排放基准值", `quarters.${qIndex}.carbonBenchmark`, q.carbonBenchmark, 0.01, "按本期教师端设置", `<span data-live="freeAllocation">${count(carbon.freeAllocation)}</span>`)}
      ${inputRow("季度下降系数", `quarters.${qIndex}.carbonDeclineFactor`, q.carbonDeclineFactor, 0.01, "0—1.00", carbon.freeAllocation + " 免费配额")}
      ${inputRow("CEA 采购数量", `quarters.${qIndex}.ceaBuyQty`, q.ceaBuyQty, 1, "建议先覆盖履约缺口", `<span data-live="ceaGap">${Model.formatCarbon(carbon.unsettled)} 缺口</span>`)}
      ${inputRow("CEA 成交价", `quarters.${qIndex}.ceaPrice`, q.ceaPrice, 0.1, "元 / 吨", money(carbon.ceaSpend))}
      ${inputRow("CCER 采购数量", `quarters.${qIndex}.ccerBuyQty`, q.ccerBuyQty, 1, "不得超过可抵销上限", Model.formatCarbon(carbon.ccerUsed) + " 已抵")}
      ${inputRow("CCER 成交价", `quarters.${qIndex}.ccerPrice`, q.ccerPrice, 0.1, "元 / 吨", money(carbon.ccerSpend))}
    `);
  }

  function renderCarbonLineTable(qIndex, q, result) {
    const lines = [...(result.production.lineAllocations || [])].sort(
      (a, b) => b.id - a.id,
    );
    return `
      <div class="carbon-line-details">
        <div class="carbon-line-head">
          <div>
            <h4>生产线碳排放同步表</h4>
            <p>容量、产量和运行状态由生产部同步；碳管理部只能修改各线碳排放因子。</p>
          </div>
          <span>仅碳因子可编辑</span>
        </div>
        <div class="table-scroll">
          <table class="line-production-table carbon-line-table">
            <thead>
              <tr>
                <th>编号</th>
                <th>产能</th>
                <th>碳排放因子<br><small>吨/千个产品</small></th>
                <th>本季改造</th>
                <th>运行状态</th>
                <th>本季产量</th>
                <th>碳排放量<br><small>吨</small></th>
                <th>改造后下季因子</th>
              </tr>
            </thead>
            <tbody>
              ${lines
                .map((line) => {
                  const configuredIndex = q.productionLines.findIndex(
                    (item) => Number(item.id) === Number(line.id),
                  );
                  const lineIndex =
                    configuredIndex >= 0
                      ? configuredIndex
                      : Math.max(0, line.id - 1);
                  return `
                    <tr class="${line.enabled ? "" : "is-disabled"}">
                      <th>${line.id}</th>
                      <td>${count(line.capacity)}</td>
                      <td>${numberInput(`quarters.${qIndex}.productionLines.${lineIndex}.carbonFactor`, line.carbonFactor, { step: 0.01, label: `生产线${line.id}碳排放因子` })}</td>
                      <td class="calc-cell">${line.retrofitApplied ? "已改造" : line.retrofitting ? "待处理" : "否"}</td>
                      <td class="calc-cell" data-live-line-status="${line.id}">${line.operating ? "运行" : !line.enabled ? "未启用" : !line.runnable ? "技工不足" : "待机"}</td>
                      <td class="calc-cell" data-live-line-production="${line.id}">${count(line.production)}</td>
                      <td class="calc-cell emissions-cell" data-live-line-emissions="${line.id}">${line.emissions.toFixed(3)}</td>
                      <td class="calc-cell next-factor-cell" data-live-line-next-factor="${line.id}">${(line.nextCarbonFactor ?? line.carbonFactor).toFixed(2)}</td>
                    </tr>`;
                })
                .join("")}
            </tbody>
            <tfoot>
              <tr>
                <th colspan="5">合计</th>
                <td data-live-line-production-total>${count(result.production.actual)}</td>
                <td data-live-line-emissions-total>${result.production.emissions.toFixed(3)}</td>
                <td>—</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
  }

  function renderBudgetPanel(result) {
    const b = result.budgets;
    return `
      <section class="result-panel result-primary">
        <div class="result-panel-head">
          <div>
            <span class="panel-kicker">本季采购预算</span>
            <h3 data-live="procurementBudget">${money(b.procurementBudget)}</h3>
          </div>
          <span class="result-badge blue">自动汇总</span>
        </div>
        <div class="budget-table">
          ${budgetRow("正常原料采购", b.rawNormalPurchase)}
          ${budgetRow("非正常原料急采（含加价）", b.rawUrgentPurchase)}
          ${budgetRow("原料订购费", b.rawOrderFee)}
          ${budgetRow("生产线购置", b.linePurchase)}
          ${budgetRow("生产线订购费", b.lineOrderCost)}
          ${budgetRow("节能降碳改造", b.retrofit)}
          ${budgetRow("CEA / CCER 购入", b.carbonPurchase)}
          ${budgetRow("碳交易手续费", b.carbonTradeFee)}
          ${budgetRow("采购预算合计", b.procurementBudget, true)}
        </div>
        <div class="cash-strip">
          <span>本季总现金支出</span>
          <strong>${money(b.operatingCash)}</strong>
        </div>
      </section>
    `;
  }

  function budgetRow(label, value, isTotal) {
    return `<div class="budget-row ${isTotal ? "is-total" : ""}">
      <span>${escapeHtml(label)}</span>
      <strong>${money(value)}</strong>
    </div>`;
  }

  function renderOperatingPanel(result) {
    const income = result.incomeStatement;
    const flow = result.cashFlow;
    const inventory = result.inventory;
    return `
      <section class="result-panel">
        <div class="result-panel-head compact">
          <div><span class="panel-kicker">经营结果预测</span><h3>${money(income.netProfit)}</h3></div>
          <span class="result-badge ${income.netProfit >= 0 ? "good" : "danger"}">${income.netProfit >= 0 ? "预计盈利" : "预计亏损"}</span>
        </div>
        <div class="result-list">
          ${resultLine("销售收入", money(income.revenue))}
          ${resultLine("产品成本", money(income.productCost))}
          ${resultLine("销售与采购费用", money(income.sellingCost))}
          ${resultLine("人力及管理费用", money(income.administrationCost))}
          ${resultLine("税费", money(income.taxCost))}
          ${resultLine("净利润", money(income.netProfit), "strong")}
        </div>
        <div class="split-results">
          <div><span>期末成品库存</span><strong>${count(inventory.endingFinishedGoods)}</strong></div>
          <div><span>现金缺口（借款前）</span><strong>${money(flow.cashGapBeforeLoan)}</strong></div>
          <div><span>期末负债</span><strong>${money(flow.endingLiability)}</strong></div>
          <div><span>资产负债率</span><strong>${result.balance.liabilityRatio === null ? "—" : (result.balance.liabilityRatio * 100).toFixed(1) + "%"}</strong></div>
        </div>
      </section>
    `;
  }

  function renderNextQuarterPanel() {
    if (activeQuarter >= Model.QUARTER_COUNT) {
      return `
        <section class="result-panel next-quarter-panel is-final">
          <div class="result-panel-head next-quarter-head">
            <div>
              <span class="panel-kicker">下季预测</span>
              <h3>第8季为最后一季</h3>
            </div>
            <span class="result-badge blue">无后续季度</span>
          </div>
          <p class="next-quarter-final-note">可在“八季预测”核对最终经营结果。</p>
        </section>
      `;
    }

    const info = buildNextQuarterForecast();
    if (!info) return "";
    const {
      forecast,
      nextQuarter,
      assumed,
      incomplete,
      requiredMaterials,
      availableRaw,
      rawGap,
      recommendedNormal,
      recommendedNormalCost,
    } = info;
    const netProfit = forecast.incomeStatement.netProfit;
    return `
      <section class="result-panel next-quarter-panel">
        <div class="result-panel-head next-quarter-head">
          <div>
            <span class="panel-kicker">下季预测 · 第${nextQuarter}季</span>
            <h3>${money(netProfit)}</h3>
            <small>预计净利润</small>
          </div>
          <span class="result-badge ${assumed || incomplete ? "warning" : "blue"}">
            ${assumed ? "沿用本季计划" : incomplete ? "待填计划" : "按已填计划"}
          </span>
        </div>

        <div class="next-kpi-grid">
          <div><span>计划产量</span><strong>${count(forecast.production.plan)}</strong></div>
          <div><span>预计可生产</span><strong>${count(forecast.production.actual)}</strong></div>
          <div><span>下季可用产能</span><strong>${count(forecast.capacity.opening)}</strong></div>
          <div><span>下季可用技工</span><strong>${count(forecast.technicians.opening)} 人</strong></div>
        </div>

        <div class="next-budget-table">
          <div><span>下季预计耗料</span><strong>${count(requiredMaterials)}</strong></div>
          <div><span>当前决策下可用原料</span><strong>${count(availableRaw)}</strong></div>
          <div class="${rawGap > 0 ? "is-danger" : "is-good"}">
            <span>不补采购时原料缺口</span><strong>${count(rawGap)}</strong>
          </div>
          <div><span>建议本季正常采购</span><strong>${count(recommendedNormal)}</strong></div>
          <div><span>建议采购货值</span><strong>${money(recommendedNormalCost)}</strong></div>
          <div><span>下季采购预算</span><strong>${money(forecast.budgets.procurementBudget)}</strong></div>
          <div><span>下季期末现金</span><strong>${money(forecast.cashFlow.endingCash)}</strong></div>
          <div class="${forecast.carbon.unsettled > 0.5 ? "is-danger" : "is-good"}">
            <span>下季碳缺口</span><strong>${Model.formatCarbon(forecast.carbon.unsettled)}</strong>
          </div>
        </div>

        <div class="next-quarter-note">
          ${
            assumed
              ? `第${nextQuarter}季尚未填写生产/销售计划，本卡按本季计划预演。`
              : incomplete
                ? `第${nextQuarter}季计划尚未填写，请先补齐计划。`
              : `本卡使用第${nextQuarter}季已填写的生产与市场计划。`
          }
          正常采购本季下单，下季才可用。
        </div>

        <div class="next-quarter-actions">
          ${
            activeQuarter > 0 && recommendedNormal > 0
              ? `<button type="button" data-action="fill-next-raw">填入本季正常采购建议</button>`
              : ""
          }
          <button type="button" class="secondary" data-quarter="${nextQuarter}">
            打开第${nextQuarter}季
          </button>
        </div>
      </section>
    `;
  }

  function buildNextQuarterForecast() {
    const nextIndex = activeQuarter === 0 ? 0 : activeQuarter;
    if (nextIndex >= Model.QUARTER_COUNT) return null;

    const nextQuarterState = state.quarters[nextIndex];
    const hasNextPlan =
      nextQuarterState.productionPlan > 0 ||
      nextQuarterState.markets.some(
        (market) => market.expectedSales > 0,
      );
    let forecastProject = project;
    let assumed = false;

    if (!hasNextPlan && activeQuarter > 0) {
      const sourceQuarter = state.quarters[activeQuarter - 1];
      const sourceResult = currentResult();
      const baselinePlan =
        sourceResult.production.plan > 0
          ? sourceResult.production.plan
          : sourceResult.production.actual;
      if (baselinePlan > 0) {
        const previewState = Model.clone(state);
        previewState.quarters[nextIndex].productionPlan = baselinePlan;
        previewState.quarters[nextIndex].markets =
          sourceQuarter.markets.map((market) =>
            Object.assign({}, market, {
              price: market.price,
              allocation: market.allocation,
              expectedSales: market.expectedSales,
              marketing: market.marketing,
            }),
          );
        forecastProject = Model.calculateProject(previewState);
        assumed = true;
      }
    }

    const forecast = forecastProject.results[nextIndex];
    const incomplete = !hasNextPlan && !assumed;
    const requiredMaterials =
      forecast.production.plan * Model.MATERIALS_PER_PRODUCT;
    const availableRaw = forecast.rawMaterials.openingQty;
    const rawGap = Math.max(0, Math.ceil(requiredMaterials - availableRaw));
    let recommendedNormal = 0;
    let recommendedNormalCost = 0;

    if (activeQuarter > 0) {
      const current = currentResult();
      const currentQuarter = state.quarters[activeQuarter - 1];
      const rawBeforeCurrentOrder =
        current.rawMaterials.endingQty -
        current.rawMaterials.normalOrderQty;
      recommendedNormal = Math.max(
        0,
        Math.ceil(requiredMaterials - rawBeforeCurrentOrder),
      );
      recommendedNormalCost =
        recommendedNormal * currentQuarter.rawPrice;
    }

    return {
      forecast,
      nextQuarter: nextIndex + 1,
      assumed,
      incomplete,
      requiredMaterials,
      availableRaw,
      rawGap,
      recommendedNormal,
      recommendedNormalCost,
    };
  }

  function resultLine(label, value, className) {
    return `<div class="result-list-row ${className || ""}"><span>${escapeHtml(label)}</span><strong>${value}</strong></div>`;
  }

  function renderWarnings(warnings) {
    const items = warnings || [];
    return `
      <section class="result-panel warning-panel">
        <div class="result-panel-head compact">
          <div><span class="panel-kicker">规则校验</span><h3>${items.length === 0 ? "未发现异常" : `${items.length} 项需关注`}</h3></div>
          <span class="result-badge ${items.some((item) => item.level === "danger") ? "danger" : items.length ? "warning" : "good"}">
            ${items.some((item) => item.level === "danger") ? "需处理" : items.length ? "有提示" : "通过"}
          </span>
        </div>
        <div class="warning-list">
          ${
            items.length
              ? items
                  .map(
                    (warning) => `
                    <article class="warning-item ${escapeHtml(warning.level)}">
                      <strong>${escapeHtml(warning.title)}</strong>
                      <p>${escapeHtml(warning.detail)}</p>
                      <span>${escapeHtml(warning.action)}</span>
                    </article>`,
                  )
                  .join("")
              : `<div class="empty-state"><strong>本季没有触发规则冲突</strong><span>继续核对平台实时行情与教师端参数。</span></div>`
          }
        </div>
      </section>
    `;
  }

  function renderActions() {
    return `
      <section class="action-panel">
        <h3>一键补足</h3>
        <div class="action-grid">
          <button type="button" data-action="fill-urgent">补足本季急采</button>
          <button type="button" data-action="fill-cea">补足碳配额</button>
          <button type="button" data-action="fill-loan">补足现金缺口</button>
          <button type="button" data-action="fill-next-raw">建议下季正常采购</button>
          <button type="button" data-action="copy-quarter">复制到下一季</button>
          <button type="button" data-action="print">打印 / 导出 PDF</button>
        </div>
        <p>一键补足只填写当前季度决策，提交前仍应核对平台行情、供应商和教师端参数。</p>
      </section>
    `;
  }

  function renderSettingsPanel() {
    const s = state.settings;
    return `
      <details class="settings-panel">
        <summary>
          <div><strong>基础参数与教师端变量</strong><span>初始资金、期初库存、税率、利率与碳履约参数</span></div>
          <span>展开设置</span>
        </summary>
        <div class="settings-body">
          <div class="setting-group">
            <h4>期初经营状态</h4>
            ${compactInput("期初现金", "settings.initialCash", s.initialCash, 10000)}
            ${compactInput("期初所有者权益", "settings.initialEquity", s.initialEquity, 10000)}
            ${compactInput("期初原材料数量", "settings.openingRawQty", s.openingRawQty, 1000)}
            ${compactInput("期初原料单位成本", "settings.openingRawUnitCost", s.openingRawUnitCost, 0.01)}
            ${compactInput("期初产成品库存", "settings.openingFinishedGoods", s.openingFinishedGoods, 1000)}
            ${compactInput("期初生产线数量", "settings.openingLines", s.openingLines, 1)}
            ${compactInput("期初产能", "settings.openingCapacity", s.openingCapacity, 1000)}
            ${compactInput("期初设备账面价值", "settings.openingEquipmentValue", s.openingEquipmentValue, 10000)}
            ${compactInput("期初技术工人", "settings.openingTechnicians", s.openingTechnicians, 1)}
            ${compactInput("期初市场人员", "settings.openingSalesStaff", s.openingSalesStaff, 1)}
            ${compactInput("期初正常负债", "settings.openingLiability", s.openingLiability, 10000)}
            ${compactInput("期初 CEA", "settings.openingCEA", s.openingCEA, 1)}
            ${compactInput("期初 CCER", "settings.openingCCER", s.openingCCER, 1)}
          </div>
          <div class="setting-group">
            <h4>财务与税费</h4>
            ${compactInput("贷款年利率", "settings.annualLoanRate", s.annualLoanRate, 0.01, "rate")}
            ${compactInput("增值税率", "settings.vatRate", s.vatRate, 0.01, "rate")}
            ${compactInput("附加税率", "settings.surchargeRate", s.surchargeRate, 0.01, "rate")}
            ${compactInput("企业所得税率", "settings.incomeTaxRate", s.incomeTaxRate, 0.01, "rate")}
            ${compactInput("折现率", "settings.discountRate", s.discountRate, 0.01, "rate")}
            ${compactInput("分红权益门槛", "settings.dividendEquityThreshold", s.dividendEquityThreshold, 100000)}
            ${compactInput("筹建支出上限", "settings.setupBudgetCap", s.setupBudgetCap, 100000)}
          </div>
          <div class="setting-group">
            <h4>碳交易参数</h4>
            ${compactInput("碳交易手续费率", "settings.carbonTradeFeeRate", s.carbonTradeFeeRate, 0.001, "rate")}
            ${compactInput("未履约罚款倍数", "settings.carbonFineMultiplier", s.carbonFineMultiplier, 0.1)}
            ${compactInput("CCER 可抵销比例", "settings.ccerOffsetRatio", s.ccerOffsetRatio, 0.01, "rate")}
          </div>
        </div>
      </details>
    `;
  }

  function compactInput(label, path, value, step, format) {
    return `
      <label class="compact-input">
        <span>${escapeHtml(label)}</span>
        ${numberInput(path, format === "rate" ? value * 100 : value, {
          step: format === "rate" ? step * 100 : step,
          label,
        })}
        <em>${format === "rate" ? "%" : ""}</em>
      </label>
    `;
  }

  function renderProjectionView() {
    const results = project.results;
    const unfilledQuarters = results
      .filter((result) => result.production.plan === 0)
      .map((result) => result.quarterNumber);
    return `
      <div class="sheet-title-row projection-title">
        <div>
          <p class="eyebrow">EIGHT-QUARTER FORECAST</p>
          <h2>连续八季经营预测</h2>
          <p>后面季度的结果会用上一季的期末库存、现金、负债、产能和人员继续滚动计算。</p>
        </div>
        <div class="projection-tools">
          <button class="text-button" type="button" data-action="export-csv">导出 CSV</button>
          <button class="text-button" type="button" data-action="print">打印</button>
        </div>
      </div>

      <div class="projection-metrics">
        ${metricCard("累计采购预算", wan(project.summary.cumulativeProcurement), "八季合计", "is-blue")}
        ${metricCard("累计销售收入", wan(project.summary.cumulativeRevenue), "八季合计", "")}
        ${metricCard("累计净利润", wan(project.summary.cumulativeProfit), "按当前决策", project.summary.cumulativeProfit < 0 ? "is-danger" : "is-good")}
        ${metricCard("第8季期末现金", wan(project.summary.endingCash), "含自动负债结算", "")}
        ${metricCard("第8季所有者权益", wan(project.summary.endingEquity), "滚动预测", "")}
        ${metricCard("累计碳履约缺口", Model.formatCarbon(project.summary.cumulativeCarbonGap), "需补足 CEA / CCER", project.summary.cumulativeCarbonGap > 0.5 ? "is-danger" : "is-good")}
      </div>

      ${
        unfilledQuarters.length
          ? `<section class="forecast-notice">
              <div>
                <strong>后续季度仍有未填写生产计划</strong>
                <span>第 ${unfilledQuarters.join("、")} 季的计划产量为 0；工资、维护等固定费用仍会继续计入预测。</span>
              </div>
              <button type="button" data-action="copy-all">复制第1季决策到后续季度</button>
            </section>`
          : ""
      }

      ${renderForecastBars(results)}

      <section class="projection-panel">
        <div class="projection-panel-head">
          <div><h3>八季决策与预算总览</h3><p>点击任意季度返回该季决策。</p></div>
          <span>金额单位：万元</span>
        </div>
        <div class="table-scroll projection-scroll">
          <table class="forecast-table">
            <thead>
              <tr>
                <th>季度</th>
                <th>产线</th>
                <th>计划产量</th>
                <th>实际产量</th>
                <th>正常采购</th>
                <th>急采</th>
                <th>预计销量</th>
                <th>采购预算</th>
                <th>销售收入</th>
                <th>净利润</th>
                <th>期末现金</th>
                <th>负债率</th>
                <th>碳排放</th>
                <th>碳缺口</th>
              </tr>
            </thead>
            <tbody>
              ${results
                .map(
                  (result, index) => `
                <tr data-quarter="${index + 1}" class="${activeQuarter === index + 1 ? "is-selected" : ""}">
                  <th>第${index + 1}季</th>
                  <td>${count(result.lines.ending)}</td>
                  <td>${count(result.production.plan)}</td>
                  <td>${count(result.production.actual)}</td>
                  <td>${count(result.rawMaterials.normalOrderQty)}</td>
                  <td>${count(result.rawMaterials.urgentQty)}</td>
                  <td>${count(result.markets.expectedSales)}</td>
                  <td>${wan(result.budgets.procurementBudget, 0)}</td>
                  <td>${wan(result.incomeStatement.revenue, 0)}</td>
                  <td class="${result.incomeStatement.netProfit < 0 ? "negative" : ""}">${wan(result.incomeStatement.netProfit, 0)}</td>
                  <td>${wan(result.cashFlow.endingCash, 0)}</td>
                  <td>${result.balance.liabilityRatio === null ? "—" : (result.balance.liabilityRatio * 100).toFixed(0) + "%"}</td>
                  <td>${result.carbon.emissions.toFixed(1)}</td>
                  <td class="${result.carbon.unsettled > 0.5 ? "negative" : ""}">${result.carbon.unsettled.toFixed(1)}</td>
                </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
      ${renderWarnings(
        results.flatMap((result) =>
          result.warnings.map((warning) =>
            Object.assign({}, warning, {
              title: `第${result.quarterNumber}季 · ${warning.title}`,
            }),
          ),
        ),
      )}
    `;
  }

  function renderForecastBars(results) {
    const maxRevenue = Math.max(
      1,
      ...results.map((result) => result.incomeStatement.revenue),
    );
    const maxProfit = Math.max(
      1,
      ...results.map((result) =>
        Math.abs(result.incomeStatement.netProfit),
      ),
    );
    return `
      <section class="forecast-visuals">
        <div class="visual-block">
          <div class="visual-head"><h3>销售收入</h3><span>万元</span></div>
          ${results
            .map(
              (result, index) => `
              <div class="bar-row">
                <span>Q${index + 1}</span>
                <div class="bar-track"><i style="width:${(result.incomeStatement.revenue / maxRevenue) * 100}%"></i></div>
                <strong>${wan(result.incomeStatement.revenue, 0)}</strong>
              </div>`,
            )
            .join("")}
        </div>
        <div class="visual-block">
          <div class="visual-head"><h3>净利润</h3><span>万元</span></div>
          ${results
            .map((result, index) => {
              const profit = result.incomeStatement.netProfit;
              return `
                <div class="bar-row">
                  <span>Q${index + 1}</span>
                  <div class="bar-track ${profit < 0 ? "negative" : ""}">
                    <i style="width:${(Math.abs(profit) / maxProfit) * 100}%"></i>
                  </div>
                  <strong class="${profit < 0 ? "negative" : ""}">${wan(profit, 0)}</strong>
                </div>`;
            })
            .join("")}
        </div>
      </section>
    `;
  }

  function renderRulesView() {
    return `
      <div class="sheet-title-row rules-title">
        <div>
          <p class="eyebrow">CALCULATION BASIS</p>
          <h2>规则口径与使用说明</h2>
          <p>本程序把《低碳运营平台规则整理》中的可计算规则转成预算模型。实时行情、市场需求和部分教师端变量仍须手动填写。</p>
        </div>
      </div>
      <div class="rule-grid">
        ${ruleCard(
          "原材料与采购",
          [
            "生产 1 个产品耗用 1.35 个原材料。",
            "正常采购当季不可使用，下一季可用；急采当季可用，每单位在现价上增加 1 元。",
            "订购费：40,000 / 80,000 / 120,000 / 160,000 / 200,000 元，按数量区间跳档。",
            "生产线 50 万 / 条，另收 10 万 / 条订购费；下一季启用。",
            "第一季起，单次生产线投资不得超过所有者权益的 1/3。",
          ],
        )}
        ${ruleCard(
          "生产与人员",
          [
            "每条线标准班次产能 5 万，每季折旧衰减 2.5%。",
            "每条线需 3 名熟练技术工人；新员工培训一季，下一季才能操作。",
            "最大产量取“计划、产能上限、原料可生产量”三者最小值。",
            "班次管理费：一班 1 万、两班 1.5 万、三班 2 万。",
            "计划与实际产量相差 10 个及以上，会触发团队表现扣分。",
          ],
        )}
        ${ruleCard(
          "市场、物流与人力",
          [
            "产品价格须在 5—9 元之间。",
            "每 10 万预计销量约需 1 名正式市场人员；新员工培训期间不能销售。",
            "运输费分别为东部 0.5、西部 0.1、南部 0.4、北部 0.4 元 / 单位。",
            "紧急调拨每条线路有 10,000 元固定费，再加 0.4—0.8 元 / 单位变动费。",
            "市场人员季薪 9,000 元，技术工人季薪 7,500 元；培训期工资折半。",
          ],
        )}
        ${ruleCard(
          "财务、税费与现金",
          [
            "当季销售收入的 50% 可在当季使用。",
            "正常负债利息按年利率 / 4；非正常负债利息按年利率约 4 倍计算。",
            "增值税按不含税口径计算，附加税以增值税为基数。",
            "期末现金低于销售收入的一半时，测算会形成非正常负债。",
            "所有者权益超过 800 万才可发放红利；负债 / 权益达到 10 倍视为破产线。",
          ],
        )}
        ${ruleCard(
          "碳排放与履约",
          [
            "碳排放量 = 实际产量 × 碳因子 / 1,000。",
            "免费配额 = 实际产量 / 1,000 × 基准值 × 季度下降系数，并取整数。",
            "CCER 可抵销量 = 当季排放量 × CCER 可抵销比例。",
            "CEA 与 CCER 采购额加上交易手续费进入采购预算。",
            "仍有未履约量时，按缺口 × 当季碳价 × 罚款倍数估算罚款。",
          ],
        )}
        ${ruleCard(
          "模型边界",
          [
            "市场需求、品牌指数、竞争格局由平台动态决定，本程序不虚构需求函数。",
            "预计销量需要你按当期行情填写，程序用它计算收入、运输和人员匹配。",
            "资产端中的碳资产与设备账面价值为预算近似值，最终以平台报表为准。",
            "本程序只做决策测算，不向平台提交、报价或确认交易。",
            "规则值变化时，请在“基础参数与教师端变量”中同步修改。",
          ],
        )}
      </div>
      <section class="source-note">
        <strong>主要依据</strong>
        <span>《低碳运营平台规则整理》及所附 EOVS 碳中和预测表的表格结构。</span>
        <span>建议每季提交前复核：原料现价、碳价、碳因子、基准值、下降系数、税率与贷款利率。</span>
      </section>
    `;
  }

  function ruleCard(title, points) {
    return `
      <article class="rule-card">
        <h3>${escapeHtml(title)}</h3>
        <ol>${points.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}</ol>
      </article>
    `;
  }

  function getByPath(object, path) {
    return path.split(".").reduce((value, key) => value[key], object);
  }

  function setByPath(object, path, value) {
    const keys = path.split(".");
    const finalKey = keys.pop();
    const parent = keys.reduce((current, key) => current[key], object);
    parent[finalKey] = value;
  }

  function handleInput(event) {
    const input = event.target.closest("[data-path]");
    if (!input) return;
    const path = input.dataset.path;
    const lineMatch = path.match(
      /^quarters\.(\d+)\.productionLines\.(\d+)\.(capacity|carbonFactor|enabled|retrofitting)$/,
    );
    if (lineMatch) {
      const lineQuarterIndex = Number(lineMatch[1]);
      const lineIndex = Number(lineMatch[2]);
      ensureProductionLineState(lineQuarterIndex);
      if (
        lineMatch[3] === "capacity" &&
        state.quarters[lineQuarterIndex]?.productionLines[lineIndex]
      ) {
        state.quarters[
          lineQuarterIndex
        ].productionLines[lineIndex].capacityOverride = true;
      }
      if (
        lineMatch[3] === "carbonFactor" &&
        state.quarters[lineQuarterIndex]?.productionLines[lineIndex]
      ) {
        state.quarters[
          lineQuarterIndex
        ].productionLines[lineIndex].carbonFactorOverride = true;
      }
    }

    let value;
    if (input.type === "checkbox") {
      value = input.checked;
    } else {
      value = Number(input.value);
      if (!Number.isFinite(value)) value = 0;
      if (path.startsWith("settings.") && isRatePath(path)) {
        value /= 100;
      }
      value = Math.max(0, value);
    }
    setByPath(state, path, value);
    state = Model.normalizeState(state);
    project = Model.calculateProject(state);
    refreshLiveValues();
    renderTopMetrics();
    renderResultColumn();
    persist();
  }

  function ensureProductionLineState(qIndex) {
    const quarter = state.quarters[qIndex];
    const result = project.results[qIndex];
    if (!quarter || !result) return;
    const allocations = result.production.lineAllocations || [];
    if (
      quarter.productionLines.length === allocations.length &&
      quarter.productionLines.every(
        (line) =>
          Number.isFinite(Number(line.capacity)) &&
          Number.isFinite(Number(line.carbonFactor)),
      )
    ) {
      return;
    }
    quarter.productionLines = allocations.map((line) => ({
      id: line.id,
      capacity: line.capacity,
      carbonFactor: line.carbonFactor,
      enabled: line.enabled,
      capacityOverride: false,
      carbonFactorOverride: false,
      retrofitting: false,
      lastRetrofitQuarter: line.lastRetrofitQuarter ?? null,
    }));
  }

  function isRatePath(path) {
    return (
      path.endsWith("Rate") ||
      path.endsWith("ratio") ||
      path.endsWith("OffsetRatio")
    );
  }

  function refreshLiveValues() {
    if (activeQuarter === 0) return;
    const result = currentResult();
    if (!result) return;
    const map = {
      normalRawPurchaseCash: money(result.rawMaterials.normalPurchaseCash),
      rawOrderFee: money(result.rawMaterials.orderFee) + " 订购费",
      urgentRawPurchaseCash: money(result.rawMaterials.urgentPurchaseCash),
      linePurchaseCost: money(
        result.cashFlow.lineInvestment + result.budgets.lineOrderCost,
      ),
      retrofitCost: money(result.budgets.retrofit),
      actualProduction: `${count(result.production.actual)} / ${count(result.production.max)}`,
      techEnding: `${count(result.humanResources.endingTechnicians)} 人`,
      activeTech: `${count(result.technicians.active)} 人在岗`,
      salesStaffEnding: `${count(result.humanResources.endingSalesStaff)} 人`,
      activeSalesStaff: `${count(result.humanResources.activeSalesStaff)} 人在岗`,
      cashGap: `${money(result.cashFlow.cashGapBeforeLoan)} 缺口`,
      liability: money(result.cashFlow.endingLiability),
      emissions: Model.formatCarbon(result.carbon.emissions),
      freeAllocation: count(result.carbon.freeAllocation),
      ceaGap: `${Model.formatCarbon(result.carbon.unsettled)} 缺口`,
    };
    Object.entries(map).forEach(([key, value]) => {
      document.querySelectorAll(`[data-live="${key}"]`).forEach((node) => {
        node.textContent = value;
      });
    });
    refreshLogisticsLiveValues(result);
    refreshProductionLiveValues(result);
  }

  function refreshLogisticsLiveValues(result) {
    const setText = (selector, value) => {
      document.querySelectorAll(selector).forEach((node) => {
        node.textContent = value;
      });
    };
    const plan = result.production.plan;
    const allocated = result.markets.allocation;
    const remaining = plan - allocated;
    setText("[data-live-logistics-plan]", count(plan));
    setText("[data-live-logistics-plan-summary]", count(plan));
    setText("[data-live-logistics-allocated]", count(allocated));
    setText(
      "[data-live-logistics-remaining]",
      count(Math.abs(remaining)),
    );
    setText(
      "[data-live-logistics-remaining-label]",
      remaining >= 0 ? "尚未分配" : "超过计划",
    );
    setText(
      "[data-live-logistics-transport]",
      money(result.markets.transportCost),
    );
    const remainingNode = document.querySelector(
      "[data-live-logistics-remaining]",
    )?.parentElement;
    if (remainingNode) {
      remainingNode.classList.toggle("is-good", remaining === 0);
      remainingNode.classList.toggle("is-warning", remaining !== 0);
    }
  }

  function refreshProductionLiveValues(result) {
    const setText = (selector, value) => {
      document.querySelectorAll(selector).forEach((node) => {
        node.textContent = value;
      });
    };
    const opening = result.rawMaterials.openingQty;
    const ending = result.rawMaterials.endingQty;
    const openingProducts = Math.floor(
      opening / Model.MATERIALS_PER_PRODUCT,
    );
    const endingProducts = Math.floor(
      ending / Model.MATERIALS_PER_PRODUCT,
    );
    setText("[data-live-enabled-lines]", `${count(result.lines.enabled)} 条启用 / ${count(result.lines.staffed)} 条可运行`);
    setText(
      "[data-live-line-summary]",
      `${count(result.lines.staffed)} / ${count(result.lines.enabled)} 条启用 · ${count(result.capacity.staffed)}`,
    );
    setText(
      "[data-live-production-max]",
      count(result.production.max),
    );
    setText(
      "[data-live-allocation-rule]",
      result.production.allocationRule.label,
    );
    setText(
      "[data-live-allocation-rule-detail]",
      result.production.allocationRule.detail,
    );
    setText("[data-live-raw-opening]", count(opening));
    setText("[data-live-raw-opening-products]", count(openingProducts));
    setText("[data-live-raw-normal]", count(result.rawMaterials.normalOrderQty));
    setText("[data-live-raw-urgent]", count(result.rawMaterials.urgentQty));
    setText("[data-live-raw-ending]", count(ending));
    setText("[data-live-raw-ending-products]", count(endingProducts));
    setText(
      "[data-live-purchased-production]",
      `${count(Math.floor((result.rawMaterials.normalOrderQty + result.rawMaterials.urgentQty) / Model.MATERIALS_PER_PRODUCT))} 个`,
    );
    setText("[data-live-post-purchase-raw]", count(ending));
    setText(
      "[data-live-post-purchase-production]",
      `${count(endingProducts)} 个`,
    );
    setText(
      "[data-live-line-production-total]",
      count(result.production.actual),
    );
    setText(
      "[data-live-line-emissions-total]",
      result.production.emissions.toFixed(3),
    );
    setText(
      "[data-live-carbon-factor]",
      `${result.carbon.averageFactor.toFixed(3)} 吨 / 千个`,
    );
    setText(
      "[data-live-retrofit-count]",
      `${count(result.production.retrofitCount)} 条`,
    );

    (result.production.lineAllocations || []).forEach((line) => {
      setText(
        `[data-live-line-status="${line.id}"]`,
        line.operating
          ? "运行"
          : !line.enabled
            ? "未启用"
            : !line.runnable
              ? "技工不足"
              : "待机",
      );
      setText(
        `[data-live-line-factor="${line.id}"]`,
        line.carbonFactor.toFixed(2),
      );
      setText(
        `[data-live-line-production="${line.id}"]`,
        count(line.production),
      );
      setText(
        `[data-live-line-emissions="${line.id}"]`,
        line.emissions.toFixed(3),
      );
      setText(
        `[data-live-line-next-factor="${line.id}"]`,
        (line.nextCarbonFactor ?? line.carbonFactor).toFixed(2),
      );
    });

    const surplus = document.querySelector("[data-live-raw-surplus]");
    if (surplus) {
      const belowRawCapacity =
        result.production.plan > 0 &&
        result.production.plan <
          opening / Model.MATERIALS_PER_PRODUCT - 0.5;
      surplus.hidden = !belowRawCapacity;
      const detail = document.querySelector(
        "[data-live-raw-surplus-detail]",
      );
      if (detail && belowRawCapacity) {
        detail.textContent = `计划 ${count(result.production.plan)} 个，期初原料约可生产 ${count(openingProducts)} 个，请评估是否提高计划或减少下一季采购。`;
      }
    }
  }

  function renderResultColumn() {
    const resultColumn = document.querySelector(".result-stack");
    if (!resultColumn) return;
    if (activeQuarter === 0) {
      resultColumn.innerHTML = `
        ${renderSetupBudget(project.setup)}
        ${renderNextQuarterPanel()}
        ${renderWarnings(project.setup.warnings)}
      `;
    } else {
      resultColumn.innerHTML = `
        ${renderDepartmentResults(currentResult())}
        ${renderNextQuarterPanel()}
        ${renderWarnings(currentResult().warnings)}
        ${activeDepartment === "overview" ? renderActions() : ""}
      `;
    }
  }

  function handleClick(event) {
    const departmentButton = event.target.closest("[data-department]");
    if (departmentButton) {
      activeDepartment = departmentButton.dataset.department;
      render();
      window.requestAnimationFrame(() => {
        const metrics = elements.topMetrics;
        if (!metrics) return;
        const offset =
          elements.departmentTabs.getBoundingClientRect().height + 16;
        const metricsRect = metrics.getBoundingClientRect();
        if (
          metricsRect.top < offset ||
          metricsRect.bottom > window.innerHeight
        ) {
          window.scrollTo({
            top: Math.max(
              0,
              metricsRect.top + window.scrollY - offset,
            ),
            behavior: "smooth",
          });
        }
      });
      return;
    }
    const quarterButton = event.target.closest("[data-quarter]");
    if (quarterButton) {
      activeQuarter = Number(quarterButton.dataset.quarter);
      if (activeQuarter === 0) activeDepartment = "overview";
      activeView = "calculator";
      render();
      scrollWorkspaceTop();
      return;
    }
    const viewButton = event.target.closest("[data-view]");
    if (viewButton) {
      activeView = viewButton.dataset.view;
      render();
      return;
    }
    const actionButton = event.target.closest("[data-action]");
    if (actionButton) {
      performAction(actionButton.dataset.action);
    }
  }

  function handleQuarterSelect(event) {
    const select = event.target.closest("[data-quarter-select]");
    if (!select) return;
    activeQuarter = Number(select.value);
    if (activeQuarter === 0) activeDepartment = "overview";
    activeView = "calculator";
    render();
    scrollWorkspaceTop();
  }

  function scrollWorkspaceTop() {
    document.querySelector(".workspace-shell").scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function performAction(action) {
    if (action === "print") {
      window.print();
      return;
    }
    if (action === "reset") {
      if (
        !window.confirm(
          "确定清除全部已填写数据吗？税率、利率、碳因子等系统参数会保留。",
        )
      ) {
        return;
      }
      state = Model.createBlankState({
        settings: state.settings,
      });
      project = Model.calculateProject(state);
      activeQuarter = 0;
      activeDepartment = "overview";
      activeView = "calculator";
      persist();
      render();
      toast("操作数据已清零，系统初始数据已保留");
      return;
    }
    if (action === "export-csv") {
      exportCsv();
      return;
    }
    if (action === "copy-all") {
      const source = Model.clone(state.quarters[0]);
      source.urgentRawQty = 0;
      source.linePurchase = 0;
      source.retrofitCount = 0;
      source.loan = 0;
      source.repay = 0;
      source.dividend = 0;
      source.ceaBuyQty = 0;
      source.ccerBuyQty = 0;
      state.quarters = [
        state.quarters[0],
        ...Array.from({ length: Model.QUARTER_COUNT - 1 }, () =>
          Model.clone(source),
        ),
      ];
      project = Model.calculateProject(state);
      persist();
      render();
      toast("第1季经营决策已复制到第2—8季");
      return;
    }
    if (activeQuarter === 0) return;

    const index = quarterIndex();
    const result = currentResult();
    const quarter = state.quarters[index];
    if (action === "fill-urgent") {
      quarter.urgentRawQty = result.recommendations.urgentRawQty;
      toast(`已补入 ${count(quarter.urgentRawQty)} 单位急采`);
    }
    if (action === "fill-cea") {
      quarter.ceaBuyQty = Math.max(
        quarter.ceaBuyQty,
        result.recommendations.ceaQty,
      );
      toast(`CEA 采购量已补至 ${count(quarter.ceaBuyQty)} 吨`);
    }
    if (action === "fill-loan") {
      if (quarter.repay > 0) {
        toast("本季已有还款，平台规则不允许同时借款");
        return;
      }
      quarter.loan = Math.max(quarter.loan, result.recommendations.loan);
      toast(`正常借款已补至 ${money(quarter.loan)}`);
    }
    if (action === "fill-next-raw") {
      const nextQuarter = state.quarters[Math.min(index + 1, 7)];
      const nextPlan =
        nextQuarter.productionPlan > 0
          ? nextQuarter.productionPlan
          : quarter.productionPlan;
      const required = nextPlan * Model.MATERIALS_PER_PRODUCT;
      const endingBeforeOrder =
        result.rawMaterials.endingQty - quarter.normalRawQty;
      quarter.normalRawQty = Math.max(
        0,
        Math.ceil(required - endingBeforeOrder),
      );
      toast(`下季正常采购建议量 ${count(quarter.normalRawQty)} 单位`);
    }
    if (action === "copy-quarter") {
      if (index >= Model.QUARTER_COUNT - 1) {
        toast("第8季没有后续季度可复制");
        return;
      }
      const copy = Model.clone(quarter);
      copy.urgentRawQty = 0;
      copy.linePurchase = 0;
      copy.retrofitCount = 0;
      copy.loan = 0;
      copy.repay = 0;
      copy.dividend = 0;
      copy.ceaBuyQty = 0;
      copy.ccerBuyQty = 0;
      state.quarters[index + 1] = Model.normalizeState({
        settings: state.settings,
        setup: state.setup,
        quarters: [
          ...state.quarters.slice(0, index + 1),
          copy,
          ...state.quarters.slice(index + 2),
        ],
      }).quarters[index + 1];
      activeQuarter = index + 2;
      toast(`已将经营决策复制到第${activeQuarter}季`);
    }

    project = Model.calculateProject(state);
    persist();
    render();
  }

  function exportCsv() {
    const headers = [
      "季度",
      "生产线",
      "期初产能",
      "计划产量",
      "实际产量",
      "正常采购",
      "急采",
      "期初原料",
      "期末原料",
      "销售收入",
      "采购预算",
      "总现金支出",
      "净利润",
      "期末现金",
      "期末负债",
      "碳排放",
      "履约缺口",
    ];
    const rows = project.results.map((result) => [
      `第${result.quarterNumber}季`,
      result.lines.ending,
      result.capacity.opening,
      result.production.plan,
      result.production.actual,
      result.rawMaterials.normalOrderQty,
      result.rawMaterials.urgentQty,
      result.rawMaterials.openingQty,
      result.rawMaterials.endingQty,
      result.incomeStatement.revenue,
      result.budgets.procurementBudget,
      result.cashFlow.cashOutflow,
      result.incomeStatement.netProfit,
      result.cashFlow.endingCash,
      result.cashFlow.endingLiability,
      result.carbon.emissions,
      result.carbon.unsettled,
    ]);
    const csv = [headers, ...rows]
      .map((row) =>
        row
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\r\n");
    const blob = new Blob(["\ufeff", csv], {
      type: "text/csv;charset=utf-8",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "低碳运营八季预测.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
    toast("CSV 已导出");
  }

  function toast(message) {
    const node = document.getElementById("toast");
    node.textContent = message;
    node.classList.add("is-visible");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => {
      node.classList.remove("is-visible");
    }, 2600);
  }

  window.LowCarbonApp = {
    getState: () => Model.clone(state),
    applySharedState(nextState) {
      state = Model.normalizeState(nextState);
      project = Model.calculateProject(state);
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(state),
        );
      } catch (error) {
        console.warn(error);
      }
      render();
    },
    focusQuarter(quarter) {
      activeQuarter = Math.max(
        0,
        Math.min(Model.QUARTER_COUNT, Number(quarter) || 0),
      );
      activeView = "calculator";
      activeDepartment = activeQuarter === 0 ? "overview" : activeDepartment;
      render();
    },
    showToast: toast,
  };

  elements.content.addEventListener("input", handleInput);
  document.addEventListener("click", handleClick);
  document.addEventListener("change", handleQuarterSelect);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      document.querySelectorAll("details[open]").forEach((details) => {
        if (details.classList.contains("settings-panel")) {
          details.open = false;
        }
      });
    }
  });
  document.querySelectorAll("[data-action='reset']").forEach((button) => {
    button.addEventListener("click", () => performAction("reset"));
  });

  render();
})();
