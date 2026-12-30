import crypto from "node:crypto";

const DEFAULT_BASE = "http://59.110.233.128:8898/api";
const AES_KEY = Buffer.from("ThisIsASecretKey", "utf8");
const AES_IV = Buffer.from("InitializationVe", "utf8");

function encrypt(value) {
  const cipher = crypto.createCipheriv("aes-128-cbc", AES_KEY, AES_IV);
  return Buffer.concat([
    cipher.update(String(value), "utf8"),
    cipher.final(),
  ]).toString("base64");
}

function decrypt(value) {
  const decipher = crypto.createDecipheriv("aes-128-cbc", AES_KEY, AES_IV);
  return Buffer.concat([
    decipher.update(Buffer.from(value, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function encryptedPayload(value) {
  return {
    data: encrypt(typeof value === "string" ? value : JSON.stringify(value)),
    timestamp: encrypt(Date.now().toString()),
  };
}

async function platformRequest(
  token,
  baseUrl,
  path,
  options = {},
) {
  const method = options.method || "GET";
  const url = new URL(baseUrl.replace(/\/$/, "") + path);
  const fetchOptions = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json;charset=UTF-8",
    },
  };

  if (method === "GET" && options.params) {
    const payload = encryptedPayload(options.params);
    Object.entries(payload).forEach(([key, value]) =>
      url.searchParams.set(key, value),
    );
  }
  if (method !== "GET" && options.data !== undefined) {
    fetchOptions.body = JSON.stringify(encryptedPayload(options.data));
  }

  const response = await fetch(url, fetchOptions);
  const rawText = await response.text();
  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    body = { raw: rawText.slice(0, 4000) };
  }

  if (body?.encrypted === "true" && typeof body.data === "string") {
    try {
      body = JSON.parse(decrypt(body.data));
    } catch (error) {
      body = {
        encrypted: true,
        decryptError: error.message,
        rawData: body.data.slice(0, 1000),
      };
    }
  }

  return {
    ok: response.ok && (body?.code === undefined || body.code === 200),
    status: response.status,
    body,
  };
}

async function testConnection(request) {
  const token = String(request.token || "").trim();
  if (!token) throw new Error("未填写平台令牌");
  const baseUrl = request.baseUrl || DEFAULT_BASE;
  const info = await platformRequest(
    token,
    baseUrl,
    "/eovs/student/company/info",
  );
  if (!info.ok) {
    throw new Error(
      info.body?.msg || "平台令牌无效或已过期",
    );
  }
  const data = info.body.data || {};
  const company = data.company || data;
  return {
    ok: true,
    company: {
      companyName: company.companyName || "",
      quarter: Number(company.jidu || company.quarter || 0),
      raceId: data.raceId || company.raceId || company.raceid || null,
      raceName: data.raceName || "",
      account: {
        cash: accountNumber(data.basicAccount, data.jibenAccount, company.cash),
        tradingAccount: accountNumber(
          data.tradingAccount,
          company.tradingAccount,
        ),
        equity: accountNumber(
          company.suyouzhequanyi,
          data.suyouzhequanyi,
        ),
        rawMaterials: accountNumber(
          company.yuancailiao,
          data.yuancailiao,
        ),
        lines: accountNumber(company.chanxian, data.chanxian),
        cea: accountNumber(data.ceaTotalVolume, company.ceaTotalVolume),
        ccer: accountNumber(data.ccerTotalVolume, company.ccerTotalVolume),
      },
    },
    raw: info.body,
  };
}

function accountNumber(...values) {
  for (const value of values) {
    const number = Number(value);
    if (Number.isFinite(number) && number !== 0) return number;
  }
  return 0;
}

async function syncAll(request) {
  const token = String(request.token || "").trim();
  if (!token) throw new Error("尚未连接运营平台");
  const baseUrl = request.baseUrl || DEFAULT_BASE;
  const connection = await testConnection({ token, baseUrl });
  const quarter =
    Number(request.quarter || connection.company.quarter || 1);
  const raceId = request.raceId || connection.company.raceId || "";

  const calls = [
    [
      "production",
      "/EOVS/student/getjcshengchanjuece",
      { seasonnumber: quarter, raceId },
    ],
    [
      "purchase",
      "/EOVS/student/getjccaigoujuece",
      { seasonnumber: quarter, raceId },
    ],
    [
      "market",
      "/EOVS/student/getMarketDecision",
      { seasonNumber: quarter, raceId },
    ],
    [
      "logistics",
      "/EOVS/student/getWlData",
      { seasonNumber: quarter, raceId },
    ],
    ["humanResources", "/EOVS/student/getHrDept", null],
    [
      "loans",
      "/EOVS/student/getLoanInfo",
      { seasonnumber: quarter, raceId },
    ],
    ["financeBudget", "/EOVS/student/getcaiwuYusuanjuece", null],
    [
      "carbonReport",
      "/EOVS/student/carbonEmissionReport",
      { seasonNumber: quarter },
    ],
    ["carbonAsset", "/EOVS/student/carbonAsset", null],
    ["productionSystem", "/EOVS/student/shengchanyanfaData", null],
    ["purchaseSystem", "/EOVS/student/caigoubuData", null],
    ["marketSystem", "/EOVS/student/shichangData", null],
    ["logisticsSystem", "/EOVS/student/wuliubuData", null],
    ["humanResourcesSystem", "/EOVS/student/renliziyuanData", null],
    ["financeSystem", "/EOVS/student/caiwubuData", null],
    ["carbonSystem", "/EOVS/student/carbonData", null],
    ["preparation", "/eovs/student/preparation/get", null],
  ];

  const entries = await Promise.all(
    calls.map(async ([name, path, params]) => {
      try {
        const result = await platformRequest(
          token,
          baseUrl,
          path,
          params ? { params } : {},
        );
        return [name, result];
      } catch (error) {
        return [
          name,
          { ok: false, status: 0, body: null, error: error.message },
        ];
      }
    }),
  );

  return {
    ok: true,
    syncedAt: new Date().toISOString(),
    company: connection.company,
    quarter,
    raceId,
    endpoints: Object.fromEntries(entries),
  };
}

async function syncHistory(request) {
  const token = String(request.token || "").trim();
  if (!token) throw new Error("尚未连接运营平台");
  const baseUrl = request.baseUrl || DEFAULT_BASE;
  const connection = await testConnection({ token, baseUrl });
  const currentQuarter = Math.max(
    1,
    Number(request.quarter || connection.company.quarter || 1),
  );
  const raceId = request.raceId || connection.company.raceId || "";
  const quarters = {};

  for (
    let quarter = 1;
    quarter <= currentQuarter;
    quarter += 1
  ) {
    const snapshot = await syncAll({
      token,
      baseUrl,
      quarter,
      raceId,
    });
    quarters[quarter] = snapshot.endpoints;
  }

  return {
    ok: true,
    syncedAt: new Date().toISOString(),
    company: connection.company,
    quarter: currentQuarter,
    raceId,
    quarters,
    endpoints: quarters[currentQuarter] || {},
  };
}

async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const request = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  const action = request.action || "test";
  const result =
    action === "syncHistory"
      ? await syncHistory(request)
      : action === "sync"
        ? await syncAll(request)
        : await testConnection(request);
  process.stdout.write(JSON.stringify({ ok: true, result }));
}

main().catch((error) => {
  process.stdout.write(
    JSON.stringify({
      ok: false,
      error: error.message || String(error),
    }),
  );
  process.exitCode = 1;
});
