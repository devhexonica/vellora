const showNotice = (message) => {
  const notice = document.querySelector("#notice");
  notice.textContent = message;
  notice.hidden = false;
  document.querySelector("#error").hidden = true;
};

const showError = (message) => {
  const error = document.querySelector("#error");
  error.textContent = message;
  error.hidden = false;
  document.querySelector("#notice").hidden = true;
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[character]));

const fetchStatus = async () => {
  const response = await fetch("/marketing-api/status", { credentials: "same-origin" });
  if (!response.ok) throw new Error(`Could not load agent status (HTTP ${response.status}).`);
  return response.json();
};

const renderHistory = (runs) => {
  const container = document.querySelector("#history");
  if (!runs.length) {
    container.innerHTML = '<p class="muted">No publishing runs yet. The agent will record each attempt here.</p>';
    return;
  }
  container.innerHTML = runs.map((run) => {
    const date = run.at ? new Date(run.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";
    const result = run.status === "published" ? "Published" : "Failed";
    const details = run.status === "published" ? (run.caption || "") : (run.error || "Run failed.");
    return `<div class="history-item"><strong>${escapeHtml(date)}</strong><strong class="${run.status === "published" ? "" : "failed"}">${result}</strong><span>${escapeHtml(details)}</span></div>`;
  }).join("");
};

const renderStatus = (status) => {
  document.querySelector("#publish-time").value = status.publishTime || "09:00";
  document.querySelector("#agent-enabled").checked = Boolean(status.enabled);
  document.querySelector("#schedule-summary").textContent = status.enabled
    ? `Daily at ${status.publishTime} IST`
    : "Daily schedule is paused";

  const badge = document.querySelector("#instagram-state");
  const connectButton = document.querySelector("#connect-button");
  const disconnectButton = document.querySelector("#disconnect-button");
  const details = document.querySelector("#account-details");
  if (status.instagram.connected) {
    badge.className = "badge badge-connected";
    badge.textContent = "Connected";
    connectButton.hidden = true;
    disconnectButton.hidden = false;
    details.hidden = false;
    details.innerHTML = `<strong>@${escapeHtml(status.instagram.accountName || "Instagram account")}</strong><br>Facebook Page: ${escapeHtml(status.instagram.pageName || "Connected")}<br>Token expiry: ${escapeHtml(status.instagram.tokenExpiresAt ? new Date(status.instagram.tokenExpiresAt).toLocaleDateString("en-IN") : "Not provided")}`;
  } else {
    badge.className = "badge badge-pending";
    badge.textContent = "Not connected";
    connectButton.hidden = false;
    disconnectButton.hidden = true;
    details.hidden = true;
  }

  const requirements = document.querySelector("#requirements");
  if (!status.requirements.length) {
    requirements.innerHTML = '<li class="ready">Server configuration and Instagram publishing are ready.</li>';
  } else {
    requirements.innerHTML = status.requirements.map((requirement) => `<li>${escapeHtml(requirement)}</li>`).join("");
  }
  renderHistory(status.latestRuns || []);
};

const refresh = async () => {
  try {
    renderStatus(await fetchStatus());
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected") === "instagram") {
      showNotice("Instagram is connected. Review the server readiness checklist before enabling daily publishing.");
      history.replaceState(null, "", "/marketing-agent/");
    }
  } catch (error) {
    showError(error.message);
  }
};

document.querySelector("#save-settings").addEventListener("click", async () => {
  const button = document.querySelector("#save-settings");
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    const response = await fetch("/marketing-api/settings", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        publishTime: document.querySelector("#publish-time").value,
        enabled: document.querySelector("#agent-enabled").checked,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Settings could not be saved (HTTP ${response.status}).`);
    renderStatus(result);
    showNotice(result.enabled ? "Daily auto-publishing is enabled." : "Schedule saved; auto-publishing is paused.");
  } catch (error) {
    showError(error.message);
    document.querySelector("#agent-enabled").checked = false;
  } finally {
    button.disabled = false;
    button.textContent = "Save schedule";
  }
});

document.querySelector("#disconnect-button").addEventListener("click", async () => {
  if (!window.confirm("Disconnect Instagram and pause scheduled publishing?")) return;
  try {
    const response = await fetch("/marketing-api/connect/instagram", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Instagram could not be disconnected.");
    renderStatus(result);
    showNotice("Instagram has been disconnected and the schedule paused.");
  } catch (error) {
    showError(error.message);
  }
});

void refresh();
setInterval(() => { void refresh(); }, 60_000);
