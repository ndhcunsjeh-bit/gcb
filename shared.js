(function () {
  "use strict";

  const APP = window.LowCarbonApp;
  if (!APP) {
    console.error("共享工作区初始化失败：应用尚未加载");
    return;
  }

  const INVITE_KEY = "low-carbon-invite-code";
  const CLIENT_KEY = "low-carbon-client-id";
  const POLL_INTERVAL = 1800;
  let inviteCode = sessionStorage.getItem(INVITE_KEY) || "";
  let joined = false;
  let isDirty = false;
  let isPushing = false;
  let applyingRemote = false;
  let pushTimer = null;
  let pollTimer = null;
  let lastRevision = -1;
  let lastSyncedState = APP.getState();
  let activeUsers = 0;
  const clientId =
    localStorage.getItem(CLIENT_KEY) || createClientId();
  localStorage.setItem(CLIENT_KEY, clientId);

  createSharedUi();

  function createClientId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `client-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function createSharedUi() {
    const headerActions = document.querySelector(".header-actions");
    if (headerActions) {
      const status = document.createElement("span");
      status.id = "sharedStatus";
      status.className = "shared-status";
      status.textContent = "未连接共享";
      const adminButton = document.createElement("button");
      adminButton.type = "button";
      adminButton.className = "outline-button";
      adminButton.textContent = "管理员";
      adminButton.addEventListener("click", openAdminDialog);
      headerActions.prepend(status);
      headerActions.appendChild(adminButton);
    }

    document.body.insertAdjacentHTML(
      "beforeend",
      `
        <div class="invite-gate" id="inviteGate">
          <div class="invite-panel">
            <span class="invite-kicker">SHARED WORKSPACE</span>
            <h2>进入共享测算工作区</h2>
            <p>团队成员输入同一个邀请码，即可查看和修改同一份季度决策数据。</p>
            <label class="invite-field">
              <span>邀请码</span>
              <input id="inviteCodeInput" type="text" autocomplete="off"
                value="${escapeHtml(inviteCode)}" placeholder="请输入邀请码">
            </label>
            <button class="invite-enter" id="inviteEnter" type="button">
              进入共享工作区
            </button>
            <p class="invite-message" id="inviteMessage">
              默认共享码见本机启动窗口或项目配置文件。
            </p>
          </div>
        </div>

        <dialog class="admin-dialog" id="adminDialog">
          <div class="admin-shell">
            <div class="admin-head">
              <div>
                <span>ADMINISTRATOR</span>
                <h2>管理员操作</h2>
              </div>
              <button type="button" id="adminClose" aria-label="关闭">×</button>
            </div>
            <p>输入管理员密码后，会清空所有成员共享的季度决策数据，并重新开始。</p>
            <label>
              <span>管理员密码</span>
              <input id="adminPassword" type="password" autocomplete="off"
                inputmode="numeric">
            </label>
            <p class="admin-message" id="adminMessage"></p>
            <div class="admin-actions">
              <button type="button" class="text-button dark" id="adminCancel">
                取消
              </button>
              <button type="button" class="admin-reset" id="adminReset">
                清空全部数据
              </button>
            </div>
          </div>
        </dialog>
      `,
    );

    document
      .getElementById("inviteEnter")
      .addEventListener("click", () => joinWorkspace());
    document
      .getElementById("inviteCodeInput")
      .addEventListener("keydown", (event) => {
        if (event.key === "Enter") joinWorkspace();
      });
    document.getElementById("adminClose").addEventListener("click", closeAdmin);
    document.getElementById("adminCancel").addEventListener("click", closeAdmin);
    document.getElementById("adminReset").addEventListener("click", resetAll);
    document.getElementById("adminDialog").addEventListener("click", (event) => {
      if (event.target.id === "adminDialog") closeAdmin();
    });

    if (inviteCode) {
      joinWorkspace({ silent: true });
    }
  }

  async function joinWorkspace(options) {
    const silent = options?.silent === true;
    const input = document.getElementById("inviteCodeInput");
    const message = document.getElementById("inviteMessage");
    const code = (input.value || "").trim();
    if (!code) {
      message.textContent = "请输入邀请码";
      return;
    }
    setInviteBusy(true, "正在连接共享工作区…");
    try {
      const response = await api("/api/state", { code });
      if (!response.ok) throw new Error("邀请码不正确");
      inviteCode = code;
      sessionStorage.setItem(INVITE_KEY, code);
      joined = true;
      lastRevision = response.revision;
      activeUsers = response.active_users || 1;
      if (!response.initialized) {
        const localState = APP.getState();
        const initialized = await api("/api/initialize", {
          code,
          method: "POST",
          body: { state: localState },
        });
        if (!initialized.ok) throw new Error("初始化共享数据失败");
        lastRevision = initialized.revision;
        lastSyncedState = APP.getState();
      } else {
        applyRemoteState(response.state);
        lastRevision = response.revision;
      }
      document.getElementById("inviteGate").classList.add("is-hidden");
      updateSharedStatus("已连接");
      window.dispatchEvent(new CustomEvent("shared-workspace-ready"));
      startPolling();
    } catch (error) {
      joined = false;
      message.textContent =
        error.message === "邀请码不正确"
          ? "邀请码不正确，请重新输入。"
          : "无法连接共享服务，请通过“启动测算台.bat”打开。";
      if (!silent) {
        document.getElementById("inviteGate").classList.remove("is-hidden");
      }
    } finally {
      setInviteBusy(false);
    }
  }

  function setInviteBusy(busy, text) {
    const button = document.getElementById("inviteEnter");
    const message = document.getElementById("inviteMessage");
    button.disabled = busy;
    if (text) message.textContent = text;
  }

  function applyRemoteState(remoteState) {
    applyingRemote = true;
    try {
      const hasState =
        remoteState && Object.keys(remoteState).length > 0;
      APP.applySharedState(
        hasState
          ? remoteState
          : window.LowCarbonModel.createBlankState(APP.getState()),
      );
      lastSyncedState = APP.getState();
      isDirty = false;
    } finally {
      applyingRemote = false;
    }
  }

  function localChanged(currentState) {
    if (!joined || applyingRemote) return;
    isDirty = true;
    window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => {
      pushChanges(JSON.parse(JSON.stringify(currentState)));
    }, 260);
  }

  async function pushChanges(currentState) {
    if (!joined || isPushing) return;
    const patches = diffState(lastSyncedState, currentState);
    if (patches.length === 0) {
      isDirty = false;
      return;
    }
    isPushing = true;
    try {
      const response = await api("/api/patch", {
        code: inviteCode,
        method: "POST",
        body: { patches },
      });
      if (!response.ok) throw new Error("同步失败");
      lastRevision = response.revision;
      activeUsers = response.active_users || activeUsers;
      lastSyncedState = JSON.parse(JSON.stringify(currentState));
      isDirty = false;
      updateSharedStatus("已同步");
    } catch (error) {
      console.error(error);
      updateSharedStatus("同步中断", true);
    } finally {
      isPushing = false;
    }
  }

  function startPolling() {
    window.clearInterval(pollTimer);
    pollTimer = window.setInterval(syncFromServer, POLL_INTERVAL);
  }

  async function syncFromServer() {
    if (!joined || isDirty || isPushing || document.hidden) return;
    try {
      const response = await api("/api/state", { code: inviteCode });
      if (!response.ok) throw new Error("读取共享数据失败");
      activeUsers = response.active_users || 1;
      updateSharedStatus("已同步");
      if (response.revision !== lastRevision) {
        applyRemoteState(response.state);
        lastRevision = response.revision;
      }
    } catch (error) {
      updateSharedStatus("连接中断", true);
    }
  }

  function updateSharedStatus(text, error) {
    const node = document.getElementById("sharedStatus");
    if (!node) return;
    node.textContent = `${text} · ${activeUsers}人`;
    node.classList.toggle("is-error", Boolean(error));
  }

  function diffState(previous, next, path, patches) {
    const output = patches || [];
    const currentPath = path || [];
    const previousIsArray = Array.isArray(previous);
    const nextIsArray = Array.isArray(next);
    const previousIsObject =
      previous && typeof previous === "object" && !previousIsArray;
    const nextIsObject =
      next && typeof next === "object" && !nextIsArray;

    if (previousIsArray && nextIsArray) {
      const sharedLength = Math.min(previous.length, next.length);
      for (let index = 0; index < sharedLength; index += 1) {
        diffState(
          previous[index],
          next[index],
          [...currentPath, index],
          output,
        );
      }
      for (let index = previous.length; index < next.length; index += 1) {
          output.push({
            path: [...currentPath, index],
            value: JSON.parse(JSON.stringify(next[index])),
          });
      }
      for (
        let index = previous.length - 1;
        index >= next.length;
        index -= 1
      ) {
        output.push({ path: [...currentPath, index], delete: true });
      }
      return output;
    }

    if (previousIsObject && nextIsObject) {
      const keys = new Set([
        ...Object.keys(previous),
        ...Object.keys(next),
      ]);
      keys.forEach((key) => {
        if (!(key in next)) {
          output.push({ path: [...currentPath, key], delete: true });
        } else if (!(key in previous)) {
          output.push({
            path: [...currentPath, key],
            value: JSON.parse(JSON.stringify(next[key])),
          });
        } else {
          diffState(
            previous[key],
            next[key],
            [...currentPath, key],
            output,
          );
        }
      });
      return output;
    }

    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      output.push({
        path: currentPath,
        value: JSON.parse(JSON.stringify(next)),
      });
    }
    return output;
  }

  function openAdminDialog() {
    document.getElementById("adminPassword").value = "";
    document.getElementById("adminMessage").textContent = "";
    document.getElementById("adminDialog").showModal();
    window.setTimeout(
      () => document.getElementById("adminPassword").focus(),
      30,
    );
  }

  function closeAdmin() {
    document.getElementById("adminDialog").close();
  }

  async function resetAll() {
    const password = document.getElementById("adminPassword").value;
    const message = document.getElementById("adminMessage");
    const button = document.getElementById("adminReset");
    button.disabled = true;
    message.textContent = "正在清空全部共享数据…";
    try {
      const blankState = window.LowCarbonModel.createBlankState(
        APP.getState(),
      );
      const response = await api("/api/admin/reset", {
        method: "POST",
        adminPassword: password,
        body: { state: blankState },
      });
      if (!response.ok) {
        message.textContent =
          response.status === 401
            ? "管理员密码错误。"
            : "清空失败，请稍后重试。";
        return;
      }
      lastRevision = response.revision;
      applyRemoteState(response.state || blankState);
      message.textContent = "已清空，所有成员已回到新开局。";
      APP.showToast("全部共享数据已清空");
      window.setTimeout(closeAdmin, 450);
    } catch (error) {
      message.textContent = "无法连接共享服务。";
    } finally {
      button.disabled = false;
    }
  }

  async function api(path, options) {
    const settings = options || {};
    const headers = {
      "X-Client-ID": clientId,
    };
    if (settings.code) headers["X-Invite-Code"] = settings.code;
    if (settings.adminPassword) {
      headers["X-Admin-Password"] = settings.adminPassword;
    }
    if (settings.body) headers["Content-Type"] = "application/json";
    const response = await fetch(path, {
      method: settings.method || "GET",
      headers,
      body: settings.body ? JSON.stringify(settings.body) : undefined,
      cache: "no-store",
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch (error) {
      payload = {};
    }
    return { ...payload, ok: response.ok && payload.ok !== false, status: response.status };
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  window.SharedWorkspace = {
    localChanged,
    syncNow: syncFromServer,
  };
})();
