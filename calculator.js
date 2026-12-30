(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.LowCarbonModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const QUARTER_COUNT = 8;
  const MATERIALS_PER_PRODUCT = 1.35;
  const LINE_CAPACITY = 50000;
  const LINE_PURCHASE_COST = 500000;
  const LINE_ORDER_COST = 100000;
  const LINE_MAINTENANCE_COST = 12000;
  const RETROFIT_CARBON_REDUCTION_RATE = 0.15;
  const TECHNICIANS_PER_LINE = 3;
  const PRODUCT_BOOK_VALUE = 4;
  const MARKET_NAMES = ["东部", "西部", "南部", "北部"];
  const MARKET_TRANSPORT_RATES = [0.5, 0.1, 0.4, 0.4];

  const TRANSFER_RATES = {
    "北-西": 0.4,
    "北-南": 0.7,
    "北-东": 0.8,
    "西-北": 0.4,
    "西-南": 0.4,
    "西-东": 0.5,
    "南-北": 0.7,
    "南-西": 0.4,
    "南-东": 0.4,
    "东-北": 0.8,
    "东-西": 0.5,
    "东-南": 0.4,
  };

  const DEFAULT_SETTINGS = {
    companyName: "低碳运营模拟企业",
    initialCash: 6500000,
    initialEquity: 6500000,
    openingRawQty: 0,
    openingRawUnitCost: 1.5,
    openingFinishedGoods: 0,
    openingLines: 0,
    openingCapacity: 0,
    openingEquipmentValue: 0,
    openingTechnicians: 0,
    openingSalesStaff: 0,
    openingLiability: 0,
    openingCEA: 0,
    openingCCER: 0,
    setupBudgetCap: 6500000,
    annualLoanRate: 0.04,
    vatRate: 0.06,
    surchargeRate: 0.07,
    incomeTaxRate: 0.25,
    discountRate: 0.02,
    carbonTradeFeeRate: 0.005,
    carbonFineMultiplier: 2,
    ccerOffsetRatio: 0.1,
    dividendEquityThreshold: 8000000,
  };

  const DEFAULT_SETUP = {
    linePurchase: 3,
    rawQty: 800000,
    rawPrice: 1.5,
    rnd: 500000,
    hireTechnicians: 9,
    hireSalesStaff: 4,
    otherSetupCost: 0,
  };

  function defaultMarkets(active) {
    return MARKET_NAMES.map((name, index) => ({
      name,
      price: active ? 7 : 0,
      allocation: active ? 37500 : 0,
      expectedSales: active ? 25000 : 0,
      marketing: 0,
      transportRate: MARKET_TRANSPORT_RATES[index],
    }));
  }

  function defaultQuarter(index, active) {
    return {
      rawPrice: 1.5,
      normalRawQty: active ? 250000 : 0,
      urgentRawQty: 0,
      linePurchase: 0,
      retrofitCount: 0,
      productionPlan: active ? 150000 : 0,
      productionLines: [],
      rnd: 0,
      hireTechnicians: 0,
      fireTechnicians: 0,
      hireSalesStaff: 0,
      fireSalesStaff: 0,
      markets: defaultMarkets(active),
      emergencyTransfers: Object.keys(TRANSFER_RATES).reduce((acc, key) => {
        acc[key] = 0;
        return acc;
      }, {}),
      ceaBuyQty: 0,
      ceaPrice: 60,
      ccerBuyQty: 0,
      ccerPrice: 50,
      carbonFactor: 6,
      carbonBenchmark: 0.55,
      carbonDeclineFactor: Math.max(0.75, 1 - index * 0.025),
      loan: 0,
      repay: 0,
      dividend: 0,
    };
  }

  function createDefaultState() {
    return {
      modelVersion: 3,
      settings: clone(DEFAULT_SETTINGS),
      setup: clone(DEFAULT_SETUP),
      quarters: Array.from({ length: QUARTER_COUNT }, (_, index) =>
        defaultQuarter(index + 1, index === 0),
      ),
    };
  }

  function createBlankState(baseState) {
    const settings = Object.assign(
      clone(DEFAULT_SETTINGS),
      baseState?.settings || {},
    );
    return normalizeState({
      modelVersion: 3,
      settings,
      setup: {
        linePurchase: 0,
        rawQty: 0,
        rawPrice: 1.5,
        rnd: 0,
        hireTechnicians: 0,
        hireSalesStaff: 0,
        otherSetupCost: 0,
      },
      quarters: Array.from(
        { length: QUARTER_COUNT },
        (_, index) => defaultQuarter(index + 1, false),
      ),
    });
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function toNumber(value, fallback) {
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback || 0;
  }

  function nonNegative(value, fallback) {
    return Math.max(0, toNumber(value, fallback));
  }

  function normalizeState(raw) {
    const base = createDefaultState();
    const state = raw && typeof raw === "object" ? raw : {};
    const isLegacyCarbon =
      !state.modelVersion || state.modelVersion < 2;
    const normalized = {
      modelVersion: 3,
      settings: Object.assign(base.settings, state.settings || {}),
      setup: Object.assign(base.setup, state.setup || {}),
      platformSnapshots:
        state.platformSnapshots &&
        typeof state.platformSnapshots === "object"
          ? clone(state.platformSnapshots)
          : {},
      quarters: [],
    };

    for (let index = 0; index < QUARTER_COUNT; index += 1) {
      const source = (state.quarters && state.quarters[index]) || {};
      const quarter = Object.assign(
        defaultQuarter(index + 1, index === 0),
        source,
      );
      if (
        isLegacyCarbon &&
        (Number(quarter.carbonFactor) === 0.6 ||
          Number(quarter.carbonFactor) === 0.65)
      ) {
        quarter.carbonFactor = 6;
      }
      quarter.markets = MARKET_NAMES.map((name, marketIndex) => {
        const market =
          (source.markets && source.markets[marketIndex]) || {};
        return Object.assign(
          defaultMarkets(index === 0)[marketIndex],
          {
            name,
            transportRate: MARKET_TRANSPORT_RATES[marketIndex],
          },
          market,
        );
      });
      quarter.emergencyTransfers = Object.assign(
        {},
        defaultQuarter(index + 1, index === 0).emergencyTransfers,
        source.emergencyTransfers || {},
      );
      quarter.productionLines = Array.isArray(source.productionLines)
        ? source.productionLines.map((line, lineIndex) => ({
            id: nonNegative(line?.id, lineIndex + 1) || lineIndex + 1,
            capacity: nonNegative(line?.capacity),
            carbonFactor:
              isLegacyCarbon &&
              (Number(line?.carbonFactor) === 0.6 ||
                Number(line?.carbonFactor) === 0.65)
                ? 6
                : nonNegative(
                    line?.carbonFactor,
                    quarter.carbonFactor,
                  ),
            enabled: line?.enabled !== false,
            capacityOverride: line?.capacityOverride === true,
            carbonFactorOverride:
              line?.carbonFactorOverride === true,
            retrofitting: line?.retrofitting === true,
            lastRetrofitQuarter:
              line?.lastRetrofitQuarter === null ||
              line?.lastRetrofitQuarter === undefined
                ? null
                : nonNegative(line.lastRetrofitQuarter),
          }))
        : [];
      normalized.quarters.push(quarter);
    }

    return normalized;
  }

  function rawMaterialOrderFee(quantity) {
    const qty = nonNegative(quantity);
    if (qty === 0) return 0;
    if (qty <= 500000) return 40000;
    if (qty <= 1000000) return 80000;
    if (qty <= 1500000) return 120000;
    if (qty <= 2000000) return 160000;
    return 200000;
  }

  function staffRequiredForSales(quantity) {
    const sales = nonNegative(quantity);
    if (sales === 0) return 0;
    return Math.ceil(sales / 100000);
  }

  function productionLabor(production, capacity) {
    const qty = nonNegative(production);
    const cap = nonNegative(capacity);
    if (qty === 0 || cap === 0) {
      return {
        cost: 0,
        shiftCount: 0,
        shiftManagementFee: 0,
        label: "不生产",
      };
    }

    let cost = 0;
    if (qty <= cap) {
      cost = qty * 1.2;
    } else if (qty <= cap * 1.5) {
      cost = cap * 1.2 + (qty - cap) * 1.3;
    } else if (qty <= cap * 2) {
      cost = cap * 1.2 + (qty - cap) * 1.4;
    } else if (qty <= cap * 2.5) {
      cost = cap * 1.2 + cap * 1.4 + (qty - cap * 2) * 1.5;
    } else {
      cost =
        cap * 1.2 + cap * 1.4 + cap * 1.6 + (qty - cap * 3) * 1.6;
    }

    let shiftCount = 1;
    let shiftManagementFee = 10000;
    if (qty > cap * 2.5) {
      shiftCount = 3;
      shiftManagementFee = 20000;
    } else if (qty > cap * 1.5) {
      shiftCount = 2;
      shiftManagementFee = 15000;
    }

    return {
      cost,
      shiftCount,
      shiftManagementFee,
      label:
        shiftCount === 1
          ? "一班次"
          : shiftCount === 2
            ? "两班次"
            : "三班次",
    };
  }

  function createWarning(level, title, detail, action) {
    return { level, title, detail, action };
  }

  function calculateSetup(settings, setup) {
    const linePurchase = nonNegative(setup.linePurchase);
    const rawQty = nonNegative(setup.rawQty);
    const rnd = nonNegative(setup.rnd);
    const hireTechnicians = nonNegative(setup.hireTechnicians);
    const hireSalesStaff = nonNegative(setup.hireSalesStaff);
    const otherSetupCost = nonNegative(setup.otherSetupCost);
    const rawCost = rawQty * nonNegative(setup.rawPrice);
    const lineCost = linePurchase * (LINE_PURCHASE_COST + LINE_ORDER_COST);
    const hiringCost = (hireTechnicians + hireSalesStaff) * 500;
    const trainingCost = (hireTechnicians + hireSalesStaff) * 1000;
    const setupWages =
      hireTechnicians * 3750 + hireSalesStaff * 4500;
    const totalBudget =
      rawCost +
      lineCost +
      rnd +
      hiringCost +
      trainingCost +
      setupWages +
      otherSetupCost;
    const remainingCash = nonNegative(settings.initialCash) - totalBudget;
    const overBudget = totalBudget > nonNegative(settings.setupBudgetCap);
    const expenseEquityImpact = rnd + hiringCost + trainingCost + setupWages;
    const warnings = [];
    if (rnd < 500000) {
      warnings.push(
        createWarning(
          "warning",
          "研发投入低于规则最低值",
          "平台规则要求第0季研发投入至少 50 万元，以保证产品达到合格要求。",
          "将研发投入调整到至少 500,000 元。",
        ),
      );
    }
    if (overBudget) {
      warnings.push(
        createWarning(
          "danger",
          "第0季筹备预算超限",
          `筹备支出 ${formatMoney(totalBudget)}，超过上限 ${formatMoney(settings.setupBudgetCap)}。`,
          "减少生产线、原材料、研发或人员投入。",
        ),
      );
    }

    return {
      rawCost,
      lineCost,
      hiringCost,
      trainingCost,
      setupWages,
      rnd,
      otherSetupCost,
      totalBudget,
      remainingCash,
      budgetCap: nonNegative(settings.setupBudgetCap),
      capRemaining: nonNegative(settings.setupBudgetCap) - totalBudget,
      overBudget,
      lines: nonNegative(settings.openingLines) + linePurchase,
      capacity:
        nonNegative(settings.openingCapacity) + linePurchase * LINE_CAPACITY,
      rawQty: nonNegative(settings.openingRawQty) + rawQty,
      rawUnitCost:
        nonNegative(settings.openingRawQty) +
          rawQty >
        0
          ? (nonNegative(settings.openingRawQty) *
              nonNegative(settings.openingRawUnitCost) +
            rawQty * nonNegative(setup.rawPrice, 1.5)) /
            (nonNegative(settings.openingRawQty) + rawQty)
          : nonNegative(settings.openingRawUnitCost, 1.5),
      technicians:
        nonNegative(settings.openingTechnicians) + hireTechnicians,
      salesStaff:
        nonNegative(settings.openingSalesStaff) + hireSalesStaff,
      equipmentValue:
        nonNegative(settings.openingEquipmentValue) +
        linePurchase * LINE_PURCHASE_COST,
      equity:
        nonNegative(settings.initialEquity) - expenseEquityImpact,
      warnings,
    };
  }

  function resolveProductionLines(
    quarter,
    lineCount,
    totalCapacity,
    inheritedLines,
  ) {
    const safeLineCount = Math.max(0, Math.floor(nonNegative(lineCount)));
    const roundedTotalCapacity = Math.round(nonNegative(totalCapacity));
    const fallbackBase =
      safeLineCount > 0
        ? Math.floor(roundedTotalCapacity / safeLineCount)
        : 0;
    const remainder =
      safeLineCount > 0
        ? roundedTotalCapacity - fallbackBase * safeLineCount
        : 0;
    const configured = Array.isArray(quarter.productionLines)
      ? quarter.productionLines
      : [];
    const inherited = Array.isArray(inheritedLines)
      ? inheritedLines
      : [];
    return Array.from({ length: safeLineCount }, (_, index) => {
      const source = configured[index] || {};
      const inheritedLine = inherited[index] || null;
      const useConfiguredCapacity =
        source.capacityOverride === true ||
        (!inheritedLine &&
          Object.prototype.hasOwnProperty.call(source, "capacity"));
      return {
        id: nonNegative(source.id, index + 1) || index + 1,
        capacity: useConfiguredCapacity
          ? Math.round(nonNegative(source.capacity))
          : inheritedLine
            ? Math.round(nonNegative(inheritedLine.capacity))
          : fallbackBase + (index >= safeLineCount - remainder ? 1 : 0),
        carbonFactor:
          source.carbonFactorOverride === true ||
          (!inheritedLine &&
            Object.prototype.hasOwnProperty.call(
              source,
              "carbonFactor",
            )) ||
          (Object.prototype.hasOwnProperty.call(
            source,
            "carbonFactor",
          ) &&
            Math.abs(
              Number(source.carbonFactor) -
                Number(quarter.carbonFactor),
            ) > 0.000001)
            ? nonNegative(source.carbonFactor)
            : nonNegative(
                inheritedLine?.carbonFactor,
                quarter.carbonFactor,
              ),
        enabled: Object.keys(source).length
          ? source.enabled !== false
          : inheritedLine?.enabled !== false,
        capacityOverride: source.capacityOverride === true,
        carbonFactorOverride:
          source.carbonFactorOverride === true,
        retrofitting:
          Object.keys(source).length
            ? source.retrofitting === true
            : inheritedLine?.retrofitting === true,
        lastRetrofitQuarter:
          source.lastRetrofitQuarter ??
          inheritedLine?.lastRetrofitQuarter ??
          null,
      };
    });
  }

  function linePriority(a, b) {
    if (b.capacity !== a.capacity) return b.capacity - a.capacity;
    if (a.carbonFactor !== b.carbonFactor) {
      return a.carbonFactor - b.carbonFactor;
    }
    return b.id - a.id;
  }

  function allocateProductionByLine(lines, targetProduction) {
    const target = nonNegative(targetProduction);
    const allocations = new Map(
      lines.map((line) => [line.id, 0]),
    );
    const sorted = [...lines].sort(linePriority);
    const totalCapacity = lines.reduce(
      (sum, line) => sum + nonNegative(line.capacity),
      0,
    );
    if (target <= 0 || totalCapacity <= 0) {
      return lines.map((line) => ({
        ...line,
        production: 0,
        emissions: 0,
      }));
    }

    function fillSequential(multiplier, remaining) {
      let left = remaining;
      for (const line of sorted) {
        if (left <= 0) break;
        const available = nonNegative(line.capacity) * multiplier;
        const assigned = Math.min(left, available);
        allocations.set(line.id, (allocations.get(line.id) || 0) + assigned);
        left -= assigned;
      }
      return left;
    }

    function fillAll(multiplier) {
      sorted.forEach((line) => {
        allocations.set(
          line.id,
          nonNegative(line.capacity) * multiplier,
        );
      });
    }

    if (target <= totalCapacity) {
      fillSequential(1, target);
    } else if (target <= totalCapacity * 1.5) {
      fillAll(1);
      fillSequential(0.5, target - totalCapacity);
    } else if (target <= totalCapacity * 2) {
      fillSequential(2, target);
    } else if (target <= totalCapacity * 2.5) {
      fillAll(2);
      fillSequential(0.5, target - totalCapacity * 2);
    } else {
      fillSequential(3, target);
    }

    return lines.map((line) => {
      const production = allocations.get(line.id) || 0;
      return {
        ...line,
        production,
        emissions:
          Math.round(
            (production * nonNegative(line.carbonFactor)) / 1000 * 1000,
          ) / 1000,
      };
    });
  }

  function calculateQuarter(settings, quarter, openingState, quarterNumber) {
    const s = settings;
    const q = quarter;
    const warnings = [];
    const rawPrice = nonNegative(q.rawPrice, 1.5);
    const openingRawQty = nonNegative(openingState.rawQty);
    const urgentRawQty = nonNegative(q.urgentRawQty);
    const normalRawQty = nonNegative(q.normalRawQty);
    const productionPlan = nonNegative(q.productionPlan);
    const existingLines = nonNegative(openingState.lines);
    const existingCapacity = nonNegative(openingState.capacity);
    const requestedFireTechnicians = nonNegative(q.fireTechnicians);
    const requestedFireSalesStaff = nonNegative(q.fireSalesStaff);
    const fireTechnicians = Math.min(
      requestedFireTechnicians,
      nonNegative(openingState.technicians),
    );
    const fireSalesStaff = Math.min(
      requestedFireSalesStaff,
      nonNegative(openingState.salesStaff),
    );
    const activeTechnicians = Math.max(
      0,
      nonNegative(openingState.technicians) - fireTechnicians,
    );
    const activeSalesStaff = Math.max(
      0,
      nonNegative(openingState.salesStaff) - fireSalesStaff,
    );
    const allProductionLines = resolveProductionLines(
      q,
      existingLines,
      existingCapacity,
      openingState.productionLines,
    );
    const enabledProductionLines = allProductionLines.filter(
      (line) => line.enabled,
    );
    const staffedLines = Math.min(
      enabledProductionLines.length,
      Math.floor(activeTechnicians / TECHNICIANS_PER_LINE),
    );
    const technicianShortfall = Math.max(
      0,
      enabledProductionLines.length * TECHNICIANS_PER_LINE -
        activeTechnicians,
    );
    const runnableLineIds = new Set(
      [...enabledProductionLines]
        .sort(linePriority)
        .slice(0, staffedLines)
        .map((line) => line.id),
    );
    const runnableProductionLines = enabledProductionLines
      .filter((line) => runnableLineIds.has(line.id))
      .sort(linePriority);
    const staffedCapacity = runnableProductionLines.reduce(
      (sum, line) => sum + nonNegative(line.capacity),
      0,
    );
    const rawAvailable = openingRawQty + urgentRawQty;
    const maxProductionFromRaw = Math.floor(
      rawAvailable / MATERIALS_PER_PRODUCT,
    );
    const maxProductionFromCapacity = staffedCapacity * 3;
    const maxProduction = Math.min(
      maxProductionFromRaw,
      maxProductionFromCapacity,
    );
    const actualProduction = Math.max(
      0,
      Math.floor(Math.min(productionPlan, maxProduction)),
    );
    const capacityRatio =
      staffedCapacity > 0 ? actualProduction / staffedCapacity : 0;
    const allocationRule =
      capacityRatio <= 1
        ? {
            label: "一班次顺序排产",
            detail:
              "计划不超过1倍产能：优先高产能生产线，按白班满负荷依次排产。",
          }
        : capacityRatio <= 1.5
          ? {
              label: "全员白班 + 加班",
              detail:
                "计划在1—1.5倍产能：所有生产线先排白班，剩余量由高优先级线按0.5倍产能加班。",
            }
          : capacityRatio <= 2
            ? {
                label: "两班次顺序排产",
                detail:
                  "计划在1.5—2倍产能：优先高产能生产线按白班、中班满负荷依次排产；尚未排到的线待机。",
              }
            : capacityRatio <= 2.5
              ? {
                  label: "全员两班 + 加班",
                  detail:
                    "计划在2—2.5倍产能：所有生产线先排满两班，剩余量由高优先级线按0.5倍产能加班。",
                }
              : {
                  label: "三班次顺序排产",
                  detail:
                    "计划在2.5—3倍产能：优先高产能生产线按白班、中班、夜班满负荷依次排产。",
                };
    const allocatedProductionLines = allocateProductionByLine(
      runnableProductionLines,
      actualProduction,
    );
    const allocationById = new Map(
      allocatedProductionLines.map((line) => [line.id, line]),
    );
    const lineAllocations = allProductionLines.map((line) => {
      const allocated = allocationById.get(line.id);
      return {
        ...line,
        runnable: runnableLineIds.has(line.id),
        production: allocated ? allocated.production : 0,
        emissions: allocated ? allocated.emissions : 0,
        operating:
          line.enabled &&
          runnableLineIds.has(line.id) &&
          Boolean(allocated && allocated.production > 0),
      };
    });
    const lineEmissionsTotal = lineAllocations.reduce(
      (sum, line) => sum + line.emissions,
      0,
    );
    const selectedRetrofitLines = lineAllocations.filter(
      (line) => line.enabled && line.retrofitting,
    );
    const validRetrofitLines = selectedRetrofitLines.filter(
      (line) =>
        line.lastRetrofitQuarter === null ||
        quarterNumber - line.lastRetrofitQuarter >= 2,
    );
    const invalidRetrofitLines = selectedRetrofitLines.filter(
      (line) => !validRetrofitLines.some((valid) => valid.id === line.id),
    );
    const retrofitLineIds = new Set(
      validRetrofitLines.map((line) => line.id),
    );
    lineAllocations.forEach((line) => {
      line.canRetrofit =
        line.lastRetrofitQuarter === null ||
        quarterNumber - line.lastRetrofitQuarter >= 2;
      line.retrofitApplied = retrofitLineIds.has(line.id);
    });
    const weightedCarbonFactor =
      actualProduction > 0
        ? (lineEmissionsTotal * 1000) / actualProduction
        : nonNegative(q.carbonFactor);
    const productionDeviation = Math.abs(actualProduction - productionPlan);
    const materialsUsed = actualProduction * MATERIALS_PER_PRODUCT;
    const openingMaterialUsed = Math.min(materialsUsed, openingRawQty);
    const urgentMaterialUsed = Math.min(
      urgentRawQty,
      Math.max(0, materialsUsed - openingRawQty),
    );
    const materialCost =
      openingMaterialUsed * nonNegative(openingState.rawUnitCost, 1.5) +
      urgentMaterialUsed * (rawPrice + 1);
    const rawLeftAfterProduction = Math.max(
      0,
      rawAvailable - materialsUsed,
    );
    const rawValueAfterProduction =
      Math.max(0, openingRawQty - openingMaterialUsed) *
        nonNegative(openingState.rawUnitCost, 1.5) +
      Math.max(0, urgentRawQty - urgentMaterialUsed) * (rawPrice + 1);
    const rawUnitCostAfterProduction =
      rawLeftAfterProduction > 0
        ? rawValueAfterProduction / rawLeftAfterProduction
        : nonNegative(openingState.rawUnitCost, 1.5);
    const endingRawQty = rawLeftAfterProduction + normalRawQty;
    const endingRawUnitCost =
      endingRawQty > 0
        ? (rawValueAfterProduction + normalRawQty * rawPrice) /
          endingRawQty
        : rawPrice;
    const rawOrderFee = rawMaterialOrderFee(normalRawQty);
    const normalRawPurchaseCash = normalRawQty * rawPrice;
    const urgentRawPurchaseCash = urgentRawQty * (rawPrice + 1);
    const urgentRawPremium = urgentRawQty;
    const urgentRawGoodsCash = urgentRawPurchaseCash - urgentRawPremium;
    const rawPurchaseCash =
      normalRawPurchaseCash + urgentRawPurchaseCash;

    if (
      productionPlan > 0 &&
      staffedLines < enabledProductionLines.length
    ) {
      warnings.push(
        createWarning(
          "danger",
          "熟练技术工人不足",
          `已启用 ${formatCount(enabledProductionLines.length)} 条生产线，仅能开动 ${formatCount(staffedLines)} 条，缺少 ${formatCount(technicianShortfall)} 名熟练技术工人。`,
          "补招技术工人；新员工当季培训，下一季才可操作生产线。",
        ),
      );
    }
    if (productionPlan > actualProduction + 0.5) {
      const limitingFactor =
        maxProductionFromRaw <= maxProductionFromCapacity
          ? "原材料"
          : staffedLines < enabledProductionLines.length
            ? "熟练技术工人"
            : "生产产能";
      warnings.push(
        createWarning(
          "warning",
          "生产计划无法全部完成",
          `计划 ${formatCount(productionPlan)}，系统最多生产 ${formatCount(actualProduction)}，主要限制为${limitingFactor}。`,
          productionPlan - actualProduction >= 10
            ? "计划偏离 10 个以上会触发团队表现扣分；补齐限制项后再提交计划。"
            : "调整生产计划或补齐限制项。",
        ),
      );
    }
    const currentRawProductCapacity = Math.floor(
      openingRawQty / MATERIALS_PER_PRODUCT,
    );
    if (
      productionPlan > 0 &&
      productionPlan < currentRawProductCapacity - 0.5
    ) {
      const surplusRaw =
        openingRawQty - productionPlan * MATERIALS_PER_PRODUCT;
      warnings.push(
        createWarning(
          "info",
          "计划产量低于现有原材料可生产量",
          `期初原材料可生产约 ${formatCount(currentRawProductCapacity)} 个产品，当前计划 ${formatCount(productionPlan)} 个，预计剩余 ${formatCount(surplusRaw)} 单位原材料，可再生产约 ${formatCount(surplusRaw / MATERIALS_PER_PRODUCT)} 个产品。`,
          "若市场需求允许，可提高生产计划；否则请控制下一季正常采购量，避免原料库存积压。",
        ),
      );
    }
    if (productionPlan > openingRawQty / MATERIALS_PER_PRODUCT + 0.5) {
      const suggestedUrgent = Math.max(
        0,
        Math.ceil(productionPlan * MATERIALS_PER_PRODUCT - openingRawQty),
      );
      warnings.push(
        createWarning(
          "warning",
          "本季原材料不足",
          `若完成本季计划，至少需非正常采购 ${formatCount(suggestedUrgent)} 单位；非正常采购每单位增加 1 元。`,
          q.urgentRawQty >= suggestedUrgent
            ? "当前急采数量已覆盖计划需求。"
            : "可点击“补足本季急采”自动填入建议值。",
        ),
      );
    }
    if (normalRawQty > 0) {
      warnings.push(
        createWarning(
          "info",
          "正常采购当季不可使用",
          `本季正常采购 ${formatCount(normalRawQty)} 单位将在下一季进入可用库存。`,
          "本季生产请以期初库存和急采数量测算。",
        ),
      );
    }
    if (invalidRetrofitLines.length > 0) {
      warnings.push(
        createWarning(
          "warning",
          "部分生产线暂不能再次改造",
          `生产线 ${invalidRetrofitLines.map((line) => line.id).join("、")} 距离上次改造不足 2 个季度，本次不会计改造费用，也不会降低碳因子。`,
          "取消这些线的改造勾选，或至少间隔 2 个季度后再改造。",
        ),
      );
    }

    const labor = productionLabor(actualProduction, staffedCapacity);
    const maintenance = existingLines * LINE_MAINTENANCE_COST;
    const equipmentDepreciation =
      nonNegative(openingState.equipmentValue) * 0.025;
    const linePurchase = nonNegative(q.linePurchase);
    const lineInvestment = linePurchase * LINE_PURCHASE_COST;
    const lineOrderCost = linePurchase * LINE_ORDER_COST;
    const equityAtOpening = nonNegative(openingState.equity);
    const lineCap = equityAtOpening / 3;
    if (lineInvestment > lineCap + 0.5) {
      warnings.push(
        createWarning(
          "danger",
          "生产线投资超过所有者权益 1/3",
          `本季生产线投资 ${formatMoney(lineInvestment)}，允许上限为 ${formatMoney(lineCap)}。`,
          "减少生产线采购，或先通过经营增加所有者权益。",
        ),
      );
    }

    let finishedGoods = nonNegative(openingState.finishedGoods);
    const productionAdded = actualProduction;
    const availableFinished = finishedGoods + productionAdded;
    let salesStock = availableFinished;
    let revenue = 0;
    let transportCost = 0;
    let marketingCost = 0;
    let expectedSalesTotal = 0;
    let allocationTotal = 0;
    const markets = MARKET_NAMES.map((name, index) => {
      const source =
        (q.markets && q.markets[index]) || {};
      const price = nonNegative(source.price);
      const allocation = nonNegative(source.allocation);
      const expectedSales = nonNegative(source.expectedSales);
      const marketing = nonNegative(source.marketing);
      const actualSales = Math.min(expectedSales, allocation, salesStock);
      const unmet = expectedSales - actualSales;
      salesStock -= actualSales;
      revenue += price * actualSales;
      transportCost += actualSales * MARKET_TRANSPORT_RATES[index];
      marketingCost += marketing;
      expectedSalesTotal += expectedSales;
      allocationTotal += allocation;
      return {
        name,
        price,
        allocation,
        expectedSales,
        marketing,
        actualSales,
        unmet,
        requiredStaff: staffRequiredForSales(expectedSales),
        transportCost: actualSales * MARKET_TRANSPORT_RATES[index],
      };
    });
    const endingFinishedGoods = Math.max(0, salesStock);
    const transferDetails = Object.entries(q.emergencyTransfers || {}).map(
      ([route, quantityValue]) => {
        const quantity = nonNegative(quantityValue);
        const variableRate = TRANSFER_RATES[route] || 0;
        const fixed = quantity > 0 ? 10000 : 0;
        return {
          route,
          quantity,
          fixed,
          variable: quantity * variableRate,
          total: fixed + quantity * variableRate,
        };
      },
    );
    const transferCost = transferDetails.reduce(
      (sum, item) => sum + item.total,
      0,
    );
    const marketStaffRequired = markets.reduce(
      (sum, market) => sum + market.requiredStaff,
      0,
    );

    if (expectedSalesTotal > availableFinished + 0.5) {
      warnings.push(
        createWarning(
          "warning",
          "预计销量超过可供产品",
          `可供销售 ${formatCount(availableFinished)}，预计销量 ${formatCount(expectedSalesTotal)}；测算按实际可供产品封顶。`,
          "提高产量、降低销量计划，或保留期初产成品。",
        ),
      );
    }
    if (
      productionPlan > 0 &&
      Math.abs(allocationTotal - productionPlan) > 0.5
    ) {
      warnings.push(
        createWarning(
          "warning",
          "市场投放量合计与生产计划不一致",
          `四个市场投放量合计 ${formatCount(allocationTotal)}，生产计划 ${formatCount(productionPlan)}。`,
          "按平台规则，各市场投放量总和应与计划生产量相等。",
        ),
      );
    }
    q.markets.forEach((market, index) => {
      const price = nonNegative(market.price);
      if (productionPlan > 0 && (price < 5 || price > 9)) {
        warnings.push(
          createWarning(
            "warning",
            `${MARKET_NAMES[index]}部价格超出区间`,
            `当前价格 ${price.toFixed(2)} 元，系统允许区间为 5—9 元。`,
            "调整到平台允许范围内后再提交。",
          ),
        );
      }
    });
    if (
      q.normalRawQty > 0 ||
      q.linePurchase > 0
    ) {
      if (q.linePurchase > 0) {
        warnings.push(
          createWarning(
            "info",
            "新生产线下一季启用",
            `本季购买 ${formatCount(q.linePurchase)} 条生产线，下一季形成 ${formatCount(linePurchase * LINE_CAPACITY)} 单位新增产能。`,
            "本季生产计划不能使用新线产能。",
          ),
        );
      }
    }
    if (marketStaffRequired > activeSalesStaff) {
      warnings.push(
        createWarning(
          "warning",
          "市场人员匹配不足",
          `按各市场预计销量至少需要 ${formatCount(marketStaffRequired)} 名正式市场人员，当前 ${formatCount(activeSalesStaff)} 名。`,
          "新招聘人员本季培训，不能立即销售。",
        ),
      );
    }
    if (
      requestedFireTechnicians >
      nonNegative(openingState.technicians)
    ) {
      warnings.push(
        createWarning(
          "warning",
          "技术工人解聘数量超过在岗人数",
          `期初仅 ${formatCount(openingState.technicians)} 名技术工人，测算只按可解聘人数计安置费。`,
          "下调解聘数量。",
        ),
      );
    }
    if (
      requestedFireSalesStaff >
      nonNegative(openingState.salesStaff)
    ) {
      warnings.push(
        createWarning(
          "warning",
          "市场人员解聘数量超过在岗人数",
          `期初仅 ${formatCount(openingState.salesStaff)} 名市场人员，测算只按可解聘人数计安置费。`,
          "下调解聘数量。",
        ),
      );
    }
    if (
      q.loan > 0 &&
      q.repay > 0
    ) {
      warnings.push(
        createWarning(
          "danger",
          "借款与还款不能同时发生",
          "平台规则规定借款时不能还款，还款时不能借款。",
          "保留其中一个决策，另一个改为 0。",
        ),
      );
    }

    const hireTechnicians = nonNegative(q.hireTechnicians);
    const hireSalesStaff = nonNegative(q.hireSalesStaff);
    const recruitmentCost =
      (hireTechnicians + hireSalesStaff) * 500;
    const trainingCost =
      (hireTechnicians + hireSalesStaff) * 1000;
    const severanceCost =
      fireTechnicians * 5000 + fireSalesStaff * 6000;
    const salaryCost =
      activeTechnicians * 7500 +
      activeSalesStaff * 9000 +
      hireTechnicians * 3750 +
      hireSalesStaff * 4500;
    const humanResourceCost =
      recruitmentCost + trainingCost + severanceCost + salaryCost;

    const rndCost = nonNegative(q.rnd);
    const retrofitCount = validRetrofitLines.length;
    const retrofitCost = retrofitCount * 100000;

    const carbon = calculateCarbon(
      s,
      q,
      actualProduction,
      openingState,
      lineEmissionsTotal,
    );
    const carbonPurchaseCash = carbon.ceaSpend + carbon.ccerSpend;
    const carbonTradeFee =
      (carbon.ceaSpend + carbon.ccerSpend) *
      nonNegative(s.carbonTradeFeeRate);
    const carbonPenalty =
      carbon.unsettled *
      carbon.marketPrice *
      nonNegative(s.carbonFineMultiplier);

    const interest =
      nonNegative(openingState.liability) *
        (nonNegative(s.annualLoanRate) / 4) +
      nonNegative(openingState.abnormalLiability) *
        4 *
        (nonNegative(s.annualLoanRate) / 4);
    const productCost =
      materialCost +
      labor.cost +
      labor.shiftManagementFee +
      maintenance +
      equipmentDepreciation;
    const sellingCost =
      marketingCost +
      transportCost +
      transferCost +
      rawOrderFee +
      lineOrderCost;
    const administrationCost = humanResourceCost;
    const financialCost = interest;
    const otherCost = carbonTradeFee + carbonPenalty;
    const vat =
      (revenue / (1 + nonNegative(s.vatRate))) *
      nonNegative(s.vatRate);
    const surcharge = vat * nonNegative(s.surchargeRate);
    const taxableProfit =
      revenue / (1 + nonNegative(s.vatRate)) -
      productCost -
      sellingCost -
      administrationCost -
      rndCost -
      retrofitCost -
      financialCost -
      otherCost -
      surcharge;
    const incomeTax =
      Math.max(0, taxableProfit) * nonNegative(s.incomeTaxRate);
    const taxCost = vat + surcharge + incomeTax;
    const netProfit =
      revenue -
      productCost -
      sellingCost -
      administrationCost -
      rndCost -
      retrofitCost -
      financialCost -
      otherCost -
      taxCost;

    const loan = nonNegative(q.loan);
    const repayment = nonNegative(q.repay);
    const dividend = nonNegative(q.dividend);
    if (
      dividend > 0 &&
      equityAtOpening <= nonNegative(s.dividendEquityThreshold)
    ) {
      warnings.push(
        createWarning(
          "danger",
          "暂不具备分红资格",
          `所有者权益需超过 ${formatMoney(s.dividendEquityThreshold)} 才能发放红利。`,
          "将红利改为 0。",
        ),
      );
    }

    const cashOutflow =
      rawPurchaseCash +
      rawOrderFee +
      lineInvestment +
      lineOrderCost +
      retrofitCost +
      rndCost +
      marketingCost +
      transportCost +
      transferCost +
      humanResourceCost +
      maintenance +
      financialCost +
      taxCost +
      carbonPurchaseCash +
      carbonTradeFee +
      carbonPenalty +
      repayment +
      dividend;
    const cashInflow = 0.5 * revenue + loan;
    const cashBeforeSettlement =
      nonNegative(openingState.cash) + cashInflow - cashOutflow;
    const minimumCash = 0.5 * revenue;
    const newAbnormalLiability = Math.max(
      0,
      minimumCash - cashBeforeSettlement,
    );
    const endingCash = Math.max(cashBeforeSettlement, minimumCash);
    const normalLiability = Math.max(
      0,
      nonNegative(openingState.liability) +
        nonNegative(openingState.abnormalLiability) +
        loan -
        repayment,
    );
    const endingLiability = normalLiability + newAbnormalLiability;
    const endingEquity = equityAtOpening + netProfit - dividend;
    const endingEquipmentValue = Math.max(
      0,
      nonNegative(openingState.equipmentValue) -
        equipmentDepreciation +
        lineInvestment,
    );
    const nextExistingProductionLines = allProductionLines.map((line) => {
      const retrofitApplied = retrofitLineIds.has(line.id);
      const nextCarbonFactor = retrofitApplied
        ? Math.round(
            nonNegative(line.carbonFactor) *
              (1 - RETROFIT_CARBON_REDUCTION_RATE) *
              100,
          ) / 100
        : nonNegative(line.carbonFactor);
      return {
        ...line,
        capacity: Math.floor(nonNegative(line.capacity) * 0.975),
        carbonFactor: nextCarbonFactor,
        enabled: true,
        capacityOverride: false,
        carbonFactorOverride: false,
        retrofitting: false,
        lastRetrofitQuarter: retrofitApplied
          ? quarterNumber
          : line.lastRetrofitQuarter,
      };
    });
    const nextLineId =
      nextExistingProductionLines.reduce(
        (maxId, line) => Math.max(maxId, line.id),
        0,
      ) + 1;
    const purchasedProductionLines = Array.from(
      { length: Math.floor(linePurchase) },
      (_, index) => ({
        id: nextLineId + index,
        capacity: LINE_CAPACITY,
        carbonFactor: nonNegative(q.carbonFactor),
        enabled: true,
        capacityOverride: false,
        carbonFactorOverride: false,
        retrofitting: false,
        lastRetrofitQuarter: null,
      }),
    );
    const endingProductionLines = [
      ...nextExistingProductionLines,
      ...purchasedProductionLines,
    ];
    lineAllocations.forEach((line) => {
      const nextLine = endingProductionLines.find(
        (next) => next.id === line.id,
      );
      line.nextCarbonFactor = nextLine
        ? nextLine.carbonFactor
        : line.carbonFactor;
    });
    const endingLines = endingProductionLines.length;
    const endingCapacity = endingProductionLines.reduce(
      (sum, line) => sum + nonNegative(line.capacity),
      0,
    );
    const endingTechnicians =
      Math.max(
        0,
        nonNegative(openingState.technicians) - fireTechnicians,
      ) + hireTechnicians;
    const endingSalesStaff =
      Math.max(
        0,
        nonNegative(openingState.salesStaff) - fireSalesStaff,
      ) + hireSalesStaff;

    if (newAbnormalLiability > 0) {
      warnings.push(
        createWarning(
          "danger",
          "现金不足，将产生非正常负债",
          `测算需自动形成 ${formatMoney(newAbnormalLiability)} 非正常负债，利息按正常利率的约 4 倍计。`,
          "优先增加正常借款、压降非关键支出，或延后生产线及碳资产投入。",
        ),
      );
    }
    if (
      endingEquity > 0 &&
      endingLiability / endingEquity >= 10
    ) {
      warnings.push(
        createWarning(
          "danger",
          "触及破产线",
          `预计负债 / 所有者权益为 ${formatRatio(endingLiability / endingEquity)}，达到 10 倍将触发破产。`,
          "减少负债并提升经营现金。",
        ),
      );
    }
    if (carbon.unsettled > 0.5) {
      warnings.push(
        createWarning(
          "danger",
          "碳配额仍有缺口",
          `预计未履约 ${formatCarbon(carbon.unsettled)}，可能产生未履约罚款。`,
          `建议至少增购 ${formatCarbon(carbon.minimumCeaGap)} CEA，或使用可用 CCER 抵销。`,
        ),
      );
    } else if (carbon.ceaGapBeforePurchase > 0.5) {
      warnings.push(
        createWarning(
          "info",
          "碳配额需补足",
          `免费配额与计划碳交易资产抵扣后，仍需 ${formatCarbon(carbon.minimumCeaGap)} CEA。`,
          "将缺口填入 CEA 采购数量，预算中自动加入成交额和手续费。",
        ),
      );
    }

    const rawShortageForPlan = Math.max(
      0,
      productionPlan * MATERIALS_PER_PRODUCT - openingRawQty,
    );
    const rawRecommendation = Math.max(
      0,
      Math.ceil(rawShortageForPlan),
    );
    const procurementBudget =
      rawPurchaseCash +
      rawOrderFee +
      lineInvestment +
      lineOrderCost +
      retrofitCost +
      carbonPurchaseCash +
      carbonTradeFee;
    const cashGapBeforeLoan = Math.max(
      0,
      cashOutflow -
        (nonNegative(openingState.cash) +
          0.5 * revenue +
          loan),
    );

    return {
      quarterNumber,
      opening: clone(openingState),
      inputs: clone(q),
      lines: {
        opening: existingLines,
        enabled: enabledProductionLines.length,
        staffed: staffedLines,
        ending: endingLines,
        purchased: linePurchase,
      },
      technicians: {
        opening: nonNegative(openingState.technicians),
        active: activeTechnicians,
        ending: endingTechnicians,
        shortfall: technicianShortfall,
      },
      capacity: {
        opening: existingCapacity,
        staffed: staffedCapacity,
        maxFromCapacity: maxProductionFromCapacity,
        ending: endingCapacity,
      },
      production: {
        plan: productionPlan,
        actual: actualProduction,
        maxFromRaw: maxProductionFromRaw,
        max: maxProduction,
        deviation: productionDeviation,
        labor,
        materialsUsed,
        lineAllocations,
        allocationRule,
        emissions: lineEmissionsTotal,
        weightedCarbonFactor,
        currentRawProductCapacity,
        nextQuarterLines: endingProductionLines,
        retrofitCount,
        retrofitLineIds: Array.from(retrofitLineIds),
        invalidRetrofitLineIds: invalidRetrofitLines.map(
          (line) => line.id,
        ),
      },
      rawMaterials: {
        price: rawPrice,
        openingQty: openingRawQty,
        urgentQty: urgentRawQty,
        normalOrderQty: normalRawQty,
        available: rawAvailable,
        used: materialsUsed,
        endingQty: endingRawQty,
        endingUnitCost: endingRawUnitCost,
        shortageForPlan: rawShortageForPlan,
        recommendedUrgentQty: rawRecommendation,
        orderFee: rawOrderFee,
        normalPurchaseCash: normalRawPurchaseCash,
        urgentPurchaseCash: urgentRawPurchaseCash,
        urgentGoodsCash: urgentRawGoodsCash,
        urgentPremium: urgentRawPremium,
        purchaseCash: rawPurchaseCash,
        materialCost,
      },
      markets: {
        details: markets,
        expectedSales: expectedSalesTotal,
        allocation: allocationTotal,
        revenue,
        transportCost,
        marketingCost,
        transferCost,
        transferDetails,
        requiredStaff: marketStaffRequired,
        staffShortfall: Math.max(
          0,
          marketStaffRequired - activeSalesStaff,
        ),
      },
      inventory: {
        openingFinishedGoods: finishedGoods,
        produced: productionAdded,
        availableFinished,
        endingFinishedGoods,
        productStorageCost: endingFinishedGoods * 0.5,
      },
      humanResources: {
        activeTechnicians,
        activeSalesStaff,
        endingTechnicians,
        endingSalesStaff,
        recruitmentCost,
        trainingCost,
        severanceCost,
        salaryCost,
        total: humanResourceCost,
      },
      carbon,
      incomeStatement: {
        revenue,
        productCost,
        sellingCost,
        administrationCost,
        rndCost,
        retrofitCost,
        financialCost,
        otherCost,
        vat,
        surcharge,
        incomeTax,
        taxCost,
        taxableProfit,
        netProfit,
      },
      cashFlow: {
        openingCash: nonNegative(openingState.cash),
        cashInflow,
        cashOutflow,
        cashBeforeSettlement,
        minimumCash,
        endingCash,
        newAbnormalLiability,
        normalLiability,
        endingLiability,
        cashGapBeforeLoan,
        rawPurchaseCash,
        lineInvestment,
        lineOrderCost,
        humanResourceCost,
        carbonPurchaseCash,
        carbonTradeFee,
        carbonPenalty,
      },
      balance: {
        endingEquipmentValue,
        endingEquity,
        endingLiability,
        liabilityRatio:
          endingEquity > 0 ? endingLiability / endingEquity : null,
      },
      budgets: {
        rawPurchase: rawPurchaseCash,
        rawNormalPurchase: normalRawPurchaseCash,
        rawUrgentPurchase: urgentRawPurchaseCash,
        rawOrderFee,
        linePurchase: lineInvestment,
        lineOrderCost,
        retrofit: retrofitCost,
        carbonPurchase: carbonPurchaseCash,
        carbonTradeFee,
        procurementBudget,
        operatingCash: cashOutflow,
        totalCashRequirement: cashOutflow,
      },
      staffedLines,
      maxProductionFromRaw,
      maxProductionFromCapacity,
      productionLimits: {
        materials: maxProductionFromRaw <= maxProductionFromCapacity,
        technicians: staffedLines < enabledProductionLines.length,
      },
      warnings,
      recommendations: {
        urgentRawQty: rawRecommendation,
        loan: Math.ceil(cashGapBeforeLoan / 10000) * 10000,
        ceaQty: Math.ceil(carbon.minimumCeaGap),
        nextQuarterNormalRawQty: normalRawQty,
      },
    };
  }

  function calculateCarbon(
    settings,
    quarter,
    production,
    openingState,
    emissionsOverride,
  ) {
    const factor = nonNegative(quarter.carbonFactor);
    const benchmark = nonNegative(quarter.carbonBenchmark);
    const declineFactor = Math.min(
      1,
      nonNegative(quarter.carbonDeclineFactor, 1),
    );
    const marketPrice = nonNegative(quarter.ceaPrice);
    const emissions = Number.isFinite(emissionsOverride)
      ? nonNegative(emissionsOverride)
      : (production * factor) / 1000;
    const averageFactor =
      production > 0 ? (emissions * 1000) / production : factor;
    const freeAllocation = Number.isFinite(
      Number(openingState.freeAllocationOverride),
    )
      ? nonNegative(openingState.freeAllocationOverride)
      : Math.round(
          (production / 1000) * benchmark * declineFactor,
        );
    const openingFreeCEA = Number.isFinite(
      Number(openingState.freeCEA),
    )
      ? Number(openingState.freeCEA)
      : 0;
    const openingPurchasedCEA = nonNegative(openingState.purchasedCEA);
    const ceaBuyQty = nonNegative(quarter.ceaBuyQty);
    const ccerBuyQty = nonNegative(quarter.ccerBuyQty);
    const availableFreeCEA = openingFreeCEA + freeAllocation;
    const availablePurchasedCEA = openingPurchasedCEA + ceaBuyQty;
    const availableCCER = nonNegative(openingState.ccer) + ccerBuyQty;
    const ccerOffsetLimit =
      emissions * Math.min(1, nonNegative(settings.ccerOffsetRatio));
    const ccerUsed = Math.min(availableCCER, ccerOffsetLimit);
    const emissionsAfterCCER = Math.max(0, emissions - ccerUsed);
    const availableCEA = availableFreeCEA + availablePurchasedCEA;
    const actualCEAUsed = Math.min(
      emissionsAfterCCER,
      Math.max(0, availableCEA),
    );
    const freeCEAUsed = Math.min(
      Math.max(0, availableFreeCEA),
      actualCEAUsed,
    );
    const purchasedCEAUsed = Math.max(0, actualCEAUsed - freeCEAUsed);
    const unsettled = Math.max(
      0,
      emissionsAfterCCER - availableCEA,
    );
    const ceaSpend = ceaBuyQty * marketPrice;
    const ccerSpend = ccerBuyQty * nonNegative(quarter.ccerPrice);
    const gapBeforePurchase = Math.max(
      0,
      emissionsAfterCCER - (availableFreeCEA + openingPurchasedCEA),
    );
    const minimumCeaGap = Math.max(0, unsettled);

    return {
      emissions,
      averageFactor,
      freeAllocation,
      ccerOffsetLimit,
      ccerUsed,
      availableCEA,
      ceaUsed: actualCEAUsed,
      ceaGapBeforePurchase: gapBeforePurchase,
      minimumCeaGap,
      unsettled,
      marketPrice,
      ceaBuyQty,
      ceaSpend,
      ccerBuyQty,
      ccerSpend,
      endingFreeCEA: availableFreeCEA - freeCEAUsed,
      endingPurchasedCEA:
        availablePurchasedCEA - purchasedCEAUsed,
      endingCCER: availableCCER - ccerUsed,
      tradeFee:
        (ceaSpend + ccerSpend) *
        nonNegative(settings.carbonTradeFeeRate),
    };
  }

  function calculateProject(rawState) {
    const state = normalizeState(rawState);
    const setup = calculateSetup(state.settings, state.setup);
    const openingEquity =
      nonNegative(state.settings.initialEquity) -
      (setup.rnd +
        setup.hiringCost +
        setup.trainingCost +
        setup.setupWages +
        setup.otherSetupCost);

    let current = {
      cash: setup.remainingCash,
      rawQty: setup.rawQty,
      rawUnitCost: setup.rawUnitCost,
      finishedGoods: nonNegative(state.settings.openingFinishedGoods),
      lines: setup.lines,
      capacity: setup.capacity,
      productionLines: resolveProductionLines(
        { productionLines: [], carbonFactor: 6 },
        setup.lines,
        setup.capacity,
        [],
      ),
      technicians: setup.technicians,
      salesStaff: setup.salesStaff,
      equipmentValue: setup.equipmentValue,
      liability: nonNegative(state.settings.openingLiability),
      abnormalLiability: 0,
      equity: openingEquity,
      freeCEA: 0,
      purchasedCEA: nonNegative(state.settings.openingCEA),
      ccer: nonNegative(state.settings.openingCCER),
    };

    const results = [];
    for (let index = 0; index < QUARTER_COUNT; index += 1) {
      const quarterResult = calculateQuarter(
        state.settings,
        state.quarters[index],
        state.platformSnapshots?.[index + 1]
          ? { ...current, ...state.platformSnapshots[index + 1] }
          : current,
        index + 1,
      );
      results.push(quarterResult);
      const carbon = quarterResult.carbon;
      const flow = quarterResult.cashFlow;
      const balance = quarterResult.balance;
      current = {
        cash: flow.endingCash,
        rawQty: quarterResult.rawMaterials.endingQty,
        rawUnitCost: quarterResult.rawMaterials.endingUnitCost,
        finishedGoods: quarterResult.inventory.endingFinishedGoods,
        lines: quarterResult.lines.ending,
        capacity: quarterResult.capacity.ending,
        productionLines:
          quarterResult.production.nextQuarterLines,
        technicians: quarterResult.humanResources.endingTechnicians,
        salesStaff: quarterResult.humanResources.endingSalesStaff,
        equipmentValue: balance.endingEquipmentValue,
        liability: flow.normalLiability,
        abnormalLiability: flow.newAbnormalLiability,
        equity: balance.endingEquity,
        freeCEA: carbon.endingFreeCEA,
        purchasedCEA: carbon.endingPurchasedCEA,
        ccer: carbon.endingCCER,
      };
    }

    let cumulativeProfit = 0;
    let cumulativeRevenue = 0;
    let cumulativeProcurement = 0;
    let cumulativeCarbonGap = 0;
    results.forEach((result) => {
      cumulativeProfit += result.incomeStatement.netProfit;
      cumulativeRevenue += result.incomeStatement.revenue;
      cumulativeProcurement += result.budgets.procurementBudget;
      cumulativeCarbonGap += result.carbon.unsettled;
    });

    return {
      state,
      setup,
      results,
      summary: {
        cumulativeProfit,
        cumulativeRevenue,
        cumulativeProcurement,
        cumulativeCarbonGap,
        endingCash: results[results.length - 1].cashFlow.endingCash,
        endingEquity: results[results.length - 1].balance.endingEquity,
        endingLiability:
          results[results.length - 1].balance.endingLiability,
      },
    };
  }

  function formatCount(value) {
    return new Intl.NumberFormat("zh-CN", {
      maximumFractionDigits: 0,
    }).format(Math.round(toNumber(value, 0)));
  }

  function formatMoney(value, decimals) {
    return `¥${new Intl.NumberFormat("zh-CN", {
      minimumFractionDigits: decimals || 0,
      maximumFractionDigits: decimals || 0,
    }).format(toNumber(value, 0))}`;
  }

  function formatWan(value, decimals) {
    return `${new Intl.NumberFormat("zh-CN", {
      minimumFractionDigits: decimals || 1,
      maximumFractionDigits: decimals || 1,
    }).format(toNumber(value, 0) / 10000)} 万`;
  }

  function formatCarbon(value) {
    return `${new Intl.NumberFormat("zh-CN", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    }).format(toNumber(value, 0))} 吨`;
  }

  function formatRatio(value) {
    if (value === null || !Number.isFinite(value)) return "—";
    return `${new Intl.NumberFormat("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value)}×`;
  }

  return {
    QUARTER_COUNT,
    MATERIALS_PER_PRODUCT,
    LINE_CAPACITY,
    LINE_PURCHASE_COST,
    LINE_ORDER_COST,
    LINE_MAINTENANCE_COST,
    RETROFIT_CARBON_REDUCTION_RATE,
    TECHNICIANS_PER_LINE,
    PRODUCT_BOOK_VALUE,
    MARKET_NAMES,
    MARKET_TRANSPORT_RATES,
    TRANSFER_RATES,
    DEFAULT_SETTINGS,
    DEFAULT_SETUP,
    createDefaultState,
    createBlankState,
    normalizeState,
    rawMaterialOrderFee,
    staffRequiredForSales,
    productionLabor,
    allocateProductionByLine,
    resolveProductionLines,
    calculateSetup,
    calculateCarbon,
    calculateQuarter,
    calculateProject,
    formatCount,
    formatMoney,
    formatWan,
    formatCarbon,
    formatRatio,
    clone,
  };
});
