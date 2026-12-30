(function () {
  "use strict";

  const APP = window.LowCarbonApp;
  if (!APP) return;
  const Model = window.LowCarbonModel;
  const INVITE_KEY = "low-carbon-invite-code";
  const AUTO_SYNC_KEY = "platform-auto-sync";
  const PLATFORM_URL = "http://59.110.233.128:8898";
  let lastSync = null;
  let autoSyncTimer = null;
  let autoSyncRunning = false;

  createUi();

  function createUi() {
    const headerActions = document.querySelector(".header-actions");
    if (!headerActions) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "outline-button platform-sync-trigger";
    button.textContent = "运营平台同步";
    button.addEventListener("click", openDialog);
    headerActions.appendChild(button);

    document.body.insertAdjacentHTML(
      "beforeend",
      `
        <dialog class="platform-dialog" id="platformDialog">
          <div class="platform-shell">
            <div class="platform-head">
              <div>
                <span>PLATFORM CONNECTOR</span>
                <h2>同步低碳运营平台决策</h2>
                <p>只读取平台当前已经做出的决策，不提交、不修改平台数据。</p>
              </div>
              <button id="platformClose" type="button" aria-label="关闭">×</button>
            </div>

            <div class="platform-connection" id="platformConnection">
              正在检查连接状态…
            </div>

            <div class="platform-grid">
              <label>
                <span>运营平台地址</span>
                <input id="platformBaseUrl" type="text"
                  value="http://59.110.233.128:8898/api">
              </label>
              <label>
                <span>平台登录令牌</span>
                <input id="platformToken" type="password"
                  autocomplete="off"
                  placeholder="首次连接时粘贴，之后可重复同步">
              </label>
            </div>

            <div class="platform-help">
              <strong>如何取得令牌</strong>
              <p>在已登录的低碳运营平台页面按 F12，打开 Console，输入下面命令后回车：</p>
              <code>copy(localStorage.getItem('token'))</code>
              <p>令牌复制后直接粘贴到上方输入框，不要添加引号、Bearer 前缀或换行。令牌只保存在本机 data 目录。</p>
            </div>

            <div class="platform-result" id="platformResult" hidden></div>
            <label class="platform-auto-sync">
              <input id="platformAutoSync" type="checkbox" checked>
              <span>连接后在后台每 15 秒读取一次平台决策</span>
            </label>
            <div class="platform-actions">
              <a href="${PLATFORM_URL}" target="_blank" rel="noreferrer">打开运营平台</a>
              <span></span>
              <button type="button" class="text-button dark" id="platformConnect">
                保存连接
              </button>
              <button type="button" class="platform-sync-primary" id="platformSync">
                立即同步决策
              </button>
            </div>
          </div>
        </dialog>
      `,
    );

    document
      .getElementById("platformClose")
      .addEventListener("click", closeDialog);
    document
      .getElementById("platformDialog")
      .addEventListener("click", (event) => {
        if (event.target.id === "platformDialog") closeDialog();
      });
    document
      .getElementById("platformConnect")
      .addEventListener("click", connectPlatform);
    document
      .getElementById("platformSync")
      .addEventListener("click", () => syncDecisions({}));
    const autoToggle = document.getElementById("platformAutoSync");
    autoToggle.checked =
      localStorage.getItem(AUTO_SYNC_KEY) !== "false";
    autoToggle.addEventListener("change", () => {
      localStorage.setItem(AUTO_SYNC_KEY, String(autoToggle.checked));
      if (autoToggle.checked) startAutoSync();
      else stopAutoSync();
    });
    platformApi("/api/platform/status")
      .then((response) => {
        if (response.connected && autoToggle.checked) startAutoSync();
      })
      .catch(() => {});
    window.addEventListener("shared-workspace-ready", async () => {
      await refreshStatus();
      const response = await platformApi("/api/platform/status").catch(
        () => null,
      );
      if (response?.connected && autoToggle.checked) startAutoSync();
    });
  }

  async function openDialog() {
    document.getElementById("platformDialog").showModal();
    await refreshStatus({ clearStaleError: true });
  }

  function closeDialog() {
    document.getElementById("platformDialog").close();
  }

  async function refreshStatus(options = {}) {
    const box = document.getElementById("platformConnection");
    try {
      const response = await platformApi("/api/platform/status");
      if (response.connected) {
        const company = response.company || {};
        box.className = "platform-connection is-connected";
        box.textContent = `已连接${company.companyName ? "：" + company.companyName : ""}${company.quarter ? " · 第" + company.quarter + "季度" : ""}`;
        document.getElementById("platformBaseUrl").value = response.baseUrl;
        const result = document.getElementById("platformResult");
        if (
          options.clearStaleError &&
          result.classList.contains("is-error")
        ) {
          result.hidden = true;
          result.textContent = "";
        }
      } else {
        box.className = "platform-connection";
        box.textContent = "尚未连接运营平台，请粘贴一次平台登录令牌。";
      }
    } catch (error) {
      box.className = "platform-connection is-error";
      box.textContent = "无法读取平台连接状态。";
    }
  }

  async function connectPlatform() {
    const button = document.getElementById("platformConnect");
    const result = document.getElementById("platformResult");
    const token = document.getElementById("platformToken").value.trim();
    const baseUrl = document.getElementById("platformBaseUrl").value.trim();
    if (!token) {
      result.hidden = false;
      result.className = "platform-result is-error";
      result.textContent = "请先粘贴运营平台登录令牌。";
      return;
    }
    button.disabled = true;
    result.hidden = false;
    result.className = "platform-result";
    result.textContent = "正在验证平台连接…";
    try {
      const response = await platformApi("/api/platform/connect", {
        method: "POST",
        body: { token, baseUrl },
      });
      if (!response.ok) throw new Error(response.error || "连接失败");
      document.getElementById("platformToken").value = "";
      await refreshStatus();
      startAutoSync();
      result.className = "platform-result is-success";
      result.textContent = "连接成功。现在可以点击“立即同步决策”。";
    } catch (error) {
      result.className = "platform-result is-error";
      result.textContent = platformErrorMessage(error.message);
    } finally {
      button.disabled = false;
    }
  }

  async function syncDecisions(options) {
    const button = document.getElementById("platformSync");
    const result = document.getElementById("platformResult");
    const silent = options?.silent === true;
    if (!silent) {
      button.disabled = true;
      result.hidden = false;
      result.className = "platform-result";
      result.textContent = "正在读取平台部门决策…";
    }
    try {
      const response = await platformApi("/api/platform/sync", {
        method: "POST",
        body: {},
      });
      if (!response.ok) throw new Error(response.error || "同步失败");
      lastSync = response.result;
      const mapped = mapPlatformData(
        response.result,
        APP.getState(),
      );
      const stateChanged =
        JSON.stringify(mapped.state) !==
        JSON.stringify(APP.getState());
      if (stateChanged) {
        APP.applySharedState(mapped.state);
        window.SharedWorkspace?.localChanged(mapped.state);
        if (!silent) APP.focusQuarter?.(mapped.quarter);
      }
      result.className = "platform-result is-success";
      result.innerHTML = renderSyncSummary(mapped);
      if (!silent || stateChanged) {
        APP.showToast(
          `已同步运营平台第${mapped.quarter}季决策，共${mapped.fields}项`,
        );
      }
    } catch (error) {
      if (silent) {
        stopAutoSync();
        return;
      }
      result.className = "platform-result is-error";
      result.textContent = platformErrorMessage(error.message);
    } finally {
      button.disabled = false;
    }
  }

  function startAutoSync() {
    stopAutoSync();
    if (localStorage.getItem(AUTO_SYNC_KEY) === "false") return;
    autoSyncTimer = window.setInterval(async () => {
      if (autoSyncRunning || document.hidden) return;
      autoSyncRunning = true;
      try {
        await syncDecisions({ silent: true });
      } finally {
        autoSyncRunning = false;
      }
    }, 15000);
  }

  function stopAutoSync() {
    if (autoSyncTimer) window.clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }

  function mapPlatformData(result, currentState) {
    const state = Model.clone(currentState);
    const quarter = Math.max(
      1,
      Math.min(
        Model.QUARTER_COUNT,
        Number(result.quarter || result.company?.quarter || 1),
      ),
    );
    const quarterSets =
      result.quarters && Object.keys(result.quarters).length
        ? result.quarters
        : { [quarter]: result.endpoints || {} };
    const changed = [];
    state.platformSnapshots = state.platformSnapshots || {};
    state.platformHistory = state.platformHistory || {};

    const mapQuarter = (quarterNumber, endpoints, isLatest) => {
      const q = state.quarters[quarterNumber - 1];
      const data = (name) =>
        endpoints?.[name]?.body?.data || {};
      const production = data("production");
      const purchase = data("purchase");
      const market = data("market");
      const logistics = data("logistics");
      const humanResources = data("humanResources");
      const loans = data("loans");
      const carbonReport = data("carbonReport");
      const carbonAsset = data("carbonAsset");
      const productionSystem = data("productionSystem");
      const purchaseSystem = data("purchaseSystem");
      const marketSystem = data("marketSystem");
      const humanResourcesSystem = data("humanResourcesSystem");
      const carbonSystem = data("carbonSystem");
      const set = (label, target, key, value) => {
        if (value === undefined || value === null || value === "") return;
        target[key] = value;
        changed.push(`第${quarterNumber}季${label}`);
      };

      set("生产计划", q, "productionPlan", number(production.plannedProduction));
      set("研发投入", q, "rnd", number(production.rdInvestment));
      if (Array.isArray(production.tblCompanyplanProductionList)) {
        q.productionLines = production.tblCompanyplanProductionList.map(
          (line) => ({
            id: number(line.serialNumber || line.id),
            capacity: number(line.quarterCapacity || line.capacity),
            carbonFactor: number(line.carbonFactor),
            enabled: flag(line.onStatus),
            capacityOverride: true,
            carbonFactorOverride: true,
            retrofitting: flag(line.renovationStatus),
            lastRetrofitQuarter: null,
          }),
        );
        changed.push(`第${quarterNumber}季${q.productionLines.length}条生产线`);
      }

      set("正常原料采购", q, "normalRawQty", number(purchase.normalProcurement));
      set("紧急原料采购", q, "urgentRawQty", number(purchase.emergencyProcurement));
      set("生产线采购", q, "linePurchase", number(purchase.linProcurement));
      const rawPrices = parseList(purchaseSystem.ycldjzxt);
      if (rawPrices[quarterNumber] !== undefined) {
        set("原材料价格", q, "rawPrice", number(rawPrices[quarterNumber]));
      }

      const marketFields = [
        ["eastprice", "eastMarketingInput"],
        ["centralprice", "centralMarketingInput"],
        ["southprice", "southMarketingInput"],
        ["northprice", "northMarketingInput"],
      ];
      marketFields.forEach(([priceKey, marketingKey], index) => {
        set("市场价格", q.markets[index], "price", number(market[priceKey]));
        set("营销投入", q.markets[index], "marketing", number(market[marketingKey]));
      });
      const salesKeys = [
        "eastMarketSalesVolume",
        "centralMarketSalesVolume",
        "southMarketSalesVolume",
        "northMarketSalesVolume",
      ];
      salesKeys.forEach((key, index) => {
        if (market[key] !== undefined) {
          set("平台销量", q.markets[index], "expectedSales", number(market[key]));
        }
      });

      const allocationKeys = [
        "eastPlannedOutput",
        "centralPlannedOutput",
        "southPlannedOutput",
        "northPlannedOutput",
      ];
      allocationKeys.forEach((key, index) => {
        set(
          "物流投放量",
          q.markets[index],
          "allocation",
          number(firstDefined(market[key], logistics[key])),
        );
      });
      const transferMap = {
        eastCenter: "东-西",
        eastSouth: "东-南",
        eastNorth: "东-北",
        centerEast: "西-东",
        centerSouth: "西-南",
        centerNorth: "西-北",
        southEast: "南-东",
        southCenter: "南-西",
        southNorth: "南-北",
        northEast: "北-东",
        northCenter: "北-西",
        northSouth: "北-南",
      };
      Object.entries(transferMap).forEach(([sourceKey, route]) => {
        set(
          "紧急调拨",
          q.emergencyTransfers,
          route,
          number(firstDefined(market[sourceKey], logistics[sourceKey])),
        );
      });

      set(
        "技术工人招聘",
        q,
        "hireTechnicians",
        number(
          firstDefined(
            market.productionPersonnelRecruitment,
            humanResources.productionPersonnelRecruitment,
          ),
        ),
      );
      set(
        "技术工人解聘",
        q,
        "fireTechnicians",
        number(
          firstDefined(
            market.productionPersonnelDismissal,
            humanResources.productionPersonnelDismissal,
          ),
        ),
      );
      const hireMarketKeys = [
        "eastStaffRecruitment",
        "centralStaffRecruitment",
        "southStaffRecruitment",
        "northStaffRecruitment",
      ];
      const fireMarketKeys = [
        "eastStaffDismissal",
        "centralStaffDismissal",
        "southStaffDismissal",
        "northStaffDismissal",
      ];
      set(
        "市场人员招聘",
        q,
        "hireSalesStaff",
        sumFields(firstObject(market, humanResources), hireMarketKeys),
      );
      set(
        "市场人员解聘",
        q,
        "fireSalesStaff",
        sumFields(firstObject(market, humanResources), fireMarketKeys),
      );

      set(
        "正常借款",
        q,
        "loan",
        market.loan !== undefined
          ? number(market.loan)
          : number(loans.oneLoan) + number(loans.twoLoan),
      );
      set(
        "还款",
        q,
        "repay",
        number(firstDefined(market.repayment, loans.repayment)),
      );
      set(
        "分红",
        q,
        "dividend",
        number(firstDefined(market.payDividends, loans.payDividends)),
      );

      mapCarbonDecision(
        q,
        quarterNumber,
        carbonReport,
        carbonAsset,
        carbonSystem,
        set,
      );

      const freeAllocationLog = (carbonAsset.stuOperateLogs || []).find(
        (log) =>
          Number(log.quarter) === quarterNumber &&
          String(log.title || "").includes("配额发放"),
      );
      const actualFreeAllocation =
        freeAllocationLog !== undefined
          ? number(freeAllocationLog.msg)
          : undefined;
      if (
        actualFreeAllocation !== undefined &&
        number(production.plannedProduction) > 0
      ) {
        q.carbonBenchmark = 6;
        q.carbonDeclineFactor =
          actualFreeAllocation /
          ((number(production.plannedProduction) / 1000) * 6);
      }

      const openingSnapshot = buildQuarterSnapshot(quarterNumber, {
        production,
        productionSystem,
        purchaseSystem,
        market,
        marketSystem,
        humanResources: isLatest ? humanResources : {},
        humanResourcesSystem,
        carbonAsset: isLatest ? carbonAsset : null,
        carbonSystem: isLatest ? carbonSystem : null,
        actualFreeAllocation: isLatest
          ? actualFreeAllocation
          : undefined,
      });
      if (Object.keys(openingSnapshot).length > 0) {
        state.platformSnapshots[quarterNumber] = openingSnapshot;
        changed.push(`第${quarterNumber}季期初快照`);
      }

      state.platformHistory[quarterNumber] = {
        rawPrice: number(rawPrices[quarterNumber]),
        marketDemand: salesKeys.map((_, index) =>
          number(
            market[
              [
                "eastDemand",
                "centralDemand",
                "southDemand",
                "northDemand",
              ][index]
            ],
          ),
        ),
        salesVolume: salesKeys.map((key) => number(market[key])),
        salesRevenue: [
          number(market.eastMarketSalesVolume) * number(market.eastprice),
          number(market.centralMarketSalesVolume) * number(market.centralprice),
          number(market.southMarketSalesVolume) * number(market.southprice),
          number(market.northMarketSalesVolume) * number(market.northprice),
        ],
      };
    };

    Object.entries(quarterSets)
      .map(([key, endpoints]) => [Number(key), endpoints])
      .filter(
        ([quarterNumber]) =>
          Number.isFinite(quarterNumber) &&
          quarterNumber >= 1 &&
          quarterNumber <= Model.QUARTER_COUNT,
      )
      .sort((a, b) => a[0] - b[0])
      .forEach(([quarterNumber, endpoints]) =>
        mapQuarter(quarterNumber, endpoints, quarterNumber === quarter),
      );

    const latestEndpoints =
      quarterSets[quarter] || result.endpoints || {};
    const preparation =
      latestEndpoints.preparation?.body?.data || {};
    if (Object.keys(preparation).length) {
      state.setup.linePurchase = number(preparation.productionLine);
      state.setup.rawQty = number(preparation.rawMaterials);
      state.setup.rnd = number(preparation.rdInvestment);
      state.setup.hireTechnicians = number(preparation.technologyWorkers);
      state.setup.hireSalesStaff =
        number(preparation.eastStaff) +
        number(preparation.centralStaff) +
        number(preparation.southStaff) +
        number(preparation.northStaff);
      changed.push("第0季筹备");
    }

    const successEndpoints = Object.values(result.endpoints || {}).filter(
      (item) => item.ok,
    ).length;
    const syncedQuarters = Object.keys(quarterSets).length;
    return {
      state,
      quarter,
      fields: changed.length,
      details: [...new Set(changed)],
      successEndpoints,
      totalEndpoints: Object.keys(result.endpoints || {}).length,
      syncedQuarters,
    };
  }

  function mapCarbonDecision(
    q,
    quarter,
    report,
    asset,
    carbonSystem,
    set,
  ) {
    const ceaQuantity = pickNumber(report, [
      "ceaPurchaseQuantity",
      "ceaBuyQuantity",
      "purchaseCeaQuantity",
      "buyCea",
    ]);
    const ccerQuantity = pickNumber(report, [
      "ccerPurchaseQuantity",
      "ccerBuyQuantity",
      "purchaseCcerQuantity",
      "buyCcer",
    ]);
    const ceaPrice = pickNumber(report, [
      "ceaPurchasePrice",
      "ceaPrice",
      "buyCeaPrice",
    ]);
    const ccerPrice = pickNumber(report, [
      "ccerPurchasePrice",
      "ccerPrice",
      "buyCcerPrice",
    ]);
    if (ceaQuantity !== undefined) {
      set("CEA采购", q, "ceaBuyQty", ceaQuantity);
    }
    if (ccerQuantity !== undefined) {
      set("CCER采购", q, "ccerBuyQty", ccerQuantity);
    }
    if (ceaPrice !== undefined) set("CEA价格", q, "ceaPrice", ceaPrice);
    if (ccerPrice !== undefined) {
      set("CCER价格", q, "ccerPrice", ccerPrice);
    }
    const ceaMarket = Array.isArray(carbonSystem.CEAData)
      ? carbonSystem.CEAData.find(
          (item) => Number(item.seasonNumber) === Number(quarter),
        )
      : null;
    const ccerMarket = Array.isArray(carbonSystem.CCERData)
      ? carbonSystem.CCERData.find(
          (item) => Number(item.seasonNumber) === Number(quarter),
        )
      : null;
    if (ceaMarket?.closingPrice !== undefined) {
      set("CEA当期价格", q, "ceaPrice", number(ceaMarket.closingPrice));
    }
    if (ccerMarket?.closingPrice !== undefined) {
      set(
        "CCER当期价格",
        q,
        "ccerPrice",
        number(ccerMarket.closingPrice),
      );
    }
  }

  function buildQuarterSnapshot(
    quarter,
    data,
  ) {
    const production = data.production || {};
    const productionSystem = data.productionSystem || {};
    const purchaseSystem = data.purchaseSystem || {};
    const market = data.market || {};
    const carbonAsset = data.carbonAsset || null;
    const carbonSystem = data.carbonSystem || null;
    const historicalFinance = data.humanResources || {};
    const hrSystemRows = data.humanResourcesSystem?.yyrlzyxxlist;
    const hrSystem =
      Array.isArray(hrSystemRows) && hrSystemRows.length
        ? hrSystemRows[0]
        : {};
    const bodyList = Array.isArray(production.bodyList)
      ? production.bodyList
      : [];
    const bodyValue = (label) => {
      const item = bodyList.find((entry) => entry.label === label);
      return item ? number(item.value) : undefined;
    };
    const lines = Array.isArray(
      production.tblCompanyplanProductionList,
    )
      ? production.tblCompanyplanProductionList
      : [];
    const totalCapacity = lines.reduce(
      (sum, line) =>
        sum + number(line.quarterCapacity || line.capacity),
      0,
    );
    const systemLineCounts = parseList(productionSystem.scxshu);
    const systemCapacities = parseList(productionSystem.xjcnshu);
    const systemRawPrices = parseList(purchaseSystem.ycldjzxt);
    const snapshot = {};
    const assign = (key, value) => {
      if (value !== undefined && Number.isFinite(Number(value))) {
        snapshot[key] = Number(value);
      }
    };
    assign("rawQty", bodyValue("原材料库存"));
    assign("finishedGoods", bodyValue("产成品库存"));
    assign(
      "lines",
      firstDefined(
        systemLineCounts[quarter],
        bodyValue("生产线数量"),
        lines.length,
      ),
    );
    assign(
      "capacity",
      firstDefined(
        systemCapacities[quarter],
        bodyValue("产能"),
        totalCapacity,
      ),
    );
    assign("technicians", bodyValue("技术工人"));
    assign(
      "salesStaff",
      firstDefined(
        hrSystem.central_staff !== undefined
          ? number(hrSystem.east_staff) +
              number(hrSystem.central_staff) +
              number(hrSystem.south_staff) +
              number(hrSystem.north_staff)
          : undefined,
        sumFields(market, [
          "eastStaff",
          "centralStaff",
          "southStaff",
          "northStaff",
        ]),
      ),
    );
    assign("cash", historicalFinance.closingBalanceOfCash);
    assign("equipmentValue", historicalFinance.totalValueOfEquipment);
    assign("liability", historicalFinance.normalLiability);
    assign(
      "abnormalLiability",
      historicalFinance.nonNormalLiabilities,
    );
    assign("equity", historicalFinance.ownersEquity);
    assign(
      "rawUnitCost",
      firstDefined(
        systemRawPrices[quarter],
        historicalFinance.rawMaterialPrices,
      ),
    );
    if (carbonAsset && carbonSystem) {
      const ceaDynamics = (carbonAsset.assetDynamics || []).find(
        (item) => Number(item.prodCode) === 1,
      );
      const ceaTotalHoldings = number(
        carbonSystem.assetCEA?.totalHoldings ??
          ceaDynamics?.totalHoldings,
      );
      const freeAllocationOverride = number(
        data.actualFreeAllocation,
      );
      snapshot.freeAllocationOverride = freeAllocationOverride;
      snapshot.freeCEA =
        ceaTotalHoldings - freeAllocationOverride;
      snapshot.purchasedCEA = 0;
      snapshot.ccer = number(
        carbonSystem.assetCCER?.totalHoldings,
      );
    }
    return snapshot;
  }

  function renderSyncSummary(mapped) {
    return `
      <strong>同步完成：第${mapped.quarter}季</strong>
      <span>已同步第1—${mapped.syncedQuarters || mapped.quarter}季，成功读取 ${mapped.successEndpoints}/${mapped.totalEndpoints} 个当前接口，更新 ${mapped.fields} 项数据。</span>
      <small>${mapped.details.map(escapeHtml).join("、")}</small>
    `;
  }

  function platformErrorMessage(message) {
    if (message.includes("missing_token")) return "请粘贴平台登录令牌。";
    if (message.includes("platform_not_connected")) {
      return "请先保存平台连接。";
    }
    return message || "同步失败，请确认平台仍在登录状态。";
  }

  async function platformApi(path, options = {}) {
    const inviteCode = sessionStorage.getItem(INVITE_KEY) || "";
    const response = await fetch(path, {
      method: options.method || "GET",
      headers: {
        "X-Invite-Code": inviteCode,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    return { ...payload, ok: response.ok && payload.ok !== false };
  }

  function number(value) {
    const parsed = Number(String(value ?? "0").replaceAll(",", ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function firstDefined(...values) {
    return values.find(
      (value) => value !== undefined && value !== null && value !== "",
    );
  }

  function firstObject(...objects) {
    return (
      objects.find(
        (object) =>
          object &&
          typeof object === "object" &&
          Object.keys(object).length > 0,
      ) || {}
    );
  }

  function parseList(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string") return [];
    try {
      const parsed = JSON.parse(value.replaceAll("'", '"'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function flag(value) {
    return value === true || value === 1 || value === "1" || value === "true";
  }

  function sumFields(object, keys) {
    return keys.reduce((sum, key) => sum + number(object[key]), 0);
  }

  function pickNumber(object, keys) {
    for (const key of keys) {
      if (
        object &&
        Object.prototype.hasOwnProperty.call(object, key) &&
        object[key] !== null &&
        object[key] !== ""
      ) {
        return number(object[key]);
      }
    }
    return undefined;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  window.PlatformSync = {
    mapPlatformData,
    syncNow: () => syncDecisions({}),
  };
})();
