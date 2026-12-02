/**
 * Senior Sugar, Heart Rate & Blood Pressure (BP) Tracker Module
 * Integrates with /api/vitals/tracker for Elder Residents & Linked Family Members.
 */
(function () {
  "use strict";

  let vtDaysFilter = 30;
  let vtSugarChart = null;
  let vtBpHrChart = null;
  let vtLastPayload = null;

  function getBridge() {
    return window.__elderAppBridge || {
      getTargetUserId: () => 1,
      getLoggedByLabel: () => "Self (Elder)",
      getElderName: () => "Elder Resident",
      showToast: (msg) => alert(msg),
      escapeHtml: (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c])),
      speakText: () => {},
      openEmergencySos: () => {}
    };
  }

  function setDefaultDateTimeInput() {
    const el = document.getElementById("vt-input-time");
    if (!el) return;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    el.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  function statusPillClass(statusText, alertLevel) {
    const s = String(statusText || "").toLowerCase();
    const a = String(alertLevel || "").toLowerCase();
    if (a === "critical" || s.includes("crisis") || s.includes("critical") || s.includes("hypoglycemia") || s.includes("hypotension")) {
      return "pill-critical";
    }
    if (a === "attention" || s.includes("high") || s.includes("elevated") || s.includes("borderline") || s.includes("low")) {
      return "pill-attention";
    }
    if (s === "normal") return "pill-normal";
    return "pill-neutral";
  }

  // Client-side live preview classifiers (mirrored with backend clinical thresholds)
  function previewSugar(val, ctx) {
    if (!val && val !== 0) return { label: "Optional", cls: "pill-neutral" };
    const n = Number(val);
    if (isNaN(n) || n < 20 || n > 700) return { label: "Invalid", cls: "pill-critical" };
    if (n < 70) return { label: "Low (Hypoglycemia)", cls: "pill-critical" };
    const post = ["Post-Meal (PP)", "Random", "Bedtime"].includes(ctx);
    if (post) {
      if (n <= 140) return { label: "Normal", cls: "pill-normal" };
      if (n <= 180) return { label: "Borderline", cls: "pill-attention" };
      if (n <= 250) return { label: "High", cls: "pill-attention" };
      return { label: "Critical High", cls: "pill-critical" };
    } else {
      if (n <= 100) return { label: "Normal", cls: "pill-normal" };
      if (n <= 125) return { label: "Borderline", cls: "pill-attention" };
      if (n <= 199) return { label: "High", cls: "pill-attention" };
      return { label: "Critical High", cls: "pill-critical" };
    }
  }

  function previewHeartRate(val) {
    if (!val && val !== 0) return { label: "Optional", cls: "pill-neutral" };
    const n = Number(val);
    if (isNaN(n) || n < 25 || n > 240) return { label: "Invalid", cls: "pill-critical" };
    if (n < 50) return { label: "Critical Low", cls: "pill-critical" };
    if (n < 60) return { label: "Low (<60 BPM)", cls: "pill-attention" };
    if (n <= 100) return { label: "Normal", cls: "pill-normal" };
    if (n < 120) return { label: "Elevated", cls: "pill-attention" };
    return { label: "Critical High", cls: "pill-critical" };
  }

  function previewBP(sys, dia) {
    if ((!sys && sys !== 0) && (!dia && dia !== 0)) return { label: "Optional", cls: "pill-neutral" };
    if (!sys || !dia) return { label: "Enter Both", cls: "pill-attention" };
    const s = Number(sys);
    const d = Number(dia);
    if (isNaN(s) || isNaN(d) || d >= s) return { label: "Check Values", cls: "pill-critical" };
    if (s < 90 || d < 60) return { label: "Low (Hypotension)", cls: "pill-critical" };
    if (s >= 180 || d >= 120) return { label: "Hypertensive Crisis", cls: "pill-critical" };
    if (s >= 160 || d >= 100) return { label: "High Stage 2", cls: "pill-critical" };
    if (s >= 140 || d >= 90) return { label: "High Stage 2", cls: "pill-attention" };
    if ((s >= 130 && s <= 139) || (d >= 80 && d <= 89)) return { label: "High Stage 1", cls: "pill-attention" };
    if (s >= 120 && s <= 129 && d < 80) return { label: "Elevated", cls: "pill-attention" };
    return { label: "Normal", cls: "pill-normal" };
  }

  function updateLivePreviews() {
    const sugarVal = document.getElementById("vt-input-sugar")?.value;
    const sugarCtx = document.getElementById("vt-sugar-context")?.value || "Fasting";
    const hrVal = document.getElementById("vt-input-hr")?.value;
    const sysVal = document.getElementById("vt-input-sys")?.value;
    const diaVal = document.getElementById("vt-input-dia")?.value;

    const sRes = previewSugar(sugarVal === "" ? null : sugarVal, sugarCtx);
    const hRes = previewHeartRate(hrVal === "" ? null : hrVal);
    const bRes = previewBP(sysVal === "" ? null : sysVal, diaVal === "" ? null : diaVal);

    const setPill = (id, res) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = res.label;
      el.className = `vt-status-pill ${res.cls}`;
    };
    setPill("vt-preview-sugar", sRes);
    setPill("vt-preview-hr", hRes);
    setPill("vt-preview-bp", bRes);
  }

  function renderGuidanceBanner(alertLevel, guidanceList) {
    const box = document.getElementById("vt-guidance-box");
    const titleEl = document.getElementById("vt-guidance-title");
    const listEl = document.getElementById("vt-guidance-list");
    const sosWrap = document.getElementById("vt-guidance-sos-wrap");
    if (!box || !listEl || !titleEl) return;

    const bridge = getBridge();
    const items = Array.isArray(guidanceList) ? guidanceList : [];
    if (items.length === 0) {
      box.classList.add("hidden");
      return;
    }

    box.classList.remove("hidden", "guidance-normal", "guidance-attention", "guidance-critical");
    if (alertLevel === "Critical") {
      box.classList.add("guidance-critical");
      titleEl.textContent = "Urgent Safety Alert — Immediate Care Advised";
      if (sosWrap) sosWrap.classList.remove("hidden");
    } else if (alertLevel === "Attention") {
      box.classList.add("guidance-attention");
      titleEl.textContent = "Attention Needed — Monitor Closely";
      if (sosWrap) sosWrap.classList.add("hidden");
    } else {
      box.classList.add("guidance-normal");
      titleEl.textContent = "Healthy Range — Reading Saved";
      if (sosWrap) sosWrap.classList.add("hidden");
    }

    listEl.innerHTML = items.map((g) => `<li>${bridge.escapeHtml(g)}</li>`).join("");
  }

  function updateKpisAndProfileSnapshot(data) {
    const summary = data?.summary || {};
    const latestSugar = summary.latest_sugar;
    const latestHr = summary.latest_hr;
    const latestBp = summary.latest_bp;

    // 1. Blood Sugar KPI
    const sugarValEl = document.getElementById("vt-kpi-sugar-val");
    const sugarBadgeEl = document.getElementById("vt-kpi-sugar-badge");
    const sugarSubEl = document.getElementById("vt-kpi-sugar-sub");
    if (sugarValEl && sugarBadgeEl && sugarSubEl) {
      if (latestSugar && latestSugar.sugar_mg_dl !== null && latestSugar.sugar_mg_dl !== undefined) {
        sugarValEl.innerHTML = `${latestSugar.sugar_mg_dl} <small>mg/dL</small>`;
        sugarBadgeEl.textContent = latestSugar.sugar_status || "Recorded";
        sugarBadgeEl.className = `vt-status-pill ${statusPillClass(latestSugar.sugar_status, "")}`;
        const avgText = summary.avg_sugar !== null ? `Avg: ${summary.avg_sugar} mg/dL` : "Fasting target: 70–100";
        sugarSubEl.textContent = `${latestSugar.sugar_context || "Fasting"} • ${avgText}`;
      } else {
        sugarValEl.innerHTML = `-- <small>mg/dL</small>`;
        sugarBadgeEl.textContent = "No Data";
        sugarBadgeEl.className = "vt-status-pill pill-neutral";
        sugarSubEl.textContent = "Fasting target: 70–100 mg/dL";
      }
    }

    // 2. Heart Rate KPI
    const hrValEl = document.getElementById("vt-kpi-hr-val");
    const hrBadgeEl = document.getElementById("vt-kpi-hr-badge");
    const hrSubEl = document.getElementById("vt-kpi-hr-sub");
    if (hrValEl && hrBadgeEl && hrSubEl) {
      if (latestHr && latestHr.heart_rate_bpm !== null && latestHr.heart_rate_bpm !== undefined) {
        hrValEl.innerHTML = `${latestHr.heart_rate_bpm} <small>BPM</small>`;
        hrBadgeEl.textContent = latestHr.hr_status || "Recorded";
        hrBadgeEl.className = `vt-status-pill ${statusPillClass(latestHr.hr_status, "")}`;
        hrSubEl.textContent = summary.avg_heart_rate ? `Period Avg: ${summary.avg_heart_rate} BPM (60–100)` : "Healthy resting: 60–100 BPM";
      } else {
        hrValEl.innerHTML = `-- <small>BPM</small>`;
        hrBadgeEl.textContent = "No Data";
        hrBadgeEl.className = "vt-status-pill pill-neutral";
        hrSubEl.textContent = "Healthy resting: 60–100 BPM";
      }
    }

    // 3. Blood Pressure KPI
    const bpValEl = document.getElementById("vt-kpi-bp-val");
    const bpBadgeEl = document.getElementById("vt-kpi-bp-badge");
    const bpSubEl = document.getElementById("vt-kpi-bp-sub");
    if (bpValEl && bpBadgeEl && bpSubEl) {
      if (latestBp && latestBp.systolic_bp !== null && latestBp.diastolic_bp !== null) {
        bpValEl.innerHTML = `${latestBp.systolic_bp} / ${latestBp.diastolic_bp} <small>mmHg</small>`;
        bpBadgeEl.textContent = latestBp.bp_status || "Recorded";
        bpBadgeEl.className = `vt-status-pill ${statusPillClass(latestBp.bp_status, "")}`;
        bpSubEl.textContent = (summary.avg_systolic && summary.avg_diastolic)
          ? `Period Avg: ${summary.avg_systolic}/${summary.avg_diastolic} mmHg`
          : "Senior target: < 130/80 mmHg";
      } else {
        bpValEl.innerHTML = `-- / -- <small>mmHg</small>`;
        bpBadgeEl.textContent = "No Data";
        bpBadgeEl.className = "vt-status-pill pill-neutral";
        bpSubEl.textContent = "Senior target: < 130/80 mmHg";
      }
    }

    // 4. Overall Safety KPI
    const countValEl = document.getElementById("vt-kpi-count-val");
    const countSubEl = document.getElementById("vt-kpi-count-sub");
    const overallBadgeEl = document.getElementById("vt-kpi-overall-badge");
    if (countValEl && countSubEl && overallBadgeEl) {
      const total = summary.total_readings || 0;
      const alerts = summary.alert_readings || 0;
      countValEl.innerHTML = `${total} <small>Logs</small>`;
      countSubEl.textContent = alerts === 0 ? "All readings within safe range" : `${alerts} reading(s) flagged for review`;
      const latestAlert = data?.latest?.overall_alert_level || "Normal";
      if (total === 0) {
        overallBadgeEl.textContent = "Awaiting";
        overallBadgeEl.className = "vt-status-pill pill-neutral";
      } else {
        overallBadgeEl.textContent = latestAlert;
        overallBadgeEl.className = `vt-status-pill ${statusPillClass("", latestAlert)}`;
      }
    }

    // Sync Profile Tab Vitals Snapshot
    const profSugar = document.getElementById("prof-val-sugar");
    const profHr = document.getElementById("prof-val-hr");
    const profBp = document.getElementById("prof-val-bp");
    if (profSugar) {
      profSugar.textContent = latestSugar?.sugar_mg_dl != null ? `${latestSugar.sugar_mg_dl} mg/dL` : "--";
    }
    if (profHr) {
      profHr.textContent = latestHr?.heart_rate_bpm != null ? `${latestHr.heart_rate_bpm} BPM` : "--";
    }
    if (profBp) {
      profBp.textContent = (latestBp?.systolic_bp != null && latestBp?.diastolic_bp != null)
        ? `${latestBp.systolic_bp} / ${latestBp.diastolic_bp} mmHg`
        : "-- / -- mmHg";
    }
  }

  function renderHistoryTable(logs) {
    const tbody = document.getElementById("vt-history-tbody");
    if (!tbody) return;
    const bridge = getBridge();

    if (!logs || logs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center" style="padding: 24px; color: var(--text-muted);">No Sugar, Heart Rate, or Blood Pressure readings logged yet. Add your first reading on the left!</td></tr>`;
      return;
    }

    tbody.innerHTML = logs.map((row) => {
      const sugarCell = row.sugar_mg_dl !== null && row.sugar_mg_dl !== undefined
        ? `<div class="vt-cell-main"><strong>${row.sugar_mg_dl}</strong> <small>mg/dL</small></div>
           <div class="vt-cell-sub">${bridge.escapeHtml(row.sugar_context || "Fasting")} &bull; <span class="vt-status-pill ${statusPillClass(row.sugar_status, "")}">${bridge.escapeHtml(row.sugar_status)}</span></div>`
        : `<span class="text-muted">--</span>`;

      const hrCell = row.heart_rate_bpm !== null && row.heart_rate_bpm !== undefined
        ? `<div class="vt-cell-main"><strong>${row.heart_rate_bpm}</strong> <small>BPM</small></div>
           <div class="vt-cell-sub"><span class="vt-status-pill ${statusPillClass(row.hr_status, "")}">${bridge.escapeHtml(row.hr_status)}</span></div>`
        : `<span class="text-muted">--</span>`;

      const bpCell = (row.systolic_bp !== null && row.diastolic_bp !== null)
        ? `<div class="vt-cell-main"><strong>${row.systolic_bp}/${row.diastolic_bp}</strong> <small>mmHg</small></div>
           <div class="vt-cell-sub"><span class="vt-status-pill ${statusPillClass(row.bp_status, "")}">${bridge.escapeHtml(row.bp_status)}</span></div>`
        : `<span class="text-muted">--</span>`;

      const alertCls = statusPillClass("", row.overall_alert_level);
      return `
        <tr>
          <td>
            <div class="vt-cell-main">${bridge.escapeHtml(row.recorded_at || row.log_date || "--")}</div>
          </td>
          <td>${sugarCell}</td>
          <td>${hrCell}</td>
          <td>${bpCell}</td>
          <td><span class="vt-status-pill ${alertCls}">${bridge.escapeHtml(row.overall_alert_level || "Normal")}</span></td>
          <td>
            <div class="vt-cell-main" style="font-size: 0.84rem;">${bridge.escapeHtml(row.notes || "Routine check")}</div>
            <div class="vt-cell-sub">By: ${bridge.escapeHtml(row.logged_by || "Self (Elder)")}</div>
          </td>
          <td>
            <button type="button" class="btn-outline-action btn-sm vt-delete-btn" data-id="${row.id}" title="Delete this reading">
              <i class="fa-regular fa-trash-can text-rose"></i>
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll(".vt-delete-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-id");
        if (id) deleteVitalReading(id);
      });
    });
  }

  function renderVitalsCharts(chartData) {
    if (typeof Chart === "undefined") return;
    const isDark = document.body.classList.contains("theme-dark");
    const gridColor = isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(30, 56, 43, 0.08)";
    const textColor = isDark ? "#cbd5e1" : "#334155";

    const labels = chartData?.labels || [];
    const sugar = chartData?.sugar || [];
    const hr = chartData?.heart_rate || [];
    const sys = chartData?.systolic_bp || [];
    const dia = chartData?.diastolic_bp || [];

    // 1. Blood Sugar Chart
    const sugarCanvas = document.getElementById("vt-sugar-chart");
    if (sugarCanvas) {
      if (vtSugarChart) {
        vtSugarChart.destroy();
        vtSugarChart = null;
      }
      vtSugarChart = new Chart(sugarCanvas.getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [
            {
              label: "Blood Sugar (mg/dL)",
              data: sugar,
              borderColor: "#f59e0b",
              backgroundColor: "rgba(245, 158, 11, 0.16)",
              borderWidth: 3,
              pointRadius: 5,
              pointHoverRadius: 7,
              tension: 0.3,
              spanGaps: true,
              fill: true
            },
            {
              label: "Post-Meal Limit (140)",
              data: labels.map(() => 140),
              borderColor: "rgba(239, 68, 68, 0.45)",
              borderDash: [6, 6],
              borderWidth: 1.5,
              pointRadius: 0,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: textColor, font: { weight: "600" } } }
          },
          scales: {
            x: { ticks: { color: textColor, maxRotation: 25 }, grid: { color: gridColor } },
            y: { suggestedMin: 60, suggestedMax: 200, ticks: { color: textColor }, grid: { color: gridColor } }
          }
        }
      });
    }

    // 2. Blood Pressure & Heart Rate Chart
    const bpHrCanvas = document.getElementById("vt-bp-hr-chart");
    if (bpHrCanvas) {
      if (vtBpHrChart) {
        vtBpHrChart.destroy();
        vtBpHrChart = null;
      }
      vtBpHrChart = new Chart(bpHrCanvas.getContext("2d"), {
        type: "line",
        data: {
          labels,
          datasets: [
            {
              label: "Systolic BP (Upper mmHg)",
              data: sys,
              borderColor: "#0d9488",
              backgroundColor: "rgba(13, 148, 136, 0.12)",
              borderWidth: 3,
              pointRadius: 4,
              tension: 0.3,
              spanGaps: true
            },
            {
              label: "Diastolic BP (Lower mmHg)",
              data: dia,
              borderColor: "#3b82f6",
              backgroundColor: "rgba(59, 130, 246, 0.10)",
              borderWidth: 2.5,
              pointRadius: 4,
              tension: 0.3,
              spanGaps: true
            },
            {
              label: "Heart Rate (BPM)",
              data: hr,
              borderColor: "#e11d48",
              backgroundColor: "rgba(225, 29, 72, 0.10)",
              borderWidth: 2.5,
              borderDash: [4, 3],
              pointRadius: 4,
              tension: 0.3,
              spanGaps: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: textColor, font: { weight: "600" } } }
          },
          scales: {
            x: { ticks: { color: textColor, maxRotation: 25 }, grid: { color: gridColor } },
            y: { suggestedMin: 50, suggestedMax: 160, ticks: { color: textColor }, grid: { color: gridColor } }
          }
        }
      });
    }
  }

  async function loadVitalsTrackerData(explicitUserId = null) {
    const bridge = getBridge();
    const userId = explicitUserId || bridge.getTargetUserId();
    if (!userId) return;

    try {
      const res = await fetch(`/api/vitals/tracker?user_id=${encodeURIComponent(userId)}&days=${vtDaysFilter}&limit=100`);
      const json = await res.json();
      if (!json.success || !json.data) return;
      vtLastPayload = json.data;
      updateKpisAndProfileSnapshot(json.data);
      renderHistoryTable(json.data.logs || []);
      renderVitalsCharts(json.data.chart || {});
    } catch (err) {
      console.warn("Failed to load vitals tracker data:", err);
    }
  }

  async function submitVitalReading() {
    const bridge = getBridge();
    const userId = bridge.getTargetUserId();
    if (!userId) {
      bridge.showToast("Please sign in first to save readings.", "error");
      return;
    }

    const sugarRaw = document.getElementById("vt-input-sugar")?.value.trim();
    const hrRaw = document.getElementById("vt-input-hr")?.value.trim();
    const sysRaw = document.getElementById("vt-input-sys")?.value.trim();
    const diaRaw = document.getElementById("vt-input-dia")?.value.trim();
    const sugarCtx = document.getElementById("vt-sugar-context")?.value || "Fasting";
    const recordedAt = document.getElementById("vt-input-time")?.value || "";
    const notes = document.getElementById("vt-input-notes")?.value.trim() || "";

    const payload = {
      user_id: userId,
      sugar_mg_dl: sugarRaw !== "" ? parseFloat(sugarRaw) : null,
      sugar_context: sugarCtx,
      heart_rate_bpm: hrRaw !== "" ? parseInt(hrRaw, 10) : null,
      systolic_bp: sysRaw !== "" ? parseInt(sysRaw, 10) : null,
      diastolic_bp: diaRaw !== "" ? parseInt(diaRaw, 10) : null,
      recorded_at: recordedAt,
      notes,
      logged_by: bridge.getLoggedByLabel()
    };

    try {
      const res = await fetch("/api/vitals/tracker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!json.success) {
        bridge.showToast(json.error || "Could not save reading.", "error");
        return;
      }

      const saved = json.data;
      renderGuidanceBanner(saved.overall_alert_level, json.guidance || saved.guidance);
      bridge.showToast(
        saved.overall_alert_level === "Critical"
          ? "Saved — Urgent alert detected! Please review the safety box."
          : "Sugar, Heart Rate & BP reading saved!",
        saved.overall_alert_level === "Critical" ? "error" : "success"
      );

      // Clear numeric inputs for next reading, keep timestamp fresh
      ["vt-input-sugar", "vt-input-hr", "vt-input-sys", "vt-input-dia", "vt-input-notes"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      setDefaultDateTimeInput();
      updateLivePreviews();
      await loadVitalsTrackerData(userId);
    } catch (err) {
      bridge.showToast("Network error saving vitals reading.", "error");
    }
  }

  async function deleteVitalReading(logId) {
    const bridge = getBridge();
    const userId = bridge.getTargetUserId();
    if (!userId) return;
    try {
      const res = await fetch(`/api/vitals/tracker/${encodeURIComponent(logId)}?user_id=${encodeURIComponent(userId)}`, {
        method: "DELETE"
      });
      const json = await res.json();
      if (json.success) {
        bridge.showToast("Reading deleted.", "info");
        await loadVitalsTrackerData(userId);
      } else {
        bridge.showToast(json.error || "Failed to delete reading.", "error");
      }
    } catch (err) {
      bridge.showToast("Network error deleting reading.", "error");
    }
  }

  function speakVitalsSummary() {
    const bridge = getBridge();
    const s = vtLastPayload?.summary;
    if (!s || s.total_readings === 0) {
      bridge.speakText("No blood sugar, heart rate, or blood pressure readings have been logged yet.", "en-US");
      return;
    }
    const parts = [`Hello ${bridge.getElderName()}. Here is your latest vitals summary.`];
    if (s.latest_sugar?.sugar_mg_dl != null) {
      parts.push(`Your latest ${s.latest_sugar.sugar_context || ""} blood sugar is ${s.latest_sugar.sugar_mg_dl} milligrams per deciliter, which is ${s.latest_sugar.sugar_status}.`);
    }
    if (s.latest_hr?.heart_rate_bpm != null) {
      parts.push(`Your latest heart rate is ${s.latest_hr.heart_rate_bpm} beats per minute, ${s.latest_hr.hr_status}.`);
    }
    if (s.latest_bp?.systolic_bp != null) {
      parts.push(`Your latest blood pressure is ${s.latest_bp.systolic_bp} over ${s.latest_bp.diastolic_bp}, ${s.latest_bp.bp_status}.`);
    }
    bridge.speakText(parts.join(" "), "en-US");
  }

  function printVitalsReport() {
    const bridge = getBridge();
    const logs = vtLastPayload?.logs || [];
    const summary = vtLastPayload?.summary || {};
    const elderName = bridge.escapeHtml(bridge.getElderName());
    const rowsHtml = logs.map((r) => `
      <tr>
        <td>${bridge.escapeHtml(r.recorded_at || "")}</td>
        <td>${r.sugar_mg_dl != null ? `${r.sugar_mg_dl} mg/dL (${bridge.escapeHtml(r.sugar_context)}) - ${bridge.escapeHtml(r.sugar_status)}` : "--"}</td>
        <td>${r.heart_rate_bpm != null ? `${r.heart_rate_bpm} BPM - ${bridge.escapeHtml(r.hr_status)}` : "--"}</td>
        <td>${r.systolic_bp != null ? `${r.systolic_bp}/${r.diastolic_bp} mmHg - ${bridge.escapeHtml(r.bp_status)}` : "--"}</td>
        <td>${bridge.escapeHtml(r.notes || "")}</td>
      </tr>
    `).join("");

    const win = window.open("", "_blank", "width=920,height=700");
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Sugar, Heart Rate & BP Report - ${elderName}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 28px; color: #1e293b; }
          h1 { margin: 0 0 4px; color: #0f766e; font-size: 22px; }
          .meta { color: #475569; margin-bottom: 18px; font-size: 13px; }
          .summary { display: flex; gap: 16px; margin-bottom: 18px; }
          .box { flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; }
          table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; }
          th { background: #f1f5f9; }
        </style>
      </head>
      <body>
        <h1>ElderHealth AI — Sugar, Heart Rate &amp; Blood Pressure Report</h1>
        <div class="meta">Resident: <strong>${elderName}</strong> &bull; Generated: ${new Date().toLocaleString()} &bull; Total Readings: ${summary.total_readings || 0}</div>
        <div class="summary">
          <div class="box"><strong>Avg Blood Sugar</strong><br>${summary.avg_sugar != null ? `${summary.avg_sugar} mg/dL` : "--"}</div>
          <div class="box"><strong>Avg Heart Rate</strong><br>${summary.avg_heart_rate != null ? `${summary.avg_heart_rate} BPM` : "--"}</div>
          <div class="box"><strong>Avg Blood Pressure</strong><br>${summary.avg_systolic != null ? `${summary.avg_systolic}/${summary.avg_diastolic} mmHg` : "--"}</div>
        </div>
        <table>
          <thead><tr><th>Date &amp; Time</th><th>Blood Sugar</th><th>Heart Rate</th><th>Blood Pressure</th><th>Notes</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="5">No readings recorded.</td></tr>'}</tbody>
        </table>
      </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  }

  function initVitalsTracker() {
    setDefaultDateTimeInput();
    updateLivePreviews();

    ["vt-input-sugar", "vt-sugar-context", "vt-input-hr", "vt-input-sys", "vt-input-dia"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("input", updateLivePreviews);
        el.addEventListener("change", updateLivePreviews);
      }
    });

    document.querySelectorAll("#vt-quick-chips .vt-chip-btn").forEach((chip) => {
      chip.addEventListener("click", () => {
        const noteText = chip.getAttribute("data-note") || "";
        const notesEl = document.getElementById("vt-input-notes");
        if (!notesEl || !noteText) return;
        const cur = notesEl.value.trim();
        if (!cur) {
          notesEl.value = noteText;
        } else if (!cur.toLowerCase().includes(noteText.toLowerCase())) {
          notesEl.value = `${cur}; ${noteText}`;
        }
      });
    });

    document.querySelectorAll("#vt-range-filters .chart-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#vt-range-filters .chart-filter-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        vtDaysFilter = parseInt(btn.getAttribute("data-days") || "30", 10);
        loadVitalsTrackerData();
      });
    });

    document.getElementById("btn-vt-save-reading")?.addEventListener("click", submitVitalReading);
    document.getElementById("btn-vt-speak-summary")?.addEventListener("click", speakVitalsSummary);
    document.getElementById("btn-vt-print-report")?.addEventListener("click", printVitalsReport);
    document.getElementById("btn-vt-trigger-sos")?.addEventListener("click", () => getBridge().openEmergencySos());
  }

  window.loadVitalsTrackerData = loadVitalsTrackerData;
  window.refreshVitalsTrackerCharts = () => {
    if (vtLastPayload?.chart) renderVitalsCharts(vtLastPayload.chart);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initVitalsTracker);
  } else {
    initVitalsTracker();
  }
})();
