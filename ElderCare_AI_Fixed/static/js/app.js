/**
 * ElderHealth AI - Multi-Portal Interactive Clinical Engine & Management Platform
 * Supports Role-Based Portals (Elder User, Care Provider, Administrator),
 * Creative Authentication with OTP Password Recovery, SQLite Auto-Saving,
 * Caregiver Timesheets & Rupee (₹) Earnings, and Explainable AI Assessment.
 */

document.addEventListener("DOMContentLoaded", () => {
  // =========================================================================
  // GLOBAL STATE
  // =========================================================================
  const state = {
    // Current Authenticated User Session
    currentUser: null,

    // Active Clinical Assessment Input State
    age: null,
    gender: null,
    weight_kg: null,
    height_cm: null,
    eating: null,
    bathing: null,
    dressing: null,
    toileting: null,
    moving: null,
    walking: null,
    cognition_score: 72.0,
    hearing_impairment: null,
    depression_score: null,
    pain_present: null,
    pain_level: null,
    pain_location: null,
    diabetes: 0,
    hypertension: 0,
    heart_disease: 0,
    arthritis: 0,
    stroke: 0,
    respiratory_disease: 0,
    kidney_disease: 0,
    other_chronic_condition: 0,
    medication_count: null,

    // Last Computed Prediction Result
    lastPrediction: null,
    currentRecommendations: [],
    // Fields explicitly provided by voice or form; defaults are not treated as answers.
    _providedFields: []
  };
  window.state = state;
  const ASSESSMENT_DRAFT_KEY = "elderhealth_assessment_draft_v2";
  const REQUIRED_ASSESSMENT_FIELDS = ["age", "gender", "weight_kg", "height_cm", "diseases", "eating", "bathing", "dressing", "toileting", "moving", "walking", "pain_present", "pain_level", "medication_count", "depression_score", "hearing_impairment"];
  let assessmentTranscript = "";
  let diseaseStatusProvided = false;
  let assessmentSubmitted = false;
  let currentChecklist = null;
  let currentInquiries = [];
  let renderChecklistGridFn = null;

  const STANDARD_PAIN_LOCATIONS = [
    "Head", "Neck", "Shoulder", "Chest", "Back", "Stomach",
    "Hands", "Knee", "Leg", "Feet", "Joints", "Full Body"
  ];

  function normalizePainLocation(loc) {
    if (!loc) return "";
    const l = String(loc).trim().toLowerCase();
    if (["head", "headache", "migraine", "sir", "sir dard", "sar", "sar dard", "matha"].some(k => l === k || l.includes(k))) return "Head";
    if (["neck", "cervical", "gardan"].some(k => l === k || l.includes(k))) return "Neck";
    if (["shoulder", "shoulders", "kandha", "kandhe"].some(k => l === k || l.includes(k))) return "Shoulder";
    if (["chest", "seena", "chhati", "chest pain"].some(k => l === k || l.includes(k))) return "Chest";
    if (["back", "lower back", "lumbar", "spine", "kamar", "peeth"].some(k => l === k || l.includes(k))) return "Back";
    if (["stomach", "abdomen", "belly", "tummy", "pet", "pet dard"].some(k => l === k || l.includes(k))) return "Stomach";
    if (["hand", "hands", "arm", "arms", "wrist", "kalai", "haath", "hath", "bazu"].some(k => l === k || l.includes(k))) return "Hands";
    if (["knee", "knees", "ghutna", "ghutne", "ghutno"].some(k => l === k || l.includes(k))) return "Knee";
    if (["leg", "legs", "thigh", "calf", "taang", "tange", "tango"].some(k => l === k || l.includes(k))) return "Leg";
    if (["feet", "foot", "heel", "ankle", "takhna", "edi", "addi", "pair", "pairo", "panja"].some(k => l === k || l.includes(k))) return "Feet";
    if (["joint", "joints", "gathiya", "jodo", "jodon", "sandhi"].some(k => l === k || l.includes(k))) return "Joints";
    if (["full body", "fullbody", "body ache", "poore sharir", "pure sharir", "all over", "poora badan", "pura badan"].some(k => l === k || l.includes(k))) return "Full Body";
    if (l === "other") return "Other";
    return loc;
  }

  function showFieldError(inputId, errId, msg) {
    const inp = document.getElementById(inputId);
    const err = document.getElementById(errId);
    if (inp) {
      inp.classList.add("field-invalid");
      inp.classList.remove("field-provided");
    }
    if (err) {
      if (msg) {
        err.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> ${msg}`;
      }
      err.classList.remove("hidden");
    }
  }

  function clearFieldError(inputId, errId) {
    const inp = document.getElementById(inputId);
    const err = document.getElementById(errId);
    if (inp) {
      inp.classList.remove("field-invalid");
    }
    if (err) {
      err.classList.add("hidden");
    }
  }

  function markControlProvided(element) {
    if (!element) return;
    element.classList.add("field-provided");
    const wrapper = element.closest(".form-group, .input-group, .adl-item-card, .comorbidity-item, .form-check, label");
    if (wrapper) wrapper.classList.add("field-provided-wrap");
  }

  function markAssessmentFieldProvided(field) {
    if (!state._providedFields.includes(field)) state._providedFields.push(field);
    saveAssessmentDraft();
    updateAssessmentReadiness();
  }

  function getAssessmentDraftKey(userId) {
    let uid = userId;
    if (!uid && state.currentUser) {
      uid = state.currentUser.linked_elder_id || state.currentUser.id;
    }
    return uid ? `elderhealth_assessment_draft_u${uid}` : "elderhealth_assessment_draft_guest";
  }

  function saveAssessmentDraft() {
    try {
      const key = getAssessmentDraftKey();
      const hasProvided = (state._providedFields && state._providedFields.length > 0) || !!assessmentTranscript || diseaseStatusProvided;
      if (!hasProvided) {
        localStorage.removeItem(key);
        try { localStorage.removeItem("elderhealth_assessment_draft_v2"); } catch (e) {}
        return;
      }
      const draft = {
        userId: state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : null,
        state: { ...state, lastPrediction: null, currentRecommendations: [] },
        transcript: assessmentTranscript,
        diseaseStatusProvided,
        checklist: currentChecklist,
        inquiries: currentInquiries,
        savedAt: new Date().toISOString()
      };
      localStorage.setItem(key, JSON.stringify(draft));
    } catch (e) { console.warn("Could not save assessment draft", e); }
  }

  function restoreAssessmentDraft(userId) {
    try {
      const key = getAssessmentDraftKey(userId);
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      const draft = JSON.parse(raw);
      if (!draft || !draft.state) return false;
      const saved = draft.state;
      Object.keys(saved).forEach(k => {
        if (k in state && k !== "lastPrediction" && k !== "currentRecommendations" && k !== "currentUser") {
          state[k] = saved[k];
        }
      });
      if (Array.isArray(saved._providedFields)) {
        state._providedFields = [...new Set([...(state._providedFields || []), ...saved._providedFields])];
      }
      assessmentTranscript = draft.transcript || "";
      diseaseStatusProvided = !!draft.diseaseStatusProvided;
      syncAssessmentControlsFromState();
      if (draft.checklist) {
        currentChecklist = draft.checklist;
        currentInquiries = draft.inquiries || [];
        if (typeof renderChecklistGridFn === "function") {
          renderChecklistGridFn(draft.checklist, currentInquiries);
        }
      } else {
        updateChecklistFromCurrentState();
      }
      updateCalculatedUI();
      updateAssessmentReadiness();
      return true;
    } catch (e) {
      console.warn("Could not restore assessment draft", e);
      return false;
    }
  }

  function updateChecklistFromCurrentState() {
    const checklist = {};
    const adlKeys = ["eating", "toileting", "bathing", "dressing", "moving", "walking"];

    adlKeys.forEach(k => {
      const provided = state[k] !== null && state[k] !== undefined && Number.isFinite(Number(state[k]));
      checklist[k] = {
        title: k.charAt(0).toUpperCase() + k.slice(1),
        status: provided ? "provided" : "missing",
        value: provided ? Number(state[k]) : null
      };
    });

    checklist.age = {
      title: "Age (Umar)",
      status: (state.age !== null && state.age !== undefined && state.age !== "") ? "provided" : "missing",
      value: state.age
    };
    checklist.gender = {
      title: "Gender",
      status: state.gender ? "provided" : "missing",
      value: state.gender
    };
    checklist.weight = {
      title: "Weight (kg)",
      status: (state.weight_kg !== null && state.weight_kg !== undefined && state.weight_kg !== "") ? "provided" : "missing",
      value: state.weight_kg
    };
    checklist.height = {
      title: "Height (cm)",
      status: (state.height_cm !== null && state.height_cm !== undefined && state.height_cm !== "") ? "provided" : "missing",
      value: state.height_cm
    };
    checklist.mood = {
      title: "Mood Score",
      status: (state.depression_score !== null && state.depression_score !== undefined && state.depression_score !== "") ? "provided" : "missing",
      value: state.depression_score
    };
    checklist.hearing = {
      title: "Hearing",
      status: (state.hearing_impairment !== null && state.hearing_impairment !== undefined) ? "provided" : "missing",
      value: state.hearing_impairment
    };
    checklist.medications = {
      title: "Medications",
      status: (state.medication_count !== null && state.medication_count !== undefined && state.medication_count !== "") ? "provided" : "missing",
      value: state.medication_count
    };
    checklist.pain = {
      title: "Pain Status",
      status: (state.pain_present !== null && state.pain_present !== undefined) ? "provided" : "missing",
      value: Number(state.pain_present) === 1 ? `${state.pain_location || ""} Level ${state.pain_level || ""}` : (Number(state.pain_present) === 0 ? "None" : null)
    };
    const hasAnyDisease = diseaseStatusProvided || state.chronic_conditions_none || ["diabetes", "hypertension", "heart_disease", "arthritis", "stroke", "respiratory_disease", "kidney_disease", "other_chronic_condition"].some(k => Number(state[k]) === 1);
    checklist.diseases = {
      title: "Diseases",
      status: hasAnyDisease ? "provided" : "missing",
      value: hasAnyDisease ? "Provided" : null
    };

    currentChecklist = checklist;
    if (typeof renderChecklistGridFn === "function") {
      renderChecklistGridFn(checklist, currentInquiries || []);
    }
  }

  function syncAssessmentControlsFromState() {
    const setVal = (id, value, labelId, suffix = "") => {
      const el = document.getElementById(id);
      const isProvided = (value !== undefined && value !== null && value !== "" && !Number.isNaN(Number(value)));
      if (el) {
        el.value = (value === undefined || value === null) ? "" : value;
        if (isProvided) {
          markControlProvided(el);
        } else {
          el.classList.remove("field-provided");
          const wrapper = el.closest(".form-group, .input-group, label");
          if (wrapper) wrapper.classList.remove("field-provided-wrap");
        }
      }
      const label = document.getElementById(labelId);
      if (label) {
        label.textContent = isProvided ? `${value}${suffix}` : "Not provided";
        label.classList.toggle("badge-provided", isProvided);
      }
    };
    setVal("input-age", state.age, "val-age");
    setVal("input-weight", state.weight_kg, "val-weight", " kg");
    setVal("input-height", state.height_cm, "val-height", " cm");
    setVal("input-meds", state.medication_count, "val-meds", " meds");
    document.querySelectorAll('input[name="gender"]').forEach(el => {
      el.checked = el.value === state.gender;
      if (el.checked) {
        markControlProvided(el);
        const seg = el.closest(".segmented-control");
        if (seg) seg.classList.add("field-provided-wrap");
      }
    });
    const adls = ["eating", "bathing", "dressing", "toileting", "moving", "walking"];
    adls.forEach(domain => {
      const card = document.querySelector(`.adl-item-card[data-domain="${domain}"]`);
      const val = state[domain];
      const hasVal = (val !== null && val !== undefined && Number.isFinite(Number(val)));
      if (card) {
        card.classList.toggle("field-provided-wrap", hasVal);
      }
      document.querySelectorAll(`.adl-item-card[data-domain="${domain}"] .adl-btn`).forEach(btn => {
        const btnScore = Number(btn.dataset.score);
        const isDep = (Number(val) === 1 || String(val).toLowerCase() === "dependent");
        const isActive = hasVal && (btnScore === 1 ? isDep : !isDep);
        btn.classList.toggle("active", isActive);
      });
    });
    const map = { "comorb-diabetes":"diabetes", "comorb-hypertension":"hypertension", "comorb-heart":"heart_disease", "comorb-arthritis":"arthritis", "comorb-stroke":"stroke", "comorb-respiratory":"respiratory_disease", "comorb-kidney":"kidney_disease", "comorb-other":"other_chronic_condition" };
    Object.entries(map).forEach(([id,key]) => {
      const el = document.getElementById(id);
      if (el) {
        el.checked = !!state[key];
        const card = el.closest(".checkbox-card");
        if (state[key]) {
          markControlProvided(el);
          if (card) card.classList.add("field-provided-wrap", "active");
        } else {
          if (card) card.classList.remove("field-provided-wrap", "active");
        }
      }
    });
    document.querySelectorAll('input[name="pain_present"]').forEach(el => {
      el.checked = (state.pain_present !== null && state.pain_present !== undefined && Number(el.value) === Number(state.pain_present));
      if (el.checked) {
        markControlProvided(el);
        const seg = el.closest(".segmented-control");
        if (seg) seg.classList.add("field-provided-wrap");
      }
    });
    const painWrap = document.getElementById("pain-details-wrap");
    if (painWrap) {
      painWrap.style.opacity = (Number(state.pain_present) === 1) ? "1" : "0.35";
      painWrap.style.pointerEvents = (Number(state.pain_present) === 1) ? "auto" : "none";
    }
    setVal("input-pain-level", state.pain_level, "val-pain-level");
    setVal("input-depression", state.depression_score, "val-depression");
    const standardLocs = STANDARD_PAIN_LOCATIONS;
    const normalizedLoc = normalizePainLocation(state.pain_location);
    const painOtherWrap = document.getElementById("pain-other-custom-wrap");
    const otherInput = document.getElementById("input-pain-other");
    const otherRadio = document.getElementById("pain-loc-other");

    if (normalizedLoc && standardLocs.includes(normalizedLoc)) {
      const painLoc = document.querySelector(`input[name="pain_loc"][value="${normalizedLoc}"]`);
      document.querySelectorAll('input[name="pain_loc"]').forEach(el => {
        el.checked = (el === painLoc);
        if (el.checked) markControlProvided(el);
      });
      if (painOtherWrap) painOtherWrap.classList.add("hidden");
      if (otherInput) otherInput.value = "";
    } else if (state.pain_location && state.pain_location !== "None") {
      document.querySelectorAll('input[name="pain_loc"]').forEach(el => {
        el.checked = (el === otherRadio);
      });
      if (otherRadio) {
        otherRadio.checked = true;
        markControlProvided(otherRadio);
      }
      if (painOtherWrap) painOtherWrap.classList.remove("hidden");
      if (otherInput) {
        otherInput.value = (state.pain_location !== "Other") ? state.pain_location : "";
        if (otherInput.value) markControlProvided(otherInput);
      }
    } else {
      document.querySelectorAll('input[name="pain_loc"]').forEach(el => {
        el.checked = false;
      });
      if (painOtherWrap) painOtherWrap.classList.add("hidden");
      if (otherInput) otherInput.value = "";
    }
    document.querySelectorAll('input[name="hearing"]').forEach(el => {
      el.checked = (state.hearing_impairment !== null && state.hearing_impairment !== undefined && Number(el.value) === Number(state.hearing_impairment));
      if (el.checked) {
        markControlProvided(el);
        const seg = el.closest(".segmented-control");
        if (seg) seg.classList.add("field-provided-wrap");
      }
    });
    const transcriptEl = document.getElementById("voice-transcript-text");
    if (transcriptEl && assessmentTranscript) transcriptEl.value = assessmentTranscript;
    const otherDisease = document.getElementById("input-other-disease-name");
    if (otherDisease && state.other_disease_name) {
      otherDisease.value = state.other_disease_name;
      markControlProvided(otherDisease);
    }
    const otherWrap = document.getElementById("other-disease-name-wrap");
    if (otherWrap) otherWrap.style.display = state.other_chronic_condition ? "block" : "none";
    const noneBox = document.getElementById("comorb-none");
    if (noneBox) noneBox.checked = !!state.chronic_conditions_none;
    updateCalculatedUI();
  }

  function resetAssessmentForm(keepResults = true, showNotification = false) {
    const clinicalKeys = [
      "age", "gender", "weight_kg", "height_cm", "eating", "bathing", "dressing",
      "toileting", "moving", "walking", "hearing_impairment", "depression_score",
      "pain_present", "pain_level", "pain_location", "medication_count"
    ];
    clinicalKeys.forEach(k => state[k] = null);
    ["diabetes", "hypertension", "heart_disease", "arthritis", "stroke", "respiratory_disease", "kidney_disease", "other_chronic_condition"].forEach(k => state[k] = 0);
    state.chronic_conditions_none = false;
    state.other_disease_name = "";
    state._providedFields = [];
    if (!keepResults) {
      state.lastPrediction = null;
      state.currentRecommendations = [];
    }
    diseaseStatusProvided = false;
    assessmentSubmitted = false;
    assessmentTranscript = "";
    currentChecklist = null;
    currentInquiries = [];

    // Cancel any pending debounced draft autosave
    clearTimeout(autoSaveTimeout);

    // Native HTML form reset (clears native input values, checked radios, textboxes)
    try {
      const formEl = document.getElementById("assessment-form");
      if (formEl && typeof formEl.reset === "function") {
        formEl.reset();
      }
    } catch (e) {}

    // Clear DOM controls
    syncAssessmentControlsFromState();

    // Clear and unhighlight all individual input elements
    ["input-age", "input-weight", "input-height", "input-depression", "input-pain-level", "input-meds", "input-other-disease-name", "input-pain-other"].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.value = "";
        el.classList.remove("field-provided", "field-just-updated", "field-invalid");
        const wrap = el.closest(".form-group, .input-group, label");
        if (wrap) wrap.classList.remove("field-provided-wrap");
      }
    });

    ["err-reg-age", "err-age", "err-weight", "err-height", "err-pain-level"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });

    ["val-age", "val-weight", "val-height", "val-depression", "val-pain-level", "val-meds"].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.textContent = "Not provided";
        el.classList.remove("badge-provided");
      }
    });

    document.querySelectorAll('.adl-item-card').forEach(card => {
      card.classList.remove("field-provided-wrap", "field-just-updated");
      card.querySelectorAll('.adl-btn').forEach(b => b.classList.remove("active"));
    });

    document.querySelectorAll('.checkbox-card').forEach(card => {
      card.classList.remove("field-provided-wrap", "active");
      const cb = card.querySelector('input[type="checkbox"]');
      if (cb) cb.checked = false;
    });

    document.querySelectorAll('input[name="gender"], input[name="hearing"], input[name="pain_present"], input[name="pain_loc"]').forEach(el => {
      el.checked = false;
      el.classList.remove("field-provided");
      const seg = el.closest(".segmented-control");
      if (seg) seg.classList.remove("field-provided-wrap");
    });

    const otherWrap = document.getElementById("other-disease-name-wrap");
    if (otherWrap) otherWrap.style.display = "none";
    const painWrap = document.getElementById("pain-details-wrap");
    if (painWrap) {
      painWrap.style.opacity = "0.35";
      painWrap.style.pointerEvents = "none";
    }
    const painOtherWrap = document.getElementById("pain-other-custom-wrap");
    if (painOtherWrap) painOtherWrap.classList.add("hidden");

    const transcript = document.getElementById("voice-transcript-text");
    if (transcript) transcript.value = "";
    const bubble = document.getElementById("voice-feedback-bubble");
    if (bubble) bubble.classList.add("hidden");
    const assistantText = document.getElementById("voice-assistant-text");
    if (assistantText) assistantText.innerText = "";
    const missingWrap = document.getElementById("voice-missing-fields-tags");
    if (missingWrap) missingWrap.innerHTML = "";
    const statusText = document.getElementById("voice-status-text");
    if (statusText) statusText.innerText = "Ready to listen (Taiyar)";

    // Reset Voice Checklist Badges to initial state (16 Dimensions)
    const checklistIcons = {
      diseases: "fa-heart-pulse", eating: "fa-utensils", toileting: "fa-toilet", bathing: "fa-shower",
      dressing: "fa-shirt", moving: "fa-bed", walking: "fa-person-walking", pain: "fa-bolt",
      pain_level: "fa-gauge-high", medications: "fa-pills", age: "fa-cake-candles", gender: "fa-venus-mars",
      weight: "fa-weight-scale", height: "fa-ruler-vertical", mood: "fa-face-smile", hearing: "fa-ear-listen"
    };
    const checklistTitles = {
      diseases: "Diseases", eating: "Eating", toileting: "Toileting", bathing: "Bathing",
      dressing: "Dressing", moving: "Transferring", walking: "Walking", pain: "Pain",
      pain_level: "Pain Severity (16th)", medications: "Medications", age: "Age", gender: "Gender",
      weight: "Weight", height: "Height", mood: "Mood", hearing: "Hearing"
    };
    Object.keys(checklistTitles).forEach(k => {
      const badge = document.getElementById(`badge-chk-${k}`);
      if (badge) {
        badge.className = "voice-check-badge status-missing";
        badge.innerHTML = `
          <span class="badge-tag-label"><i class="fa-solid ${checklistIcons[k] || 'fa-circle'}"></i> ${checklistTitles[k]}</span>
          <span class="badge-tag-status">? Needs Info</span>
        `;
      }
    });

    try { localStorage.removeItem(ASSESSMENT_DRAFT_KEY); } catch (e) {}

    updateCalculatedUI();
    updateAssessmentReadiness();

    if (showNotification) {
      showToast("Form cleared. Enter details manually or speak; assessment unlocks when required fields are complete.", "info");
    }
  }

  function updateAssessmentReadiness() {
    const provided = new Set(state._providedFields || []);
    if (state.age !== null && state.age !== undefined && state.age !== "" && Number(state.age) >= 60 && Number(state.age) <= 120) provided.add("age");
    if (state.gender) provided.add("gender");
    if (state.weight_kg !== null && state.weight_kg !== undefined && state.weight_kg !== "" && Number(state.weight_kg) >= 35 && Number(state.weight_kg) <= 180) provided.add("weight_kg");
    if (state.height_cm !== null && state.height_cm !== undefined && state.height_cm !== "" && Number(state.height_cm) >= 120 && Number(state.height_cm) <= 220) provided.add("height_cm");
    ["eating", "bathing", "dressing", "toileting", "moving", "walking"].forEach(d => {
      if (state[d] !== null && state[d] !== undefined && Number.isFinite(Number(state[d]))) provided.add(d);
    });
    if (state.medication_count !== null && state.medication_count !== undefined && state.medication_count !== "") provided.add("medication_count");
    if (state.depression_score !== null && state.depression_score !== undefined && state.depression_score !== "") provided.add("depression_score");
    if (state.hearing_impairment !== null && state.hearing_impairment !== undefined && state.hearing_impairment !== "") provided.add("hearing_impairment");
    
    // Pain Evaluation: 12. Pain Presence & 13. Pain Severity (16th Mandatory Input)
    if (state.pain_present !== null && state.pain_present !== undefined) {
      provided.add("pain_present");
      if (Number(state.pain_present) === 0) {
        state.pain_level = 0;
        provided.add("pain_level");
      } else if (Number(state.pain_present) === 1) {
        const pLvl = Number(state.pain_level);
        if (Number.isFinite(pLvl) && pLvl >= 1 && pLvl <= 10) {
          provided.add("pain_level");
        }
      }
    }

    if (diseaseStatusProvided || state.chronic_conditions_none || ["diabetes", "hypertension", "heart_disease", "arthritis", "stroke", "respiratory_disease", "kidney_disease", "other_chronic_condition"].some(k => Number(state[k]) === 1)) {
      provided.add("diseases");
    }

    const missing = REQUIRED_ASSESSMENT_FIELDS.filter(field => !provided.has(field));
    if (Number(state.pain_present) === 1) {
      const pLvl = Number(state.pain_level);
      if (!Number.isFinite(pLvl) || pLvl < 1 || pLvl > 10) {
        if (!missing.includes("pain_level")) missing.push("pain severity (1-10)");
      }
      if (!state.pain_location || state.pain_location === "None") {
        missing.push("pain location");
      }
    }
    if (Number(state.other_chronic_condition) === 1 && !String(state.other_disease_name || "").trim()) missing.push("other disease name");

    const completedCount = REQUIRED_ASSESSMENT_FIELDS.filter(f => provided.has(f)).length;
    const isAllComplete = (missing.length === 0 && completedCount === 16);

    const counterBadge = document.getElementById("checklist-count-badge");
    if (counterBadge) {
      counterBadge.textContent = isAllComplete ? "16 of 16 Ready!" : `${completedCount} of 16 Ready`;
      counterBadge.className = `checklist-count-badge ${isAllComplete ? "all-ready" : "in-progress"}`;
    }

    const btnPill = document.getElementById("btn-validation-pill");
    if (btnPill) {
      btnPill.textContent = isAllComplete ? "16 of 16 Ready!" : `${completedCount} of 16`;
      btnPill.className = `btn-validation-pill ${isAllComplete ? "ready" : "locked"}`;
    }

    const btn = document.getElementById("btn-predict");
    if (btn) {
      btn.disabled = !isAllComplete;
      btn.setAttribute("aria-disabled", !isAllComplete ? "true" : "false");
      btn.title = !isAllComplete ? `Please provide: ${missing.join(", ")} (${completedCount} of 16 completed)` : "All 16 of 16 required clinical validations are ready for final assessment";
      btn.classList.toggle("glow", isAllComplete);
    }
    let note = document.getElementById("assessment-readiness-note");
    if (!note && btn && btn.parentElement) {
      note = document.createElement("p"); note.id = "assessment-readiness-note"; note.className = "assessment-readiness-note";
      note.setAttribute("role", "status"); btn.parentElement.appendChild(note);
    }
    if (note) {
      note.textContent = !isAllComplete
        ? `Assessment locked (${completedCount} of 16 completed) — please provide ${missing.length} more required item(s) out of 16 compulsory validations: ${missing.join(", ").replaceAll("_", " ")}. You can use the form or voice assistant.`
        : "Assessment ready (16 of 16 completed)! All 16 required clinical validations are complete. You can run the final assessment.";
    }

    // Live sync audit checklist badges (16 Dimensions)
    const badgeFieldMap = {
      diseases: provided.has("diseases"),
      eating: provided.has("eating"),
      toileting: provided.has("toileting"),
      bathing: provided.has("bathing"),
      dressing: provided.has("dressing"),
      moving: provided.has("moving"),
      walking: provided.has("walking"),
      pain: provided.has("pain_present"),
      pain_level: provided.has("pain_level"),
      medications: provided.has("medication_count"),
      age: provided.has("age"),
      gender: provided.has("gender"),
      weight: provided.has("weight_kg"),
      height: provided.has("height_cm"),
      mood: provided.has("depression_score"),
      hearing: provided.has("hearing_impairment")
    };
    Object.entries(badgeFieldMap).forEach(([badgeKey, isFieldAnswered]) => {
      const badge = document.getElementById(`badge-chk-${badgeKey}`);
      if (badge) {
        badge.className = `voice-check-badge ${isFieldAnswered ? 'status-provided' : 'status-missing'}`;
        const statusSpan = badge.querySelector('.badge-tag-status');
        if (statusSpan) {
          statusSpan.innerHTML = isFieldAnswered ? '<i class="fa-solid fa-check"></i> Answered' : '? Needs Info';
        }
      }
    });
  }

  // Chart Instances
  let radarChartInstance = null;
  let featureChartInstance = null;
  let recoveryProgressChartInstance = null;
  let reportRecoveryProgressChartInstance = null;
  let currentChartDays = 14;
  let autoSaveTimeout = null;
  let otpTimerInterval = null;

  // =========================================================================
  // ROBUST AUDIO SYNTHESIS & ACOUSTIC ALERT ENGINE (NEURAL TTS + WEBSPEECH FIX)
  // =========================================================================
  window.__elderSpeechBag = window.__elderSpeechBag || [];
  let activeAudioElement = null;
  let activeSpeechAudio = null;
  let activeSpeechSource = null;
  let currentSpeechToken = 0;

  function isVoicePlaying() {
    const isAudioTagPlaying = !!(activeAudioElement && !activeAudioElement.paused);
    const isSynthSpeaking = !!(window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending));
    return isAudioTagPlaying || isSynthSpeaking;
  }

  function resetAllVoiceButtonsUI() {
    activeSpeechSource = null;

    // 1. Reset Welcome guide audio button
    const welcomeBtn = document.getElementById("btn-welcome-listen-audio");
    if (welcomeBtn) {
      welcomeBtn.classList.remove("playing-guide");
      const isHi = (currentAppLanguage === "hi-IN" || currentAppLanguage === "hi");
      const data = (typeof INTRO_I18N !== "undefined" && INTRO_I18N) ? INTRO_I18N[isHi ? "hi-IN" : "en-US"] : null;
      const btnText = data ? data.listenBtnText : (isHi ? "सुनें" : "Listen");
      welcomeBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i> <span id="btn-welcome-listen-text">' + btnText + '</span>';
    }

    // 2. Reset Explain Form buttons
    const btnExplainHi = document.getElementById("btn-explain-form-hi");
    if (btnExplainHi) {
      btnExplainHi.classList.remove("playing-explanation");
      btnExplainHi.innerHTML = '<i class="fa-solid fa-volume-high"></i> <span>🇮🇳 फॉर्म समझें (हिन्दी)</span>';
    }
    const btnExplainEn = document.getElementById("btn-explain-form-en");
    if (btnExplainEn) {
      btnExplainEn.classList.remove("playing-explanation");
      btnExplainEn.innerHTML = '<i class="fa-solid fa-volume-high"></i> <span>🇬🇧 Explain Form (English)</span>';
    }

    // 3. Reset Stop Voice buttons
    const btnStopInline = document.getElementById("btn-voice-stop-inline");
    if (btnStopInline) btnStopInline.classList.remove("is-active");
    const btnStopAll = document.getElementById("btn-voice-stop-all");
    if (btnStopAll) btnStopAll.classList.remove("is-active");

    // 4. Hide Header Stop Pill
    const headerPill = document.getElementById("header-voice-stop-pill");
    if (headerPill) headerPill.classList.add("hidden");
  }

  function updateVoicePlayingUI(source) {
    activeSpeechSource = source;

    // Show Header Stop Pill
    const headerPill = document.getElementById("header-voice-stop-pill");
    if (headerPill) headerPill.classList.remove("hidden");

    // Highlight Stop Voice buttons
    const btnStopInline = document.getElementById("btn-voice-stop-inline");
    if (btnStopInline) btnStopInline.classList.add("is-active");
    const btnStopAll = document.getElementById("btn-voice-stop-all");
    if (btnStopAll) btnStopAll.classList.add("is-active");

    if (source === "explain-hi") {
      const btn = document.getElementById("btn-explain-form-hi");
      if (btn) {
        btn.classList.add("playing-explanation");
        btn.innerHTML = '<i class="fa-solid fa-volume-high fa-beat"></i> <span>बज रहा है... (रोकें)</span>';
      }
    } else if (source === "explain-en") {
      const btn = document.getElementById("btn-explain-form-en");
      if (btn) {
        btn.classList.add("playing-explanation");
        btn.innerHTML = '<i class="fa-solid fa-volume-high fa-beat"></i> <span>Playing... (Click to stop)</span>';
      }
    } else if (source === "welcome") {
      const btn = document.getElementById("btn-welcome-listen-audio");
      if (btn) {
        btn.classList.add("playing-guide");
        const isHi = (currentAppLanguage === "hi-IN" || currentAppLanguage === "hi");
        btn.innerHTML = '<i class="fa-solid fa-volume-high fa-beat text-emerald"></i> <span id="btn-welcome-listen-text">' + 
          (isHi ? "ऑडियो बज रहा है... (रोकने के लिए क्लिक करें)" : "Playing Audio... (Click to stop)") + '</span>';
      }
    }
  }

  function stopAllSpeechAudio() {
    currentSpeechToken++; // Invalidate any in-flight promises, network fetches, or timeouts!

    // 1. Force stop and destroy any existing HTML5 Audio element
    if (activeAudioElement) {
      try {
        activeAudioElement.pause();
        activeAudioElement.currentTime = 0;
        activeAudioElement.src = "";
        activeAudioElement.load();
      } catch (e) {}
      activeAudioElement = null;
    }
    activeSpeechAudio = null;

    // 2. Force cancel browser SpeechSynthesis
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }

    resetAllVoiceButtonsUI();
  }

  function stopAllSpeechAudioWithNotice(showUserToast = true) {
    const wasPlaying = isVoicePlaying();
    stopAllSpeechAudio();
    if (showUserToast) {
      const isHi = (currentAppLanguage === "hi-IN" || currentAppLanguage === "hi");
      showToast(isHi ? "ऑडियो आवाज़ बंद कर दी गई है।" : "Voice audio stopped.", "info");
    }
  }

  const FORM_EXPLANATION_SCRIPTS = {
    "hi": "नमस्ते! ElderCare AI में आपका स्वागत है। यह क्लिनिकल असेसमेंट फॉर्म बुजुर्गों के स्वास्थ्य जोखिम और दैनिक ज़रूरतों को समझने के लिए बनाया गया है।\nइस फॉर्म को आप माइक से बोलकर या टाइप करके आसानी से भर सकते हैं।\nसबसे पहले बुनियादी जानकारी है: उम्र, लिंग, वज़न और लंबाई। ध्यान रखें कि उम्र 60 वर्ष या अधिक होनी चाहिए।\nइसके बाद 6 दैनिक गतिविधियाँ हैं: खाना खाना, नहाना, कपड़े पहनना, शौचालय जाना, उठना-बैठना, और बिना सहारे चलना। प्रत्येक के लिए बताएं कि आप इसे खुद कर पाते हैं या सहायता चाहिए।\nअगला भाग बीमारियों का है: जैसे शुगर, हाई बीपी, दिल की बीमारी, गठिया, या दमा। यदि कोई बीमारी नहीं है तो No Chronic Disease चुनें।\nइसके बाद दर्द की जानकारी है: दर्द कहाँ है और 1 से 10 के पैमाने पर दर्द की तीव्रता क्या है।\nसाथ ही, अपनी रोज़ाना की दवाओं की संख्या, मूड और सुनने की क्षमता बताएं।\nफॉर्म भरने के बाद Run Final Assessment पर क्लिक करें। हमारा AI तुरंत आपके स्वास्थ्य का जोखिम स्तर, 7 दिनों का केयर प्लान, पोषण चार्ट और डॉक्टर परामर्श तैयार कर देगा।\nआप इस आवाज़ को किसी भी समय Stop Voice बटन दबाकर बंद कर सकते हैं।",
    "en": "Welcome to ElderCare AI! This clinical assessment form is designed to evaluate senior health risk and daily care needs.\nYou can fill this form easily by speaking into the microphone or by typing.\nFirst is basic demographics: age, gender, weight, and height. Please note that age must be 60 or above for senior care.\nSecond is the Katz Daily Activities: eating, bathing, dressing, toileting, transferring from bed or chair, and walking. Indicate whether you are independent or need assistance.\nThird is Chronic Conditions: check if you have diabetes, hypertension, heart disease, arthritis, asthma, or other conditions. If none, simply select No Chronic Disease.\nFourth is Pain Assessment: indicate if you have pain, its location, and the severity level from 1 to 10.\nFinally, provide your daily prescription medicine count, mood score, and hearing ability.\nOnce completed, click Run Final Assessment. Our AI will instantly calculate your health risk level and generate a personalized 7-day care plan, nutrition guide, safe exercises, and physician advice.\nYou can stop this audio anytime by clicking the Stop Voice button."
  };

  function playFormExplanationAudio(requestedLang) {
    const isHi = (requestedLang === "hi-IN" || requestedLang === "hi" || requestedLang === "hindi");
    const langKey = isHi ? "hi" : "en";
    const voiceSource = isHi ? "explain-hi" : "explain-en";

    // Toggle stop if already playing this explanation
    if (isVoicePlaying() && activeSpeechSource === voiceSource) {
      stopAllSpeechAudioWithNotice(true);
      return;
    }

    // Stop whatever else might be playing
    stopAllSpeechAudio();
    const scriptText = FORM_EXPLANATION_SCRIPTS[langKey];
    updateVoicePlayingUI(voiceSource);

    playElderSpeech(scriptText, isHi ? "hi-IN" : "en", {
      toneType: "assistant",
      playChime: true,
      onend: () => {
        resetAllVoiceButtonsUI();
      },
      onerror: () => {
        resetAllVoiceButtonsUI();
      }
    });

    showToast(isHi ? "फॉर्म ऑडियो गाइड शुरू हुआ... (रोकने के लिए Stop Voice दबाएं)" : "Playing form audio explanation... (Click Stop Voice anytime)", "info");
  }

  function playAudioTone(type = "assistant") {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      if (type === "emergency") {
        // Dual-tone urgent hospital / ambulance siren alert (880Hz -> 587Hz)
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.22);
        gain.gain.setValueAtTime(0.45, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.38);
        osc.start(now);
        osc.stop(now + 0.38);
      } else {
        // Pleasant gentle double-bell chime for assistant
        osc.type = "triangle";
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.setValueAtTime(880, now + 0.1); // A5
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.32);
        osc.start(now);
        osc.stop(now + 0.32);
      }
    } catch (e) {
      console.warn("Web Audio tone error:", e);
    }
  }

  function getAvailableSpeechVoices() {
    if (!window.speechSynthesis) return [];
    return window.speechSynthesis.getVoices() || [];
  }

  function findBestSpeechVoice(requestedLang) {
    const voices = getAvailableSpeechVoices();
    if (!voices || voices.length === 0) return null;

    const isHi = (requestedLang === "hi-IN" || requestedLang === "hi");
    if (isHi) {
      // 1. Check for genuine Hindi voice
      const hi = voices.find(v => v.lang && (v.lang.toLowerCase().startsWith("hi") || v.lang.toLowerCase().includes("in-hi") || (v.name && v.name.toLowerCase().includes("hindi"))));
      if (hi) return { voice: hi, isNativeHindi: true };

      // 2. Check for Indian English voice (which can articulate Hindi phonetics well)
      const inEn = voices.find(v => v.lang && (v.lang.toLowerCase().includes("en-in") || (v.name && v.name.toLowerCase().includes("india"))));
      if (inEn) return { voice: inEn, isNativeHindi: false };
    }

    if (!isHi) {
      const en = voices.find(v => v.lang && (v.lang.toLowerCase().includes("en-in") || v.lang.toLowerCase().startsWith("en")));
      if (en) return { voice: en, isNativeHindi: false };
    }

    // Default voice
    const def = voices.find(v => v.default) || voices[0];
    return { voice: def, isNativeHindi: false };
  }

  function speakRobustText(text, requestedLang, options = {}) {
    if (!window.speechSynthesis || !text) return;
    const token = options.token !== undefined ? options.token : currentSpeechToken;

    // Hard kill any HTML5 audio
    if (activeAudioElement) {
      try {
        activeAudioElement.pause();
        activeAudioElement.src = "";
        activeAudioElement.load();
      } catch (_) {}
      activeAudioElement = null;
    }
    activeSpeechAudio = null;

    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.cancel();

      if (token !== currentSpeechToken) return;

      // Audio cue before speech starts
      if (options.playChime !== false) {
        playAudioTone(options.toneType || "assistant");
      }

      const cleanText = String(text).replace(/[*#_~`]/g, " ").replace(/\s+/g, " ").trim();
      const utt = new SpeechSynthesisUtterance(cleanText);

      const voiceMatch = findBestSpeechVoice(requestedLang);
      if (voiceMatch && voiceMatch.voice) {
        utt.voice = voiceMatch.voice;
        utt.lang = voiceMatch.isNativeHindi ? "hi-IN" : (voiceMatch.voice.lang || "en-US");
      } else {
        utt.lang = requestedLang || "en-US";
      }

      utt.rate = options.rate || 0.92;
      utt.pitch = options.pitch || 1.0;

      // Prevent Chromium GC cancellation
      window.__elderSpeechBag.push(utt);

      utt.onend = (e) => {
        const idx = window.__elderSpeechBag.indexOf(utt);
        if (idx > -1) window.__elderSpeechBag.splice(idx, 1);
        if (token === currentSpeechToken) {
          resetAllVoiceButtonsUI();
          if (options.onend) options.onend(e);
        }
      };

      utt.onerror = (e) => {
        console.warn("SpeechSynthesis utterance error:", e);
        const idx = window.__elderSpeechBag.indexOf(utt);
        if (idx > -1) window.__elderSpeechBag.splice(idx, 1);
        if (token === currentSpeechToken) {
          resetAllVoiceButtonsUI();
          if (options.onerror) options.onerror(e);
        }
      };

      // Slight timeout prevents Chromium synchronous cancel-speak race condition
      setTimeout(() => {
        if (token !== currentSpeechToken) return;
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          window.speechSynthesis.speak(utt);
        } catch (err) {
          console.warn("speechSynthesis.speak error:", err);
        }
      }, 35);
    } catch (e) {
      console.warn("speakRobustText error:", e);
    }
  }

  function playElderSpeech(text, requestedLang, options = {}) {
    if (!text || !String(text).trim()) return;

    // 1. Invalidate previous audio and cancel any running speech
    stopAllSpeechAudio();
    const token = currentSpeechToken;

    // 2. Play acoustic chime tone
    if (options.playChime !== false) {
      playAudioTone(options.toneType || "assistant");
    }

    const cleanText = String(text).replace(/[*#_~`]/g, " ").replace(/\s+/g, " ").trim();
    const isHi = (requestedLang === "hi-IN" || requestedLang === "hi" || requestedLang === "hindi");
    const langParam = isHi ? "hi" : "en";

    // 3. High-Fidelity Server TTS with strict single-playback guard
    const ttsUrl = `/api/tts?text=${encodeURIComponent(cleanText)}&lang=${langParam}`;
    const audio = new Audio();
    activeAudioElement = audio;
    activeSpeechAudio = audio;

    let fallbackTriggered = false;
    const executeFallback = (reason) => {
      if (token !== currentSpeechToken || fallbackTriggered) return;
      fallbackTriggered = true;
      console.warn("Server TTS audio streaming failed/blocked; invoking browser SpeechSynthesis fallback due to:", reason);

      // Permanently destroy this audio element so it can NEVER play later!
      try {
        audio.pause();
        audio.src = "";
        audio.load();
      } catch (_) {}
      if (activeAudioElement === audio) activeAudioElement = null;
      if (activeSpeechAudio === audio) activeSpeechAudio = null;

      // Speak via browser SpeechSynthesis exclusively
      speakRobustText(cleanText, requestedLang, { ...options, playChime: false, token: token });
    };

    audio.onended = (e) => {
      if (token !== currentSpeechToken) return;
      if (activeAudioElement === audio) activeAudioElement = null;
      if (activeSpeechAudio === audio) activeSpeechAudio = null;
      resetAllVoiceButtonsUI();
      if (options.onend) options.onend(e);
    };

    audio.onerror = (e) => {
      if (token !== currentSpeechToken) return;
      executeFallback("audio_element_error");
    };

    audio.onplay = () => {
      if (token !== currentSpeechToken) {
        audio.pause();
        audio.src = "";
        return;
      }
      // Audio is actively playing! Guarantee WebSpeech is silenced.
      if (window.speechSynthesis) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
      }
    };

    audio.src = ttsUrl;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.then(() => {
        // Successfully started playing audio! Guarantee speech synthesis is off.
        if (window.speechSynthesis) {
          try { window.speechSynthesis.cancel(); } catch (_) {}
        }
      }).catch(err => {
        if (token !== currentSpeechToken) return; // Discarded
        if (err.name === "AbortError") return; // Explicitly stopped/interrupted, DO NOT fallback!
        executeFallback(err.name || "autoplay_policy_blocked");
      });
    }
  }

  // Pre-load SpeechSynthesis voices asynchronously
  if (window.speechSynthesis && window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = () => {
      window.speechSynthesis.getVoices();
    };
  }

  // Presets Data (derived from the 800-resident cohort)
  const presets = {
    independent: {
      age: 66, gender: "F", weight_kg: 43.1, height_cm: 166.2,
      eating: 2, bathing: 2, dressing: 2, toileting: 2, moving: 2, walking: 2,
      cognition_score: 79.7, hearing_impairment: 0, depression_score: 3.8,
      pain_present: 1, pain_level: 4.8, pain_location: "Other",
      diabetes: 1, hypertension: 1, heart_disease: 0, arthritis: 0, stroke: 0,
      respiratory_disease: 0, kidney_disease: 0, other_chronic_condition: 0,
      medication_count: 2
    },
    assisted: {
      age: 74, gender: "M", weight_kg: 64.0, height_cm: 168.0,
      eating: 2, bathing: 1, dressing: 1, toileting: 2, moving: 1, walking: 1,
      cognition_score: 72.0, hearing_impairment: 0, depression_score: 4.0,
      pain_present: 1, pain_level: 4.5, pain_location: "Knee",
      diabetes: 0, hypertension: 1, heart_disease: 0, arthritis: 1, stroke: 0,
      respiratory_disease: 0, kidney_disease: 0, other_chronic_condition: 0,
      medication_count: 4
    },
    frail: {
      age: 85, gender: "F", weight_kg: 45.5, height_cm: 154.3,
      eating: 1, bathing: 0, dressing: 0, toileting: 0, moving: 0, walking: 0,
      cognition_score: 41.5, hearing_impairment: 0, depression_score: 8.4,
      pain_present: 1, pain_level: 6.5, pain_location: "Back",
      diabetes: 1, hypertension: 1, heart_disease: 1, arthritis: 1, stroke: 1,
      respiratory_disease: 0, kidney_disease: 1, other_chronic_condition: 0,
      medication_count: 7
    },
    complex: {
      age: 91, gender: "F", weight_kg: 59.6, height_cm: 168.2,
      eating: 1, bathing: 0, dressing: 0, toileting: 0, moving: 0, walking: 0,
      cognition_score: 52.0, hearing_impairment: 1, depression_score: 6.0,
      pain_present: 1, pain_level: 7.0, pain_location: "Knee",
      diabetes: 1, hypertension: 1, heart_disease: 1, arthritis: 1, stroke: 1,
      respiratory_disease: 1, kidney_disease: 1, other_chronic_condition: 1,
      medication_count: 8
    }
  };

  // =========================================================================
  // MULTILINGUAL ONBOARDING & WELCOME HERO CARD LOGIC
  // =========================================================================
  let currentAppLanguage = localStorage.getItem("eldercare_preferred_lang") || "en-US";

  const INTRO_I18N = {
    "en-US": {
      pillCategory: '<i class="fa-solid fa-heart-pulse text-rose"></i> Dedicated Elder Care Sanctuary',
      pillMotto: '<i class="fa-solid fa-shield-halved text-emerald"></i> Safe, Dignified & Loving',
      greetingPrefix: "Welcome,",
      greetingSuffix: "!",
      defaultName: "Elder Resident",
      leadDesc: "Welcome to <strong>ElderCare AI</strong>. An intelligent clinical platform dedicated to senior citizens\' health, independence, and peace of mind. Whether you are managing your personal health or caring for an elderly loved one, our AI clinical assistant is here to support you at every stage.",
      feat1Title: "1. Voice & Form Assessment",
      feat1Desc: "Effortlessly describe your health using spoken voice (Hindi or English) or by completing our simple questionnaire.",
      feat2Title: "2. Real-Time AI Health Score & Risk Report",
      feat2Desc: "Receive instant Katz ADL independence scoring, chronic risk stratification, and continuous vitality index across 16 vital parameters.",
      feat3Title: "3. 7-Day Personalized Recovery Routine",
      feat3Desc: "Tailored daily exercises, scheduled medication reminders, and caregiver checkpoints designed to preserve vitality.",
      feat4Title: "4. 24/7 One-Click Emergency SOS Dispatch",
      feat4Desc: "One-touch emergency dispatch sending live GPS coordinates and clinical alerts to family and nearby emergency services.",
      startBtnText: "Start Health Assessment",
      listenBtnText: "Listen Introduction (Audio)",
      captionTitle: "Respectful & Compassionate Care",
      captionSub: "Personalized for Senior Citizens",
      toastMsg: "Introduction language set to English",
      audioIntro: (name) => {
        const cleanName = (name || "").trim();
        if (cleanName) {
          return `Welcome ${cleanName}! Welcome to ElderCare AI, an intelligent health and care assessment platform dedicated to senior citizens. You can easily evaluate your health by speaking naturally in English or Hindi, or by completing our simple guided questionnaire. Our clinical AI analyzes 16 essential parameters to provide your real-time risk stratification, Katz ADL independence score, and a personalized 7-day care routine. Click the Start Health Assessment button below to begin.`;
        }
        return `Welcome to ElderCare AI, an intelligent health and care assessment platform dedicated to senior citizens. You can easily evaluate your health by speaking naturally in English or Hindi, or by completing our simple guided questionnaire. Our clinical AI analyzes 16 essential parameters to provide your real-time risk stratification, Katz ADL independence score, and a personalized 7-day care routine. Click the Start Health Assessment button below to begin.`;
      }
    },
    "hi-IN": {
      pillCategory: '<i class="fa-solid fa-heart-pulse text-rose"></i> वरिष्ठ नागरिक स्वास्थ्य केंद्र',
      pillMotto: '<i class="fa-solid fa-shield-halved text-emerald"></i> सुरक्षित, सम्मानजनक एवं स्नेहमयी',
      greetingPrefix: "नमस्ते एवं हार्दिक स्वागत है,",
      greetingSuffix: " जी!",
      defaultName: "आदरणीय वरिष्ठ नागरिक",
      leadDesc: "<strong>एल्डरकेयर एआई</strong> में आपका हार्दिक स्वागत है। यह विशेष मंच हमारे आदरणीय वरिष्ठ नागरिकों के बेहतर स्वास्थ्य, स्वतंत्रता और सुरक्षा के लिए बनाया गया है। चाहे आप स्वयं अपनी सेहत का ध्यान रख रहे हों या आपके परिजन आपकी देखभाल कर रहे हों, हमारा एआई स्वास्थ्य सहायक हर कदम पर आपके साथ है।",
      feat1Title: "१. बोलकर या फॉर्म द्वारा स्वास्थ्य परीक्षण",
      feat1Desc: "बिना किसी झंझट के केवल बोलकर (हिन्दी या अंग्रेज़ी में) अथवा आसान फॉर्म भरकर अपनी सेहत की जानकारी दें।",
      feat2Title: "२. तुरंत एआई हेल्थ स्कोर व जोखिम रिपोर्ट",
      feat2Desc: "१६ महत्वपूर्ण स्वास्थ्य पैमानों पर आधारित त्वरित हेल्थ इंडेक्स, कैट्ज़ एडीएल स्कोर और स्वास्थ्य जोखिम विश्लेषण प्राप्त करें।",
      feat3Title: "३. ७-दिवसीय व्यक्तिगत देखभाल दिनचर्या",
      feat3Desc: "दैनिक हल्के व्यायाम, समय पर दवाइयों के अनुस्मारक और देखभालकर्ताओं की निगरानी के साथ अपनी जीवन शक्ति बढ़ाएं।",
      feat4Title: "४. २४/७ एक-क्लिक आपातकालीन एसओएस डिस्पैच",
      feat4Desc: "किसी भी आपात स्थिति में एक क्लिक पर अपनी जीपीएस लोकेशन के साथ परिवार और एम्बुलेंस को तुरंत आपातकालीन अलर्ट भेजें।",
      startBtnText: "स्वास्थ्य जांच शुरू करें",
      listenBtnText: "परिचय सुनें (ऑडियो)",
      captionTitle: "सम्मानजनक एवं संवेदनशील देखभाल",
      captionSub: "वरिष्ठ नागरिकों के लिए विशेष रूप से समर्पित",
      toastMsg: "परिचय हिन्दी में सेट किया गया है",
      audioIntro: (name) => {
        const cleanName = (name || "").trim();
        if (cleanName) {
          return `नमस्ते ${cleanName} जी! एल्डरकेयर एआई में आपका हार्दिक स्वागत है। यह मंच हमारे आदरणीय वरिष्ठ नागरिकों के बेहतर स्वास्थ्य, सुरक्षा और सम्मानजनक देखभाल के लिए समर्पित है। यहाँ आप अपनी आवाज़ में बोलकर या आसान फॉर्म भरकर अपनी सेहत की जाँच कर सकते हैं। हमारा एआई स्वास्थ्य सहायक 16 ज़रूरी पैमानों पर आपकी पूरी रिपोर्ट और 7 दिनों का व्यक्तिगत देखभाल प्लान तैयार करेगा। कृपया नीचे दिए गए बटन पर क्लिक करके अपना स्वास्थ्य परीक्षण शुरू करें।`;
        }
        return `नमस्ते! एल्डरकेयर एआई में आपका हार्दिक स्वागत है। यह मंच हमारे आदरणीय वरिष्ठ नागरिकों के बेहतर स्वास्थ्य, सुरक्षा और सम्मानजनक देखभाल के लिए समर्पित है। यहाँ आप अपनी आवाज़ में बोलकर या आसान फॉर्म भरकर अपनी सेहत की जाँच कर सकते हैं। हमारा एआई स्वास्थ्य सहायक 16 ज़रूरी पैमानों पर आपकी पूरी रिपोर्ट और 7 दिनों का व्यक्तिगत देखभाल प्लान तैयार करेगा। कृपया नीचे दिए गए बटन पर क्लिक करके अपना स्वास्थ्य परीक्षण शुरू करें।`;
      }
    }
  };

  function updateWelcomeHeroImage(gender) {
    const heroImg = document.getElementById("welcome-hero-img");
    const capSub = document.getElementById("welcome-caption-sub");
    if (!heroImg) return;

    const isHi = (currentAppLanguage === "hi-IN" || currentAppLanguage === "hi");
    const g = String(gender || (state.currentUser && state.currentUser.gender) || state.gender || "").trim().toUpperCase();

    if (g === "M" || g === "MALE") {
      heroImg.src = "/images/elder_male_hero.jpg";
      heroImg.alt = "Senior Citizen Male - Clinical Doctor Assistance";
      if (capSub) {
        capSub.innerText = isHi ? "डॉक्टर की देखरेख व परामर्श (वरिष्ठ पुरुष नागरिक)" : "Doctor-Assisted Clinical Care for Senior Citizen Males";
      }
    } else if (g === "F" || g === "FEMALE") {
      heroImg.src = "/images/elder_female_hero.jpg";
      heroImg.alt = "Senior Citizen Female - Clinical Doctor Assistance";
      if (capSub) {
        capSub.innerText = isHi ? "डॉक्टर की देखरेख व परामर्श (वरिष्ठ महिला नागरिक)" : "Doctor-Assisted Clinical Care for Senior Citizen Females";
      }
    } else {
      heroImg.src = "/images/elder_welcome_hero.jpg";
      heroImg.alt = "Compassionate Elder Care";
      if (capSub) {
        capSub.innerText = isHi ? "वरिष्ठ नागरिकों के लिए विशेष रूप से समर्पित" : "Personalized for Senior Citizens";
      }
    }
  }

  function applyLanguageToWelcomeCard(lang) {
    const isHi = (lang === "hi-IN" || lang === "hi");
    currentAppLanguage = isHi ? "hi-IN" : "en-US";
    const data = INTRO_I18N[currentAppLanguage] || INTRO_I18N["en-US"];

    const pillCat = document.getElementById("welcome-pill-category");
    if (pillCat) pillCat.innerHTML = data.pillCategory;

    const pillMotto = document.getElementById("welcome-pill-motto");
    if (pillMotto) pillMotto.innerHTML = data.pillMotto;

    const prefix = document.getElementById("welcome-greeting-prefix");
    if (prefix) prefix.innerText = data.greetingPrefix;

    const suffix = document.getElementById("welcome-greeting-suffix");
    if (suffix) suffix.innerText = (state.currentUser && state.currentUser.full_name) ? (isHi ? " जी!" : "!") : data.greetingSuffix;

    const nameEl = document.getElementById("welcome-user-name");
    if (nameEl) {
      if (state.currentUser && state.currentUser.full_name) {
        nameEl.innerText = state.currentUser.full_name;
      } else {
        nameEl.innerText = data.defaultName;
      }
    }

    const lead = document.getElementById("welcome-lead-desc");
    if (lead) lead.innerHTML = data.leadDesc;

    const t1 = document.getElementById("welcome-feat-title-1");
    if (t1) t1.innerText = data.feat1Title;
    const d1 = document.getElementById("welcome-feat-desc-1");
    if (d1) d1.innerText = data.feat1Desc;

    const t2 = document.getElementById("welcome-feat-title-2");
    if (t2) t2.innerText = data.feat2Title;
    const d2 = document.getElementById("welcome-feat-desc-2");
    if (d2) d2.innerText = data.feat2Desc;

    const t3 = document.getElementById("welcome-feat-title-3");
    if (t3) t3.innerText = data.feat3Title;
    const d3 = document.getElementById("welcome-feat-desc-3");
    if (d3) d3.innerText = data.feat3Desc;

    const t4 = document.getElementById("welcome-feat-title-4");
    if (t4) t4.innerText = data.feat4Title;
    const d4 = document.getElementById("welcome-feat-desc-4");
    if (d4) d4.innerText = data.feat4Desc;

    const startText = document.getElementById("btn-welcome-start-text");
    if (startText) startText.innerText = data.startBtnText;

    const listenBtn = document.getElementById("btn-welcome-listen-audio");
    const listenText = document.getElementById("btn-welcome-listen-text");
    if (listenText && (!listenBtn || !listenBtn.classList.contains("playing-guide"))) {
      listenText.innerText = data.listenBtnText;
    }

    const capTitle = document.getElementById("welcome-caption-title");
    if (capTitle) capTitle.innerText = data.captionTitle;

    // Refresh hero image caption subtext
    updateWelcomeHeroImage();

    // Toggle active state on welcome header language buttons
    const btnEn = document.getElementById("btn-welcome-lang-en");
    const btnHi = document.getElementById("btn-welcome-lang-hi");
    if (btnEn && btnHi) {
      if (isHi) {
        btnHi.classList.add("active");
        btnEn.classList.remove("active");
      } else {
        btnEn.classList.add("active");
        btnHi.classList.remove("active");
      }
    }
  }

  function switchGlobalLanguage(lang, showNotification = true) {
    const isHi = (lang === "hi-IN" || lang === "hi");
    currentAppLanguage = isHi ? "hi-IN" : "en-US";
    localStorage.setItem("eldercare_preferred_lang", currentAppLanguage);

    // Stop any ongoing speech before switching language
    stopAllSpeechAudio();
    const listenBtn = document.getElementById("btn-welcome-listen-audio");
    const data = INTRO_I18N[currentAppLanguage] || INTRO_I18N["en-US"];
    if (listenBtn) {
      listenBtn.classList.remove("playing-guide");
      listenBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i> <span id="btn-welcome-listen-text">' + data.listenBtnText + '</span>';
    }

    // 1. Update Welcome Card text & buttons immediately
    applyLanguageToWelcomeCard(currentAppLanguage);
    if (typeof updateRiskPredictorCardLanguage === 'function') {
      updateRiskPredictorCardLanguage(currentAppLanguage);
    }

    // 1B. Update Risk Predictor Card language & explanations
    if (typeof updateRiskPredictorCardLanguage === 'function') {
      updateRiskPredictorCardLanguage(currentAppLanguage);
    }

    // 2. Synchronize Voice Assistant Module
    const btnVoiceHi = document.getElementById("btn-lang-hindi");
    const btnVoiceEn = document.getElementById("btn-lang-english");
    if (btnVoiceHi && btnVoiceEn) {
      if (isHi) {
        btnVoiceHi.classList.add("active");
        btnVoiceEn.classList.remove("active");
      } else {
        btnVoiceEn.classList.add("active");
        btnVoiceHi.classList.remove("active");
      }
    }

    const transcriptBox = document.getElementById("voice-transcript-text");
    if (transcriptBox) {
      transcriptBox.placeholder = isHi
        ? "अपनी स्वास्थ्य संबंधी जानकारी यहाँ बोलें या लिखें... उदाहरण: मेरी उम्र 74 साल है, मुझे शुगर है..."
        : "Your spoken or uploaded health details will appear here. Example: I am 74 years old, I have diabetes, and I need help bathing...";
    }

    const statusText = document.getElementById("voice-status-text");
    if (statusText) {
      statusText.innerText = isHi ? "Language: हिन्दी (hi-IN)" : "Language: English (en-US)";
    }

    const voiceSub = document.getElementById("voice-assistant-subtitle");
    if (voiceSub) {
      voiceSub.innerText = isHi
        ? "बोलकर या ऑडियो फ़ाइल अपलोड करके फॉर्म भरें। सहायक छूटी हुई जानकारी भी बताएगा।"
        : "Speak into your microphone or upload an audio file to auto-fill the assessment form. The assistant will also detect missing information.";
    }

    if (window._syncVoiceAssistantLanguage) {
      window._syncVoiceAssistantLanguage(currentAppLanguage);
    }

    if (showNotification) {
      const msg = isHi ? "परिचय एवं भाषा बदलकर हिन्दी कर दी गई है।" : "Introduction and language set to English.";
      showToast(msg, "info");
    }
  }

  function playWelcomeAudioGuide() {
    const isHi = (currentAppLanguage === "hi-IN" || currentAppLanguage === "hi");

    // Dynamically retrieve the current registered/logged-in user's name
    let userName = "";
    if (state.currentUser && state.currentUser.full_name) {
      userName = state.currentUser.full_name.trim();
    } else {
      const stored = localStorage.getItem("elderhealth_user");
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.full_name) userName = parsed.full_name.trim();
        } catch (_) {}
      }
    }

    // Filter out sample placeholders if not actually a signed-in session
    if (userName && (userName === "Elder Resident" || userName === "आदरणीय वरिष्ठ नागरिक" || userName === "Ramashish Verma")) {
      if (!state.currentUser) userName = "";
    }

    const data = INTRO_I18N[isHi ? "hi-IN" : "en-US"];
    const welcomeSpeech = data.audioIntro(userName);

    const listenBtn = document.getElementById("btn-welcome-listen-audio");

    // Toggle stop if already playing
    if (isVoicePlaying() && activeSpeechSource === "welcome") {
      stopAllSpeechAudioWithNotice(true);
      return;
    }

    // Stop whatever else was playing
    stopAllSpeechAudio();
    updateVoicePlayingUI("welcome");

    const onAudioFinish = () => {
      resetAllVoiceButtonsUI();
    };

    playElderSpeech(welcomeSpeech, isHi ? "hi-IN" : "en", {
      toneType: "assistant",
      playChime: true,
      onend: onAudioFinish,
      onerror: onAudioFinish
    });

    const toastName = userName ? ` (${userName})` : "";
    showToast(isHi ? `परिचय ऑडियो गाइड चल रहा है${toastName}...` : `Playing introduction audio guide${toastName}...`, "info");
  }

  // Expose functions globally on window
  window.currentAppLanguage = currentAppLanguage;
  window.switchGlobalLanguage = switchGlobalLanguage;
  window.applyLanguageToWelcomeCard = applyLanguageToWelcomeCard;
  window.playWelcomeAudioGuide = playWelcomeAudioGuide;
  window.isVoicePlaying = isVoicePlaying;
  window.stopAllSpeechAudio = stopAllSpeechAudio;
  window.stopAllSpeechAudioWithNotice = stopAllSpeechAudioWithNotice;
  window.playFormExplanationAudio = playFormExplanationAudio;
  window.resetAllVoiceButtonsUI = resetAllVoiceButtonsUI;
  window.updateVoicePlayingUI = updateVoicePlayingUI;
  window.updateRiskPredictorCardLanguage = updateRiskPredictorCardLanguage;
  window.updateProfileVitalsSnapshot = updateProfileVitalsSnapshot;
  window.renderRiskPredictorDetails = renderRiskPredictorDetails;
  window.updateWelcomeHeroImage = updateWelcomeHeroImage;

  function initWelcomeHeroCard() {
    // 1. Initial photo and language sync
    const initialGender = (state.currentUser && state.currentUser.gender) || (state.gender) || "M";
    updateWelcomeHeroImage(initialGender);
    applyLanguageToWelcomeCard(currentAppLanguage);

    // 2. React to Gender selection in Registration Form
    const regGenderSelect = document.getElementById("reg-gender");
    if (regGenderSelect) {
      regGenderSelect.addEventListener("change", (e) => {
        updateWelcomeHeroImage(e.target.value);
      });
    }

    // 3. React to Gender selection in Assessment Form
    const genderRadios = document.querySelectorAll('input[name="gender"]');
    genderRadios.forEach(radio => {
      radio.addEventListener("change", (e) => {
        state.gender = e.target.value;
        updateWelcomeHeroImage(e.target.value);
      });
    });

    // 4. React to Gender selection in Profile Tab
    const profGenderEl = document.getElementById("prof-gender");
    if (profGenderEl) {
      profGenderEl.addEventListener("change", (e) => {
        updateWelcomeHeroImage(e.target.value);
      });
    }

    const btnEn = document.getElementById("btn-welcome-lang-en");
    if (btnEn) {
      btnEn.addEventListener("click", (e) => {
        e.preventDefault();
        switchGlobalLanguage("en-US", true);
      });
    }

    const btnHi = document.getElementById("btn-welcome-lang-hi");
    if (btnHi) {
      btnHi.addEventListener("click", (e) => {
        e.preventDefault();
        switchGlobalLanguage("hi-IN", true);
      });
    }

    const startBtn = document.getElementById("btn-welcome-start-assessment");
    if (startBtn) {
      startBtn.addEventListener("click", () => {
        const target = document.getElementById("voice-assistant-panel") || document.getElementById("assessment-form");
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          target.classList.add("pulse-glow");
          setTimeout(() => target.classList.remove("pulse-glow"), 1800);
        }
      });
    }

    const listenBtn = document.getElementById("btn-welcome-listen-audio");
    if (listenBtn) {
      listenBtn.addEventListener("click", (e) => {
        e.preventDefault();
        playWelcomeAudioGuide();
      });
    }

    const dismissBtn = document.getElementById("btn-welcome-dismiss");
    if (dismissBtn) {
      dismissBtn.addEventListener("click", () => {
        const card = document.getElementById("user-welcome-card");
        if (card) {
          card.classList.add("collapsed");
          showToast("Welcome banner minimized.", "info");
        }
      });
    }
  }

  // =========================================================================
  // BOOTSTRAP INITIALIZATION
  // =========================================================================
  initThemeAndAccessibility();
  initAuthentication();
  initFormListeners();
  initVoiceAssistantModule();
  // restoreAssessmentDraft is called strictly after user authentication in setupUserSession
  updateAssessmentReadiness();
  initPresets();
  initWelcomeHeroCard();
  initPrintExport();
  initUserPortalModules();
  initRecoveryTrackerModule();
  initSevenDayCycleModule();
  initEmergencySOSModule();
  initProviderPortalModules();
  initAdminPortalModules();

  // Load session or show login overlay
  checkExistingSession();

  // Render initial 6-Axis Geriatric Resilience Profile & Explainable AI immediately on page startup
  setTimeout(() => {
    renderRadarChart(state.lastPrediction?.explainability?.risk_radar_dimensions);
    renderExplainableAI(state.lastPrediction?.explainability, state.lastPrediction?.predictions);
  }, 120);

  // Note: Multilingual Onboarding & Welcome Hero Card logic defined above bootstrap

  // =========================================================================
  // 1. THEME & ACCESSIBILITY
  // =========================================================================
  function initThemeAndAccessibility() {
    const themeBtn = document.getElementById("theme-toggle");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        const isDark = document.body.classList.contains("theme-dark");
        document.body.classList.toggle("theme-dark", !isDark);
        document.body.classList.toggle("theme-light", isDark);
        themeBtn.innerHTML = isDark ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
        renderRadarChart(state.lastPrediction?.explainability?.risk_radar_dimensions);
        if (window.renderAssessmentTrajectoryChart) window.renderAssessmentTrajectoryChart();
        if (window.refreshVitalsTrackerCharts) window.refreshVitalsTrackerCharts();
      });
    }
    // Ensure senior-mode class is removed
    document.body.classList.remove("senior-mode");

    const menuBtn = document.getElementById("nav-menu-toggle");
    const nav = document.getElementById("main-nav-tabs");
    if (menuBtn && nav) {
      menuBtn.addEventListener("click", () => {
        nav.classList.toggle("open");
      });
    }
  }

  // =========================================================================
  // 2. CREATIVE AUTHENTICATION & OTP RECOVERY
  // =========================================================================
  function initAuthentication() {
    const overlay = document.getElementById("auth-modal-overlay");
    const tabLoginBtn = document.getElementById("tab-login-btn");
    const tabRegisterBtn = document.getElementById("tab-register-btn");
    const loginForm = document.getElementById("auth-login-form");
    const registerForm = document.getElementById("auth-register-form");
    const forgotForm = document.getElementById("auth-forgot-form");
    const btnOpenForgot = document.getElementById("btn-open-forgot");
    const btnBackToSignIn = document.getElementById("btn-back-to-signin");

    // Toggle Sign In vs Create Account
    if (tabLoginBtn) {
      tabLoginBtn.addEventListener("click", () => {
        tabLoginBtn.classList.add("active");
        if (tabRegisterBtn) tabRegisterBtn.classList.remove("active");
        if (loginForm) loginForm.classList.add("active");
        if (registerForm) registerForm.classList.remove("active");
        if (forgotForm) forgotForm.classList.remove("active");
        const demoStrip = document.querySelector(".demo-strip");
        if (demoStrip) demoStrip.classList.remove("hidden");
        const authSubtext = document.querySelector(".auth-brand .auth-subtext");
        if (authSubtext) authSubtext.innerText = "Sign in to your clinical portal";
      });
    }

    if (tabRegisterBtn) {
      tabRegisterBtn.addEventListener("click", () => {
        tabRegisterBtn.classList.add("active");
        if (tabLoginBtn) tabLoginBtn.classList.remove("active");
        if (registerForm) registerForm.classList.add("active");
        if (loginForm) loginForm.classList.remove("active");
        if (forgotForm) forgotForm.classList.remove("active");
        const demoStrip = document.querySelector(".demo-strip");
        if (demoStrip) demoStrip.classList.add("hidden");
        const authSubtext = document.querySelector(".auth-brand .auth-subtext");
        if (authSubtext) authSubtext.innerText = "Create your new resident or family health account";
      });
    }

    // Auto-switch to Create Account tab if hash is #register
    if (window.location.hash === "#register" && tabRegisterBtn) {
      setTimeout(() => tabRegisterBtn.click(), 80);
    }

    // Toggle Forgot Password
    if (btnOpenForgot) {
      btnOpenForgot.addEventListener("click", () => {
        if (loginForm) loginForm.classList.remove("active");
        if (registerForm) registerForm.classList.remove("active");
        if (forgotForm) forgotForm.classList.add("active");
        if (tabLoginBtn) tabLoginBtn.classList.remove("active");
        if (tabRegisterBtn) tabRegisterBtn.classList.remove("active");
        const authTabsToggle = document.querySelector(".auth-tabs-toggle");
        const demoStrip = document.querySelector(".demo-strip");
        if (authTabsToggle) authTabsToggle.classList.add("hidden");
        if (demoStrip) demoStrip.classList.add("hidden");

        const loginEmailVal = (document.getElementById("login-email")?.value || "").trim();
        const forgotInput = document.getElementById("forgot-email-input");
        if (forgotInput) {
          if (loginEmailVal) forgotInput.value = loginEmailVal;
          else if (!forgotInput.value) forgotInput.value = "user@eldercair.in";
        }

        const step1 = document.getElementById("forgot-step-1");
        const step2 = document.getElementById("forgot-step-2");
        if (step1) step1.classList.remove("hidden");
        if (step2) step2.classList.add("hidden");
      });
    }

    if (btnBackToSignIn) {
      btnBackToSignIn.addEventListener("click", () => {
        if (forgotForm) forgotForm.classList.remove("active");
        if (loginForm) loginForm.classList.add("active");
        if (tabLoginBtn) tabLoginBtn.classList.add("active");
        if (tabRegisterBtn) tabRegisterBtn.classList.remove("active");
        const authTabsToggle = document.querySelector(".auth-tabs-toggle");
        const demoStrip = document.querySelector(".demo-strip");
        if (authTabsToggle) authTabsToggle.classList.remove("hidden");
        if (demoStrip) demoStrip.classList.remove("hidden");
      });
    }

    // Toggle Role Extra Fields in Registration Form
    const regRoleRadios = document.querySelectorAll('input[name="reg-role"]');
    regRoleRadios.forEach(radio => {
      radio.addEventListener("change", (e) => {
        const userExtra = document.getElementById("reg-extra-user");
        const prvExtra = document.getElementById("reg-extra-provider");
        if (e.target.value === "user") {
          if (userExtra) userExtra.classList.remove("hidden");
          if (prvExtra) prvExtra.classList.add("hidden");
        } else if (e.target.value === "provider") {
          if (userExtra) userExtra.classList.add("hidden");
          if (prvExtra) prvExtra.classList.remove("hidden");
        } else {
          if (userExtra) userExtra.classList.add("hidden");
          if (prvExtra) prvExtra.classList.add("hidden");
        }
      });
    });

    // Password Visibility Toggles
    document.querySelectorAll(".pwd-toggle-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-target");
        const input = document.getElementById(targetId);
        if (input) {
          const isPwd = input.type === "password";
          input.type = isPwd ? "text" : "password";
          btn.innerHTML = isPwd ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
        }
      });
    });

    // Validation Constants & Helpers
    const ALLOWED_EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "eldercair.in", "eldercare.in", "elderhealth.ai"];

    window.cleanPhoneNumber = function (phone) {
      if (!phone) return "";
      let cleaned = String(phone).replace(/\D/g, "");
      if (cleaned.startsWith("91") && cleaned.length === 12) {
        cleaned = cleaned.substring(2);
      } else if (cleaned.startsWith("0") && cleaned.length === 11) {
        cleaned = cleaned.substring(1);
      }
      return cleaned;
    };

    window.validateEmailDomain = function (email) {
      if (!email || !email.includes("@")) {
        return { valid: false, error: "Please enter a valid email address." };
      }
      const parts = email.trim().toLowerCase().split("@");
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        return { valid: false, error: "Invalid email address structure." };
      }
      const domain = parts[1];
      if (!ALLOWED_EMAIL_DOMAINS.includes(domain)) {
        return {
          valid: false,
          error: `Email domain '@${domain}' is not allowed. Must end with @gmail.com, @yahoo.com, or @eldercair.in.`
        };
      }
      return { valid: true, error: "" };
    };

    window.validatePhoneNumber = function (phone, required = true) {
      const cleaned = window.cleanPhoneNumber(phone);
      if (!cleaned) {
        if (required) return { valid: false, error: "10-digit mobile number is required." };
        return { valid: true, error: "" };
      }
      if (cleaned.length !== 10 || !/^[6-9]/.test(cleaned)) {
        return {
          valid: false,
          error: "Phone number must be a valid 10-digit mobile number starting with 6, 7, 8, or 9 (e.g. 9876543210)."
        };
      }
      return { valid: true, error: "" };
    };

    window.validatePasswordStrength = function (password) {
      if (!password) {
        return { valid: false, error: "Password is required.", score: 0, rules: { len: false, upper: false, lower: false, num: false, special: false } };
      }
      const rules = {
        len: password.length >= 8,
        upper: /[A-Z]/.test(password),
        lower: /[a-z]/.test(password),
        num: /[0-9]/.test(password),
        special: /[@$!%*?&#^()_\-+=\[\]{}|:;<>,.~`/\\]/.test(password)
      };
      let score = 0;
      if (rules.len) score++;
      if (rules.upper) score++;
      if (rules.lower) score++;
      if (rules.num) score++;
      if (rules.special) score++;

      if (!rules.len) return { valid: false, error: "Password must be at least 8 characters long.", score, rules };
      if (!rules.upper) return { valid: false, error: "Password must contain at least one uppercase letter (A-Z).", score, rules };
      if (!rules.lower) return { valid: false, error: "Password must contain at least one lowercase letter (a-z).", score, rules };
      if (!rules.num) return { valid: false, error: "Password must contain at least one number (0-9).", score, rules };
      if (!rules.special) return { valid: false, error: "Password must contain at least one special character (e.g. @, #, $, %, !).", score, rules };

      return { valid: true, error: "", score, rules };
    };

    // Live Password Strength & Checklist Listeners
    const regPwdInput = document.getElementById("reg-password");
    if (regPwdInput) {
      regPwdInput.addEventListener("input", () => {
        const val = regPwdInput.value;
        const res = window.validatePasswordStrength(val);
        const fill = document.getElementById("reg-strength-fill");
        const badge = document.getElementById("reg-strength-badge");

        const updateRule = (id, valid) => {
          const el = document.getElementById(id);
          if (el) {
            el.className = `strength-check-item ${valid ? "valid" : "invalid"}`;
            const icon = el.querySelector("i");
            if (icon) icon.className = `fa-solid ${valid ? "fa-circle-check" : "fa-circle-xmark"}`;
          }
        };

        updateRule("chk-len", res.rules.len);
        updateRule("chk-upper", res.rules.upper);
        updateRule("chk-lower", res.rules.lower);
        updateRule("chk-num", res.rules.num);
        updateRule("chk-special", res.rules.special);

        if (fill && badge) {
          fill.style.width = `${(res.score / 5) * 100}%`;
          if (val.length === 0) {
            fill.style.background = "#94a3b8";
            badge.innerText = "Enter Strong Password";
            badge.className = "strength-badge strength-badge-none";
          } else if (res.score <= 2) {
            fill.style.background = "#ef4444";
            badge.innerText = "Weak Password";
            badge.className = "strength-badge strength-badge-weak";
          } else if (res.score <= 4) {
            fill.style.background = "#f59e0b";
            badge.innerText = "Moderate (Missing criteria)";
            badge.className = "strength-badge strength-badge-mod";
          } else {
            fill.style.background = "#10b981";
            badge.innerText = "Strong Password (Ready!)";
            badge.className = "strength-badge strength-badge-strong";
          }
        }
      });
    }

    // 1-Click Demo Accounts
    const btnDemoUser = document.getElementById("demo-login-user");
    if (btnDemoUser) {
      btnDemoUser.addEventListener("click", () => {
        const emailEl = document.getElementById("login-email");
        const pwdEl = document.getElementById("login-password");
        if (emailEl) emailEl.value = "user@eldercair.in";
        if (pwdEl) pwdEl.value = "User@123";
        const roleUser = document.querySelector('input[name="login-role"][value="user"]');
        if (roleUser) roleUser.checked = true;
        submitLogin();
      });
    }

    const btnDemoPrv = document.getElementById("demo-login-provider");
    if (btnDemoPrv) {
      btnDemoPrv.addEventListener("click", () => {
        const emailEl = document.getElementById("login-email");
        const pwdEl = document.getElementById("login-password");
        if (emailEl) emailEl.value = "nurse.sarah@eldercair.in";
        if (pwdEl) pwdEl.value = "Provider@123";
        const r = document.querySelector('input[name="login-role"][value="provider"]');
        if (r) r.checked = true;
        submitLogin();
      });
    }

    const btnDemoAdmin = document.getElementById("demo-login-admin");
    if (btnDemoAdmin) {
      btnDemoAdmin.addEventListener("click", () => {
        const emailEl = document.getElementById("login-email");
        const pwdEl = document.getElementById("login-password");
        if (emailEl) emailEl.value = "admin@eldercair.in";
        if (pwdEl) pwdEl.value = "Admin@123";
        const roleAdmin = document.querySelector('input[name="login-role"][value="admin"]');
        if (roleAdmin) roleAdmin.checked = true;
        submitLogin();
      });
    }

    // Submit Login Button
    const btnSubmitLogin = document.getElementById("btn-submit-login");
    if (btnSubmitLogin) btnSubmitLogin.addEventListener("click", submitLogin);

    // Submit Register Button
    const btnSubmitRegister = document.getElementById("btn-submit-register");
    if (btnSubmitRegister) btnSubmitRegister.addEventListener("click", submitRegister);

    // 1-Click Auto Fill Senior Account Button (#btn-quick-fill-senior)
    const btnQuickSenior = document.getElementById("btn-quick-fill-senior");
    if (btnQuickSenior) {
      btnQuickSenior.addEventListener("click", () => {
        const seniorNames = [
          "Prof. Ramakant Sharma", "Dr. Sushila Verma", "Shri Anand Kulkarni",
          "Kavita R. Deshmukh", "Col. Vijay Nambiar", "Devendra P. Saxena"
        ];
        const selectedName = seniorNames[Math.floor(Math.random() * seniorNames.length)];
        const cleanName = selectedName.split(" ").pop().toLowerCase().replace(/[^a-z]/g, "");
        const randId = Math.floor(1000 + Math.random() * 9000);
        const randPhone = "98" + Math.floor(10000000 + Math.random() * 90000000);

        const nameInput = document.getElementById("reg-fullname");
        const emailInput = document.getElementById("reg-email");
        const pwdInput = document.getElementById("reg-password");
        const phoneInput = document.getElementById("reg-phone");
        const ageInput = document.getElementById("reg-age");
        const addrInput = document.getElementById("reg-address");

        if (nameInput) nameInput.value = selectedName;
        if (emailInput) emailInput.value = `${cleanName}.${randId}@gmail.com`;
        if (pwdInput) {
          pwdInput.value = "Elder@2026";
          pwdInput.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (phoneInput) phoneInput.value = randPhone;
        if (ageInput) ageInput.value = "74";
        if (addrInput) addrInput.value = "Sector 14, Urban Estate, DLF Phase 2, Gurgaon";

        const userRoleRadio = document.querySelector('input[name="reg-role"][value="user"]');
        if (userRoleRadio) userRoleRadio.checked = true;

        showToast("Auto-filled unique senior details! Ready to launch.", "info");
      });
    }

    // 1-Click Fill Strong Password (#btn-suggest-password)
    const btnSuggestPwd = document.getElementById("btn-suggest-password");
    if (btnSuggestPwd) {
      btnSuggestPwd.addEventListener("click", () => {
        const pwdInput = document.getElementById("reg-password");
        if (pwdInput) {
          pwdInput.value = "Elder@2026";
          pwdInput.dispatchEvent(new Event("input", { bubbles: true }));
          showToast("Strong password filled: Elder@2026", "success");
        }
      });
    }

    // Clickable Domain Tag Buttons
    document.querySelectorAll(".domain-tag-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const domain = btn.getAttribute("data-domain");
        const emailInput = document.getElementById("reg-email");
        if (emailInput) {
          let curr = emailInput.value.trim();
          if (!curr) {
            curr = "senior" + Math.floor(1000 + Math.random() * 9000);
          }
          if (curr.includes("@")) {
            curr = curr.split("@")[0] + domain;
          } else {
            curr = curr + domain;
          }
          emailInput.value = curr;
          emailInput.focus();
        }
      });
    });

    // Enter key submission for login and register forms
    const loginFormEl = document.getElementById("auth-login-form");
    if (loginFormEl) {
      loginFormEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitLogin();
        }
      });
    }

    const regFormEl = document.getElementById("auth-register-form");
    if (regFormEl) {
      regFormEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitRegister();
        }
      });
    }

    // Live Senior Citizen Age Validation for Registration Form (#reg-age)
    const regAgeInput = document.getElementById("reg-age");
    const errRegAge = document.getElementById("err-reg-age");
    if (regAgeInput) {
      const validateRegAge = () => {
        const raw = regAgeInput.value.trim();
        if (raw === "") {
          if (errRegAge) errRegAge.classList.add("hidden");
          regAgeInput.classList.remove("field-invalid");
          return;
        }
        const val = parseInt(raw, 10);
        if (isNaN(val) || val < 18) {
          if (errRegAge) {
            errRegAge.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> Please enter a valid age (18+).`;
            errRegAge.classList.remove("hidden");
          }
          regAgeInput.classList.add("field-invalid");
        } else if (val > 120) {
          if (errRegAge) {
            errRegAge.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> Age cannot exceed 120 years.`;
            errRegAge.classList.remove("hidden");
          }
          regAgeInput.classList.add("field-invalid");
        } else {
          if (errRegAge) errRegAge.classList.add("hidden");
          regAgeInput.classList.remove("field-invalid");
        }
      };
      regAgeInput.addEventListener("input", validateRegAge);
      regAgeInput.addEventListener("blur", validateRegAge);
    }

    // Forgot Password: Step 1 Request OTP
    const btnReqOtp = document.getElementById("btn-request-otp");
    if (btnReqOtp) btnReqOtp.addEventListener("click", requestOtp);

    // Forgot Password: Step 2 Auto-fill OTP
    const btnAutoOtp = document.getElementById("btn-autofill-otp");
    if (btnAutoOtp) {
      btnAutoOtp.addEventListener("click", () => {
        const simEl = document.getElementById("simulated-otp-code");
        const code = simEl ? simEl.innerText.trim() : "";
        const entryEl = document.getElementById("otp-code-entry");
        if (entryEl && code) entryEl.value = code;
        showToast("OTP Auto-filled!", "success");
      });
    }

    // Forgot Password: Step 2 Verify & Reset
    const btnResetPwd = document.getElementById("btn-submit-reset-password");
    if (btnResetPwd) btnResetPwd.addEventListener("click", submitPasswordReset);

    // Enter key listeners for Forgot Password fields
    const forgotEmailInput = document.getElementById("forgot-email-input");
    if (forgotEmailInput) {
      forgotEmailInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          requestOtp();
        }
      });
    }

    ["otp-code-entry", "reset-new-pwd", "reset-confirm-pwd"].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submitPasswordReset();
          }
        });
      }
    });

    // Logout
    const btnLogout = document.getElementById("btn-logout");
    if (btnLogout) btnLogout.addEventListener("click", handleLogout);

    // Hero Showcase Services Carousel & Explore Action (References 1 & 2)
    const svcCards = document.querySelectorAll(".hero-services-carousel .svc-card");
    const svcDots = document.querySelectorAll(".svc-dots .svc-dot");
    const btnHeroExplore = document.getElementById("btn-hero-explore");
    let currentSvcSlide = 0;
    let svcTimer = null;

    function showSvcSlide(index) {
      if (!svcCards || !svcCards.length) return;
      currentSvcSlide = (index + svcCards.length) % svcCards.length;
      svcCards.forEach((card, idx) => {
        card.classList.toggle("active", idx === currentSvcSlide);
      });
      svcDots.forEach((dot, idx) => {
        dot.classList.toggle("active", idx === currentSvcSlide);
      });
    }

    function startSvcAutoCycle() {
      if (svcTimer) clearInterval(svcTimer);
      svcTimer = setInterval(() => {
        showSvcSlide(currentSvcSlide + 1);
      }, 4500);
    }

    if (svcDots.length) {
      svcDots.forEach((dot, idx) => {
        dot.addEventListener("click", () => {
          showSvcSlide(idx);
          startSvcAutoCycle();
        });
      });
    }

    if (btnHeroExplore) {
      btnHeroExplore.addEventListener("click", () => {
        showSvcSlide(currentSvcSlide + 1);
        startSvcAutoCycle();
      });
    }

    const carouselWrap = document.querySelector(".auth-services-showcase");
    if (carouselWrap) {
      carouselWrap.addEventListener("mouseenter", () => {
        if (svcTimer) clearInterval(svcTimer);
      });
      carouselWrap.addEventListener("mouseleave", () => {
        startSvcAutoCycle();
      });
    }

    startSvcAutoCycle();
  }

  function checkExistingSession() {
    try {
      const savedUser = localStorage.getItem("elderhealth_user");
      if (savedUser) {
        state.currentUser = JSON.parse(savedUser);
        setupUserSession(state.currentUser);
        return;
      }
    } catch (e) {
      console.warn("Session parse error", e);
    }
    // Show login overlay by default
    document.getElementById("auth-modal-overlay").classList.remove("hidden");
  }

  function showRegisterError(msg) {
    const banner = document.getElementById("reg-auth-banner");
    const bannerText = document.getElementById("reg-auth-banner-text");
    if (banner && bannerText) {
      banner.className = "auth-notice-banner auth-notice-error";
      const icon = banner.querySelector("i");
      if (icon) icon.className = "fa-solid fa-circle-exclamation";
      bannerText.innerHTML = msg;
      banner.classList.remove("hidden");
    }
    showToast(msg.replace(/<[^>]*>/g, ""), "error");
  }

  function showRegisterSuccess(msg) {
    const banner = document.getElementById("reg-auth-banner");
    const bannerText = document.getElementById("reg-auth-banner-text");
    if (banner && bannerText) {
      banner.className = "auth-notice-banner auth-notice-success";
      const icon = banner.querySelector("i");
      if (icon) icon.className = "fa-solid fa-circle-check text-emerald";
      bannerText.innerHTML = msg;
      banner.classList.remove("hidden");
    }
    showToast(msg.replace(/<[^>]*>/g, ""), "success");
  }

  function hideRegisterBanner() {
    const banner = document.getElementById("reg-auth-banner");
    if (banner) banner.classList.add("hidden");
  }

  function showLoginError(msg) {
    const banner = document.getElementById("login-auth-banner");
    const bannerText = document.getElementById("login-auth-banner-text");
    if (banner && bannerText) {
      banner.className = "auth-notice-banner auth-notice-error";
      const icon = banner.querySelector("i");
      if (icon) icon.className = "fa-solid fa-circle-exclamation text-rose";
      bannerText.innerHTML = escapeHtml(msg);
      banner.classList.remove("hidden");
    }
    showToast(msg, "error");
  }

  function showLoginSuccess(msg) {
    const banner = document.getElementById("login-auth-banner");
    const bannerText = document.getElementById("login-auth-banner-text");
    if (banner && bannerText) {
      banner.className = "auth-notice-banner auth-notice-success";
      const icon = banner.querySelector("i");
      if (icon) icon.className = "fa-solid fa-circle-check text-emerald";
      bannerText.innerHTML = msg;
      banner.classList.remove("hidden");
    }
    showToast(msg.replace(/<[^>]*>/g, ""), "success");
  }

  window.switchTabToSignInWithEmail = function (email) {
    const tabLoginBtn = document.getElementById("tab-login-btn");
    const loginEmailInput = document.getElementById("login-email");
    const loginPwdInput = document.getElementById("login-password");
    if (tabLoginBtn) tabLoginBtn.click();
    if (loginEmailInput && email) loginEmailInput.value = email;
    if (loginPwdInput) loginPwdInput.focus();
  };

  async function submitLogin() {
    const identifier = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value.trim();

    if (!identifier) {
      showLoginError("Please enter your registered email address or 10-digit mobile number.");
      document.getElementById("login-email").focus();
      return;
    }

    if (!password) {
      showLoginError("Please enter your password.");
      document.getElementById("login-password").focus();
      return;
    }

    // Client-side format checks with clear descriptive errors
    if (identifier.includes("@")) {
      const emailCheck = window.validateEmailDomain(identifier);
      if (!emailCheck.valid) {
        showLoginError(emailCheck.error);
        return;
      }
    } else {
      const phoneCheck = window.validatePhoneNumber(identifier, true);
      if (!phoneCheck.valid) {
        showLoginError(phoneCheck.error);
        return;
      }
    }

    const btnLogin = document.getElementById("btn-submit-login");
    const origLoginHtml = btnLogin ? btnLogin.innerHTML : "";
    if (btnLogin) {
      btnLogin.disabled = true;
      btnLogin.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Signing In...`;
    }

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password })
      });
      const json = await res.json();
      if (!json.success) {
        showLoginError(json.error || "Invalid credentials. Please verify your email/phone and password.");
        return;
      }

      showLoginSuccess(json.message || "Logged in successfully!");
      state.currentUser = json.user;
      localStorage.setItem("elderhealth_user", JSON.stringify(json.user));
      setTimeout(() => {
        setupUserSession(json.user);
      }, 400);
    } catch (err) {
      showLoginError("Server connection error during login. Please check if server is running.");
    } finally {
      if (btnLogin) {
        btnLogin.disabled = false;
        btnLogin.innerHTML = origLoginHtml;
      }
    }
  }

  async function submitRegister() {
    hideRegisterBanner();
    const role = document.querySelector('input[name="reg-role"]:checked')?.value || "user";
    const full_name = (document.getElementById("reg-fullname")?.value || "").trim();
    const email = (document.getElementById("reg-email")?.value || "").trim();
    const password = (document.getElementById("reg-password")?.value || "").trim();
    const phone = (document.getElementById("reg-phone")?.value || "").trim();

    if (!full_name) {
      showRegisterError("Please enter your full name.");
      document.getElementById("reg-fullname")?.focus();
      return;
    }

    if (!email) {
      showRegisterError("Please enter your email address.");
      document.getElementById("reg-email")?.focus();
      return;
    }

    const emailCheck = window.validateEmailDomain(email);
    if (!emailCheck.valid) {
      showRegisterError(`${emailCheck.error} <br><small>Tip: Click @gmail.com, @yahoo.com or @eldercair.in below</small>`);
      document.getElementById("reg-email")?.focus();
      return;
    }

    if (!phone) {
      showRegisterError("Please enter a 10-digit mobile number (e.g. 9876543210).");
      document.getElementById("reg-phone")?.focus();
      return;
    }

    const phoneCheck = window.validatePhoneNumber(phone, true);
    if (!phoneCheck.valid) {
      showRegisterError(phoneCheck.error);
      document.getElementById("reg-phone")?.focus();
      return;
    }

    if (!password) {
      showRegisterError("Please enter a password or click 'Suggest Strong Password' above.");
      document.getElementById("reg-password")?.focus();
      return;
    }

    const pwdCheck = window.validatePasswordStrength(password);
    if (!pwdCheck.valid) {
      showRegisterError(`${pwdCheck.error} <br><small>Tip: Click 'Suggest Strong Password' above to fill a compliant password instantly.</small>`);
      document.getElementById("reg-password")?.focus();
      return;
    }

    const payload = {
      role,
      full_name,
      email,
      password,
      phone: window.cleanPhoneNumber(phone)
    };

    if (role === "user") {
      const ageInput = document.getElementById("reg-age");
      const ageVal = ageInput && ageInput.value.trim() ? parseInt(ageInput.value, 10) : 74;
      if (isNaN(ageVal) || ageVal < 18 || ageVal > 120) {
        showRegisterError("Please enter a valid age between 18 and 120 years.");
        if (ageInput) ageInput.focus();
        return;
      }
      payload.age = ageVal;
      payload.gender = document.getElementById("reg-gender")?.value || "F";
      payload.blood_group = document.getElementById("reg-blood")?.value || "O+";
      payload.address = (document.getElementById("reg-address")?.value || "").trim();
    } else if (role === "provider") {
      const qual = (document.getElementById("reg-qual")?.value || "").trim();
      if (!qual) {
        showRegisterError("Please enter your professional certification or degree.");
        return;
      }
      payload.qualification = qual;
      payload.experience_years = parseInt(document.getElementById("reg-exp")?.value || "5") || 5;
      payload.hourly_rate = parseFloat(document.getElementById("reg-rate")?.value || "550") || 550.0;
    }

    const btnSubmit = document.getElementById("btn-submit-register");
    const origHtml = btnSubmit ? btnSubmit.innerHTML : "";
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Creating & Launching...`;
    }

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!json.success) {
        let errHtml = escapeHtml(json.error || "Registration failed.");
        if (errHtml.toLowerCase().includes("already exists") || errHtml.toLowerCase().includes("already registered")) {
          errHtml += ` <button type="button" class="btn-link-inline" style="background:none;border:none;color:#38bdf8;text-decoration:underline;cursor:pointer;font-weight:700;margin-left:6px;" onclick="window.switchTabToSignInWithEmail && window.switchTabToSignInWithEmail('${escapeHtml(payload.email)}')">Sign In Now &rarr;</button>`;
        }
        showRegisterError(errHtml);
        return;
      }

      // 1. Show prominent success banner right in the modal
      showRegisterSuccess(`<strong>🎉 Account Created Successfully!</strong> Welcome, <em>${escapeHtml(json.user.full_name)}</em>! Launching your clinical portal...`);

      // 2. Pre-fill login credentials in case user ever signs out
      const loginEmailInput = document.getElementById("login-email");
      if (loginEmailInput) loginEmailInput.value = payload.email;

      // 3. Save to localStorage & establish user session
      state.currentUser = json.user;
      localStorage.setItem("elderhealth_user", JSON.stringify(json.user));

      // 4. Automatically Launch and Open the User Portal after 750ms
      setTimeout(() => {
        setupUserSession(json.user);
        const overlay = document.getElementById("auth-modal-overlay");
        if (overlay) overlay.classList.add("hidden");
        showToast(`🎉 Welcome to ElderHealth AI, ${json.user.full_name}!`, "success");
      }, 750);

    } catch (err) {
      showRegisterError("Error registering account. Please check your network connection.");
    } finally {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = origHtml;
      }
    }
  }


  async function requestOtp() {
    const identifier = document.getElementById("forgot-email-input").value.trim();
    if (!identifier) {
      showToast("Please enter your registered email address or phone number.", "error");
      return;
    }

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier })
      });
      const json = await res.json();
      if (!json.success) {
        showToast(json.error || "Account not found.", "error");
        return;
      }

      // Display sent notice and target email in step 2
      const targetEmailEl = document.getElementById("otp-target-email-val");
      if (targetEmailEl) targetEmailEl.innerText = json.email || identifier;

      // Display OTP code
      const simEl = document.getElementById("simulated-otp-code");
      if (simEl) simEl.innerText = json.otp_code;
      if (json.email) {
        document.getElementById("forgot-email-input").value = json.email;
      }
      document.getElementById("forgot-step-1").classList.add("hidden");
      document.getElementById("forgot-step-2").classList.remove("hidden");
      startOtpCountdown((json.expires_in_minutes || 10) * 60);
      
      const sentMsg = json.email_delivered 
        ? `Verification OTP sent to ${json.email}! Please check your email inbox.`
        : `Verification OTP issued for ${json.email}. Check OTP verification box.`;
      showToast(sentMsg, "success");
    } catch (err) {
      showToast("Failed to request OTP code.", "error");
    }
  }

  function startOtpCountdown(seconds) {
    clearInterval(otpTimerInterval);
    let remaining = seconds;
    const badge = document.getElementById("otp-timer-badge");
    otpTimerInterval = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(otpTimerInterval);
        badge.innerText = "Expired";
        return;
      }
      const m = Math.floor(remaining / 60);
      const s = remaining % 60;
      badge.innerText = `Expires: ${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }, 1000);
  }

  async function submitPasswordReset() {
    const email = document.getElementById("forgot-email-input").value.trim();
    const otp = document.getElementById("otp-code-entry").value.trim();
    const new_password = document.getElementById("reset-new-pwd").value.trim();
    const confirm_pwd = document.getElementById("reset-confirm-pwd").value.trim();

    if (!otp || !new_password) {
      showToast("Please enter the OTP code and your new password.", "error");
      return;
    }
    const pwdCheck = window.validatePasswordStrength(new_password);
    if (!pwdCheck.valid) {
      showToast(pwdCheck.error, "error");
      document.getElementById("reset-new-pwd").focus();
      return;
    }
    if (new_password !== confirm_pwd) {
      showToast("New passwords do not match.", "error");
      return;
    }

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp, new_password })
      });
      const json = await res.json();
      if (!json.success) {
        showToast(json.error || "Password reset failed.", "error");
        return;
      }

      showToast("Password reset successfully! Logging in...", "success");
      // Return to login & auto sign in
      const forgotForm = document.getElementById("auth-forgot-form");
      const loginForm = document.getElementById("auth-login-form");
      if (forgotForm) forgotForm.classList.remove("active");
      if (loginForm) loginForm.classList.add("active");
      const authTabsToggle = document.querySelector(".auth-tabs-toggle");
      const demoStrip = document.querySelector(".demo-strip");
      if (authTabsToggle) authTabsToggle.classList.remove("hidden");
      if (demoStrip) demoStrip.classList.remove("hidden");
      const tabLoginBtn = document.getElementById("tab-login-btn");
      const tabRegisterBtn = document.getElementById("tab-register-btn");
      if (tabLoginBtn) tabLoginBtn.classList.add("active");
      if (tabRegisterBtn) tabRegisterBtn.classList.remove("active");

      const emailInput = document.getElementById("login-email");
      const pwdInput = document.getElementById("login-password");
      if (emailInput) emailInput.value = email;
      if (pwdInput) pwdInput.value = new_password;
      submitLogin();
    } catch (err) {
      showToast("Error resetting password.", "error");
    }
  }

  function handleLogout() {
    state.currentUser = null;
    state.lastPrediction = null;
    state.lastCompletedAssessment = null;
    window.cachedUserAssessments = [];
    localStorage.removeItem("elderhealth_user");

    // Reset assessment intake form completely so next user starts fresh
    resetAssessmentForm(false, false);

    // Reset results column to zero-state
    const zeroStateEl = document.getElementById("results-zero-state");
    const activeContainerEl = document.getElementById("results-active-container");
    const cycleZeroEl = document.getElementById("cycle-zero-state");
    const cycleActiveEl = document.getElementById("cycle-active-container");
    if (zeroStateEl) zeroStateEl.classList.remove("hidden");
    if (activeContainerEl) activeContainerEl.classList.add("hidden");
    if (cycleZeroEl) cycleZeroEl.classList.remove("hidden");
    if (cycleActiveEl) cycleActiveEl.classList.add("hidden");

    updateWelcomeHeroImage("M");
    applyLanguageToWelcomeCard(currentAppLanguage);
    document.getElementById("auth-modal-overlay").classList.remove("hidden");
    hideFamilyCaringBanner();
    showToast("You have been signed out.", "info");
  }

  // =========================================================================
  // 3. ROLE-BASED PORTAL RENDERING & TABS
  // =========================================================================
  function renderFamilyCaringBanner(user) {
    const banner = document.getElementById("family-portal-banner");
    const relationTag = document.getElementById("family-banner-relation");
    const elderName = document.getElementById("family-banner-elder-name");
    const callBtn = document.getElementById("btn-family-quick-call");

    if (banner) {
      banner.classList.remove("hidden");
      if (relationTag) relationTag.innerText = user.relationship || "Family";
      if (elderName) elderName.innerText = user.elder_name || "Elder Resident";
      if (callBtn && user.elder_phone) {
        callBtn.onclick = () => { window.location.href = `tel:${user.elder_phone}`; };
      }
    }
  }

  function hideFamilyCaringBanner() {
    const banner = document.getElementById("family-portal-banner");
    if (banner) banner.classList.add("hidden");
  }

  window.setupUserSession = setupUserSession;
  function setupUserSession(user) {
    // Hide Auth Overlay
    document.getElementById("auth-modal-overlay").classList.add("hidden");

    // Update Header Profile Badge
    const displayName = document.getElementById("user-display-name");
    const roleBadge = document.getElementById("user-role-badge");
    const avatar = document.getElementById("user-avatar-initial");
    const subtitle = document.getElementById("portal-badge-subtitle");

    displayName.innerText = user.full_name;
    avatar.innerText = (user.full_name || "U")[0].toUpperCase();

    // Update Personalized Onboarding Welcome Banner & Gender Image
    state.currentUser = user;
    if (user && user.gender) {
      state.gender = user.gender;
      updateWelcomeHeroImage(user.gender);
    }
    const welcomeName = document.getElementById("welcome-user-name");
    if (welcomeName && user && user.full_name) {
      welcomeName.innerText = user.full_name;
    }
    applyLanguageToWelcomeCard(currentAppLanguage);
    const welcomeCard = document.getElementById("user-welcome-card");
    if (welcomeCard) {
      welcomeCard.classList.remove("collapsed");
      if (user.role === "user" || user.role === "family") {
        welcomeCard.style.display = "block";
      } else {
        welcomeCard.style.display = "none";
      }
    }

    // Configure role specific views
    const role = user.role || "user";
    const targetUserId = user.linked_elder_id || user.id;

    if (role === "family" || user.is_family) {
      const rel = user.relationship ? ` (${user.relationship})` : "";
      roleBadge.innerText = `Family Member${rel}`;
      roleBadge.className = "user-role-badge badge-role-family";
      subtitle.innerText = `Elder Space • Caring for ${user.elder_name || "Elder Resident"}`;
      renderFamilyCaringBanner(user);
      renderUserPortalTabs();
      loadUserProfileData(targetUserId);
      loadUserFamilyData(targetUserId);
      loadUserAssessmentsHistory(targetUserId);
      loadUserRecoveryTasks();
      loadRecoveryProgressChart(currentChartDays);
      updateAssessmentReadiness();
      syncUserAssessmentViewState(targetUserId, user);
      if (window.loadVitalsTrackerData) window.loadVitalsTrackerData(targetUserId);
    } else if (role === "user") {
      roleBadge.innerText = "Elder User";
      roleBadge.className = "user-role-badge badge-role-user";
      subtitle.innerText = "Elder & Family Health Intelligence Portal";
      hideFamilyCaringBanner();
      renderUserPortalTabs();
      loadUserProfileData(user.id);
      loadUserFamilyData(user.id);
      loadUserAssessmentsHistory(user.id);
      loadUserRecoveryTasks();
      loadRecoveryProgressChart(currentChartDays);
      updateAssessmentReadiness();
      syncUserAssessmentViewState(user.id, user);
      if (window.loadVitalsTrackerData) window.loadVitalsTrackerData(user.id);
    } else if (role === "provider") {
      roleBadge.innerText = "Care Provider";
      roleBadge.className = "user-role-badge badge-role-provider";
      subtitle.innerText = "Geriatric Care Provider & Timesheet Management";
      hideFamilyCaringBanner();
      renderProviderPortalTabs();
      loadProviderDashboard(user.id);
    } else if (role === "admin") {
      roleBadge.innerText = "Administrator";
      roleBadge.className = "user-role-badge badge-role-admin";
      subtitle.innerText = "Clinical Administration & ML Evaluation Portal";
      hideFamilyCaringBanner();
      renderAdminPortalTabs();
      loadAdminDashboard();
      initDatasetExplorer();
      initAnalyticsDashboard();
    }
  }


  // =========================================================================
  // MULTI-USER ISOLATION & ZERO-STATE CONTROLLER (FOR NEW & RETURNING USERS)
  // =========================================================================
  async function syncUserAssessmentViewState(targetUserId, user) {
    const zeroStateEl = document.getElementById("results-zero-state");
    const activeContainerEl = document.getElementById("results-active-container");
    const cycleZeroEl = document.getElementById("cycle-zero-state");
    const cycleActiveEl = document.getElementById("cycle-active-container");
    const zeroName = document.getElementById("zero-state-user-name");

    if (zeroName && user && user.full_name) {
      zeroName.innerText = user.full_name;
    }

    // Always reset the intake form first to clear any stale values from other accounts
    resetAssessmentForm(false, false);

    // Fetch assessments strictly for this user
    let userAssessments = [];
    try {
      if (targetUserId) {
        const res = await fetch(`/api/user/assessments?user_id=${targetUserId}`);
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          userAssessments = json.data;
        }
      }
    } catch (err) {
      console.warn("Could not fetch user assessments for view state", err);
    }

    const userAge = parseInt(user?.age) || 74;
    const userGender = (user?.gender === "F" || user?.gender === "Female") ? "F" : "M";

    if (!userAssessments || userAssessments.length === 0) {
      // =========================================================================
      // CASE 1: BRAND NEW USER (0 Assessments in Database)
      // Only pre-fill this user's profile age and gender by default.
      // All other fields (weight, height, pain, diseases, meds, ADLs) stay completely empty.
      // =========================================================================
      state.lastPrediction = null;
      state.lastCompletedAssessment = null;

      if (zeroStateEl) zeroStateEl.classList.remove("hidden");
      if (activeContainerEl) activeContainerEl.classList.add("hidden");
      if (cycleZeroEl) cycleZeroEl.classList.remove("hidden");
      if (cycleActiveEl) cycleActiveEl.classList.add("hidden");

      updateProfileVitalsSnapshot(null, null, null, user?.blood_group || "O+");

      if (window.renderAssessmentTrajectoryChart) {
        window.renderAssessmentTrajectoryChart([]);
      }

      // Check if this specific user has an unfinished draft they started themselves
      const hasDraft = restoreAssessmentDraft(targetUserId);
      if (!hasDraft) {
        // Pre-fill ONLY this user's profile Age and Gender
        state.age = userAge;
        state.gender = userGender;
        state._providedFields = ["age", "gender"];

        const ageInput = document.getElementById("input-age");
        const valAge = document.getElementById("val-age");
        if (ageInput) {
          ageInput.value = userAge;
          markControlProvided(ageInput);
        }
        if (valAge) {
          valAge.textContent = userAge;
          valAge.classList.add("badge-provided");
        }

        const genderF = document.getElementById("gender-f");
        const genderM = document.getElementById("gender-m");
        if (userGender === "F") {
          if (genderF) { genderF.checked = true; markControlProvided(genderF); }
          if (genderM) genderM.checked = false;
        } else {
          if (genderM) { genderM.checked = true; markControlProvided(genderM); }
          if (genderF) genderF.checked = false;
        }

        updateCalculatedUI();
        updateAssessmentReadiness();
      }
    } else {
      // =========================================================================
      // CASE 2: RETURNING USER (Has Previous Completed Assessment Records)
      // Shows their results and restores their own previous assessment info.
      // =========================================================================
      if (zeroStateEl) zeroStateEl.classList.add("hidden");
      if (activeContainerEl) activeContainerEl.classList.remove("hidden");
      if (cycleZeroEl) cycleZeroEl.classList.add("hidden");
      if (cycleActiveEl) cycleActiveEl.classList.remove("hidden");

      const latest = userAssessments[0];
      state.lastCompletedAssessment = latest;
      const pred = latest.prediction_results || latest.result;
      if (pred) {
        state.lastPrediction = pred;
        renderPredictionResults(pred);
      }
      updateProfileVitalsSnapshot(latest.adl_score, latest.health_score, latest.risk_category, user?.blood_group || "O+");
      populatePrintSheet(latest);
      setTimeout(() => {
        renderRadarChart(pred?.explainability?.risk_radar_dimensions);
      }, 150);

      // Restore user-specific in-progress draft if available; otherwise load their latest saved assessment details!
      const hasDraft = restoreAssessmentDraft(targetUserId);
      if (!hasDraft) {
        const savedData = latest.assessment_data || latest.input_data;
        if (savedData && typeof savedData === "object") {
          // Pre-populate returning user's own saved details so they don't have to re-enter everything from scratch
          loadPreset(savedData, { runPrediction: false, markProvided: true });
        } else {
          state.age = userAge;
          state.gender = userGender;
          state._providedFields = ["age", "gender"];
          const ageInput = document.getElementById("input-age");
          if (ageInput) ageInput.value = userAge;
          const valAge = document.getElementById("val-age");
          if (valAge) valAge.textContent = userAge;
          if (userGender === "F") document.getElementById("gender-f").checked = true;
          else document.getElementById("gender-m").checked = true;
          updateCalculatedUI();
          updateAssessmentReadiness();
        }
      }
    }
  }

  // Attach Zero State CTA Click Handlers
  document.addEventListener("DOMContentLoaded", () => {
    const btnZeroStart = document.getElementById("btn-zero-start-assessment");
    if (btnZeroStart) {
      btnZeroStart.addEventListener("click", () => {
        const ageInput = document.getElementById("input-age");
        if (ageInput) {
          ageInput.focus();
          ageInput.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }

    const btnCycleZeroStart = document.getElementById("btn-cycle-zero-start-assessment");
    if (btnCycleZeroStart) {
      btnCycleZeroStart.addEventListener("click", () => {
        const assessmentTabBtn = document.querySelector('[data-tab="assessment-tab"]');
        if (assessmentTabBtn) assessmentTabBtn.click();
        setTimeout(() => {
          const ageInput = document.getElementById("input-age");
          if (ageInput) {
            ageInput.focus();
            ageInput.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 200);
      });
    }

    const btnZeroPreset = document.getElementById("btn-zero-try-preset");
    if (btnZeroPreset) {
      btnZeroPreset.addEventListener("click", () => {
        const presetBtn = document.querySelector(".preset-btn[data-preset]");
        if (presetBtn) {
          presetBtn.click();
          const ageInput = document.getElementById("input-age");
          if (ageInput) ageInput.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
  });

  function renderUserPortalTabs() {
    const nav = document.getElementById("main-nav-tabs");
    nav.innerHTML = `
      <button class="nav-tab active" data-tab="assessment-tab">
        <i class="fa-solid fa-clipboard-user"></i> <span class="nav-tab-label">Assessment</span>
      </button>
      <button class="nav-tab" data-tab="cycle-tab">
        <i class="fa-solid fa-arrows-spin text-emerald"></i> <span class="nav-tab-label">7-Day Cycle</span>
      </button>
      <button class="nav-tab" data-tab="vitals-tracker-tab" title="Track Sugar, Heart Rate &amp; Blood Pressure">
        <i class="fa-solid fa-heart-pulse text-rose"></i> <span class="nav-tab-label">Sugar, HR &amp; BP</span>
      </button>
      <button class="nav-tab" data-tab="user-profile-tab">
        <i class="fa-solid fa-user-pen"></i> <span class="nav-tab-label">Profile</span>
      </button>
      <button class="nav-tab" data-tab="user-family-tab">
        <i class="fa-solid fa-people-roof"></i> <span class="nav-tab-label">Family</span>
      </button>
      <button class="nav-tab" data-tab="user-history-tab" title="View Assessment Trajectory Multi-Line Graph & Past Records">
        <i class="fa-solid fa-chart-line text-teal"></i> <span class="nav-tab-label">History & Graphs</span>
      </button>
      <button class="nav-tab" data-tab="protocols-tab">
        <i class="fa-solid fa-book-medical"></i> <span class="nav-tab-label">Protocols</span>
      </button>
    `;
    bindTabClicks();
    const hash = (window.location.hash || "").replace("#", "");
    const initialTab = (hash === "user-history-tab" || hash === "history" || hash === "assessment-trajectory-card" || hash === "trajectory")
      ? "user-history-tab"
      : (hash && document.getElementById(hash) ? hash : "assessment-tab");
    switchTab(initialTab);
    if (initialTab === "user-history-tab") {
      setTimeout(() => {
        document.getElementById("assessment-trajectory-card")?.scrollIntoView({ behavior: "smooth" });
      }, 250);
    }
  }

  function renderProviderPortalTabs() {
    const nav = document.getElementById("main-nav-tabs");
    nav.innerHTML = `
      <button class="nav-tab active" data-tab="provider-overview-tab">
        <i class="fa-solid fa-chart-line"></i> <span class="nav-tab-label">Earnings</span>
      </button>
      <button class="nav-tab" data-tab="provider-id-tab">
        <i class="fa-solid fa-id-badge"></i> <span class="nav-tab-label">ID Card</span>
      </button>
      <button class="nav-tab" data-tab="provider-skills-tab">
        <i class="fa-solid fa-star"></i> <span class="nav-tab-label">Skills</span>
      </button>
      <button class="nav-tab" data-tab="provider-services-tab">
        <i class="fa-solid fa-business-time"></i> <span class="nav-tab-label">Timesheet</span>
      </button>
      <button class="nav-tab" data-tab="protocols-tab">
        <i class="fa-solid fa-book-medical"></i> <span class="nav-tab-label">Protocols</span>
      </button>
    `;
    bindTabClicks();
    switchTab("provider-overview-tab");
  }

  function renderAdminPortalTabs() {
    const nav = document.getElementById("main-nav-tabs");
    nav.innerHTML = `
      <button class="nav-tab active" data-tab="admin-overview-tab">
        <i class="fa-solid fa-shield-halved"></i> <span class="nav-tab-label">Overview</span>
      </button>
      <button class="nav-tab" data-tab="analytics-tab">
        <i class="fa-solid fa-chart-pie"></i> <span class="nav-tab-label">ML Analytics</span>
      </button>
      <button class="nav-tab" data-tab="records-tab">
        <i class="fa-solid fa-database"></i> <span class="nav-tab-label">Dataset</span>
      </button>
      <button class="nav-tab" data-tab="protocols-tab">
        <i class="fa-solid fa-book-medical"></i> <span class="nav-tab-label">Protocols</span>
      </button>
    `;
    bindTabClicks();
    switchTab("admin-overview-tab");
  }

  function bindTabClicks() {
    const tabs = document.querySelectorAll("#main-nav-tabs .nav-tab");
    const nav = document.getElementById("main-nav-tabs");
    tabs.forEach(tab => {
      tab.addEventListener("click", () => {
        tabs.forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        const target = tab.getAttribute("data-tab");
        switchTab(target);
        if (nav) nav.classList.remove("open");
      });
    });
  }

  function switchTab(tabId) {
    document.querySelectorAll(".tab-pane").forEach(pane => pane.classList.remove("active"));
    const activePane = document.getElementById(tabId);
    if (activePane) activePane.classList.add("active");

    const tabs = document.querySelectorAll("#main-nav-tabs .nav-tab");
    tabs.forEach(t => {
      if (t.getAttribute("data-tab") === tabId) t.classList.add("active");
      else t.classList.remove("active");
    });

    try {
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, "", `#${tabId}`);
      }
    } catch (_) {}

    // Render chart if radar visible
    if (tabId === "assessment-tab") {
      setTimeout(() => {
        renderRadarChart(state.lastPrediction?.explainability?.risk_radar_dimensions);
      }, 50);
    }

    // Refresh Assessment History
    if (tabId === "user-history-tab") {
      loadUserAssessmentsHistory(state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : null);
    }

    // Refresh User Profile & Vitals snapshot on profile tab
    if (tabId === "user-profile-tab" && state.currentUser) {
      loadUserProfileData(state.currentUser.linked_elder_id || state.currentUser.id);
    }


    // Refresh 7-Day Improvement Cycle
    if (tabId === "cycle-tab") {
      loadSevenDayCycleData();
    }

    // Refresh Sugar, Heart Rate & BP Tracker
    if (tabId === "vitals-tracker-tab" && window.loadVitalsTrackerData) {
      window.loadVitalsTrackerData(state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : null);
    }
  }

  window.addEventListener("hashchange", () => {
    const hash = (window.location.hash || "").replace("#", "");
    if (!hash) return;
    const targetTab = (hash === "user-history-tab" || hash === "history" || hash === "assessment-trajectory-card" || hash === "trajectory")
      ? "user-history-tab"
      : (document.getElementById(hash) ? hash : null);
    if (targetTab) {
      switchTab(targetTab);
      if (targetTab === "user-history-tab") {
        setTimeout(() => {
          document.getElementById("assessment-trajectory-card")?.scrollIntoView({ behavior: "smooth" });
        }, 150);
      }
    }
  });

  // =========================================================================
  // 4. USER PORTAL MODULES (PROFILE, FAMILY, ASSESSMENT HISTORY)
  // =========================================================================
  function initUserPortalModules() {
    // Profile save button
    const btnSaveProf = document.getElementById("btn-save-profile");
    if (btnSaveProf) {
      btnSaveProf.addEventListener("click", saveUserProfile);
    }

    // Debounced Auto-Save on Profile Form Inputs
    const profileInputs = document.querySelectorAll("#form-user-profile-edit input, #form-user-profile-edit select, #form-user-profile-edit textarea");
    profileInputs.forEach(input => {
      input.addEventListener("input", () => {
        triggerAutoSaveIndicator(true);
        clearTimeout(autoSaveTimeout);
        autoSaveTimeout = setTimeout(() => {
          saveUserProfile(false);
        }, 1200);
      });
    });

    // Family Member Modals
    const btnOpenFam = document.getElementById("btn-open-add-family");
    const modalFam = document.getElementById("modal-add-family");
    const btnCloseFam = document.getElementById("btn-close-family-modal");
    const btnCancelFam = document.getElementById("btn-cancel-family");
    const btnSaveFam = document.getElementById("btn-save-family");

    if (btnOpenFam && modalFam) {
      btnOpenFam.addEventListener("click", () => modalFam.classList.remove("hidden"));
      btnCloseFam.addEventListener("click", () => modalFam.classList.add("hidden"));
      btnCancelFam.addEventListener("click", () => modalFam.classList.add("hidden"));
      btnSaveFam.addEventListener("click", saveFamilyMember);
    }
  }

  function updateProfileVitalsSnapshot(adlScore, healthScore, riskCategory, bloodGroup) {
    const adlEl = document.getElementById("prof-val-adl");
    const scoreEl = document.getElementById("prof-val-score");
    const riskEl = document.getElementById("prof-val-risk");
    const bloodEl = document.getElementById("prof-val-blood");

    // 1. Last ADL Score
    if (adlEl) {
      if (adlScore !== undefined && adlScore !== null && adlScore !== "") {
        const adlNum = parseFloat(adlScore);
        adlEl.innerText = `${adlNum.toFixed(1)}%`;
        adlEl.style.color = adlNum >= 70 ? "#10b981" : (adlNum >= 40 ? "#f59e0b" : "#ef4444");
      } else {
        adlEl.innerText = "--";
        adlEl.style.color = "var(--text-muted)";
      }
    }

    // 2. Health Index Score (Low=0-25 Green, Mod=26-65 Yellow, High=66-100 Red)
    if (scoreEl) {
      if (healthScore !== undefined && healthScore !== null && healthScore !== "") {
        const sVal = parseFloat(healthScore);
        scoreEl.innerText = sVal.toFixed(1);
        scoreEl.style.color = sVal <= 25 ? "#10b981" : (sVal <= 65 ? "#f59e0b" : "#ef4444");
      } else {
        scoreEl.innerText = "--";
        scoreEl.style.color = "var(--text-muted)";
      }
    }

    // 3. Risk Tier (Low=Green, Moderate=Yellow, High=Red)
    if (riskEl) {
      if (riskCategory) {
        riskEl.innerText = riskCategory;
        riskEl.style.color = riskCategory === "High" ? "#ef4444" : (riskCategory === "Moderate" ? "#f59e0b" : "#10b981");
      } else {
        riskEl.innerText = "--";
        riskEl.style.color = "var(--text-muted)";
      }
    }

    // 4. Blood Group
    if (bloodEl) {
      bloodEl.innerText = bloodGroup || document.getElementById("prof-blood")?.value || "O+";
    }
  }

  async function loadUserProfileData(userId) {
    try {
      const res = await fetch(`/api/user/profile?user_id=${userId}`);
      const json = await res.json();
      if (json.success && json.data) {
        const u = json.data;
        document.getElementById("prof-fullname").value = u.full_name || "";
        document.getElementById("prof-email").value = u.email || "";
        document.getElementById("prof-phone").value = u.phone || "";
        document.getElementById("prof-age").value = u.age || 74;
        document.getElementById("prof-gender").value = u.gender || "M";
        document.getElementById("prof-blood").value = u.blood_group || "O+";
        document.getElementById("prof-emergency").value = u.emergency_contact || "";
        document.getElementById("prof-address").value = u.address || "";
        document.getElementById("prof-notes").value = u.medical_notes || "";

        // Update Profile Vitals Snapshot based on last assessment
        if (u.last_assessment) {
          updateProfileVitalsSnapshot(
            u.last_assessment.adl_score,
            u.last_assessment.health_score,
            u.last_assessment.risk_category,
            u.blood_group || "O+"
          );
        } else if (state.lastPrediction) {
          updateProfileVitalsSnapshot(
            state.lastPrediction.calculated_metrics?.adl_score,
            state.lastPrediction.predictions?.health_status_score,
            state.lastPrediction.predictions?.health_risk_category,
            u.blood_group || "O+"
          );
        } else {
          updateProfileVitalsSnapshot(null, null, null, u.blood_group || "O+");
        }

        // Sync to clinical intake age/gender
        state.age = u.age || 74;
        state.gender = u.gender || "M";
        document.getElementById("input-age").value = state.age;
        document.getElementById("val-age").innerText = state.age;
        if (state.gender === "F") document.getElementById("gender-f").checked = true;
        else document.getElementById("gender-m").checked = true;
        updateCalculatedUI();
      }
    } catch (e) {
      console.warn("Error loading user profile", e);
    }
  }

  async function saveUserProfile(showNotice = true) {
    if (!state.currentUser) return;
    const payload = {
      user_id: state.currentUser.id,
      full_name: document.getElementById("prof-fullname").value.trim(),
      phone: document.getElementById("prof-phone").value.trim(),
      age: parseInt(document.getElementById("prof-age").value) || 74,
      gender: document.getElementById("prof-gender").value,
      blood_group: document.getElementById("prof-blood").value,
      emergency_contact: document.getElementById("prof-emergency").value.trim(),
      address: document.getElementById("prof-address").value.trim(),
      medical_notes: document.getElementById("prof-notes").value.trim()
    };

    try {
      triggerAutoSaveIndicator(true);
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      triggerAutoSaveIndicator(false);
      if (json.success) {
        if (showNotice) showToast("Profile details saved successfully!", "success");
        document.getElementById("user-display-name").innerText = payload.full_name;
      }
    } catch (err) {
      triggerAutoSaveIndicator(false);
      if (showNotice) showToast("Failed to auto-save profile.", "error");
    }
  }

  async function loadUserFamilyData(userId) {
    const container = document.getElementById("family-members-container");
    if (!container) return;

    try {
      const res = await fetch(`/api/user/family?user_id=${userId}`);
      const json = await res.json();
      if (!json.success || !json.data || json.data.length === 0) {
        window._currentElderFamilyList = [];
        container.innerHTML = `
          <div class="empty-placeholder col-span-full">
            <i class="fa-solid fa-people-roof text-muted"></i>
            <p>No family contacts added yet. Click "Add Family Member" above.</p>
          </div>
        `;
        return;
      }
      window._currentElderFamilyList = json.data;

      container.innerHTML = json.data.map(m => `
        <div class="family-card ${m.is_primary ? 'is-primary' : ''}">
          <div class="family-card-top">
            <span class="family-relation-badge">${escapeHtml(m.relationship)}</span>
            ${m.is_primary ? '<span class="primary-guardian-tag"><i class="fa-solid fa-star"></i> Primary Guardian</span>' : ''}
          </div>
          <h4>${escapeHtml(m.name)}</h4>
          <div class="family-contact-line"><i class="fa-solid fa-phone"></i> ${escapeHtml(m.phone)}</div>
          ${m.email ? `<div class="family-contact-line"><i class="fa-solid fa-envelope"></i> ${escapeHtml(m.email)}</div>` : ''}
          ${m.address ? `<div class="family-contact-line"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(m.address)}</div>` : ''}
          <div class="family-card-actions">
            <a href="tel:${escapeHtml(m.phone)}" class="btn-call-phone"><i class="fa-solid fa-phone"></i> Call</a>
            <button type="button" class="btn-delete-family" onclick="window.deleteFamilyMember(${m.id})" title="Remove contact">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </div>
      `).join("");
    } catch (e) {
      console.warn("Error loading family contacts", e);
    }
  }

  async function saveFamilyMember() {
    if (!state.currentUser) return;
    const name = document.getElementById("fam-name").value.trim();
    const relationship = document.getElementById("fam-relation").value;
    const phone = document.getElementById("fam-phone").value.trim();
    const email = document.getElementById("fam-email").value.trim();
    const password = (document.getElementById("fam-password")?.value || "").trim() || "Family@123";
    const address = document.getElementById("fam-address").value.trim();
    const is_primary = document.getElementById("fam-primary").checked ? 1 : 0;

    if (!name || !phone || !email) {
      showToast("Full name, phone number, and email are required to create a family account.", "error");
      return;
    }

    const emailCheck = window.validateEmailDomain(email);
    if (!emailCheck.valid) {
      showToast(emailCheck.error, "error");
      return;
    }

    const phoneCheck = window.validatePhoneNumber(phone, true);
    if (!phoneCheck.valid) {
      showToast(phoneCheck.error, "error");
      return;
    }

    const cleanPh = window.cleanPhoneNumber ? window.cleanPhoneNumber(phone) : phone.replace(/[^0-9]/g, "").slice(-10);
    const lowEmail = email.toLowerCase();
    const lowName = name.toLowerCase();
    const lowRel = (relationship || "").toLowerCase();

    // Client-Side Duplicate Validation:
    // Bilkul same details multiple times save nahi ho sakti
    if (window._currentElderFamilyList && Array.isArray(window._currentElderFamilyList)) {
      const duplicate = window._currentElderFamilyList.find(m => {
        const mPhone = window.cleanPhoneNumber ? window.cleanPhoneNumber(m.phone || "") : (m.phone || "").replace(/[^0-9]/g, "").slice(-10);
        const mEmail = (m.email || "").trim().toLowerCase();
        const mName = (m.name || "").trim().toLowerCase();
        const mRel = (m.relationship || "").trim().toLowerCase();

        return (cleanPh && mPhone === cleanPh) ||
               (lowEmail && mEmail === lowEmail) ||
               (mName === lowName && (mRel === lowRel || mPhone === cleanPh || mEmail === lowEmail));
      });

      if (duplicate) {
        showToast(`Duplicate Contact: Family member '${duplicate.name}' (${duplicate.phone || duplicate.email}) is already added in your family circle.`, "warning");
        return;
      }
    }

    const targetElderId = state.currentUser.linked_elder_id || state.currentUser.id;
    const btnSaveFam = document.getElementById("btn-save-family");
    if (btnSaveFam) {
      btnSaveFam.disabled = true;
      btnSaveFam.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
    }

    try {
      const res = await fetch("/api/user/family", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: targetElderId,
          name,
          relationship,
          phone: cleanPh,
          email,
          password,
          address,
          is_primary
        })
      });
      const json = await res.json();
      if (json.success) {
        showToast(`Family member added! Login enabled for ${email} & ${cleanPh}`, "success");
        document.getElementById("modal-add-family").classList.add("hidden");
        document.getElementById("form-add-family").reset();
        loadUserFamilyData(targetElderId);
      } else {
        showToast(json.error || "Failed to add family member.", "error");
      }
    } catch (e) {
      showToast("Failed to add family member.", "error");
    } finally {
      if (btnSaveFam) {
        btnSaveFam.disabled = false;
        btnSaveFam.innerHTML = '<i class="fa-solid fa-user-plus"></i> Add to Family & Enable Login';
      }
    }
  }

  window.deleteFamilyMember = async function (memberId) {
    if (!state.currentUser) return;
    if (!confirm("Are you sure you want to remove this family contact?")) return;
    const targetElderId = state.currentUser.linked_elder_id || state.currentUser.id;
    try {
      const res = await fetch(`/api/user/family/${memberId}?user_id=${targetElderId}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        showToast("Family contact removed.", "info");
        loadUserFamilyData(targetElderId);
      } else {
        showToast(json.error || "Failed to delete contact.", "error");
      }
    } catch (e) {
      showToast("Error deleting family member.", "error");
    }
  };

  async function loadUserAssessmentsHistory(userId = null) {
    const tbody = document.getElementById("user-history-tbody");
    if (!tbody) return;

    const renderRows = (records) => {
      window.cachedUserAssessments = records;
      tbody.innerHTML = records.map((item, idx) => {
        const itemId = item.id !== undefined ? item.id : Date.now();

        // 1. Timing
        const timeStr = item.created_at || item.completedAt || new Date().toLocaleString();
        let dateFormatted = timeStr;
        let timeFormatted = "";
        try {
          const d = new Date(timeStr);
          if (!isNaN(d.getTime())) {
            dateFormatted = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
            timeFormatted = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
          }
        } catch (e) {}

        // 2. Risk Category
        const pred = item.prediction_results || item.result || {};
        const riskCat = item.risk_category || pred.predictions?.health_risk_category || "Moderate";
        let badgeClass = "badge-mod";
        let riskIcon = "fa-shield-halved";
        if (riskCat === "High") {
          badgeClass = "badge-high";
          riskIcon = "fa-triangle-exclamation";
        } else if (riskCat === "Low") {
          badgeClass = "badge-low";
          riskIcon = "fa-shield-heart";
        }

        // 3. ADL Score & Status
        let adlScoreVal = item.adl_score !== undefined ? Number(item.adl_score) : pred.calculated_metrics?.adl_score;
        if (adlScoreVal !== undefined && !isNaN(adlScoreVal)) adlScoreVal = adlScoreVal.toFixed(1);
        else adlScoreVal = "66.7";
        const adlStatus = item.adl_status || pred.calculated_metrics?.adl_status || (Number(adlScoreVal) >= 100 ? "Independent" : "Dependent");
        const isIndep = String(adlStatus).toLowerCase() === "independent";

        // 4. Health Index / Score
        let healthScoreVal = item.health_score !== undefined ? Number(item.health_score) : (pred.predictions?.health_status_score ?? pred.predictions?.health_score);
        if (healthScoreVal !== undefined && !isNaN(healthScoreVal)) healthScoreVal = healthScoreVal.toFixed(1);
        else healthScoreVal = "64.8";

        // 5. Care Requirement Tier
        const cp = pred.care_plan || {};
        const tierBadge = cp.tier_badge || item.care_tier || pred.predictions?.care_requirement || (riskCat === "High" ? "Tier 3: Intensive Skilled Nursing" : (riskCat === "Moderate" ? "Tier 2: Intermediate Assisted Support" : "Tier 1: Independent Wellness Maintenance"));
        let tierColorClass = "tier-amber";
        if (riskCat === "High" || String(tierBadge).toLowerCase().includes("tier 3") || String(tierBadge).toLowerCase().includes("intensive")) {
          tierColorClass = "tier-rose";
        } else if (riskCat === "Low" || String(tierBadge).toLowerCase().includes("tier 1") || String(tierBadge).toLowerCase().includes("independent")) {
          tierColorClass = "tier-emerald";
        }

        return `
          <tr>
            <td>
              <div class="history-time-cell">
                <span class="history-time-main"><i class="fa-regular fa-calendar-check text-teal"></i> ${escapeHtml(dateFormatted)}${idx === 0 ? ' <span class="badge-tier-tag tier-emerald" style="font-size: 0.65rem; padding: 1px 6px; margin-left: 6px;"><i class="fa-solid fa-sparkles"></i> Latest</span>' : ''}</span>
                ${timeFormatted ? `<span class="history-time-sub"><i class="fa-regular fa-clock"></i> ${escapeHtml(timeFormatted)}</span>` : ''}
              </div>
            </td>
            <td>
              <span class="badge ${badgeClass}">
                <i class="fa-solid ${riskIcon}"></i> ${escapeHtml(riskCat)} Risk
              </span>
            </td>
            <td>
              <strong>${adlScoreVal}%</strong>
              <span class="badge-adl-status ${isIndep ? 'status-green' : 'status-amber'}">${escapeHtml(adlStatus)}</span>
            </td>
            <td>
              <span class="health-index-badge">
                <i class="fa-solid fa-heart-pulse"></i>
                <strong>${healthScoreVal}</strong> <small style="opacity:0.8;">/ 100</small>
              </span>
            </td>
            <td>
              <span class="badge-tier-tag ${tierColorClass}">
                <i class="fa-solid fa-hand-holding-medical"></i> ${escapeHtml(tierBadge)}
              </span>
            </td>
            <td>
              <div class="history-actions-wrap">
                <button type="button" class="btn-primary-action btn-sm" onclick="window.viewHistoricalCareSheet('${itemId}')" title="Open Clinical Care Directives Summary Sheet for this assessment">
                  <i class="fa-solid fa-file-waveform"></i> View Sheet
                </button>
                <button type="button" class="btn-outline-action btn-sm" onclick="window.loadSavedAssessment('${itemId}')" title="Re-populate assessment form with this historical record">
                  <i class="fa-solid fa-arrow-rotate-left"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");
    };

    let allRecords = [];
    const targetUserId = userId || (state.currentUser ? state.currentUser.id : 1);

    try {
      if (targetUserId) {
        const res = await fetch(`/api/user/assessments?user_id=${targetUserId}`);
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          allRecords = json.data;
        }
      }
    } catch (e) {
      console.warn("Server assessments fetch failed, falling back to local history", e);
    }

    // User-scoped local storage fallback (strictly keyed by user id so users never see each other's data)
    const userStorageKey = `elderhealth_completed_assessments_user_${targetUserId}`;
    const localHist = JSON.parse(localStorage.getItem(userStorageKey) || "[]");
    const existingIds = new Set(allRecords.map(a => String(a.id)));
    for (const loc of localHist) {
      if (loc && loc.id && !existingIds.has(String(loc.id)) && (!loc.user_id || Number(loc.user_id) === Number(targetUserId))) {
        allRecords.push(loc);
        existingIds.add(String(loc.id));
      }
    }

    // Sort descending by timestamp (newest assessment first)
    allRecords.sort((a, b) => {
      const timeA = new Date(a.created_at || a.completedAt || 0).getTime();
      const timeB = new Date(b.created_at || b.completedAt || 0).getTime();
      return timeB - timeA;
    });

    if (allRecords.length > 0) {
      renderRows(allRecords);
    } else {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="padding: 24px; color: var(--text-muted);"><i class="fa-solid fa-clipboard-question" style="font-size: 1.5rem; display: block; margin-bottom: 8px;"></i>No assessment records recorded yet. Complete an evaluation to view historical clinical sheets.</td></tr>`;
    }

    // Render interactive multi-line longitudinal trajectory graph across all assessments
    if (window.renderAssessmentTrajectoryChart) {
      window.renderAssessmentTrajectoryChart(allRecords);
    }
  }

  window.viewHistoricalCareSheet = async function (assessmentId) {
    try {
      let found = null;
      if (window.cachedUserAssessments && Array.isArray(window.cachedUserAssessments)) {
        found = window.cachedUserAssessments.find(a => String(a.id) === String(assessmentId));
      }

      if (!found && state.currentUser && state.currentUser.id) {
        const res = await fetch(`/api/user/assessments?user_id=${state.currentUser.id}`);
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          window.cachedUserAssessments = json.data;
          found = json.data.find(a => String(a.id) === String(assessmentId));
        }
      }

      if (!found) {
        const localHist = JSON.parse(localStorage.getItem("elderhealth_completed_assessments_v2") || "[]");
        found = localHist.find(a => String(a.id) === String(assessmentId));
      }

      if (!found) {
        showToast("Assessment record not found.", "error");
        return;
      }

      // Track active viewing assessment
      state.activeViewingAssessment = found;

      // Populate print sheet & modal with this historical assessment
      populatePrintSheet(found);

      // Open the Clinical Care Sheet modal
      const modalSheet = document.getElementById("modal-client-care-sheet");
      if (modalSheet) {
        modalSheet.classList.remove("hidden");
        showToast(`Opening Clinical Care Sheet for Assessment #${assessmentId}`, "info");
      }
    } catch (e) {
      console.error("Error viewing historical care sheet:", e);
      showToast("Could not open clinical care sheet.", "error");
    }
  };

  // =========================================================================
  // 4B. LONGITUDINAL ASSESSMENT TRAJECTORY MULTI-LINE CHART (ADL, PAIN, CONDITION)
  // =========================================================================
  window.assessmentTrajectoryChartInstance = null;
  window.cachedTrajectoryAssessments = [];
  window.trajectoryActiveRange = "all";
  window.trajectoryActiveCondition = "all";

  function extractAssessmentCondition(item) {
    if (!item) return "General Wellness";
    const data = item.assessment_data || {};
    const pred = item.prediction_results || {};

    if (data.condition_target && String(data.condition_target).trim()) {
      return String(data.condition_target).trim();
    }
    if (data.primary_condition && String(data.primary_condition).trim()) {
      return String(data.primary_condition).trim();
    }

    const chronic = [];
    if (Number(data.arthritis) === 1) chronic.push("Arthritis & Joint Pain");
    if (Number(data.hypertension) === 1) chronic.push("Hypertension");
    if (Number(data.diabetes) === 1) chronic.push("Diabetes");
    if (Number(data.heart_disease) === 1) chronic.push("Cardiovascular");
    if (Number(data.stroke) === 1) chronic.push("Stroke Recovery");
    if (Number(data.respiratory_disease) === 1) chronic.push("Respiratory");
    if (Number(data.kidney_disease) === 1) chronic.push("Kidney Condition");

    if (chronic.length > 0) {
      return chronic.slice(0, 2).join(" + ");
    }

    const cp = pred.care_plan || {};
    if (cp.tier_badge) {
      return cp.tier_badge.replace(/Tier \d+:\s*/i, "").trim();
    }
    return "Geriatric Maintenance";
  }

  function extractAssessmentPain(item) {
    if (!item) return 0;
    const data = item.assessment_data || {};
    const pred = item.prediction_results || {};
    if (data.pain_level !== undefined && data.pain_level !== null) {
      const p = Number(data.pain_level);
      if (!isNaN(p)) return p;
    }
    if (pred.calculated_metrics?.pain_score !== undefined) {
      const p = Number(pred.calculated_metrics.pain_score);
      if (!isNaN(p)) return p;
    }
    if (pred.calculated_metrics?.pain_level !== undefined) {
      const p = Number(pred.calculated_metrics.pain_level);
      if (!isNaN(p)) return p;
    }
    return 0;
  }

  function extractAssessmentAdl(item) {
    if (!item) return 66.7;
    if (item.adl_score !== undefined && item.adl_score !== null) {
      const v = Number(item.adl_score);
      if (!isNaN(v)) return v;
    }
    const pred = item.prediction_results || {};
    if (pred.calculated_metrics?.adl_score !== undefined) {
      const v = Number(pred.calculated_metrics.adl_score);
      if (!isNaN(v)) return v;
    }
    return 66.7;
  }

  function extractAssessmentHealthScore(item) {
    if (!item) return 65.0;
    if (item.health_score !== undefined && item.health_score !== null) {
      const v = Number(item.health_score);
      if (!isNaN(v)) return v;
    }
    const pred = item.prediction_results || {};
    const hs = pred.predictions?.health_status_score ?? pred.predictions?.health_score;
    if (hs !== undefined && !isNaN(Number(hs))) return Number(hs);
    return 65.0;
  }

  function initTrajectoryFilterListenersOnce() {
    if (window._trajectoryListenersInitialized) return;
    window._trajectoryListenersInitialized = true;

    // Range buttons
    const rangeBtns = document.querySelectorAll("#assessment-trajectory-card .chart-filter-btn");
    rangeBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        rangeBtns.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        window.trajectoryActiveRange = btn.getAttribute("data-range") || "all";
        renderAssessmentTrajectoryChart(window.cachedTrajectoryAssessments);
      });
    });

    // Condition filter select
    const condSelect = document.getElementById("trajectory-condition-filter");
    if (condSelect) {
      condSelect.addEventListener("change", (e) => {
        window.trajectoryActiveCondition = e.target.value;
        renderAssessmentTrajectoryChart(window.cachedTrajectoryAssessments);
      });
    }
  }

  window.renderAssessmentTrajectoryChart = function(records = null) {
    const canvas = document.getElementById("assessment-trajectory-chart");
    if (!canvas || !window.Chart) return;

    if (records && Array.isArray(records)) {
      window.cachedTrajectoryAssessments = records;
    }
    const allAssessments = window.cachedTrajectoryAssessments || [];
    initTrajectoryFilterListenersOnce();

    // Populate condition filter select with distinct conditions found across records
    const condSelect = document.getElementById("trajectory-condition-filter");
    if (condSelect) {
      const distinctConds = new Set();
      allAssessments.forEach(item => {
        const c = extractAssessmentCondition(item);
        if (c) distinctConds.add(c);
      });
      const currentSelected = window.trajectoryActiveCondition || "all";
      let optionsHtml = `<option value="all"${currentSelected === "all" ? " selected" : ""}>All Conditions</option>`;
      Array.from(distinctConds).sort().forEach(c => {
        optionsHtml += `<option value="${escapeHtml(c)}"${currentSelected === c ? " selected" : ""}>${escapeHtml(c)}</option>`;
      });
      condSelect.innerHTML = optionsHtml;
    }

    // Sort chronologically ascending (oldest -> newest, left -> right)
    const sorted = [...allAssessments].sort((a, b) => {
      const timeA = new Date(a.created_at || a.completedAt || 0).getTime();
      const timeB = new Date(b.created_at || b.completedAt || 0).getTime();
      return timeA - timeB;
    });

    // Filter by Condition
    let filtered = sorted;
    if (window.trajectoryActiveCondition && window.trajectoryActiveCondition !== "all") {
      filtered = filtered.filter(item => extractAssessmentCondition(item) === window.trajectoryActiveCondition);
      if (filtered.length === 0) filtered = sorted; // fallback if no match
    }

    // Slice by Range
    if (window.trajectoryActiveRange === "5") {
      filtered = filtered.slice(-5);
    } else if (window.trajectoryActiveRange === "10") {
      filtered = filtered.slice(-10);
    }

    // Update KPI Stat Tiles
    const elAdl = document.getElementById("traj-stat-adl");
    const elAdlSub = document.getElementById("traj-stat-adl-sub");
    const elHealth = document.getElementById("traj-stat-health");
    const elHealthSub = document.getElementById("traj-stat-health-sub");
    const elPain = document.getElementById("traj-stat-pain");
    const elPainSub = document.getElementById("traj-stat-pain-sub");
    const elCount = document.getElementById("traj-stat-count");
    const elHeadline = document.getElementById("trajectory-status-headline");

    if (filtered.length > 0) {
      const latest = filtered[filtered.length - 1];
      const prev = filtered.length > 1 ? filtered[filtered.length - 2] : null;

      const latestAdl = extractAssessmentAdl(latest);
      const latestHealth = extractAssessmentHealthScore(latest);
      const latestPain = extractAssessmentPain(latest);

      if (elAdl) elAdl.innerText = `${latestAdl.toFixed(1)}%`;
      if (elHealth) elHealth.innerHTML = `${latestHealth.toFixed(1)} <small style="font-size: 0.85rem;">/ 100</small>`;
      if (elPain) elPain.innerHTML = `${latestPain.toFixed(1)} <small style="font-size: 0.85rem;">/ 10</small>`;
      if (elCount) elCount.innerText = `${filtered.length} Evaluated`;

      if (prev && elAdlSub) {
        const deltaAdl = latestAdl - extractAssessmentAdl(prev);
        if (deltaAdl > 0) elAdlSub.innerHTML = `<i class="fa-solid fa-arrow-trend-up text-emerald"></i> +${deltaAdl.toFixed(1)}% Independence Gain`;
        else if (deltaAdl < 0) elAdlSub.innerHTML = `<i class="fa-solid fa-arrow-trend-down text-rose"></i> ${deltaAdl.toFixed(1)}% Decline`;
        else elAdlSub.innerHTML = `<i class="fa-solid fa-check text-emerald"></i> Steady Functional Capacity`;
      }
      if (prev && elPainSub) {
        const deltaPain = extractAssessmentPain(prev) - latestPain;
        if (deltaPain > 0) elPainSub.innerHTML = `<i class="fa-solid fa-arrow-trend-down text-emerald"></i> -${deltaPain.toFixed(1)} pts Pain Relief`;
        else if (deltaPain < 0) elPainSub.innerHTML = `<i class="fa-solid fa-arrow-trend-up text-rose"></i> +${Math.abs(deltaPain).toFixed(1)} pts Pain Rise`;
        else elPainSub.innerHTML = `<i class="fa-solid fa-minus text-amber"></i> Pain Stable`;
      }
      if (elHeadline) {
        const conditionLabel = window.trajectoryActiveCondition !== "all" ? ` for ${window.trajectoryActiveCondition}` : "";
        elHeadline.innerText = `Longitudinal timeline across ${filtered.length} evaluations${conditionLabel}. Shows changes on every clinical evaluation.`;
      }
    } else {
      if (elAdl) elAdl.innerText = `--%`;
      if (elHealth) elHealth.innerHTML = `-- <small style="font-size: 0.85rem;">/ 100</small>`;
      if (elPain) elPain.innerHTML = `-- <small style="font-size: 0.85rem;">/ 10</small>`;
      if (elCount) elCount.innerText = `0 Evaluated`;
    }

    // Build Chart Data
    const labels = [];
    const fullDateStrings = [];
    const conditions = [];
    const riskCategories = [];
    const adlData = [];
    const painData = [];
    const healthData = [];

    filtered.forEach(item => {
      const timeStr = item.created_at || item.completedAt || "";
      let shortLabel = timeStr;
      let fullLabel = timeStr;
      try {
        const d = new Date(timeStr);
        if (!isNaN(d.getTime())) {
          shortLabel = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
          fullLabel = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
        }
      } catch (e) {}

      labels.push(shortLabel);
      fullDateStrings.push(fullLabel);
      conditions.push(extractAssessmentCondition(item));
      riskCategories.push(item.risk_category || item.prediction_results?.predictions?.health_risk_category || "Moderate");

      adlData.push(Number(extractAssessmentAdl(item).toFixed(1)));
      painData.push(Number(extractAssessmentPain(item).toFixed(1)));
      healthData.push(Number(extractAssessmentHealthScore(item).toFixed(1)));
    });

    // Theme colors
    const isDark = document.body.classList.contains("theme-dark");
    const textColor = isDark ? "#94a3b8" : "#475569";
    const gridColor = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.07)";

    if (window.assessmentTrajectoryChartInstance) {
      window.assessmentTrajectoryChartInstance.destroy();
      window.assessmentTrajectoryChartInstance = null;
    }

    const ctx = canvas.getContext("2d");
    const gradientAdl = ctx.createLinearGradient(0, 0, 0, 260);
    gradientAdl.addColorStop(0, "rgba(16, 185, 129, 0.28)");
    gradientAdl.addColorStop(1, "rgba(16, 185, 129, 0.0)");

    window.assessmentTrajectoryChartInstance = new Chart(canvas, {
      type: "line",
      data: {
        labels: labels,
        datasets: [
          {
            label: "Katz ADL Independence (%)",
            data: adlData,
            borderColor: "#10b981",
            backgroundColor: gradientAdl,
            fill: true,
            tension: 0.35,
            borderWidth: 2.8,
            pointRadius: 5,
            pointHoverRadius: 8,
            pointBackgroundColor: "#10b981",
            pointBorderColor: "#ffffff",
            pointBorderWidth: 2,
            yAxisID: "y"
          },
          {
            label: "Overall Health Vitality Index (0-100)",
            data: healthData,
            borderColor: "#06b6d4",
            backgroundColor: "transparent",
            borderWidth: 2.2,
            borderDash: [5, 4],
            tension: 0.35,
            pointRadius: 4.5,
            pointHoverRadius: 7,
            pointBackgroundColor: "#06b6d4",
            pointBorderColor: "#ffffff",
            pointBorderWidth: 2,
            yAxisID: "y"
          },
          {
            label: "Pain Severity (0-10)",
            data: painData,
            borderColor: "#fb7185",
            backgroundColor: "transparent",
            borderWidth: 2.4,
            tension: 0.35,
            pointRadius: 5,
            pointHoverRadius: 8,
            pointBackgroundColor: "#fb7185",
            pointBorderColor: "#ffffff",
            pointBorderWidth: 2,
            yAxisID: "y1"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: "index",
          intersect: false
        },
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            backgroundColor: isDark ? "rgba(15, 23, 42, 0.96)" : "rgba(255, 255, 255, 0.96)",
            titleColor: isDark ? "#ffffff" : "#0f172a",
            bodyColor: isDark ? "#e2e8f0" : "#334155",
            borderColor: isDark ? "rgba(148, 163, 184, 0.25)" : "rgba(0, 0, 0, 0.12)",
            borderWidth: 1,
            padding: 12,
            boxPadding: 6,
            usePointStyle: true,
            callbacks: {
              title: function(items) {
                const idx = items[0]?.dataIndex;
                return (fullDateStrings[idx] || items[0]?.label || "Evaluation Point");
              },
              afterTitle: function(items) {
                const idx = items[0]?.dataIndex;
                const cond = conditions[idx] || "General";
                const risk = riskCategories[idx] || "Moderate";
                return `Condition: ${cond}  |  Risk: ${risk}`;
              },
              label: function(context) {
                const l = context.dataset.label || "";
                if (l.includes("ADL")) return ` Katz ADL Independence: ${context.parsed.y}%`;
                if (l.includes("Health")) return ` Health Vitality Score: ${context.parsed.y} / 100`;
                if (l.includes("Pain")) return ` Pain Level: ${context.parsed.y} / 10`;
                return ` ${l}: ${context.parsed.y}`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { size: 10.5 },
              maxRotation: 45,
              minRotation: 0
            }
          },
          y: {
            type: "linear",
            position: "left",
            min: 0,
            max: 100,
            grid: { color: gridColor },
            ticks: {
              color: textColor,
              font: { size: 10 },
              callback: (v) => `${v}%`
            },
            title: {
              display: true,
              text: "ADL & Health Vitality Score (0-100)",
              color: textColor,
              font: { size: 10.5, weight: "bold" }
            }
          },
          y1: {
            type: "linear",
            position: "right",
            min: 0,
            max: 10,
            grid: { display: false },
            ticks: {
              color: "#fb7185",
              font: { size: 10 },
              callback: (v) => `${v}`
            },
            title: {
              display: true,
              text: "Pain Level (0-10)",
              color: "#fb7185",
              font: { size: 10.5, weight: "bold" }
            }
          }
        }
      }
    });
  };

  // =========================================================================
  // 5. PROVIDER PORTAL MODULES (EARNINGS IN ₹, HOURS, SKILLS, SERVICES)
  // =========================================================================
  function initProviderPortalModules() {
    // Edit ID Modal
    const btnEditId = document.getElementById("btn-edit-provider-id");
    const modalId = document.getElementById("modal-edit-provider");
    const btnCloseId = document.getElementById("btn-close-prv-modal");
    const btnCancelId = document.getElementById("btn-cancel-prv");
    const btnSaveId = document.getElementById("btn-save-prv-id");

    if (btnEditId && modalId) {
      btnEditId.addEventListener("click", () => modalId.classList.remove("hidden"));
      btnCloseId.addEventListener("click", () => modalId.classList.add("hidden"));
      btnCancelId.addEventListener("click", () => modalId.classList.add("hidden"));
      btnSaveId.addEventListener("click", saveProviderIdDetails);
    }

    // Add Skill Input & Buttons
    const btnAddSkill = document.getElementById("btn-add-skill");
    const inputNewSkill = document.getElementById("input-new-skill");
    if (btnAddSkill && inputNewSkill) {
      btnAddSkill.addEventListener("click", () => {
        const skill = inputNewSkill.value.trim();
        if (skill) {
          addProviderSkill(skill);
          inputNewSkill.value = "";
        }
      });
      inputNewSkill.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const skill = inputNewSkill.value.trim();
          if (skill) {
            addProviderSkill(skill);
            inputNewSkill.value = "";
          }
        }
      });
    }

    // Suggested Skills
    document.querySelectorAll(".quick-chip-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const skill = btn.getAttribute("data-skill");
        if (skill) addProviderSkill(skill);
      });
    });

    // Log Care Service Modal
    const modalSrv = document.getElementById("modal-log-service");
    const btnOpenSrv1 = document.getElementById("btn-open-log-service");
    const btnOpenSrv2 = document.getElementById("btn-open-log-service-2");
    const btnCloseSrv = document.getElementById("btn-close-service-modal");
    const btnCancelSrv = document.getElementById("btn-cancel-service");
    const btnSaveSrv = document.getElementById("btn-save-service");

    const openServiceModal = () => {
      document.getElementById("srv-date").value = new Date().toISOString().split('T')[0];
      modalSrv.classList.remove("hidden");
    };

    if (btnOpenSrv1) btnOpenSrv1.addEventListener("click", openServiceModal);
    if (btnOpenSrv2) btnOpenSrv2.addEventListener("click", openServiceModal);
    if (btnCloseSrv) btnCloseSrv.addEventListener("click", () => modalSrv.classList.add("hidden"));
    if (btnCancelSrv) btnCancelSrv.addEventListener("click", () => modalSrv.classList.add("hidden"));
    if (btnSaveSrv) btnSaveSrv.addEventListener("click", saveCareService);

    // Auto-calculate fee when hours change in log service modal
    const srvHoursInput = document.getElementById("srv-hours");
    if (srvHoursInput) {
      srvHoursInput.addEventListener("input", () => {
        const h = parseFloat(srvHoursInput.value) || 0;
        const rate = parseFloat(document.getElementById("edit-prv-rate")?.value) || 600.0;
        document.getElementById("srv-fee").value = Math.round(h * rate);
      });
    }
  }

  async function loadProviderDashboard(userId) {
    try {
      // 1. Load Stats
      const resStats = await fetch(`/api/provider/stats?user_id=${userId}`);
      const jsonStats = await resStats.json();
      if (jsonStats.success && jsonStats.data) {
        const d = jsonStats.data;
        document.getElementById("prv-stat-earnings").innerText = `₹${d.total_earnings_inr.toLocaleString('en-IN')}`;
        document.getElementById("prv-stat-hours").innerText = `${d.total_hours} hrs`;
        document.getElementById("prv-stat-services").innerText = `${d.total_completed_services} Visits`;
        document.getElementById("prv-stat-rate").innerText = `₹${d.hourly_rate_inr} / hr`;
      }

      // 2. Load Profile ID Details
      const resProf = await fetch(`/api/provider/profile?user_id=${userId}`);
      const jsonProf = await resProf.json();
      if (jsonProf.success && jsonProf.data) {
        const p = jsonProf.data;
        document.getElementById("id-card-name").innerText = state.currentUser?.full_name || "Caregiver Nurse";
        document.getElementById("id-card-avatar").innerText = (state.currentUser?.full_name || "S")[0].toUpperCase();
        document.getElementById("id-card-code").innerText = p.provider_code;
        document.getElementById("id-card-qual").innerText = p.qualification;
        document.getElementById("id-card-exp").innerText = `${p.experience_years} Years`;
        document.getElementById("id-card-rate").innerText = `₹${p.hourly_rate} / hr`;
        document.getElementById("id-card-hours").innerText = `${p.total_hours} hrs`;
        document.getElementById("id-card-bio").innerText = p.bio;

        // Populate edit modal fields
        document.getElementById("edit-prv-code").value = p.provider_code;
        document.getElementById("edit-prv-rate").value = p.hourly_rate;
        document.getElementById("edit-prv-qual").value = p.qualification;
        document.getElementById("edit-prv-exp").value = p.experience_years;
        document.getElementById("edit-prv-bio").value = p.bio;

        // Render Skills Cloud
        renderProviderSkillsCloud(p.skills || []);
      }

      // 3. Load Services
      loadProviderServicesList(userId);
    } catch (e) {
      console.warn("Error loading provider dashboard", e);
    }
  }

  function renderProviderSkillsCloud(skills) {
    const cloud = document.getElementById("provider-skills-cloud");
    if (!cloud) return;
    state.providerSkills = skills;
    if (skills.length === 0) {
      cloud.innerHTML = `<span class="text-muted">No clinical skills added yet.</span>`;
      return;
    }
    cloud.innerHTML = skills.map((s, idx) => `
      <span class="skill-chip">
        <i class="fa-solid fa-check text-emerald"></i>
        <span>${escapeHtml(s)}</span>
        <button type="button" class="btn-remove-skill" onclick="window.removeProviderSkill(${idx})">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </span>
    `).join("");
  }

  async function addProviderSkill(skillName) {
    if (!state.currentUser) return;
    const current = state.providerSkills || [];
    if (current.includes(skillName)) {
      showToast("Skill already added.", "info");
      return;
    }
    const updated = [...current, skillName];
    try {
      const res = await fetch("/api/provider/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: state.currentUser.id, skills: updated })
      });
      const json = await res.json();
      if (json.success) {
        showToast(`Skill added: ${skillName}`, "success");
        renderProviderSkillsCloud(json.data.skills);
      }
    } catch (e) {
      showToast("Failed to save skill.", "error");
    }
  }

  window.removeProviderSkill = async function (skillIndex) {
    if (!state.currentUser) return;
    const current = state.providerSkills || [];
    current.splice(skillIndex, 1);
    try {
      const res = await fetch("/api/provider/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: state.currentUser.id, skills: current })
      });
      const json = await res.json();
      if (json.success) {
        showToast("Skill removed.", "info");
        renderProviderSkillsCloud(json.data.skills);
      }
    } catch (e) {
      showToast("Failed to remove skill.", "error");
    }
  };

  async function saveProviderIdDetails() {
    if (!state.currentUser) return;
    const payload = {
      user_id: state.currentUser.id,
      provider_code: document.getElementById("edit-prv-code").value.trim(),
      hourly_rate: parseFloat(document.getElementById("edit-prv-rate").value) || 600.0,
      qualification: document.getElementById("edit-prv-qual").value.trim(),
      experience_years: parseInt(document.getElementById("edit-prv-exp").value) || 5,
      bio: document.getElementById("edit-prv-bio").value.trim()
    };

    try {
      const res = await fetch("/api/provider/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (json.success) {
        showToast("Provider credentials updated successfully!", "success");
        document.getElementById("modal-edit-provider").classList.add("hidden");
        loadProviderDashboard(state.currentUser.id);
      }
    } catch (e) {
      showToast("Failed to update ID.", "error");
    }
  }

  async function loadProviderServicesList(userId) {
    const overviewTbody = document.getElementById("prv-overview-services-tbody");
    const fullTbody = document.getElementById("prv-full-services-tbody");

    try {
      const res = await fetch(`/api/provider/services?user_id=${userId}`);
      const json = await res.json();
      if (!json.success || !json.data || json.data.length === 0) {
        const emptyRow = `<tr><td colspan="7" class="text-center">No care services logged yet.</td></tr>`;
        if (overviewTbody) overviewTbody.innerHTML = emptyRow;
        if (fullTbody) fullTbody.innerHTML = emptyRow;
        return;
      }

      const services = json.data;
      if (overviewTbody) {
        overviewTbody.innerHTML = services.slice(0, 5).map(s => `
          <tr>
            <td>${s.service_date}</td>
            <td><strong>${escapeHtml(s.patient_name)}</strong></td>
            <td>${escapeHtml(s.service_name)}</td>
            <td>${s.hours} hrs</td>
            <td><strong class="text-emerald">₹${s.fee.toLocaleString('en-IN')}</strong></td>
            <td><span class="badge ${s.status === 'Completed' ? 'badge-low' : 'badge-mod'}">${s.status}</span></td>
          </tr>
        `).join("");
      }

      if (fullTbody) {
        fullTbody.innerHTML = services.map(s => `
          <tr>
            <td>${s.service_date}</td>
            <td><strong>${escapeHtml(s.patient_name)}</strong></td>
            <td>${escapeHtml(s.service_name)}</td>
            <td>${s.hours} hrs</td>
            <td><strong class="text-emerald">₹${s.fee.toLocaleString('en-IN')}</strong></td>
            <td><span class="badge ${s.status === 'Completed' ? 'badge-low' : 'badge-mod'}">${s.status}</span></td>
            <td><small>${escapeHtml(s.notes || '--')}</small></td>
          </tr>
        `).join("");
      }
    } catch (e) {
      console.warn("Error loading services list", e);
    }
  }

  async function saveCareService() {
    if (!state.currentUser) return;
    const patient_name = document.getElementById("srv-patient").value.trim();
    const service_date = document.getElementById("srv-date").value;
    const service_name = document.getElementById("srv-name").value.trim();
    const hours = parseFloat(document.getElementById("srv-hours").value) || 2.0;
    const fee = parseFloat(document.getElementById("srv-fee").value) || (hours * 600.0);
    const status = document.getElementById("srv-status").value;
    const notes = document.getElementById("srv-notes").value.trim();

    if (!patient_name || !service_name) {
      showToast("Please enter patient name and service title.", "error");
      return;
    }

    try {
      const res = await fetch("/api/provider/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: state.currentUser.id,
          patient_name, service_date, service_name, hours, fee, status, notes
        })
      });
      const json = await res.json();
      if (json.success) {
        showToast(`Care service logged: ₹${fee.toLocaleString('en-IN')} recorded!`, "success");
        document.getElementById("modal-log-service").classList.add("hidden");
        document.getElementById("form-log-service").reset();
        loadProviderDashboard(state.currentUser.id);
      }
    } catch (e) {
      showToast("Failed to log care service.", "error");
    }
  }

  // =========================================================================
  // 6. ADMIN PORTAL MODULES (EXECUTIVE OVERVIEW & USER DIRECTORY)
  // =========================================================================
  let adminUsersList = [];

  function initAdminPortalModules() {
    const btnCloseDossier = document.getElementById("btn-close-admin-dossier");
    const btnDismissDossier = document.getElementById("btn-dismiss-admin-dossier");
    const modalDossier = document.getElementById("modal-admin-user-dossier");
    if (btnCloseDossier && modalDossier) {
      btnCloseDossier.addEventListener("click", () => modalDossier.classList.add("hidden"));
    }
    if (btnDismissDossier && modalDossier) {
      btnDismissDossier.addEventListener("click", () => modalDossier.classList.add("hidden"));
    }
    if (modalDossier) {
      modalDossier.addEventListener("click", (e) => {
        if (e.target === modalDossier) modalDossier.classList.add("hidden");
      });
    }

    // Bind Search Input for instant responsive filtering
    const searchInput = document.getElementById("adm-user-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => renderAdminUsersTable());
    }

    // Bind Risk/Status Filter Dropdown
    const filterSelect = document.getElementById("adm-filter-status");
    if (filterSelect) {
      filterSelect.addEventListener("change", () => renderAdminUsersTable());
    }

    // Bind Refresh Registry Button
    const btnRefresh = document.getElementById("btn-adm-refresh-users");
    if (btnRefresh) {
      btnRefresh.addEventListener("click", () => loadAdminDashboard());
    }
  }

  async function loadAdminDashboard() {
    try {
      // 1. Overview KPIs & ML Telemetry
      const resOverview = await fetch("/api/admin/overview");
      const jsonOverview = await resOverview.json();
      if (jsonOverview.success && jsonOverview.data) {
        const d = jsonOverview.data;
        const elUsers = document.getElementById("adm-kpi-users");
        if (elUsers) elUsers.innerText = d.total_users;

        const elMl = document.getElementById("adm-kpi-ml-accuracy");
        if (elMl) elMl.innerText = `${d.ml_accuracy_pct || 94.2}%`;

        const elAssess = document.getElementById("adm-kpi-assessments");
        if (elAssess) elAssess.innerText = d.total_assessments;

        const elHigh = document.getElementById("adm-kpi-highrisk");
        if (elHigh) elHigh.innerText = d.high_risk_count;

        // Risk distribution percentages
        const totalRated = (d.high_risk_count || 0) + (d.mod_risk_count || 0) + (d.low_risk_count || 0);
        const pctHigh = totalRated > 0 ? Math.round((d.high_risk_count / totalRated) * 100) : 0;
        const pctMod = totalRated > 0 ? Math.round((d.mod_risk_count / totalRated) * 100) : 0;
        const pctLow = totalRated > 0 ? (100 - pctHigh - pctMod) : 0;

        const elDistH = document.getElementById("adm-dist-high");
        if (elDistH) elDistH.innerText = `${d.high_risk_count || 0} (${pctHigh}%)`;
        const elBarH = document.getElementById("adm-bar-high");
        if (elBarH) elBarH.style.width = `${pctHigh}%`;

        const elDistM = document.getElementById("adm-dist-mod");
        if (elDistM) elDistM.innerText = `${d.mod_risk_count || 0} (${pctMod}%)`;
        const elBarM = document.getElementById("adm-bar-mod");
        if (elBarM) elBarM.style.width = `${pctMod}%`;

        const elDistL = document.getElementById("adm-dist-low");
        if (elDistL) elDistL.innerText = `${d.low_risk_count || 0} (${pctLow}%)`;
        const elBarL = document.getElementById("adm-bar-low");
        if (elBarL) elBarL.style.width = `${pctLow}%`;
      }

      // 2. Fetch Unique Resident Directory with Instant Responsive Search & Filter
      const tbody = document.getElementById("adm-users-tbody");
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 30px;"><i class="fa-solid fa-circle-notch fa-spin text-teal" style="font-size: 1.5rem;"></i><p style="margin-top: 8px; font-weight: 600;">Loading registered residents...</p></td></tr>`;
      }

      const resUsers = await fetch("/api/admin/users");
      const jsonUsers = await resUsers.json();
      if (jsonUsers.success && jsonUsers.data) {
        adminUsersList = jsonUsers.data;
        renderAdminUsersTable();
      } else {
        if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 24px;">Failed to load user directory.</td></tr>`;
      }
    } catch (e) {
      console.warn("Error loading admin dashboard", e);
    }
  }

  function renderAdminUsersTable() {
    const tbody = document.getElementById("adm-users-tbody");
    const countBadge = document.getElementById("adm-user-count");
    if (!tbody) return;

    const searchInput = document.getElementById("adm-user-search");
    const query = (searchInput ? searchInput.value : "").trim().toLowerCase();

    const filterSelect = document.getElementById("adm-filter-status");
    const filter = filterSelect ? filterSelect.value : "all";

    let filtered = adminUsersList.filter(u => {
      // 1. Text Search Filter (name, email, phone, address)
      if (query) {
        const name = (u.full_name || "").toLowerCase();
        const email = (u.email || "").toLowerCase();
        const phone = (u.phone || "").toLowerCase();
        const addr = (u.address || "").toLowerCase();
        if (!name.includes(query) && !email.includes(query) && !phone.includes(query) && !addr.includes(query)) {
          return false;
        }
      }

      // 2. Risk / Status Dropdown Filter
      if (filter === "High") return u.latest_risk === "High";
      if (filter === "Moderate") return u.latest_risk === "Moderate";
      if (filter === "Low") return u.latest_risk === "Low";
      if (filter === "Pending") return !u.latest_risk || u.latest_risk === "Pending" || (u.assessment_count === 0);
      if (filter === "assessed") return (u.assessment_count || 0) > 0;

      return true;
    });

    if (countBadge) {
      countBadge.innerHTML = `<i class="fa-solid fa-users"></i> Showing ${filtered.length} of ${adminUsersList.length} Residents`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 32px;"><i class="fa-solid fa-user-slash" style="font-size: 1.8rem; margin-bottom: 8px; display: block;"></i>No residents found matching your search criteria.</td></tr>`;
      return;
    }

    // Find the highest user id to identify newly created accounts
    const maxUserId = adminUsersList.reduce((max, u) => Math.max(max, u.id || 0), 0);

    tbody.innerHTML = filtered.map(u => {
      let roleBadge = "badge-role-user";
      let roleName = "Elder Resident";
      if (u.role === "admin") { roleBadge = "badge-role-admin"; roleName = "Administrator"; }

      const isRecent = u.role !== "admin" && (u.id >= maxUserId - 2 || (u.assessment_count > 0 && u.latest_assessment_date && u.latest_assessment_date.startsWith("2026-11-03")));

      const rCat = u.latest_risk || "Pending";
      let rBadgeClass = "badge-role-user";
      if (rCat === "High") rBadgeClass = "badge-high";
      else if (rCat === "Moderate") rBadgeClass = "badge-mod";
      else if (rCat === "Low") rBadgeClass = "badge-low";
      else rBadgeClass = "badge-pending";

      const careTierText = u.latest_care_tier ? u.latest_care_tier.split(':')[0] : (u.assessment_count > 0 ? '--' : 'Awaiting Intake');
      const scoreText = u.latest_health_score !== null && u.latest_health_score !== undefined ? `${u.latest_health_score}%` : '--';
      const assessCount = u.assessment_count || 0;

      const assessBadge = assessCount > 0 ? `
        <span class="badge" style="background: rgba(14, 165, 233, 0.15); color: #0284c7; font-weight: 700;">
          <i class="fa-solid fa-file-waveform"></i> ${assessCount} Saved
        </span>
      ` : `
        <span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #d97706; font-weight: 700;" title="Account registered, awaiting first assessment">
          <i class="fa-solid fa-user-clock"></i> New (Awaiting Test)
        </span>
      `;

      return `
        <tr class="clickable-row" data-user-id="${u.id}" title="Click to view full health history & ML predictions">
          <td>
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-weight: 700; color: var(--text-primary);">${escapeHtml(u.full_name || 'Elder Resident')}</span>
              ${isRecent ? '<span class="badge badge-low" style="font-size: 0.65rem; padding: 2px 6px; font-weight: 800;"><i class="fa-solid fa-sparkles"></i> Recent</span>' : ''}
            </div>
            <div style="font-size: 0.76rem; color: var(--text-muted);">${escapeHtml(u.email)}</div>
            <span class="user-role-badge ${roleBadge}" style="font-size: 0.68rem; margin-top: 3px;">${roleName}</span>
          </td>
          <td>
            <div><strong>${u.age ? `${u.age}y` : '--'}</strong> / ${u.gender === 'M' ? 'Male (Purush)' : u.gender === 'F' ? 'Female (Mahila)' : '--'}</div>
            <span class="badge badge-bmi" style="font-size: 0.72rem; margin-top: 3px;">Blood: ${u.blood_group || 'O+'}</span>
          </td>
          <td>
            <div><i class="fa-solid fa-phone" style="font-size: 0.72rem;"></i> ${escapeHtml(u.phone || '--')}</div>
            <small class="text-muted" style="display:block; max-width: 150px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(u.address || '--')}</small>
          </td>
          <td>
            ${assessBadge}
          </td>
          <td>
            <span class="badge ${rBadgeClass}">${rCat}</span>
          </td>
          <td>
            <span class="dossier-chip" style="font-size: 0.74rem;">${escapeHtml(careTierText)}</span>
          </td>
          <td>
            <strong class="${scoreText !== '--' ? 'text-teal' : 'text-muted'}">${scoreText}</strong>
          </td>
          <td>
            <button type="button" class="btn-primary-action btn-sm btn-view-dossier" data-user-id="${u.id}" title="Open complete medical history & predictions">
              <i class="fa-solid fa-notes-medical"></i> View Health Dossier
            </button>
          </td>
        </tr>
      `;
    }).join("");

    // Attach Click Listeners
    tbody.querySelectorAll(".clickable-row").forEach(row => {
      row.addEventListener("click", () => {
        const uid = row.getAttribute("data-user-id");
        if (uid) openUserDossierModal(parseInt(uid));
      });
    });

    tbody.querySelectorAll(".btn-view-dossier").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const uid = btn.getAttribute("data-user-id");
        if (uid) openUserDossierModal(parseInt(uid));
      });
    });
  }

  async function openUserDossierModal(userId) {
    const modal = document.getElementById("modal-admin-user-dossier");
    const container = document.getElementById("admin-dossier-content");
    if (!modal || !container) return;

    modal.classList.remove("hidden");
    container.innerHTML = `
      <div style="text-align: center; padding: 40px 20px;">
        <i class="fa-solid fa-circle-notch fa-spin text-teal" style="font-size: 2rem;"></i>
        <p style="margin-top: 12px; font-weight: 600; color: var(--text-secondary);">Fetching full clinical health history & ML predictions...</p>
      </div>
    `;

    try {
      const res = await fetch(`/api/admin/user/${userId}/dossier`);
      const json = await res.json();
      if (!json.success) {
        container.innerHTML = `<div class="toast-error" style="padding: 20px;">Failed to load user dossier: ${escapeHtml(json.error || 'User not found')}</div>`;
        return;
      }

      const { user, assessments, total_assessments, latest_assessment, cycle, emergency_sos_logs, vitals_logs } = json;

      // Extract details from latest assessment
      const pred = latest_assessment ? latest_assessment.prediction_data : null;
      const inp = latest_assessment ? latest_assessment.input_data : null;

      const riskCat = latest_assessment ? (latest_assessment.risk_category || "Pending") : "Pending Assessment";
      const riskClass = riskCat === "High" ? "kpi-high text-rose" : riskCat === "Moderate" ? "kpi-mod text-amber" : riskCat === "Low" ? "kpi-low text-emerald" : "";
      const careTier = latest_assessment ? (latest_assessment.care_tier || "Standard Monitoring") : "Pending Assessment";
      const healthScore = latest_assessment ? (latest_assessment.health_status_score ?? "--") : "--";

      // Katz ADL scores from latest assessment
      let katzDisplay = "-- (Awaiting Assessment)";
      if (latest_assessment && latest_assessment.adl_score !== undefined && latest_assessment.adl_score !== null) {
        katzDisplay = `${latest_assessment.adl_score}% (${latest_assessment.adl_status || 'Assessed'})`;
      } else if (inp) {
        const isDep = (k) => {
          const v = inp[k] ?? inp[`adl_${k}`];
          return (v === 1 || v === "1" || v === "dependent");
        };
        const depCount = [isDep("eating"), isDep("bathing"), isDep("dressing"), isDep("toileting"), isDep("moving"), isDep("walking")].filter(Boolean).length;
        const pct = (((6 - depCount) / 6.0) * 100).toFixed(1);
        katzDisplay = `${pct}% (${depCount === 0 ? 'Independent' : 'Dependent'})`;
      }

      // Render Hero Profile
      let html = `
        <div class="dossier-patient-hero">
          <div class="dossier-patient-info">
            <h3><i class="fa-solid fa-user-check text-teal"></i> ${escapeHtml(user.full_name || 'Elder Resident')} <span class="user-role-badge ${user.role === 'admin' ? 'badge-role-admin' : 'badge-role-user'}">${user.role === 'admin' ? 'Admin' : 'Elder Resident'}</span></h3>
            <div class="dossier-chips-row">
              <span class="dossier-chip"><i class="fa-solid fa-id-badge text-teal"></i> ID: #${user.id}</span>
              <span class="dossier-chip"><i class="fa-solid fa-envelope"></i> ${escapeHtml(user.email)}</span>
              <span class="dossier-chip"><i class="fa-solid fa-phone"></i> ${escapeHtml(user.phone || 'No phone')}</span>
              <span class="dossier-chip"><i class="fa-solid fa-cake-candles"></i> ${user.age ? `${user.age} Years` : 'Age N/A'}</span>
              <span class="dossier-chip"><i class="fa-solid fa-venus-mars"></i> ${user.gender === 'M' ? 'Male (Purush)' : user.gender === 'F' ? 'Female (Mahila)' : 'N/A'}</span>
              <span class="dossier-chip"><i class="fa-solid fa-droplet text-rose"></i> Blood: ${user.blood_group || 'O+'}</span>
              ${user.address ? `<span class="dossier-chip"><i class="fa-solid fa-location-dot"></i> ${escapeHtml(user.address)}</span>` : ''}
              ${user.created_at ? `<span class="dossier-chip"><i class="fa-solid fa-calendar-plus"></i> Registered: ${user.created_at}</span>` : ''}
            </div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 0.8rem; color: var(--text-muted);">Total Assessments</div>
            <div style="font-size: 1.8rem; font-weight: 800; color: var(--teal);">${total_assessments}</div>
          </div>
        </div>
        ${total_assessments === 0 ? `
          <div style="margin-top: 14px; padding: 12px 16px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 8px; font-size: 0.84rem; color: #b45309;">
            <i class="fa-solid fa-circle-info"></i> <strong>New Resident Account:</strong> Profile created successfully. Awaiting first clinical assessment. Once submitted, full AI predictions and recovery roadmap will appear here.
          </div>
        ` : ''}

        <!-- 1. Executive ML Predictions & Stratification -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-brain text-indigo"></i> 1. Executive ML Clinical Intelligence &amp; Prediction</h4>
        <div class="dossier-kpi-grid">
          <div class="dossier-kpi-box ${riskClass}">
            <div style="font-size: 0.75rem; text-transform: uppercase; font-weight: 700; opacity: 0.8;">ML Risk Stratification</div>
            <div style="font-size: 1.35rem; font-weight: 800; margin-top: 4px;">${riskCat}</div>
            <div style="font-size: 0.76rem; margin-top: 4px; opacity: 0.85;">Based on multi-target ensemble inference</div>
          </div>

          <div class="dossier-kpi-box">
            <div style="font-size: 0.75rem; text-transform: uppercase; font-weight: 700; color: var(--text-muted);">Recommended Care Tier</div>
            <div style="font-size: 1.15rem; font-weight: 800; color: var(--indigo); margin-top: 4px;">${escapeHtml(careTier)}</div>
            <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 4px;">Staffing &amp; Nursing allocation</div>
          </div>

          <div class="dossier-kpi-box">
            <div style="font-size: 0.75rem; text-transform: uppercase; font-weight: 700; color: var(--text-muted);">Health Status Score</div>
            <div style="font-size: 1.35rem; font-weight: 800; color: var(--teal); margin-top: 4px;">${healthScore}%</div>
            <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 4px;">Geriatric vitality index (0-100)</div>
          </div>

          <div class="dossier-kpi-box">
            <div style="font-size: 0.75rem; text-transform: uppercase; font-weight: 700; color: var(--text-muted);">Katz ADL Independence</div>
            <div style="font-size: 1.25rem; font-weight: 800; color: #0284c7; margin-top: 4px;">${katzDisplay}</div>
            <div style="font-size: 0.76rem; color: var(--text-muted); margin-top: 4px;">6 Core Functional Activities</div>
          </div>
        </div>

        <!-- 2. Katz 6 ADL Domains Breakdown -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-person-walking text-teal"></i> 2. Functional Capacity Breakdown (Katz 6 ADL Domains)</h4>
        ${inp ? `
          <div class="adl-dossier-grid">
            ${renderAdlDomainCard("Eating (Khana)", inp.eating ?? inp.adl_eating, "fa-utensils")}
            ${renderAdlDomainCard("Bathing (Nahana)", inp.bathing ?? inp.adl_bathing, "fa-shower")}
            ${renderAdlDomainCard("Dressing (Kapde)", inp.dressing ?? inp.adl_dressing, "fa-shirt")}
            ${renderAdlDomainCard("Toileting (Shauchalaya)", inp.toileting ?? inp.adl_toileting, "fa-toilet")}
            ${renderAdlDomainCard("Transferring (Uthna)", inp.moving ?? inp.adl_moving, "fa-bed")}
            ${renderAdlDomainCard("Walking (Chalna)", inp.walking ?? inp.adl_walking, "fa-person-walking")}
          </div>
        ` : `
          <div style="padding: 16px; text-align: center; background: rgba(15, 23, 42, 0.02); border: 1px dashed var(--border-color); border-radius: 8px; color: var(--text-muted); font-size: 0.85rem; margin-bottom: 16px;">
            <i class="fa-solid fa-clipboard-question text-teal" style="font-size: 1.4rem; margin-bottom: 6px; display: block;"></i>
            Awaiting functional assessment intake to determine 6 Katz ADL domain scores.
          </div>
        `}

        <!-- 3. Comorbidities & Pain Profile -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-heart-pulse text-rose"></i> 3. Clinical Comorbidities &amp; Pain Profile</h4>
        <div class="admin-ml-subpanel" style="margin-bottom: 16px;">
          ${inp ? `
            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;">
              <strong style="font-size: 0.85rem; width: 100%;">Chronic Conditions:</strong>
              ${renderComorbidityBadges(inp)}
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; font-size: 0.84rem; margin-top: 8px; border-top: 1px dashed var(--border-color); padding-top: 8px;">
              <div><strong>Active Pain:</strong> ${inp.pain_present ? `<span class="text-rose font-bold">Yes (Level ${inp.pain_level || 5}/10 - ${escapeHtml(inp.pain_location || 'General')})</span>` : '<span class="text-emerald font-bold">No Pain Reported</span>'}</div>
              <div><strong>Daily Prescription Medications:</strong> <span class="font-bold">${inp.medication_count !== undefined ? inp.medication_count : 0} daily</span> ${inp.medication_count >= 5 ? '<span class="badge badge-high" style="font-size:0.7rem;">Polypharmacy</span>' : ''}</div>
              <div><strong>BMI:</strong> <span class="font-bold">${inp.bmi ? `${inp.bmi} kg/m²` : '--'}</span></div>
            </div>
          ` : `
            <div style="padding: 14px; text-align: center; color: var(--text-muted); font-size: 0.85rem;">
              <i class="fa-solid fa-notes-medical" style="font-size: 1.3rem; margin-bottom: 6px; display: block; color: var(--teal);"></i>
              No chronic conditions or pain records submitted yet. Complete first assessment intake to evaluate.
            </div>
          `}
        </div>

        <!-- 4. Historical Assessments Timeline -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-clock-rotate-left text-indigo"></i> 4. Past Assessment History (${assessments.length} Records)</h4>
        <div class="table-responsive" style="margin-bottom: 16px;">
          <table class="clinical-table" style="font-size: 0.84rem;">
            <thead>
              <tr>
                <th>Date / Time</th>
                <th>Assessment ID</th>
                <th>Risk Category</th>
                <th>Care Tier</th>
                <th>Health Score</th>
                <th>ADL Katz Score</th>
              </tr>
            </thead>
            <tbody>
              ${assessments.length === 0 ? '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No past assessments recorded for this resident.</td></tr>' :
                assessments.map(a => {
                  const adlSum = a.input_data ? (
                    (a.input_data.adl_eating ?? 2) + (a.input_data.adl_bathing ?? 2) + (a.input_data.adl_dressing ?? 2) +
                    (a.input_data.adl_toileting ?? 2) + (a.input_data.adl_moving ?? 2) + (a.input_data.adl_walking ?? 2)
                  ) : '--';
                  const rCat = a.risk_category || 'Low';
                  const rBadge = rCat === 'High' ? 'badge-high' : rCat === 'Moderate' ? 'badge-mod' : 'badge-low';
                  return `
                    <tr>
                      <td><small>${escapeHtml(a.created_at || '--')}</small></td>
                      <td><strong>#HA-${a.id}</strong></td>
                      <td><span class="badge ${rBadge}">${rCat}</span></td>
                      <td><small>${escapeHtml(a.care_tier ? a.care_tier.split(':')[0] : '--')}</small></td>
                      <td><strong class="text-teal">${a.health_status_score ?? '--'}%</strong></td>
                      <td><strong>${adlSum}/12</strong></td>
                    </tr>
                  `;
                }).join('')
              }
            </tbody>
          </table>
        </div>

        <!-- 5. 7-Day Recovery Plan & Daily Proofs -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-calendar-check text-emerald"></i> 5. 7-Day Recovery Cycle &amp; Daily Verification Logs</h4>
        <div class="admin-ml-subpanel" style="margin-bottom: 16px;">
          ${cycle ? `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
              <div>
                <strong>Active Cycle #${cycle.id}</strong> | Focus: <span class="text-teal font-bold">${escapeHtml(cycle.target_focus || 'Mobility & Vitality')}</span>
                <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 2px;">Started: ${cycle.start_date || '--'} | Status: <span class="badge badge-low">${cycle.status}</span></div>
              </div>
              <div class="user-role-badge badge-role-user">Day ${cycle.current_day} of 7</div>
            </div>
            ${cycle.daily_proofs && cycle.daily_proofs.length > 0 ? `
              <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 8px;">
                ${cycle.daily_proofs.map(dp => `
                  <div style="padding: 8px 12px; background: rgba(15, 23, 42, 0.03); border-radius: 6px; font-size: 0.82rem; border-left: 3px solid var(--teal);">
                    <div style="display: flex; justify-content: space-between; font-weight: 700;">
                      <span>Day ${dp.day_number} (${dp.log_date || '--'})</span>
                      <span>Vitality: ${dp.vitality_score ?? '--'}% | Pain: ${dp.pain_level ?? '--'}/10</span>
                    </div>
                    <div style="margin-top: 3px; color: var(--text-secondary);">${escapeHtml(dp.proof_content || 'Daily exercise and medication verified.')}</div>
                  </div>
                `).join('')}
              </div>
            ` : '<p style="font-size: 0.84rem; color: var(--text-muted); margin: 6px 0 0 0;">No daily task verification logs submitted yet for this cycle.</p>'}
          ` : '<p style="font-size: 0.84rem; color: var(--text-muted); margin: 0;">No 7-day recovery plan initiated yet.</p>'}
        </div>

        <!-- 6. Emergency SOS Dispatches -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-triangle-exclamation text-rose"></i> 6. Emergency SOS Dispatches (${emergency_sos_logs ? emergency_sos_logs.length : 0})</h4>
        <div class="admin-ml-subpanel" style="margin-bottom: 16px;">
          ${(!emergency_sos_logs || emergency_sos_logs.length === 0) ? '<p style="font-size: 0.84rem; color: var(--text-muted); margin: 0;">No emergency dispatches recorded. Resident is safe.</p>' : `
            <div style="display: flex; flex-direction: column; gap: 10px;">
              ${emergency_sos_logs.map(sos => `
                <div style="padding: 10px 14px; background: rgba(239, 68, 68, 0.06); border: 1px solid rgba(239, 68, 68, 0.25); border-radius: 8px; font-size: 0.84rem;">
                  <div style="display: flex; justify-content: space-between; align-items: center;">
                    <strong class="text-rose"><i class="fa-solid fa-bell"></i> ${escapeHtml(sos.emergency_type || 'SOS Alert')}</strong>
                    <small class="text-muted">${escapeHtml(sos.created_at || '--')}</small>
                  </div>
                  <div style="margin-top: 4px;"><strong>Audio Transcript:</strong> <em>"${escapeHtml(sos.audio_transcript || 'Emergency triggered by user')}"</em></div>
                  <div style="margin-top: 4px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                    <div><i class="fa-solid fa-location-dot text-rose"></i> ${escapeHtml(sos.location_address || 'GPS Location detected')}</div>
                    ${sos.google_maps_url ? `<a href="${sos.google_maps_url}" target="_blank" class="btn-sm btn-outline-action" style="font-size: 0.74rem;"><i class="fa-solid fa-map-location-dot"></i> View on Google Maps</a>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <!-- 7. Sugar, Heart Rate & Blood Pressure Tracker Logs -->
        <h4 class="dossier-section-title"><i class="fa-solid fa-heart-pulse text-teal"></i> 7. Sugar, Heart Rate &amp; Blood Pressure Tracker (${vitals_logs ? vitals_logs.length : 0} Readings)</h4>
        <div class="table-responsive">
          <table class="clinical-table" style="font-size: 0.84rem;">
            <thead>
              <tr>
                <th>Date / Time</th>
                <th>Blood Sugar</th>
                <th>Heart Rate</th>
                <th>Blood Pressure</th>
                <th>Alert Level</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              ${(!vitals_logs || vitals_logs.length === 0) ? '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No Sugar, Heart Rate or BP readings recorded yet.</td></tr>' :
                vitals_logs.map(v => `
                  <tr>
                    <td><small>${escapeHtml(v.recorded_at || v.log_date || '--')}</small></td>
                    <td>${v.sugar_mg_dl !== null && v.sugar_mg_dl !== undefined ? `<strong>${v.sugar_mg_dl} mg/dL</strong> <small>(${escapeHtml(v.sugar_context || '')})</small>` : '--'}</td>
                    <td>${v.heart_rate_bpm !== null && v.heart_rate_bpm !== undefined ? `<strong>${v.heart_rate_bpm} BPM</strong>` : '--'}</td>
                    <td>${v.systolic_bp !== null && v.diastolic_bp !== null ? `<strong>${v.systolic_bp}/${v.diastolic_bp} mmHg</strong>` : '--'}</td>
                    <td><span class="badge ${v.overall_alert_level === 'Critical' ? 'badge-high' : v.overall_alert_level === 'Attention' ? 'badge-mod' : 'badge-low'}">${escapeHtml(v.overall_alert_level || 'Normal')}</span></td>
                    <td><small>${escapeHtml(v.notes || '--')}</small></td>
                  </tr>
                `).join('')
              }
            </tbody>
          </table>
        </div>
      `;

      container.innerHTML = html;

    } catch (e) {
      console.error("Error fetching dossier", e);
      container.innerHTML = `<div class="toast-error" style="padding: 20px;">Network error loading dossier.</div>`;
    }
  }

  function renderAdlDomainCard(title, val, icon) {
    const isDependent = (val === 1 || val === "1" || val === "dependent" || val === "Dependent");
    const label = isDependent ? "Needs Assistance" : "Independent";
    const colorClass = isDependent ? "score-0 text-rose" : "score-2 text-emerald";
    return `
      <div class="adl-dossier-card ${colorClass}">
        <i class="fa-solid ${icon}" style="font-size: 1.1rem; margin-bottom: 6px; display: block;"></i>
        <div style="font-size: 0.78rem; font-weight: 700;">${title}</div>
        <div style="font-size: 0.74rem; font-weight: 600; margin-top: 3px;">${label}</div>
      </div>
    `;
  }

  function renderComorbidityBadges(inp) {
    if (!inp) return '<span class="dossier-chip">None Recorded</span>';
    const keys = [
      { k: 'diabetes', label: 'Diabetes' },
      { k: 'hypertension', label: 'Hypertension (High BP)' },
      { k: 'heart_disease', label: 'Heart Disease' },
      { k: 'arthritis', label: 'Arthritis (Gathiya)' },
      { k: 'stroke', label: 'Stroke / Paralysis' },
      { k: 'respiratory_disease', label: 'Respiratory (Asthma)' },
      { k: 'kidney_disease', label: 'Kidney Disease' }
    ];
    const active = keys.filter(item => Boolean(inp[item.k]));
    if (active.length === 0) return '<span class="dossier-chip text-emerald"><i class="fa-solid fa-check"></i> No Chronic Diseases Reported</span>';
    return active.map(item => `<span class="dossier-chip text-rose" style="background: rgba(239, 68, 68, 0.1);"><i class="fa-solid fa-circle-dot"></i> ${item.label}</span>`).join('');
  }


  // =========================================================================
  // 7. CLINICAL ASSESSMENT FORM & ML PREDICTOR
  // =========================================================================
  function initFormListeners() {
    // Slider Inputs
    const sliders = [
      { id: "input-age", valId: "val-age", errId: "err-age", key: "age", unit: "", min: 60, max: 120, minErrMsg: "Age cannot be below 60. Minimum age is 60 for seniors.", maxErrMsg: "Age cannot exceed 120 years." },
      { id: "input-weight", valId: "val-weight", errId: "err-weight", key: "weight_kg", unit: " kg", min: 35, max: 180, minErrMsg: "Weight cannot be below 35 kg (Geriatric clinical minimum).", maxErrMsg: "Weight cannot exceed 180 kg." },
      { id: "input-height", valId: "val-height", errId: "err-height", key: "height_cm", unit: " cm", min: 120, max: 220, minErrMsg: "Height cannot be below 120 cm (Geriatric clinical minimum).", maxErrMsg: "Height cannot exceed 220 cm." },
      { id: "input-depression", valId: "val-depression", errId: null, key: "depression_score", unit: "", min: 0, max: 15, minErrMsg: null, maxErrMsg: null },
      { id: "input-pain-level", valId: "val-pain-level", errId: "err-pain-level", key: "pain_level", unit: "", min: 1, max: 10, minErrMsg: "Pain reported: Please enter severity score between 1 and 10 (16th Mandatory Input).", maxErrMsg: "Pain severity score must be between 1 and 10." },
      { id: "input-meds", valId: "val-meds", errId: null, key: "medication_count", unit: " meds", min: 0, max: 25, minErrMsg: null, maxErrMsg: null }
    ];

    sliders.forEach(s => {
      const el = document.getElementById(s.id);
      const valEl = document.getElementById(s.valId);
      if (el && valEl) {
        const handleInput = () => {
          const raw = el.value.trim();
          if (raw === "") {
            if (s.errId) {
              if (s.key === "pain_level" && Number(state.pain_present) === 1) {
                showFieldError(s.id, s.errId, "Pain reported: Please enter severity score between 1 and 10 (16th Mandatory Input).");
              } else {
                clearFieldError(s.id, s.errId);
              }
            }
            state[s.key] = null;
            valEl.innerText = (s.key === "pain_level" && Number(state.pain_present) === 1) ? "Mandatory (1-10)" : "Not provided";
            valEl.classList.remove("badge-provided");
            el.classList.remove("field-provided");
            state._providedFields = (state._providedFields || []).filter(field => field !== s.key);
            saveAssessmentDraft();
            updateAssessmentReadiness();
            updateCalculatedUI();
            debouncedPredict();
            return;
          }

          const value = Number(raw);
          if (!Number.isFinite(value)) {
            if (s.errId) showFieldError(s.id, s.errId, "Please enter a valid number.");
            valEl.innerText = "Invalid number";
            valEl.classList.remove("badge-provided");
            state[s.key] = null;
            state._providedFields = (state._providedFields || []).filter(field => field !== s.key);
            saveAssessmentDraft();
            updateAssessmentReadiness();
            updateCalculatedUI();
            return;
          }

          // Special handling for pain_level when no pain
          if (s.key === "pain_level" && Number(state.pain_present) === 0) {
            clearFieldError(s.id, s.errId);
            state.pain_level = 0;
            valEl.innerText = "0 (No Pain)";
            valEl.classList.add("badge-provided");
            markAssessmentFieldProvided("pain_level");
            markControlProvided(el);
            updateCalculatedUI();
            debouncedPredict();
            return;
          }

          // Check lower bound
          if (s.min !== null && value < s.min) {
            if (s.errId) showFieldError(s.id, s.errId, s.minErrMsg || `Value cannot be below ${s.min}${s.unit}.`);
            valEl.innerText = `⚠️ Min ${s.min}${s.unit}`;
            valEl.classList.remove("badge-provided");
            state[s.key] = null;
            state._providedFields = (state._providedFields || []).filter(field => field !== s.key);
            saveAssessmentDraft();
            updateAssessmentReadiness();
            updateCalculatedUI();
            return;
          }

          // Check upper bound
          if (s.max !== null && value > s.max) {
            if (s.errId) showFieldError(s.id, s.errId, s.maxErrMsg || `Value cannot exceed ${s.max}${s.unit}.`);
            valEl.innerText = `⚠️ Max ${s.max}${s.unit}`;
            valEl.classList.remove("badge-provided");
            state[s.key] = null;
            state._providedFields = (state._providedFields || []).filter(field => field !== s.key);
            saveAssessmentDraft();
            updateAssessmentReadiness();
            updateCalculatedUI();
            return;
          }

          // Valid within bounds
          if (s.errId) clearFieldError(s.id, s.errId);
          state[s.key] = value;
          valEl.innerText = s.key === "pain_level" ? `${value} / 10` : `${value}${s.unit}`;
          valEl.classList.add("badge-provided");
          markAssessmentFieldProvided(s.key);
          markControlProvided(el);
          updateCalculatedUI();
          debouncedPredict();
        };

        el.addEventListener("input", handleInput);
        el.addEventListener("change", handleInput);
        el.addEventListener("blur", handleInput);
      }
    });

    // Biological Gender
    document.querySelectorAll('input[name="gender"]').forEach(r => {
      r.addEventListener("change", (e) => {
        state.gender = e.target.value;
        markControlProvided(e.target);
        const seg = e.target.closest(".segmented-control");
        if (seg) seg.classList.add("field-provided-wrap");
        markAssessmentFieldProvided("gender");
        debouncedPredict();
      });
    });

    // ADL Buttons
    document.querySelectorAll(".adl-item-card").forEach(card => {
      const domain = card.getAttribute("data-domain");
      const btns = card.querySelectorAll(".adl-btn");
      btns.forEach(btn => {
        btn.addEventListener("click", () => {
          btns.forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          card.classList.add("field-provided-wrap");
          state[domain] = parseInt(btn.getAttribute("data-score"));
          markAssessmentFieldProvided(domain);
          updateCalculatedUI();
          debouncedPredict();
        });
      });
    });

    // Hearing Impairment
    document.querySelectorAll('input[name="hearing"]').forEach(r => {
      r.addEventListener("change", (e) => {
        state.hearing_impairment = parseInt(e.target.value);
        markControlProvided(e.target);
        const seg = e.target.closest(".segmented-control");
        if (seg) seg.classList.add("field-provided-wrap");
        markAssessmentFieldProvided("hearing_impairment");
        debouncedPredict();
      });
    });

    // Pain Present
    document.querySelectorAll('input[name="pain_present"]').forEach(r => {
      r.addEventListener("change", (e) => {
        state.pain_present = parseInt(e.target.value);
        markControlProvided(e.target);
        const seg = e.target.closest(".segmented-control");
        if (seg) seg.classList.add("field-provided-wrap");
        markAssessmentFieldProvided("pain_present");
        const details = document.getElementById("pain-details-wrap");
        const otherWrap = document.getElementById("pain-other-custom-wrap");
        if (details) {
          details.style.opacity = state.pain_present ? "1" : "0.35";
          details.style.pointerEvents = state.pain_present ? "auto" : "none";
        }
        if (!state.pain_present) {
          state.pain_level = 0;
          state.pain_location = "None";
          clearFieldError("input-pain-level", "err-pain-level");
          const plInput = document.getElementById("input-pain-level");
          if (plInput) {
            plInput.value = 0;
            plInput.classList.remove("field-invalid");
          }
          const plVal = document.getElementById("val-pain-level");
          if (plVal) {
            plVal.innerText = "0 (No Pain)";
            plVal.classList.add("badge-provided");
          }
          markAssessmentFieldProvided("pain_level");
          markAssessmentFieldProvided("pain_location");
          if (otherWrap) otherWrap.classList.add("hidden");
        } else {
          // When pain is reported, pain severity level is MANDATORY (1-10)
          const plInput = document.getElementById("input-pain-level");
          const plVal = document.getElementById("val-pain-level");
          const pLvl = Number(state.pain_level);
          const hasValidPainScore = Number.isFinite(pLvl) && pLvl >= 1 && pLvl <= 10;
          if (!hasValidPainScore) {
            state.pain_level = null;
            showFieldError("input-pain-level", "err-pain-level", "Pain reported: Please enter severity score between 1 and 10 (16th Mandatory Input).");
            if (plInput) {
              plInput.value = "";
              plInput.focus();
            }
            if (plVal) {
              plVal.innerText = "Mandatory (1-10)";
              plVal.classList.remove("badge-provided");
            }
            state._providedFields = (state._providedFields || []).filter(f => f !== "pain_level");
          } else {
            clearFieldError("input-pain-level", "err-pain-level");
            if (plInput) {
              plInput.value = pLvl;
              plInput.classList.remove("field-invalid");
            }
            if (plVal) {
              plVal.innerText = `${pLvl} / 10`;
              plVal.classList.add("badge-provided");
            }
            markAssessmentFieldProvided("pain_level");
          }

          const checkedLoc = document.querySelector('input[name="pain_loc"]:checked');
          if (checkedLoc) {
            if (checkedLoc.value === "Other") {
              if (otherWrap) otherWrap.classList.remove("hidden");
              const customInput = document.getElementById("input-pain-other");
              state.pain_location = (customInput && customInput.value.trim()) || "Other";
            } else {
              if (otherWrap) otherWrap.classList.add("hidden");
              state.pain_location = checkedLoc.value;
            }
          }
        }
        updateAssessmentReadiness();
        debouncedPredict();
      });
    });

    // Pain Location Chips
    document.querySelectorAll('input[name="pain_loc"]').forEach(r => {
      r.addEventListener("change", (e) => {
        const otherWrap = document.getElementById("pain-other-custom-wrap");
        const customInput = document.getElementById("input-pain-other");
        if (e.target.value === "Other") {
          if (otherWrap) otherWrap.classList.remove("hidden");
          if (customInput) {
            customInput.focus();
            state.pain_location = customInput.value.trim() || "Other";
          } else {
            state.pain_location = "Other";
          }
        } else {
          if (otherWrap) otherWrap.classList.add("hidden");
          state.pain_location = normalizePainLocation(e.target.value);
        }
        markControlProvided(e.target);
        markAssessmentFieldProvided("pain_location");
        debouncedPredict();
      });
    });

    // Custom Pain Input (when user types painful body part for Other)
    const customPainInput = document.getElementById("input-pain-other");
    if (customPainInput) {
      customPainInput.addEventListener("input", (e) => {
        state.pain_location = e.target.value.trim() || "Other";
        if (state.pain_location !== "Other") markAssessmentFieldProvided("pain_location");
        debouncedPredict();
      });
    }

    // Comorbidities Checkboxes
    const comorbMap = {
      "comorb-hypertension": "hypertension",
      "comorb-arthritis": "arthritis",
      "comorb-diabetes": "diabetes",
      "comorb-heart": "heart_disease",
      "comorb-stroke": "stroke",
      "comorb-respiratory": "respiratory_disease",
      "comorb-kidney": "kidney_disease",
      "comorb-other": "other_chronic_condition"
    };

    Object.keys(comorbMap).forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("change", () => {
          state[comorbMap[id]] = el.checked ? 1 : 0;
          markControlProvided(el);
          diseaseStatusProvided = true;
          state.chronic_conditions_none = false;
          const noneBox = document.getElementById("comorb-none"); if (noneBox) noneBox.checked = false;
          if (id === "comorb-other") {
            const wrap = document.getElementById("other-disease-name-wrap"); if (wrap) wrap.style.display = el.checked ? "block" : "none";
          }
          markAssessmentFieldProvided("diseases");
          debouncedPredict();
        });
      }
    });

    // Explicitly record that the user has no known chronic diseases.
    const noneDiseaseBox = document.getElementById("comorb-none");
    if (noneDiseaseBox) noneDiseaseBox.addEventListener("change", () => {
      diseaseStatusProvided = true;
      state.chronic_conditions_none = noneDiseaseBox.checked;
      markControlProvided(noneDiseaseBox);
      if (noneDiseaseBox.checked) {
        ["diabetes","hypertension","heart_disease","arthritis","stroke","respiratory_disease","kidney_disease","other_chronic_condition"].forEach(k => state[k] = 0);
        Object.keys(comorbMap).forEach(id => { const cb = document.getElementById(id); if (cb) cb.checked = false; });
        state.other_disease_name = "";
        const otherInput = document.getElementById("input-other-disease-name"); if (otherInput) otherInput.value = "";
        const otherWrap = document.getElementById("other-disease-name-wrap"); if (otherWrap) otherWrap.style.display = "none";
      }
      markAssessmentFieldProvided("diseases");
      debouncedPredict();
    });
    const otherDiseaseInput = document.getElementById("input-other-disease-name");
    if (otherDiseaseInput) otherDiseaseInput.addEventListener("input", () => {
      state.other_disease_name = otherDiseaseInput.value.trim();
      state.other_chronic_condition = state.other_disease_name ? 1 : 0;
      diseaseStatusProvided = !!state.other_disease_name || diseaseStatusProvided;
      if (state.other_disease_name) markAssessmentFieldProvided("diseases");
      debouncedPredict();
    });

    // Calculate Button
    const btnPredict = document.getElementById("btn-predict");
    if (btnPredict) {
      btnPredict.addEventListener("click", () => {
        updateAssessmentReadiness();
        if (btnPredict.disabled) {
          showToast("Please complete all required health details before assessment.", "error");
          return;
        }
        if (state.age !== null && Number(state.age) < 60) {
          showToast("ElderCare AI is dedicated to seniors. Age must be 60 years or above.", "error");
          document.getElementById("input-age")?.focus();
          return;
        }
        if (state.weight_kg !== null && Number(state.weight_kg) < 35) {
          showToast("Weight must be at least 35 kg.", "error");
          document.getElementById("input-weight")?.focus();
          return;
        }
        if (state.height_cm !== null && Number(state.height_cm) < 120) {
          showToast("Height must be at least 120 cm.", "error");
          document.getElementById("input-height")?.focus();
          return;
        }
        if (Number(state.pain_present) === 1) {
          const pLvl = Number(state.pain_level);
          if (!Number.isFinite(pLvl) || pLvl < 1 || pLvl > 10) {
            showToast("Pain severity level (1-10) is mandatory when pain is reported.", "error");
            document.getElementById("input-pain-level")?.focus();
            return;
          }
        }
        assessmentSubmitted = true;
        saveAssessmentDraft();
        triggerPrediction(true);
      });
    }

    // Reset Form Button
    const btnReset = document.getElementById("btn-reset-form");
    if (btnReset) {
      btnReset.addEventListener("click", () => {
        resetAssessmentForm(false, true);
        const banner = document.getElementById("banner-assessment-completed");
        if (banner) banner.classList.add("hidden");
      });
    }

    const btnScrollIntake = document.getElementById("btn-scroll-to-intake");
    if (btnScrollIntake) {
      btnScrollIntake.addEventListener("click", () => {
        document.getElementById("voice-intake-card")?.scrollIntoView({ behavior: "smooth" });
      });
    }

    const btnViewTraj = document.getElementById("btn-view-trajectory-graph");
    if (btnViewTraj) {
      btnViewTraj.addEventListener("click", () => {
        switchTab("user-history-tab");
        setTimeout(() => {
          document.getElementById("assessment-trajectory-card")?.scrollIntoView({ behavior: "smooth" });
        }, 120);
      });
    }
  }

  function debouncedPredict() {
    // Save a draft as the user edits; never generate/show a clinical assessment
    // until the user explicitly presses Run Final Assessment.
    clearTimeout(autoSaveTimeout);
    autoSaveTimeout = setTimeout(() => {
      saveAssessmentDraft();
      updateAssessmentReadiness();
    }, 250);
  }

  function updateCalculatedUI() {
    // 1. BMI Calculation
    const bmiReady = Number.isFinite(Number(state.weight_kg)) && Number(state.weight_kg) > 0 && Number.isFinite(Number(state.height_cm)) && Number(state.height_cm) > 0;
    const hM = Number(state.height_cm) / 100.0;
    const bmi = bmiReady ? (Number(state.weight_kg) / (hM * hM)).toFixed(1) : null;
    const bmiNum = document.getElementById("live-bmi");
    const bmiCat = document.getElementById("live-bmi-category");
    const bmiPointer = document.getElementById("bmi-pointer");

    if (bmiNum && bmiCat) {
      if (!bmiReady) {
        bmiNum.innerText = "—"; bmiCat.innerText = "Awaiting details";
        bmiCat.className = "badge badge-status";
        if (bmiPointer) bmiPointer.style.left = "0%";
      } else {
      bmiNum.innerText = bmi;
      let cat = "Normal weight";
      let pos = Math.min(100, Math.max(0, ((parseFloat(bmi) - 15) / 25) * 100));
      if (bmi < 18.5) { cat = "Underweight"; bmiCat.className = "badge badge-high"; }
      else if (bmi < 25.0) { cat = "Normal weight"; bmiCat.className = "badge badge-low"; }
      else if (bmi < 30.0) { cat = "Overweight"; bmiCat.className = "badge badge-mod"; }
      else { cat = "Obese"; bmiCat.className = "badge badge-high"; }
      bmiCat.innerText = cat;
      if (bmiPointer) bmiPointer.style.left = `${pos}%`;
      }
    }

    // 2. ADL Calculation — show no score until all six domains are answered.
    const adlKeys = ["eating", "bathing", "dressing", "toileting", "moving", "walking"];
    const adlReady = adlKeys.every(k => state[k] !== null && state[k] !== undefined && Number.isFinite(Number(state[k])));
    const numDependent = adlReady ? adlKeys.reduce((sum, k) => sum + (Number(state[k]) === 1 ? 1 : 0), 0) : 0;
    const adlPct = adlReady ? (((6 - numDependent) / 6.0) * 100).toFixed(1) : null;
    let status = numDependent === 0 ? "Independent" : "Dependent";
    let statusClass = status === "Independent" ? "badge-low" : "badge-high";

    const adlVal = document.getElementById("live-adl-score");
    const adlBar = document.getElementById("live-adl-bar");
    const adlStatus = document.getElementById("live-adl-status");

    if (adlVal && adlBar && adlStatus) {
      adlVal.innerText = adlReady ? `${adlPct}%` : "Not provided";
      adlBar.style.width = adlReady ? `${adlPct}%` : "0%";
      adlStatus.innerText = adlReady ? status : "Awaiting answers";
      adlStatus.className = `badge ${adlReady ? statusClass : "badge-status"}`;
    }

    // 3. Polypharmacy Alert
    const polyAlert = document.getElementById("polypharmacy-alert");
    if (polyAlert) {
      if (state.medication_count >= 5) polyAlert.classList.remove("hidden");
      else polyAlert.classList.add("hidden");
    }
  }

  async function triggerPrediction(manualClick = false) {
    try {
      triggerAutoSaveIndicator(true);
      const payload = { ...state };
      const currentUserId = (state.currentUser && state.currentUser.id) ? state.currentUser.id : 1;
      payload.user_id = currentUserId;

      // Default optional supplementary vitals if not provided so prediction never breaks
      if (payload.weight_kg === null || payload.weight_kg === undefined || payload.weight_kg === "") payload.weight_kg = 60.0;
      if (payload.height_cm === null || payload.height_cm === undefined || payload.height_cm === "") payload.height_cm = 160.0;
      if (payload.depression_score === null || payload.depression_score === undefined || payload.depression_score === "") payload.depression_score = 2.0;
      if (payload.hearing_impairment === null || payload.hearing_impairment === undefined) payload.hearing_impairment = 0;

      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      triggerAutoSaveIndicator(false);

      if (json.success && json.data) {
        state.lastPrediction = json.data;

        // Reveal active results container & hide zero-state cards immediately
        const zeroStateEl = document.getElementById("results-zero-state");
        const activeContainerEl = document.getElementById("results-active-container");
        const cycleZeroEl = document.getElementById("cycle-zero-state");
        const cycleActiveEl = document.getElementById("cycle-active-container");
        if (zeroStateEl) zeroStateEl.classList.add("hidden");
        if (activeContainerEl) activeContainerEl.classList.remove("hidden");
        if (cycleZeroEl) cycleZeroEl.classList.add("hidden");
        if (cycleActiveEl) cycleActiveEl.classList.remove("hidden");

        renderPredictionResults(json.data);

        // Update profile vitals snapshot right away
        updateProfileVitalsSnapshot(
          json.data.calculated_metrics?.adl_score,
          json.data.predictions?.health_status_score ?? json.data.predictions?.health_score,
          json.data.predictions?.health_risk_category,
          state.currentUser?.blood_group || "O+"
        );

        // Snapshot of this assessment's exact inputs BEFORE resetting form!
        const inputSnapshot = {
          age: (state.age !== null && state.age !== undefined && state.age !== "") ? Number(state.age) : 75,
          gender: state.gender || 'F',
          weight_kg: (state.weight_kg !== null && state.weight_kg !== undefined && state.weight_kg !== "") ? Number(state.weight_kg) : 60.0,
          height_cm: (state.height_cm !== null && state.height_cm !== undefined && state.height_cm !== "") ? Number(state.height_cm) : 160.0,
          eating: (state.eating !== null && state.eating !== undefined) ? state.eating : 0,
          bathing: (state.bathing !== null && state.bathing !== undefined) ? state.bathing : 0,
          dressing: (state.dressing !== null && state.dressing !== undefined) ? state.dressing : 0,
          toileting: (state.toileting !== null && state.toileting !== undefined) ? state.toileting : 0,
          moving: (state.moving !== null && state.moving !== undefined) ? state.moving : 0,
          walking: (state.walking !== null && state.walking !== undefined) ? state.walking : 0,
          hearing_impairment: state.hearing_impairment ? 1 : 0,
          depression_score: (state.depression_score !== null && state.depression_score !== undefined && state.depression_score !== "") ? Number(state.depression_score) : 2.0,
          pain_present: (state.pain_present !== null && state.pain_present !== undefined) ? Number(state.pain_present) : 0,
          pain_level: (state.pain_level !== null && state.pain_level !== undefined && state.pain_level !== "") ? Number(state.pain_level) : 0,
          pain_location: state.pain_location || "None",
          medication_count: (state.medication_count !== null && state.medication_count !== undefined && state.medication_count !== "") ? Number(state.medication_count) : 3,
          diabetes: state.diabetes ? 1 : 0,
          hypertension: state.hypertension ? 1 : 0,
          heart_disease: state.heart_disease ? 1 : 0,
          arthritis: state.arthritis ? 1 : 0,
          stroke: state.stroke ? 1 : 0,
          respiratory_disease: state.respiratory_disease ? 1 : 0,
          kidney_disease: state.kidney_disease ? 1 : 0,
          other_chronic_condition: state.other_chronic_condition ? 1 : 0,
          other_disease_name: state.other_disease_name || "",
          patient_name: state.currentUser?.full_name || "Elder Resident",
          blood_group: state.currentUser?.blood_group || "O+",
          emergency_contact: state.currentUser?.emergency_contact || "+91 98123 45678 (Family / Kin)"
        };

        const savedId = json.saved_assessment_id || Date.now();
        const assessmentRecord = {
          id: savedId,
          user_id: currentUserId,
          full_name: state.currentUser?.full_name || "Elder Resident",
          created_at: new Date().toISOString(),
          assessment_data: inputSnapshot,
          input_data: inputSnapshot,
          input: inputSnapshot,
          prediction_results: json.data,
          result: json.data,
          risk_category: json.data.predictions?.health_risk_category || "Moderate",
          health_score: json.data.predictions?.health_status_score ?? json.data.predictions?.health_score ?? 70,
          adl_score: json.data.calculated_metrics?.adl_score !== undefined ? json.data.calculated_metrics.adl_score : 100,
          adl_status: json.data.calculated_metrics?.adl_status || "Independent",
          care_tier: json.data.care_plan?.tier_badge || json.data.predictions?.care_requirement || "Standard Care",
          recommendations: state.currentRecommendations || []
        };

        // Set as active completed assessment
        state.lastCompletedAssessment = assessmentRecord;
        state.activeViewingAssessment = assessmentRecord;

        // IMMEDIATELY generate & populate the Clinical Care Sheet for this assessment!
        populatePrintSheet(assessmentRecord);

        // Save to local storage cache as well
        try {
          const userKey = `elderhealth_completed_assessments_user_${currentUserId}`;
          const history = JSON.parse(localStorage.getItem(userKey) || "[]");
          const filteredHist = history.filter(h => String(h.id) !== String(savedId));
          filteredHist.unshift(assessmentRecord);
          localStorage.setItem(userKey, JSON.stringify(filteredHist.slice(0, 50)));

          if (!window.cachedUserAssessments) window.cachedUserAssessments = [];
          window.cachedUserAssessments = window.cachedUserAssessments.filter(h => String(h.id) !== String(savedId));
          window.cachedUserAssessments.unshift(assessmentRecord);
        } catch (e) {
          console.warn("Could not write assessment to local storage", e);
        }

        // Once the assessment runs and is saved to history, clear the draft for this user
        localStorage.removeItem(getAssessmentDraftKey(currentUserId));
        try { localStorage.removeItem("elderhealth_assessment_draft_v2"); } catch (e) {}

        // Refresh the user history table right away!
        loadUserAssessmentsHistory(currentUserId);

        if (manualClick) {
          // Clear the form fields, badges, and voice inputs so user follows the exact same procedure for a new assessment
          resetAssessmentForm(true, false);

          const banner = document.getElementById("banner-assessment-completed");
          if (banner) banner.classList.remove("hidden");
          showToast("Assessment complete & Clinical Care Sheet generated! Saved to History.", "success");
        }
      }
    } catch (e) {
      triggerAutoSaveIndicator(false);
      console.warn("Prediction error", e);
    }
  }

  function triggerAutoSaveIndicator(isSaving) {
    const pill = document.getElementById("autosave-status-pill");
    const text = document.getElementById("autosave-text");
    if (!pill || !text) return;
    if (isSaving) {
      pill.classList.add("saving");
      pill.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-amber"></i> <span id="autosave-text">Syncing...</span>`;
    } else {
      pill.classList.remove("saving");
      pill.innerHTML = `<i class="fa-solid fa-circle-check text-emerald"></i> <span id="autosave-text">Auto-Saved</span>`;
    }
  }

  // Risk Predictor, 3-Zone Risk Spectrum (0%-25% Low=Green, 26%-65% Mod=Yellow, 66%-100% High=Red), and Explanation
  function renderRiskPredictorDetails(data, isHi) {
    if (!data || !data.predictions) return;
    const { predictions, care_plan } = data;
    const healthScore = parseFloat(predictions.health_status_score != null ? predictions.health_status_score : 64.8);
    const riskCat = predictions.health_risk_category || "Moderate";

    // 1. Calculate Clinical Risk Percentage (0% to 100% Risk, where 0-25% is Low Risk):
    // Risk % directly complements Health Status Score (Risk = 100 - HealthScore)
    let riskScoreVal = Math.round((100 - healthScore) * 10) / 10;
    if (riskCat === "Low") {
      riskScoreVal = Math.min(24.0, Math.max(2.0, riskScoreVal));
    } else if (riskCat === "High") {
      riskScoreVal = Math.max(68.0, Math.min(98.0, riskScoreVal));
    } else {
      riskScoreVal = Math.min(64.0, Math.max(27.0, riskScoreVal));
    }

    // Natural 3-Zone Clinical Risk Scale:
    // 0% - 25%   : Green (#10b981) -> Low Risk (Tier 1: Independent Wellness)
    // 26% - 65%  : Yellow (#f59e0b) -> Moderate Risk (Tier 2: Assisted Daily Living)
    // 66% - 100% : Red (#ef4444) -> High Risk (Tier 3: Intensive Skilled Nursing)
    let zoneKey, zoneColor, zoneNameEn, zoneNameHi, zoneRange, zoneClass;
    if (riskCat === "Low" || (!riskCat && riskScoreVal <= 25)) {
      zoneKey = "Low";
      zoneColor = "#10b981"; // Emerald Green
      zoneNameEn = "Low Risk (Green Zone)";
      zoneNameHi = "कम जोखिम (हरा ज़ोन)";
      zoneRange = "0% – 25%";
      zoneClass = "green";
    } else if (riskCat === "High" || (!riskCat && riskScoreVal > 65)) {
      zoneKey = "High";
      zoneColor = "#ef4444"; // Red
      zoneNameEn = "High Risk (Red Zone)";
      zoneNameHi = "उच्च जोखिम (लाल ज़ोन)";
      zoneRange = "66% – 100%";
      zoneClass = "red";
    } else {
      zoneKey = "Moderate";
      zoneColor = "#f59e0b"; // Yellow
      zoneNameEn = "Moderate Risk (Yellow Zone)";
      zoneNameHi = "मध्यम जोखिम (पीला ज़ोन)";
      zoneRange = "26% – 65%";
      zoneClass = "yellow";
    }

    // 1. Health Index Dial & Score Number
    // Shows Senior Health & Wellness Index (0-100)
    const scoreNum = document.getElementById("res-health-score");
    const dialCircle = document.getElementById("score-dial-progress");
    if (scoreNum && dialCircle) {
      scoreNum.innerText = healthScore;
      scoreNum.style.color = zoneColor;
      const circumference = 2 * Math.PI * 42; // r=42
      const clampedHealth = Math.min(100, Math.max(0, healthScore));
      const offset = circumference - (clampedHealth / 100.0) * circumference;
      dialCircle.style.strokeDashoffset = offset;
      dialCircle.style.stroke = zoneColor;
    }

    const zoneTagDot = document.getElementById("health-index-zone-dot");
    const zoneTagLabel = document.getElementById("health-index-zone-label");
    if (zoneTagDot) zoneTagDot.style.backgroundColor = zoneColor;
    if (zoneTagLabel) {
      zoneTagLabel.innerText = isHi 
        ? `${zoneNameHi} (${zoneRange} जोखिम)` 
        : `${zoneNameEn} (${zoneRange} Risk)`;
    }

    // 2. Risk Hero Category, Badge & Subtitle
    const badge = document.getElementById("res-risk-badge");
    const catEl = document.getElementById("res-risk-category");
    const descEl = document.getElementById("res-risk-desc");
    if (badge) {
      badge.innerText = isHi 
        ? (zoneKey === "High" ? "उच्च जोखिम (High Risk)" : (zoneKey === "Moderate" ? "मध्यम जोखिम (Moderate Risk)" : "कम जोखिम (Low Risk)"))
        : `${zoneKey} Risk Tier`;
      badge.className = `badge ${zoneKey === "High" ? "badge-high" : (zoneKey === "Moderate" ? "badge-mod" : "badge-low")}`;
    }
    if (catEl) {
      catEl.innerText = isHi
        ? (zoneKey === "High" ? "उच्च स्वास्थ्य जोखिम (High Health Risk)" : (zoneKey === "Moderate" ? "मध्यम स्वास्थ्य जोखिम (Moderate Health Risk)" : "कम स्वास्थ्य जोखिम (Low Health Risk)"))
        : `${zoneKey} Health Risk`;
    }
    if (descEl) {
      if (zoneKey === "Low") {
        descEl.innerText = isHi
          ? "दैनिक जीवन में पूर्ण आत्मनिर्भरता और नियमित रोकथाम संबंधी स्वास्थ्य निगरानी।"
          : "Optimal independent functional status with preventative routine wellness monitoring.";
      } else if (zoneKey === "Moderate") {
        descEl.innerText = isHi
          ? "दैनिक जीवन में कुछ सहायता की आवश्यकता और अस्पताल में भर्ती से बचाव के लिए क्लिनिकल निगरानी।"
          : "Functional ADL assistance required with structured clinical monitoring to prevent hospitalizations.";
      } else {
        descEl.innerText = isHi
          ? "दैनिक कार्यों में पूर्ण देखभालकर्ता सहायता और निरंतर गहन क्लिनिकल निगरानी अनिवार्य।"
          : "Intensive skilled clinical monitoring and dedicated full-time caregiver assistance required.";
      }
    }

    // 3. Spectrum Pointer Pin position and user tag
    // Pin points to exact Risk % (e.g. 16% for Low Risk)
    const clampedRisk = Math.max(0, Math.min(100, riskScoreVal));
    const pin = document.getElementById("spectrum-marker-pin");
    const pinBubble = document.getElementById("pin-bubble-text");
    if (pin) pin.style.left = `${clampedRisk}%`;
    if (pinBubble) {
      pinBubble.innerText = `${clampedRisk}%`;
      pinBubble.style.borderColor = zoneColor;
    }

    const userScoreTag = document.getElementById("spectrum-user-score-val");
    const userZoneTag = document.getElementById("spectrum-user-zone-name");
    if (userScoreTag) userScoreTag.innerText = `${clampedRisk}%`;
    if (userZoneTag) {
      userZoneTag.innerText = isHi ? `${zoneNameHi}` : `${zoneNameEn}`;
      userZoneTag.style.color = zoneColor;
    }

    // Spectrum Active Segments (Track: 0-25% Green Low, 26-65% Yellow Mod, 66-100% Red High)
    const segLow = document.getElementById("spectrum-seg-low");
    const segMod = document.getElementById("spectrum-seg-mod");
    const segHigh = document.getElementById("spectrum-seg-high");
    if (segLow) segLow.classList.toggle("active", zoneKey === "Low");
    if (segMod) segMod.classList.toggle("active", zoneKey === "Moderate");
    if (segHigh) segHigh.classList.toggle("active", zoneKey === "High");

    // 4. Clinical Explanation ("You lie in this type of risk and what does it mean")
    const statementBox = document.getElementById("exp-statement-box");
    const youLieInText = document.getElementById("exp-you-lie-in-text");
    const meaningBody = document.getElementById("exp-meaning-body");

    if (statementBox) {
      statementBox.className = `exp-statement-box tier-${zoneClass}`;
    }

    if (youLieInText) {
      if (isHi) {
        youLieInText.innerHTML = `आप अपने नैदानिक मूल्यांकन के अनुसार <strong>${zoneNameHi} (${zoneRange})</strong> में आते हैं। आपका अनुमानित जोखिम इंडेक्स <strong>${riskScoreVal}%</strong> है (समग्र स्वास्थ्य स्कोर: <strong>${healthScore}/100</strong>)।`;
      } else {
        youLieInText.innerHTML = `You lie in the <strong>${zoneNameEn} tier (${zoneRange})</strong> based on your clinical assessment. Your estimated clinical risk index is <strong>${riskScoreVal}%</strong> (Overall Health Index: <strong>${healthScore}/100</strong>).`;
      }
    }

    if (meaningBody) {
      if (zoneKey === "Low") {
        meaningBody.innerText = isHi
          ? "कम जोखिम (Low Risk: 0% – 25% जोखिम) का अर्थ है कि आपकी शारीरिक आत्मनिर्भरता मजबूत है और आपके सभी महत्वपूर्ण स्वास्थ्य मानक (ब्लड प्रेशर, पल्स, शुगर) सामान्य सीमा में हैं। आपको दैनिक कार्यों में न्यूनतम बाहरी सहायता की आवश्यकता है। नियमित सैर, संतुलित आहार और समय पर स्वास्थ्य जांच से आप पूर्णतः स्वस्थ रह सकते हैं।"
          : "A Low Risk classification (0% – 25% Risk Index) indicates that your functional independence is strong and clinical vulnerability is minimal. You require minimal external assistance for daily activities. Routine preventative checkups, light daily physical activity (e.g. 20-minute walk), and staying well-hydrated will maintain your optimal health.";
      } else if (zoneKey === "Moderate") {
        meaningBody.innerText = isHi
          ? "मध्यम जोखिम (Moderate Risk: 26% – 65% जोखिम) का अर्थ है कि आपको दैनिक जीवन की कुछ गतिविधियों (जैसे चलने-फिरने, नियमित दवा समय पर लेने, या ब्लड प्रेशर/शुगर निगरानी) में सहायता की आवश्यकता है। हालांकि यह कोई आपातकालीन स्थिति नहीं है, लेकिन स्थिति को बिगड़ने और अस्पताल जाने से रोकने के लिए नियमित नर्सिंग समीक्षा व गिर-पड़ने से बचाव आवश्यक है।"
          : "A Moderate Risk classification (26% – 65% Risk Index) indicates that you need structured daily assistance with certain Activities of Daily Living (ADLs) such as mobility support, medication management, or scheduled vitals tracking. While not an acute emergency, structured weekly oversight and fall precautions are advised to prevent clinical escalation.";
      } else {
        meaningBody.innerText = isHi
          ? "उच्च जोखिम (High Risk: 66% – 100% जोखिम) का अर्थ है कि स्वास्थ्य में गंभीर संवेदनशीलता है, जिसके कारण दैनिक कार्यों में पूर्ण देखभालकर्ता सहायता (8-16+ घंटे) और डॉक्टर की निरंतर निगरानी अनिवार्य है। वाइटल्स में अचानक बदलाव या गिरने का जोखिम अधिक रहता है, अतः तत्काल चिकित्सकीय परामर्श और सुरक्षा व्यवस्था जरूरी है।"
          : "A High Risk classification (66% – 100% Risk Index) indicates significant clinical vulnerability requiring intensive clinical surveillance and dedicated caregiver assistance (8–16+ hours/day). Frequent vitals monitoring (blood pressure, glucose, oxygenation), strict fall precautions, and rapid physician consultation are crucial to maintain safety.";
      }
    }
  }

  function updateRiskPredictorCardLanguage(lang) {
    const isHi = (lang === "hi-IN" || lang === "hi");
    
    // Header labels
    const predTitle = document.getElementById("lbl-risk-predictor-title");
    const predCaption = document.getElementById("lbl-risk-predictor-caption");
    const predBadge = document.getElementById("lbl-risk-predictor-badge");
    const statusLabel = document.getElementById("lbl-risk-status-label");
    const leadLabel = document.getElementById("lbl-assessed-category-lead");
    const specTitle = document.getElementById("lbl-spectrum-title");

    if (predTitle) predTitle.innerText = isHi ? "रिस्क प्रिडिक्टर (Risk Predictor)" : "Risk Predictor";
    if (predCaption) predCaption.innerText = isHi ? "समग्र स्वास्थ्य जोखिम एवं वाइटल्स श्रेणी वर्गीकरण" : "Comprehensive Health Risk & Vitals Tier Classification";
    if (predBadge) predBadge.innerText = isHi ? "एआई क्लिनिकल इंजन" : "AI CLINICAL ENGINE";
    if (statusLabel) statusLabel.innerText = isHi ? "निर्धारित जोखिम श्रेणी:" : "Assessed Risk Tier";
    if (leadLabel) leadLabel.innerText = isHi ? "क्लिनिकल मूल्यांकन परिणाम वर्गीकरण:" : "Clinical Assessment Result:";
    if (specTitle) specTitle.innerHTML = `<i class="fa-solid fa-gauge-high"></i> ${isHi ? "क्लिनिकल जोखिम स्पेक्ट्रम: रंग पैमाना" : "Clinical Risk Spectrum: Color Scale"}`;

    // Spectrum segment labels
    const segLow = document.getElementById("lbl-seg-low");
    const segMod = document.getElementById("lbl-seg-mod");
    const segHigh = document.getElementById("lbl-seg-high");
    if (segLow) segLow.innerText = isHi ? "कम जोखिम (हरा)" : "Low Risk (Green)";
    if (segMod) segMod.innerText = isHi ? "मध्यम जोखिम (पीला)" : "Moderate Risk (Yellow)";
    if (segHigh) segHigh.innerText = isHi ? "उच्च जोखिम (लाल)" : "High Risk (Red)";

    // Explanation card headers
    const expHeading = document.getElementById("exp-heading-text");
    const expSub = document.getElementById("exp-subheading-text");
    const expMeaningTitle = document.getElementById("exp-col-meaning-title");

    if (expHeading) expHeading.innerText = isHi ? "जोखिम वर्गीकरण और आपके लिए इसका क्या अर्थ है" : "Risk Classification & What It Means For You";
    if (expSub) expSub.innerText = isHi ? "आपकी स्वास्थ्य स्थिति का क्लिनिकल विवरण" : "Clinical interpretation of your assessed health tier";
    if (expMeaningTitle) expMeaningTitle.innerHTML = `<i class="fa-solid fa-stethoscope"></i> ${isHi ? "इस जोखिम का क्या अर्थ है?" : "What Does This Risk Mean?"}`;

    // Re-render assessment details if we have active or cached prediction data
    if (window._currentPredictionData) {
      renderRiskPredictorDetails(window._currentPredictionData, isHi);
    }
  }

  function renderPredictionResults(data) {
    window._currentPredictionData = data;
    const isHi = (currentAppLanguage === "hi-IN" || currentAppLanguage === "hi");
    const { predictions, explainability, care_plan } = data;

    // Render Risk Predictor details, Color Spectrum bar, dial coloring, and explanation
    renderRiskPredictorDetails(data, isHi);

    // Synchronize Profile Vitals Snapshot (Last ADL Score, Health Index, Risk Tier)
    const latestAdl = data.calculated_metrics?.adl_score;
    const latestScore = data.predictions?.health_status_score;
    const latestRisk = data.predictions?.health_risk_category;
    const currentBlood = document.getElementById("prof-blood")?.value || state.currentUser?.blood_group || "O+";
    updateProfileVitalsSnapshot(latestAdl, latestScore, latestRisk, currentBlood);

    // Class Probabilities
    const probs = predictions.health_risk_probabilities || {};
    const lowPct = Math.round((probs.Low || 0.25) * 100);
    const modPct = Math.round((probs.Moderate || 0.65) * 100);
    const highPct = Math.round((probs.High || 0.10) * 100);

    const barLow = document.getElementById("prob-bar-low");
    const barMod = document.getElementById("prob-bar-mod");
    const barHigh = document.getElementById("prob-bar-high");
    if (barLow) barLow.style.width = `${lowPct}%`;
    if (barMod) barMod.style.width = `${modPct}%`;
    if (barHigh) barHigh.style.width = `${highPct}%`;

    document.getElementById("prob-pct-low").innerText = `${lowPct}%`;
    document.getElementById("prob-pct-mod").innerText = `${modPct}%`;
    document.getElementById("prob-pct-high").innerText = `${highPct}%`;

    // Recommended Care Requirement Tier & Directives Card (Enhanced)
    const effectiveRisk = predictions.health_risk_category || (care_plan && care_plan.tier_code === "TIER-I" ? "Low" : (care_plan && care_plan.tier_code === "TIER-III" ? "High" : "Moderate"));

    const tierTitleEl = document.getElementById("res-care-tier");
    if (tierTitleEl) {
      if (effectiveRisk === "Low") {
        tierTitleEl.innerText = predictions.care_requirement || "Basic preventive care and routine monitoring";
      } else if (effectiveRisk === "High") {
        tierTitleEl.innerText = predictions.care_requirement || "High-level assistance and frequent monitoring";
      } else {
        tierTitleEl.innerText = predictions.care_requirement || "Assistance with daily activities and regular monitoring";
      }
    }

    const tierBadgeEl = document.getElementById("res-tier-badge");
    if (tierBadgeEl) {
      const badgeText = (effectiveRisk === "Low") ? (care_plan?.tier_badge || "Tier 1: Independent Wellness Maintenance")
        : ((effectiveRisk === "High") ? (care_plan?.tier_badge || "Tier 3: Intensive Skilled Nursing")
        : (care_plan?.tier_badge || "Tier 2: Intermediate Assisted Support"));
      const badgeColor = (effectiveRisk === "Low") ? "emerald" : ((effectiveRisk === "High") ? "rose" : "amber");
      tierBadgeEl.innerHTML = `<i class="fa-solid fa-shield-heart"></i> ${escapeHtml(badgeText)}`;
      tierBadgeEl.className = `care-tier-pill-badge tier-${badgeColor}`;
    }

    const tierCodeEl = document.getElementById("res-tier-code");
    if (tierCodeEl) {
      const codeText = (effectiveRisk === "Low") ? "TIER-I" : ((effectiveRisk === "High") ? "TIER-III" : "TIER-II");
      tierCodeEl.innerText = `${codeText} CLASSIFICATION`;
    }

    const rationaleEl = document.getElementById("res-clinical-rationale");
    if (rationaleEl) {
      rationaleEl.innerText = care_plan.clinical_rationale || "Formulated according to Katz ADL functional score, clinical comorbidity profile, and surveillance requirements.";
    }

    // 3-Tier Spectrum Bar active state
    ["spec-tier-1", "spec-tier-2", "spec-tier-3"].forEach(id => {
      const seg = document.getElementById(id);
      if (seg) seg.classList.remove("active");
    });
    const activeTierId = (effectiveRisk === "Low" || (care_plan && care_plan.tier_code === "TIER-I")) ? "spec-tier-1" : ((effectiveRisk === "High" || (care_plan && care_plan.tier_code === "TIER-III")) ? "spec-tier-3" : "spec-tier-2");
    const activeSeg = document.getElementById(activeTierId);
    if (activeSeg) activeSeg.classList.add("active");

    // 4 Care Pillars
    const freqEl = document.getElementById("res-monitoring-freq");
    if (freqEl) freqEl.innerHTML = `<i class="fa-regular fa-clock"></i> ${escapeHtml(care_plan.monitoring_frequency || 'Semi-weekly check-ins')}`;

    const nurseEl = document.getElementById("res-nurse-interval");
    if (nurseEl) nurseEl.innerHTML = `<i class="fa-solid fa-user-nurse"></i> ${escapeHtml(care_plan.nursing_schedule || 'Monthly clinical review')}`;

    const fallEl = document.getElementById("res-fall-precaution");
    if (fallEl) fallEl.innerHTML = `<i class="fa-solid fa-person-falling"></i> Fall: ${escapeHtml(care_plan.fall_precaution_level || 'Moderate')}`;

    const hoursEl = document.getElementById("res-caregiver-hours");
    if (hoursEl) hoursEl.innerText = care_plan.caregiver_hours || "4 - 8 Hours/Day (Structured Daily Assistance)";

    const skillEl = document.getElementById("res-caregiver-skill");
    if (skillEl) skillEl.innerHTML = `<i class="fa-solid fa-certificate text-emerald"></i> ${escapeHtml(care_plan.caregiver_skill || 'Certified Aide / Trained Family')}`;

    // Clinical Vital Targets
    const vt = care_plan.vital_targets || {};
    const bpEl = document.getElementById("res-target-bp");
    if (bpEl) bpEl.innerText = vt.blood_pressure || "< 130/80 mmHg";

    const gluEl = document.getElementById("res-target-glucose");
    if (gluEl) gluEl.innerText = vt.fasting_glucose || "80 - 130 mg/dL";

    const painTargetEl = document.getElementById("res-target-pain");
    if (painTargetEl) painTargetEl.innerText = vt.pain_target || "Score ≤ 2.0 / 10";

    const hydEl = document.getElementById("res-target-hydration");
    if (hydEl) hydEl.innerText = vt.hydration_target || "1.8 - 2.2 Liters";

    // Resilience Radar Chart
    renderRadarChart(explainability.risk_radar_dimensions);

    // Enhanced Explainable AI (Quantified Drivers, Protective Assets, Force Balance Meter, Counterfactual Simulator)
    renderExplainableAI(explainability, data.predictions);

    // Care Protocols
    const adlUl = document.getElementById("adl-protocols-list");
    const clinUl = document.getElementById("clinical-recs-list");
    const emergUl = document.getElementById("emergency-triggers-list");

    if (adlUl) adlUl.innerHTML = (care_plan.adl_action_items || []).map(a => `<li>${escapeHtml(a)}</li>`).join("");
    if (clinUl) clinUl.innerHTML = (care_plan.clinical_care_actions || []).map(c => `<li>${escapeHtml(c)}</li>`).join("");
    if (emergUl) emergUl.innerHTML = (care_plan.emergency_escalation_triggers || []).map(e => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(e)}</li>`).join("");

    // Condition-Based Activity Recommendations
    fetchAndRenderConditionRecommendations(data);

    // Standard 800-Resident Cohort Benchmark Comparison
    loadCohortBenchmarkComparison(data);

    // Sync 7-Day Health Improvement Cycle
    loadSevenDayCycleData();
  }

  const DEFAULT_6_AXIS_DIMENSIONS = {
    "ADL Functional Capacity": 83.3,
    "Cognitive Acuity & Alertness": 75.0,
    "Emotional & Mood Balance": 73.3,
    "Comorbidity Resilience": 75.0,
    "Pain Comfort Index": 70.0,
    "Pharmacological Safety": 70.0
  };

  function renderRadarChart(dims) {
    const canvas = document.getElementById("risk-radar-chart");
    if (!canvas) return;

    if (typeof Chart === "undefined") {
      setTimeout(() => renderRadarChart(dims), 200);
      return;
    }

    // Always guarantee all 6 clinical resilience dimensions
    const effectiveDims = {};
    const baseSource = (dims && typeof dims === "object" && Object.keys(dims).length > 0) ? dims : DEFAULT_6_AXIS_DIMENSIONS;

    // 1. ADL Capacity
    effectiveDims["ADL Functional Capacity"] = baseSource["ADL Functional Capacity"] !== undefined 
      ? Number(baseSource["ADL Functional Capacity"]) 
      : 83.3;

    // 2. Cognitive Acuity
    if (baseSource["Cognitive Acuity & Alertness"] !== undefined) {
      effectiveDims["Cognitive Acuity & Alertness"] = Number(baseSource["Cognitive Acuity & Alertness"]);
    } else if (baseSource["Cognitive Resilience"] !== undefined) {
      effectiveDims["Cognitive Acuity & Alertness"] = Number(baseSource["Cognitive Resilience"]);
    } else {
      const cog = (state.cognition_score !== null && state.cognition_score !== undefined) ? Number(state.cognition_score) : 75.0;
      effectiveDims["Cognitive Acuity & Alertness"] = Math.round(Math.max(0, Math.min(100, cog)));
    }

    // 3. Emotional & Mood
    effectiveDims["Emotional & Mood Balance"] = baseSource["Emotional & Mood Balance"] !== undefined 
      ? Number(baseSource["Emotional & Mood Balance"]) 
      : 73.3;

    // 4. Comorbidity Resilience
    effectiveDims["Comorbidity Resilience"] = baseSource["Comorbidity Resilience"] !== undefined 
      ? Number(baseSource["Comorbidity Resilience"]) 
      : 75.0;

    // 5. Pain Comfort
    effectiveDims["Pain Comfort Index"] = baseSource["Pain Comfort Index"] !== undefined 
      ? Number(baseSource["Pain Comfort Index"]) 
      : 70.0;

    // 6. Pharmacological Safety
    effectiveDims["Pharmacological Safety"] = baseSource["Pharmacological Safety"] !== undefined 
      ? Number(baseSource["Pharmacological Safety"]) 
      : 70.0;

    const labels = Object.keys(effectiveDims);
    const values = Object.values(effectiveDims);
    const isDark = document.body.classList.contains("theme-dark");

    const textColor = isDark ? "#a7f3d0" : "#134e4a";
    const gridColor = isDark ? "rgba(255, 255, 255, 0.15)" : "rgba(19, 78, 74, 0.15)";
    const chartColor = isDark ? "#34d399" : "#0d9488";
    const fillColor = isDark ? "rgba(52, 211, 153, 0.3)" : "rgba(13, 148, 136, 0.22)";
    const pointColor = isDark ? "#10b981" : "#0f766e";

    if (radarChartInstance) {
      try {
        radarChartInstance.destroy();
      } catch (err) {
        console.warn("Notice: destroyed previous radarChartInstance", err);
      }
      radarChartInstance = null;
    }

    // Force canvas display style and dimensions
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";

    radarChartInstance = new Chart(canvas, {
      type: "radar",
      data: {
        labels: labels,
        datasets: [{
          label: "Geriatric Resilience Index (0-100)",
          data: values,
          backgroundColor: fillColor,
          borderColor: chartColor,
          pointBackgroundColor: pointColor,
          pointBorderColor: "#ffffff",
          pointHoverBackgroundColor: "#ffffff",
          pointHoverBorderColor: chartColor,
          borderWidth: 2.5,
          pointRadius: 4.5,
          pointHoverRadius: 6.5
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: {
          duration: 350
        },
        scales: {
          r: {
            min: 0,
            max: 100,
            ticks: {
              stepSize: 20,
              display: true,
              color: isDark ? "rgba(255, 255, 255, 0.45)" : "rgba(19, 78, 74, 0.45)",
              backdropColor: "transparent",
              font: { size: 9, family: "'Plus Jakarta Sans', sans-serif" }
            },
            grid: { color: gridColor },
            angleLines: { color: gridColor },
            pointLabels: {
              color: textColor,
              font: { family: "'Plus Jakarta Sans', sans-serif", size: 11, weight: "700" }
            }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => ` Resilience Capacity: ${ctx.raw} / 100`
            }
          }
        }
      }
    });

    // Dynamically update clinical interpretation and explanation below the 6-axis graph
    updateRadarExplanation(effectiveDims);
  }

  function updateRadarExplanation(dims) {
    const box = document.getElementById("radar-explanation-box");
    if (!box || !dims) return;

    const entries = Object.entries(dims);
    if (entries.length === 0) return;

    // Calculate Average Resilience Score across all 6 axes
    const sum = entries.reduce((acc, [, val]) => acc + Number(val || 0), 0);
    const avg = Math.round(sum / entries.length);

    // Identify Strongest Pillar and Weakest Priority Domain
    const sorted = [...entries].sort((a, b) => Number(b[1]) - Number(a[1]));
    const strongest = sorted[0];
    const weakest = sorted[sorted.length - 1];

    // Status Badge & Narrative Text
    const badgeEl = document.getElementById("radar-overall-resilience-badge");
    const summaryEl = document.getElementById("radar-summary-text");

    let statusText = "High Overall Resilience";
    let statusClass = "badge-resilience-status";
    let iconHtml = '<i class="fa-solid fa-circle-check text-emerald"></i>';
    let summaryText = "";

    if (avg >= 75) {
      statusText = `Robust Resilience (${avg}% Avg)`;
      statusClass = "badge-resilience-status";
      iconHtml = '<i class="fa-solid fa-circle-check text-emerald"></i>';
      summaryText = `Overall geriatric resilience is robust (${avg}/100 average). Graph outer boundary tak faila hua hai jo patient ki strong biological reserve aur high independence ko reflect karta hai.`;
    } else if (avg >= 50) {
      statusText = `Moderate Resilience (${avg}% Avg)`;
      statusClass = "badge-resilience-status status-mod";
      iconHtml = '<i class="fa-solid fa-triangle-exclamation text-amber"></i>';
      summaryText = `Resilience capacity is moderately compromised (${avg}/100 average). Graph ke andar jhukne wale (indented) points un specific kshetron ko darshate hain jahan caregiver surveillance aur routine clinical care ki zaroorat hai.`;
    } else {
      statusText = `High Vulnerability (${avg}% Avg)`;
      statusClass = "badge-resilience-status status-low";
      iconHtml = '<i class="fa-solid fa-circle-exclamation text-rose"></i>';
      summaryText = `Severe physiological capacity deficit detected (${avg}/100 average). Graph shrinked/contracted hai jo acute frailty hazard ko dikhata hai; patient ko intensive nursing oversight aur fall safeguards anivarya hain.`;
    }

    if (badgeEl) {
      badgeEl.className = statusClass;
      badgeEl.innerHTML = `${iconHtml} ${statusText}`;
    }
    if (summaryEl) {
      summaryEl.innerText = summaryText;
    }

    // Strongest Pillar Details
    const hlStrongest = document.getElementById("radar-hl-strongest");
    const hlStrongestDesc = document.getElementById("radar-hl-strongest-desc");
    if (hlStrongest && strongest) {
      hlStrongest.innerText = `${strongest[0]} (${strongest[1]} / 100)`;
      hlStrongestDesc.innerText = getDomainDescription(strongest[0], strongest[1], true);
    }

    // Weakest Priority Domain Details
    const hlWeakest = document.getElementById("radar-hl-weakest");
    const hlWeakestDesc = document.getElementById("radar-hl-weakest-desc");
    if (hlWeakest && weakest) {
      hlWeakest.innerText = `${weakest[0]} (${weakest[1]} / 100)`;
      hlWeakestDesc.innerText = getDomainDescription(weakest[0], weakest[1], false);
    }
  }

  function getDomainDescription(domain, val, isStrong) {
    const descriptions = {
      "ADL Functional Capacity": isStrong 
        ? "Daily personal care tasks (eating, bathing, dressing, walking) me independent self-reliance."
        : "ADL self-care me assistance ki zaroorat; mobility grab-bars aur caregiver assistance anivarya.",
      "Cognitive Acuity & Alertness": isStrong
        ? "Mental clarity, memory orientation, alertness, aur daily decision-making bilkul intact hai."
        : "Mild-to-moderate memory ya attention frailty; structured daily routines aur hydration helpful.",
      "Emotional & Mood Balance": isStrong
        ? "High emotional equilibrium; social withdrawal ya depression ke lakshan negligible hain."
        : "Low mood/depression indicators; social interaction aur gentle outdoor engagement recommended.",
      "Comorbidity Resilience": isStrong
        ? "Zero ya minimal chronic disease burden; cardiac aur metabolic stability optimum hai."
        : "Multiple chronic diseases detected (BP, Sugar, Heart, Arthritis); regular vital tracking zaroori.",
      "Pain Comfort Index": isStrong
        ? "Low pain disturbance; resident daily physical therapy aasan aur comfortable tareeqe se kar sakte hain."
        : "Active physical/joint pain mobility ko limit kar raha hai; physiotherapy aur pain review recommended.",
      "Pharmacological Safety": isStrong
        ? "Low prescription volume; drug-drug interaction ya adverse medicine event ka hazard minimal hai."
        : "High medicine count (5+ medications / polypharmacy risk); physician dawai review zaroori."
    };
    return descriptions[domain] || (isStrong ? "Optimum clinical capacity noted." : "Domain requires caregiver surveillance.");
  }

  // =========================================================================
  // EXPLAINABLE AI ATTRIBUTION & WHAT-IF CLINICAL CARE SIMULATOR
  // =========================================================================
  function renderExplainableAI(explainability, predictions) {
    if (!explainability) explainability = {};
    const rawDrivers = explainability.top_risk_drivers || [];
    const rawProtective = explainability.protective_factors || [];

    // 1. Top Risk Drivers (Accelerators)
    const driversEl = document.getElementById("drivers-list");
    if (driversEl) {
      if (rawDrivers.length === 0) {
        driversEl.innerHTML = `
          <div class="factor-item-rich prot-card">
            <div class="factor-top-meta">
              <span class="factor-domain-badge"><i class="fa-solid fa-circle-check text-emerald"></i> Stable Risk Profile</span>
              <span class="factor-weight-badge weight-prot">0% Hazard</span>
            </div>
            <strong class="factor-title-strong"><i class="fa-solid fa-shield-heart text-emerald"></i> No Critical Accelerators Detected</strong>
            <p class="factor-desc-text">Assessment indicators reflect minimal physiological risk factors. Continue routine preventive wellness.</p>
          </div>
        `;
      } else {
        driversEl.innerHTML = rawDrivers.map(d => {
          const factor = typeof d === 'string' ? d : (d.factor || 'Risk Factor');
          const desc = typeof d === 'string' ? '' : (d.description || '');
          const domain = typeof d === 'string' ? 'Clinical' : (d.domain || 'Clinical');
          const icon = typeof d === 'string' ? 'fa-triangle-exclamation' : (d.icon || 'fa-triangle-exclamation');
          const weight = typeof d === 'string' ? 15 : Math.abs(d.weight || 15);
          const actionTip = typeof d === 'string' ? '' : (d.action_tip || '');

          return `
            <div class="factor-item-rich risk-card">
              <div class="factor-top-meta">
                <span class="factor-domain-badge"><i class="fa-solid ${escapeHtml(icon)} text-rose"></i> ${escapeHtml(domain)}</span>
                <span class="factor-weight-badge weight-risk">+${weight}% Force</span>
              </div>
              <strong class="factor-title-strong">${escapeHtml(factor)}</strong>
              ${desc ? `<p class="factor-desc-text">${escapeHtml(desc)}</p>` : ''}
              ${actionTip ? `
                <div class="factor-action-pill">
                  <i class="fa-solid fa-notes-medical"></i>
                  <span><strong>Clinical Action:</strong> ${escapeHtml(actionTip)}</span>
                </div>
              ` : ''}
            </div>
          `;
        }).join("");
      }
    }

    // 2. Protective Clinical Assets (Shield)
    const protectEl = document.getElementById("protective-list");
    if (protectEl) {
      if (rawProtective.length === 0) {
        protectEl.innerHTML = `
          <div class="factor-item-rich risk-card">
            <div class="factor-top-meta">
              <span class="factor-domain-badge"><i class="fa-solid fa-circle-info text-amber"></i> Clinical Alert</span>
              <span class="factor-weight-badge weight-risk">Low Reserve</span>
            </div>
            <strong class="factor-title-strong">No Protective Assets Recorded</strong>
            <p class="factor-desc-text">Targeted physical therapy, nutrition, and medication review needed to build physiological resilience.</p>
          </div>
        `;
      } else {
        protectEl.innerHTML = rawProtective.map(p => {
          const factor = typeof p === 'string' ? p : (p.factor || 'Protective Asset');
          const desc = typeof p === 'string' ? '' : (p.description || '');
          const domain = typeof p === 'string' ? 'Physiological' : (p.domain || 'Physiological');
          const icon = typeof p === 'string' ? 'fa-shield-halved' : (p.icon || 'fa-shield-halved');
          const weight = typeof p === 'string' ? 14 : Math.abs(p.weight || 14);
          const actionTip = typeof p === 'string' ? '' : (p.action_tip || '');

          return `
            <div class="factor-item-rich prot-card">
              <div class="factor-top-meta">
                <span class="factor-domain-badge"><i class="fa-solid ${escapeHtml(icon)} text-emerald"></i> ${escapeHtml(domain)}</span>
                <span class="factor-weight-badge weight-prot">-${weight}% Force</span>
              </div>
              <strong class="factor-title-strong">${escapeHtml(factor)}</strong>
              ${desc ? `<p class="factor-desc-text">${escapeHtml(desc)}</p>` : ''}
              ${actionTip ? `
                <div class="factor-action-pill">
                  <i class="fa-solid fa-circle-check"></i>
                  <span><strong>Sustain:</strong> ${escapeHtml(actionTip)}</span>
                </div>
              ` : ''}
            </div>
          `;
        }).join("");
      }
    }

    // 3. Force Balance Meter
    let riskForce = Number(explainability.total_risk_force) || 0;
    let protForce = Number(explainability.total_protective_force) || 0;
    if (riskForce === 0 && protForce === 0) {
      riskForce = rawDrivers.reduce((sum, d) => sum + (typeof d === 'object' && d.weight ? Math.abs(d.weight) : 15), 0);
      protForce = rawProtective.reduce((sum, p) => sum + (typeof p === 'object' && p.weight ? Math.abs(p.weight) : 15), 0);
    }
    const totalForce = Math.max(1, riskForce + protForce);
    const riskPct = Math.round((riskForce / totalForce) * 100);
    const protPct = 100 - riskPct;

    const riskPointsEl = document.getElementById("xai-risk-points");
    const protPointsEl = document.getElementById("xai-prot-points");
    const barRiskEl = document.getElementById("xai-bar-risk");
    const barProtEl = document.getElementById("xai-bar-prot");
    const balanceStatusEl = document.getElementById("xai-balance-status");

    if (riskPointsEl) riskPointsEl.innerText = `+${riskForce}% Force`;
    if (protPointsEl) protPointsEl.innerText = `-${protForce}% Force`;
    if (barRiskEl) barRiskEl.style.width = `${riskPct}%`;
    if (barProtEl) barProtEl.style.width = `${protPct}%`;
    if (balanceStatusEl) {
      if (protPct >= 50) {
        balanceStatusEl.innerHTML = `<i class="fa-solid fa-scale-balanced text-emerald"></i> Protective Reserve Dominant (${protPct}%)`;
      } else {
        balanceStatusEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation text-rose"></i> Risk Acceleration Dominant (${riskPct}%)`;
      }
    }

    // 4. Counterfactual What-If Simulator
    renderCounterfactualSimulator(explainability.counterfactuals, predictions);
  }

  function renderCounterfactualSimulator(counterfactuals, predictions) {
    const cfContainer = document.getElementById("cf-simulations-container");
    const baselineScoreEl = document.getElementById("cf-score-baseline");
    const projectedScoreEl = document.getElementById("cf-score-projected");
    const gainBadgeEl = document.getElementById("cf-score-gain-badge");
    const tierProjectedEl = document.getElementById("cf-tier-projected");

    if (!cfContainer) return;

    const baseScore = Number(predictions?.health_status_score ?? predictions?.health_score ?? 64.8);
    if (baselineScoreEl) baselineScoreEl.innerText = baseScore.toFixed(1);

    const items = (Array.isArray(counterfactuals) && counterfactuals.length > 0) ? counterfactuals : [
      {
        id: "cf_mobility_default",
        label: "Targeted gait therapy & walking transfer rehabilitation",
        domain: "Mobility",
        score_gain: 12.0,
        clinical_impact: "Removes highest mechanical fall risk accelerator and caregiver load."
      },
      {
        id: "cf_pain_default",
        label: "Alleviate active pain to comfort baseline (≤ 2.0 / 10)",
        domain: "Pain Relief",
        score_gain: 8.5,
        clinical_impact: "Enables active mobility, restorative sleep, and joint recovery."
      },
      {
        id: "cf_wellness_default",
        label: "Daily structured hydration & cognitive engagement routine",
        domain: "Preventive Care",
        score_gain: 4.5,
        clinical_impact: "Boosts daily alert stamina and neurocognitive orientation."
      }
    ];

    cfContainer.innerHTML = items.map((item, idx) => {
      const isChecked = idx === 0;
      return `
        <label class="cf-sim-item ${isChecked ? 'active' : ''}" for="sim-chk-${idx}">
          <div class="cf-sim-label">
            <input type="checkbox" id="sim-chk-${idx}" class="cf-checkbox" data-gain="${Number(item.score_gain) || 0}" ${isChecked ? 'checked' : ''}>
            <span>${escapeHtml(item.label)}</span>
            <span class="badge-pill-cyan" style="font-size:0.65rem; padding:1px 6px;">${escapeHtml(item.domain || 'Intervention')}</span>
          </div>
          <span class="cf-sim-gain">+${(Number(item.score_gain) || 0).toFixed(1)} Pts</span>
        </label>
      `;
    }).join("");

    function updateSimulationOutcome() {
      let totalGain = 0;
      const checkboxes = cfContainer.querySelectorAll(".cf-checkbox");
      checkboxes.forEach(chk => {
        const parent = chk.closest(".cf-sim-item");
        if (chk.checked) {
          if (parent) parent.classList.add("active");
          totalGain += Number(chk.dataset.gain) || 0;
        } else {
          if (parent) parent.classList.remove("active");
        }
      });

      const projected = Math.min(100.0, Math.round((baseScore + totalGain) * 10) / 10);
      if (projectedScoreEl) projectedScoreEl.innerText = `${projected.toFixed(1)} / 100`;
      if (gainBadgeEl) gainBadgeEl.innerText = `+${totalGain.toFixed(1)} Points`;

      if (tierProjectedEl) {
        if (projected >= 75) {
          tierProjectedEl.innerHTML = `<i class="fa-solid fa-shield-heart text-emerald"></i> Low Risk Transition Feasible`;
          tierProjectedEl.style.borderColor = "rgba(16, 185, 129, 0.4)";
          tierProjectedEl.style.color = "var(--emerald, #10b981)";
        } else if (projected >= 55) {
          tierProjectedEl.innerHTML = `<i class="fa-solid fa-shield-halved text-amber"></i> Moderate Risk Stabilization Feasible`;
          tierProjectedEl.style.borderColor = "rgba(245, 158, 11, 0.4)";
          tierProjectedEl.style.color = "var(--amber, #f59e0b)";
        } else {
          tierProjectedEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation text-rose"></i> Intensive Surveillance Still Required`;
          tierProjectedEl.style.borderColor = "rgba(239, 68, 68, 0.4)";
          tierProjectedEl.style.color = "var(--rose, #ef4444)";
        }
      }
    }

    cfContainer.querySelectorAll(".cf-checkbox").forEach(chk => {
      chk.addEventListener("change", updateSimulationOutcome);
    });

    updateSimulationOutcome();
  }

  function initPresets() {
    document.querySelectorAll(".preset-btn[data-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-preset");
        if (presets[key]) {
          loadPreset(presets[key], { runPrediction: false, markProvided: true });
          showToast(`Loaded preset case: ${btn.innerText.trim()}`, "info");
        }
      });
    });
  }

  function loadPreset(p, options = {}) {
    const { runPrediction = false, markProvided = true } = options;
    Object.assign(state, p);
    state.other_disease_name = p.other_disease_name || "";
    state.chronic_conditions_none = !!p.chronic_conditions_none;

    document.getElementById("input-age").value = p.age;
    document.getElementById("val-age").innerText = p.age;

    if (p.gender === "F") document.getElementById("gender-f").checked = true;
    else document.getElementById("gender-m").checked = true;

    document.getElementById("input-weight").value = p.weight_kg;
    document.getElementById("val-weight").innerText = `${p.weight_kg} kg`;

    document.getElementById("input-height").value = p.height_cm;
    document.getElementById("val-height").innerText = `${p.height_cm} cm`;

    // ADL buttons
    ["eating", "bathing", "dressing", "toileting", "moving", "walking"].forEach(d => {
      const card = document.querySelector(`.adl-item-card[data-domain="${d}"]`);
      if (card) {
        card.querySelectorAll(".adl-btn").forEach(b => {
          const btnScore = parseInt(b.getAttribute("data-score"));
          const isDep = (p[d] === 1 || String(p[d]).toLowerCase() === "dependent");
          const isActive = (btnScore === 1 ? isDep : !isDep);
          if (isActive) b.classList.add("active");
          else b.classList.remove("active");
        });
      }
    });

    if (document.getElementById("input-cognition")) {
      document.getElementById("input-cognition").value = p.cognition_score || 75.0;
    }
    if (document.getElementById("val-cognition")) {
      document.getElementById("val-cognition").innerText = p.cognition_score || 75.0;
    }

    document.getElementById("input-depression").value = p.depression_score;
    document.getElementById("val-depression").innerText = p.depression_score;

    document.getElementById("input-pain-level").value = p.pain_level;
    document.getElementById("val-pain-level").innerText = p.pain_level;

    const otherWrap = document.getElementById("pain-other-custom-wrap");
    const otherInput = document.getElementById("input-pain-other");
    const standardLocs = STANDARD_PAIN_LOCATIONS;
    const normalizedLoc = normalizePainLocation(p.pain_location);

    if (p.pain_present) {
      document.getElementById("pain-yes").checked = true;
      const details = document.getElementById("pain-details-wrap");
      if (details) {
        details.style.opacity = "1";
        details.style.pointerEvents = "auto";
      }
      if (standardLocs.includes(normalizedLoc)) {
        const locRadio = document.querySelector(`input[name="pain_loc"][value="${normalizedLoc}"]`);
        if (locRadio) { locRadio.checked = true; markControlProvided(locRadio); }
        if (otherWrap) otherWrap.classList.add("hidden");
        if (otherInput) otherInput.value = "";
      } else {
        const otherRadio = document.getElementById("pain-loc-other");
        if (otherRadio) otherRadio.checked = true;
        if (otherWrap) otherWrap.classList.remove("hidden");
        if (otherInput) otherInput.value = (p.pain_location && p.pain_location !== "Other" && p.pain_location !== "None") ? p.pain_location : "";
      }
    } else {
      document.getElementById("pain-no").checked = true;
      const details = document.getElementById("pain-details-wrap");
      if (details) {
        details.style.opacity = "0.35";
        details.style.pointerEvents = "none";
      }
      if (otherWrap) otherWrap.classList.add("hidden");
      const plInput = document.getElementById("input-pain-level");
      if (plInput) { plInput.value = 0; plInput.classList.remove("field-invalid"); }
      const plVal = document.getElementById("val-pain-level");
      if (plVal) { plVal.innerText = "0 (No Pain)"; plVal.classList.add("badge-provided"); }
      state.pain_level = 0;
      state.pain_location = "None";
    }

    ["err-reg-age", "err-age", "err-weight", "err-height", "err-pain-level"].forEach(id => {
      const errEl = document.getElementById(id);
      if (errEl) errEl.classList.add("hidden");
    });
    ["reg-age", "input-age", "input-weight", "input-height", "input-pain-level"].forEach(id => {
      const inp = document.getElementById(id);
      if (inp) inp.classList.remove("field-invalid");
    });

    document.getElementById("comorb-hypertension").checked = !!p.hypertension;
    document.getElementById("comorb-arthritis").checked = !!p.arthritis;
    document.getElementById("comorb-diabetes").checked = !!p.diabetes;
    document.getElementById("comorb-heart").checked = !!p.heart_disease;
    document.getElementById("comorb-stroke").checked = !!p.stroke;
    document.getElementById("comorb-respiratory").checked = !!p.respiratory_disease;
    document.getElementById("comorb-kidney").checked = !!p.kidney_disease;
    document.getElementById("comorb-other").checked = !!p.other_chronic_condition;
    const noneBox = document.getElementById("comorb-none"); if (noneBox) noneBox.checked = !!p.chronic_conditions_none;
    const otherDiseaseNameInput = document.getElementById("input-other-disease-name"); if (otherDiseaseNameInput) otherDiseaseNameInput.value = p.other_disease_name || "";
    const otherDiseaseWrap = document.getElementById("other-disease-name-wrap"); if (otherDiseaseWrap) otherDiseaseWrap.style.display = p.other_chronic_condition ? "block" : "none";

    document.getElementById("input-meds").value = p.medication_count;
    document.getElementById("val-meds").innerText = `${p.medication_count} meds`;

    if (markProvided) {
      [...REQUIRED_ASSESSMENT_FIELDS, "pain_level", "pain_location"].forEach(field => { if (!state._providedFields.includes(field)) state._providedFields.push(field); });
      diseaseStatusProvided = true;
      state._providedFields = [...new Set(state._providedFields)];
    }
    updateCalculatedUI();
    saveAssessmentDraft();
    updateAssessmentReadiness();

    // Dynamically update the 6-Axis Geriatric Resilience Profile for the loaded preset
    const presetDimensions = {
      "ADL Functional Capacity": Math.round(100 - (["eating", "bathing", "dressing", "toileting", "moving", "walking"].filter(d => p[d] === 1 || String(p[d]).toLowerCase() === "dependent").length / 6.0) * 100),
      "Cognitive Acuity & Alertness": Math.round(Math.max(0, Math.min(100, p.cognition_score || 75.0))),
      "Emotional & Mood Balance": Math.round(Math.max(0, 100 - ((p.depression_score || 4.0) * 6.67))),
      "Comorbidity Resilience": Math.round(Math.max(0, 100 - (([p.diabetes, p.hypertension, p.heart_disease, p.arthritis, p.stroke, p.respiratory_disease, p.kidney_disease, p.other_chronic_condition].filter(Boolean).length) * 12.5))),
      "Pain Comfort Index": Math.round(Math.max(0, 100 - ((p.pain_level || 0) * 10))),
      "Pharmacological Safety": Math.round((p.medication_count || 3) < 5 ? 100 : Math.max(20, 100 - ((p.medication_count || 3) * 10)))
    };
    renderRadarChart(presetDimensions);

    if (runPrediction) triggerPrediction(true);
  }

  window.loadSavedAssessment = async function (assessmentId) {
    try {
      if (state.currentUser && state.currentUser.id) {
        const res = await fetch(`/api/user/assessments?user_id=${state.currentUser.id}`);
        const json = await res.json();
        if (json.success && json.data) {
          const item = json.data.find(a => String(a.id) === String(assessmentId));
          if (item && (item.assessment_data || item.input_data)) {
            loadPreset(item.assessment_data || item.input_data, { runPrediction: true, markProvided: true });
            switchTab("assessment-tab");
            showToast(`Loaded assessment from ${item.created_at}`, "success");
            return;
          }
        }
      }
      const localHist = JSON.parse(localStorage.getItem("elderhealth_completed_assessments_v2") || "[]");
      const found = localHist.find(a => String(a.id) === String(assessmentId));
      if (found && (found.assessment_data || found.input_data || found.input)) {
        loadPreset(found.assessment_data || found.input_data || found.input, { runPrediction: true, markProvided: true });
        switchTab("assessment-tab");
        showToast(`Loaded assessment from ${found.created_at || "history"}`, "success");
        return;
      }
    } catch (e) {
      showToast("Error retrieving past assessment.", "error");
    }
  };

  // =========================================================================
  // 8. 800-RESIDENT DATASET EXPLORER (ADMIN / SHARED)
  // =========================================================================
  let recordsPage = 1;
  const recordsPageSize = 15;

  function initDatasetExplorer() {
    const searchInput = document.getElementById("records-search");
    const riskFilter = document.getElementById("filter-risk");
    const adlFilter = document.getElementById("filter-adl");
    const prevBtn = document.getElementById("btn-prev-page");
    const nextBtn = document.getElementById("btn-next-page");

    if (!searchInput) return;

    const fetchRecords = async () => {
      const q = searchInput.value.trim();
      const risk = riskFilter.value;
      const adl = adlFilter.value;

      try {
        const res = await fetch(`/api/residents?page=${recordsPage}&page_size=${recordsPageSize}&search=${encodeURIComponent(q)}&risk=${risk}&adl=${adl}`);
        const json = await res.json();
        if (json.success) renderDatasetTable(json.data);
      } catch (e) {
        console.warn("Dataset explorer error", e);
      }
    };

    searchInput.addEventListener("input", () => { recordsPage = 1; fetchRecords(); });
    riskFilter.addEventListener("change", () => { recordsPage = 1; fetchRecords(); });
    adlFilter.addEventListener("change", () => { recordsPage = 1; fetchRecords(); });

    if (prevBtn) prevBtn.addEventListener("click", () => {
      if (recordsPage > 1) { recordsPage--; fetchRecords(); }
    });
    if (nextBtn) nextBtn.addEventListener("click", () => {
      recordsPage++; fetchRecords();
    });

    fetchRecords();
  }

  function renderDatasetTable(data) {
    const tbody = document.getElementById("residents-table-body");
    const info = document.getElementById("pagination-info");
    const badge = document.getElementById("current-page-badge");
    if (!tbody) return;

    if (!data.records || data.records.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" class="text-center">No residents found matching search filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = data.records.map(r => {
      const riskClass = r.health_risk_category_proxy === "High" ? "badge-high" : (r.health_risk_category_proxy === "Moderate" ? "badge-mod" : "badge-low");
      return `
        <tr>
          <td><strong>#${r.resident_id}</strong></td>
          <td>${r.age}y / ${r.gender} (${r.BMI} BMI)</td>
          <td><strong>${r.adl_score}%</strong></td>
          <td><span class="badge ${r.adl_status === 'Independent' ? 'badge-low' : 'badge-high'}">${r.adl_status === 'Independent' ? 'Independent' : 'Dependent'}</span></td>
          <td>${r.cognition_score}</td>
          <td>${r.pain_present ? `${r.pain_level} (${r.pain_location})` : 'None'}</td>
          <td>${r.num_comorbidities} conditions</td>
          <td><span class="badge ${riskClass}">${r.health_risk_category_proxy}</span></td>
          <td><small>${r.care_requirement_proxy}</small></td>
          <td>
            <button class="preset-btn btn-sm" onclick="window.loadResidentCase(${r.resident_id})">
              <i class="fa-solid fa-arrow-up-right-from-square"></i> Test
            </button>
          </td>
        </tr>
      `;
    }).join("");

    if (info) info.innerText = `Showing page ${data.page} of ${data.total_pages} (${data.total} total records)`;
    if (badge) badge.innerText = `Page ${data.page}`;
  }

  window.loadResidentCase = async function (residentId) {
    try {
      const res = await fetch(`/api/residents/${residentId}`);
      const json = await res.json();
      if (json.success && json.data) {
        const r = json.data;
        loadPreset({
          age: r.age, gender: r.gender, weight_kg: r.weight_kg, height_cm: r.height_cm,
          eating: r.eating, bathing: r.bathing, dressing: r.dressing, toileting: r.toileting,
          moving: r.moving, walking: r.walking, cognition_score: r.cognition_score,
          hearing_impairment: r.hearing_impairment, depression_score: r.depression_score,
          pain_present: r.pain_present, pain_level: r.pain_level, pain_location: r.pain_location,
          diabetes: r.diabetes, hypertension: r.hypertension, heart_disease: r.heart_disease,
          arthritis: r.arthritis, stroke: r.stroke, respiratory_disease: r.respiratory_disease,
          kidney_disease: r.kidney_disease, other_chronic_condition: r.other_chronic_condition,
          medication_count: r.medication_count
        });
        switchTab("assessment-tab");
        showToast(`Loaded resident #${residentId} into Assessment!`, "success");
      }
    } catch (e) {
      showToast("Error loading resident record.", "error");
    }
  };

  // =========================================================================
  // 9. ML ANALYTICS & METRICS (ADMIN / SHARED)
  // =========================================================================
  async function initAnalyticsDashboard() {
    try {
      const res = await fetch("/api/metadata");
      const json = await res.json();
      if (!json.success || !json.metadata) return;

      const meta = json.metadata;
      const perf = meta.model_performance;

      if (perf) {
        document.getElementById("m1-acc").innerText = `${(perf.risk_classifier.accuracy * 100).toFixed(1)}%`;
        document.getElementById("m1-cv").innerText = `${(perf.risk_classifier.cv_accuracy_mean * 100).toFixed(1)}%`;
        document.getElementById("m1-f1").innerText = perf.risk_classifier.f1_score.toFixed(2);

        document.getElementById("m2-acc").innerText = `${(perf.care_classifier.accuracy * 100).toFixed(1)}%`;
        document.getElementById("m2-cv").innerText = `${(perf.care_classifier.cv_accuracy_mean * 100).toFixed(1)}%`;
        document.getElementById("m2-f1").innerText = perf.care_classifier.f1_score.toFixed(2);

        document.getElementById("m3-r2").innerText = perf.score_regressor.r2_score.toFixed(3);
        document.getElementById("m3-mae").innerText = perf.score_regressor.mae.toFixed(2);
        document.getElementById("m3-rmse").innerText = perf.score_regressor.rmse.toFixed(2);

        // Feature Importances
        const featList = document.getElementById("risk-features-list");
        if (featList && perf.risk_classifier.top_features) {
          const topFeats = perf.risk_classifier.top_features.slice(0, 8);
          const maxImp = Math.max(...topFeats.map(f => f.importance));
          featList.innerHTML = topFeats.map(f => `
            <div class="feature-bar-item">
              <div class="f-info">
                <span class="f-name">${escapeHtml(f.feature)}</span>
                <span class="f-pct">${(f.importance * 100).toFixed(1)}%</span>
              </div>
              <div class="f-track">
                <div class="f-fill" style="width: ${(f.importance / maxImp) * 100}%;"></div>
              </div>
            </div>
          `).join("");
        }

        // Confusion Matrix
        const cmBox = document.getElementById("confusion-matrix-box");
        if (cmBox && perf.risk_classifier.confusion_matrix) {
          const cm = perf.risk_classifier.confusion_matrix;
          const classes = perf.risk_classifier.classes;
          cmBox.innerHTML = `
            <table class="matrix-table">
              <thead>
                <tr>
                  <th>Actual \\ Pred</th>
                  ${classes.map(c => `<th>${c}</th>`).join("")}
                </tr>
              </thead>
              <tbody>
                ${cm.map((row, i) => `
                  <tr>
                    <th>${classes[i]}</th>
                    ${row.map((val, j) => `<td class="${i === j ? 'cell-diagonal' : ''}">${val}</td>`).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          `;
        }
      }
    } catch (e) {
      console.warn("Error loading ML analytics metadata", e);
    }
  }

  // =========================================================================
  // 10. PRINT & CLIENT CARE SHEET EXPORT (ENHANCED)
  // =========================================================================
  function initPrintExport() {
    const btnPrint = document.getElementById("btn-print-careplan");
    const btnExport = document.getElementById("btn-export-json");

    const btnViewModal = document.getElementById("btn-view-caresheet-modal");
    const modalSheet = document.getElementById("modal-client-care-sheet");
    const btnCloseModal = document.getElementById("btn-close-caresheet-modal");
    const btnCloseModalBottom = document.getElementById("btn-modal-close-sheet");
    const btnQuickPrint = document.getElementById("btn-quick-print-caresheet");
    const btnModalPrint = document.getElementById("btn-modal-print-sheet");
    const btnModalPrintBottom = document.getElementById("btn-modal-print-bottom");

    if (btnViewModal && modalSheet) {
      btnViewModal.addEventListener("click", () => {
        populatePrintSheet(state.lastCompletedAssessment || null);
        modalSheet.classList.remove("hidden");
      });
    }

    if (btnCloseModal && modalSheet) {
      btnCloseModal.addEventListener("click", () => {
        state.activeViewingAssessment = null;
        modalSheet.classList.add("hidden");
      });
    }

    if (btnCloseModalBottom && modalSheet) {
      btnCloseModalBottom.addEventListener("click", () => {
        state.activeViewingAssessment = null;
        modalSheet.classList.add("hidden");
      });
    }

    if (modalSheet) {
      modalSheet.addEventListener("click", (e) => {
        if (e.target === modalSheet) {
          state.activeViewingAssessment = null;
          modalSheet.classList.add("hidden");
        }
      });
    }

    // Print triggers
    [btnPrint, btnQuickPrint, btnModalPrint, btnModalPrintBottom].forEach(btn => {
      if (btn) {
        btn.addEventListener("click", () => {
          populatePrintSheet(state.activeViewingAssessment || state.lastCompletedAssessment || null);
          window.print();
        });
      }
    });

    if (btnExport) {
      btnExport.addEventListener("click", () => {
        const activeRec = state.activeViewingAssessment || state.lastCompletedAssessment;
        const payload = {
          elder_profile: activeRec?.assessment_data || { ...state, patient_name: state.currentUser?.full_name || "Elder Resident" },
          ai_evaluation: activeRec?.prediction_results || state.lastPrediction,
          assessment_id: activeRec?.id || null,
          created_at: activeRec?.created_at || new Date().toISOString(),
          exported_at: new Date().toISOString()
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `elderhealth_clinical_sheet_${activeRec?.id || Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast("Clinical care directives exported as JSON.", "success");
      });
    }
  }

  function populatePrintSheet(customRecord = null) {
    const target = customRecord || state.activeViewingAssessment || state.lastCompletedAssessment;
    let inp = target ? (target.assessment_data || target.input_data || target.input || {}) : state;
    let pred = target ? (target.prediction_results || target.result || {}) : (state.lastPrediction || {});
    let createdAt = target ? (target.created_at || target.completedAt) : null;
    let recordIdStr = target?.id ? `EHA-REC-${target.id}` : `EHA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const formattedDate = createdAt ? new Date(createdAt).toLocaleDateString("en-IN", {
      year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit"
    }) : new Date().toLocaleDateString("en-IN", {
      year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit"
    });

    const elderName = target?.full_name || target?.resident_name || inp.patient_name || inp.full_name || state.currentUser?.full_name || "Elder Resident";
    const ageVal = (inp.age !== undefined && inp.age !== null && inp.age !== "") ? inp.age : (state.age || 75);
    const genderVal = inp.gender || state.gender || 'M';
    const elderAgeGender = `${ageVal} Years / ${genderVal === 'F' ? 'Female' : 'Male'}`;
    const bloodGroup = inp.blood_group || state.currentUser?.blood_group || "O+";
    const heightVal = (inp.height_cm !== undefined && inp.height_cm !== null && inp.height_cm !== "") ? inp.height_cm : (state.height_cm || 160);
    const weightVal = (inp.weight_kg !== undefined && inp.weight_kg !== null && inp.weight_kg !== "") ? inp.weight_kg : (state.weight_kg || 60);
    const heightWeight = `${heightVal} cm / ${weightVal} kg`;
    const emergencyContact = inp.emergency_contact || state.currentUser?.emergency_contact || "+91 98123 45678 (Family / Kin)";

    const hM = heightVal / 100.0;
    const bmiVal = (weightVal / (hM * hM)).toFixed(1);
    const bmiCategory = bmiVal < 18.5 ? "Underweight" : (bmiVal <= 24.9 ? "Normal weight" : (bmiVal <= 29.9 ? "Overweight" : "Obese"));
    const bmiText = `${bmiVal} (${bmiCategory})`;

    const isDependentVal = (v) => {
      if (v === 1 || v === "1") return true;
      if (typeof v === "string") {
        const s = v.toLowerCase();
        if (s.includes("dep") || s.includes("assist") || s.includes("help") || s.includes("need")) return true;
      }
      return false;
    };

    const numDependent = [inp.eating, inp.bathing, inp.dressing, inp.toileting, inp.moving, inp.walking].reduce((s, v) => s + (isDependentVal(v) ? 1 : 0), 0);
    const adlPct = pred?.calculated_metrics?.adl_score !== undefined
      ? `${pred.calculated_metrics.adl_score}%`
      : (target?.adl_score !== undefined ? `${target.adl_score}%` : `${(((6 - numDependent) / 6.0) * 100).toFixed(1)}%`);
    const rawStatus = pred?.calculated_metrics?.adl_status || target?.adl_status;
    const adlStatus = rawStatus === "Independent" ? "Independent" : (rawStatus ? "Dependent" : (numDependent === 0 ? "Independent" : "Dependent"));

    const painPresent = inp.pain_present !== undefined && inp.pain_present !== null ? inp.pain_present : state.pain_present;
    const painLevel = inp.pain_level !== undefined && inp.pain_level !== null ? inp.pain_level : state.pain_level;
    const painLocation = inp.pain_location || state.pain_location || "General Joint";
    const painText = (Number(painPresent) === 1 || painPresent === true) ? `Level ${painLevel}/10 (${painLocation})` : "No Pain Reported";

    const cp = pred?.care_plan || {};
    const preds = pred?.predictions || {};
    const riskCat = preds.health_risk_category || target?.risk_category || "Moderate";
    const healthScore = preds.health_status_score !== undefined
      ? preds.health_status_score
      : (preds.health_score !== undefined ? preds.health_score : (target?.health_score !== undefined ? target.health_score : "64.8"));
    const careTierName = preds.care_requirement || target?.care_tier || (riskCat === "High" ? "High-level assistance and frequent monitoring" : (riskCat === "Moderate" ? "Assistance with daily activities and regular monitoring" : "Basic preventive care and routine monitoring"));

    const tierBadge = cp.tier_badge || (riskCat === "High" ? "Tier 3: Intensive Skilled Nursing" : (riskCat === "Moderate" ? "Tier 2: Intermediate Assisted Support" : "Tier 1: Independent Wellness Maintenance"));
    const tierCode = cp.tier_code || (riskCat === "High" ? "TIER-III" : (riskCat === "Moderate" ? "TIER-II" : "TIER-I"));
    const rationale = cp.clinical_rationale || `Stratified to ${tierBadge} based on Katz ADL functional score (${adlPct}), comorbidity profile, and clinical surveillance requirements.`;
    const monitoringFreq = cp.monitoring_frequency || (riskCat === "High" ? "Daily clinical check-ins with continuous oversight" : (riskCat === "Moderate" ? "Semi-weekly check-ins with scheduled daily assistance" : "Weekly routine check-ins and monthly wellness check"));
    const nurseSchedule = cp.nursing_schedule || (riskCat === "High" ? "Bi-weekly nursing assessment & weekly vital profiling" : (riskCat === "Moderate" ? "Monthly comprehensive clinical review" : "Quarterly preventative health review"));
    const fallPrecaution = cp.fall_precaution_level || (riskCat === "High" ? "HIGH - Complete fall precaution protocol activated" : (riskCat === "Moderate" ? "MODERATE - Assistive devices recommended" : "LOW - Standard safety precautions"));
    const caregiverHours = cp.caregiver_hours || (riskCat === "High" ? "12 - 24 Hours/Day (High-Intensity Assistance)" : (riskCat === "Moderate" ? "4 - 8 Hours/Day (Structured Daily Assistance)" : "1 - 2 Hours/Day (Periodic Check-ins & Errands)"));
    const caregiverSkill = cp.caregiver_skill || (riskCat === "High" ? "Skilled Registered Nurse (RN) / CNA" : (riskCat === "Moderate" ? "Certified Home Health Aide (CHHA) or Trained Family Caregiver" : "Self-Directed / Family Supported"));

    const vt = cp.vital_targets || {};
    const targetBP = vt.blood_pressure || (riskCat === "High" ? "< 125/80 mmHg" : "< 130/80 mmHg");
    const targetGlucose = vt.fasting_glucose || "80 - 130 mg/dL";
    const targetPain = vt.pain_target || "Score ≤ 2.0 / 10";
    const targetHydration = vt.hydration_target || "1.8 - 2.2 Liters/day";

    // Build Comorbidities text
    const activeConds = [];
    if (inp.hypertension) activeConds.push("Hypertension");
    if (inp.diabetes) activeConds.push("Type 2 Diabetes");
    if (inp.arthritis) activeConds.push("Osteoarthritis");
    if (inp.heart_disease) activeConds.push("Cardiovascular Disease");
    if (inp.stroke) activeConds.push("Cerebrovascular Disease / Post-Stroke");
    if (inp.respiratory_disease) activeConds.push("Chronic Respiratory Condition");
    if (inp.kidney_disease) activeConds.push("Chronic Kidney Disease");
    if (inp.other_chronic_condition) activeConds.push(inp.other_disease_name || "Other Chronic Condition");
    const comorbiditiesText = activeConds.length ? activeConds.join(", ") : "None Recorded";

    const medCount = inp.medication_count !== undefined && inp.medication_count !== null ? inp.medication_count : (state.medication_count || 3);
    const polyText = medCount >= 5
      ? `Polypharmacy Alert (${medCount} Daily Rx - Scheduled Deprescribing Review)`
      : `Standard Regimen (${medCount} Daily Rx)`;

    // Update modal subtitle banner
    const modalSubtitle = document.getElementById("cs-modal-subtitle");
    if (modalSubtitle) {
      if (target?.id) {
        modalSubtitle.innerHTML = `<span class="badge-tier-tag tier-emerald" style="margin-right: 6px;"><i class="fa-solid fa-clipboard-check"></i> Assessment #${target.id}</span> Recorded: <strong>${formattedDate}</strong> &bull; Resident: <strong>${escapeHtml(elderName)}</strong>`;
      } else {
        modalSubtitle.innerHTML = `<span class="badge-tier-tag tier-emerald" style="margin-right: 6px;"><i class="fa-solid fa-sparkles"></i> Live Generated Sheet</span> Evaluated: <strong>${formattedDate}</strong> &bull; Resident: <strong>${escapeHtml(elderName)}</strong>`;
      }
    }

    // 1. POPULATE MODAL CARE SHEET (Interactive Preview)
    const setText = (selector, txt) => {
      document.querySelectorAll(selector).forEach(el => { el.innerText = txt; });
    };

    setText(".cs-eval-date", formattedDate);
    setText(".cs-record-id", recordIdStr);
    setText(".cs-tier-code-badge", tierCode);
    setText(".cs-name", elderName);
    setText(".cs-age-gender", elderAgeGender);
    setText(".cs-blood-group", bloodGroup);
    setText(".cs-height-weight", heightWeight);
    setText(".cs-bmi", bmiText);
    setText(".cs-emergency-contact", emergencyContact);
    setText(".cs-adl-score", adlPct);
    setText(".cs-adl-status", adlStatus);
    setText(".cs-pain-status", painText);

    setText(".cs-care-tier-title", careTierName);
    setText(".cs-tier-badge-pill", tierBadge);
    setText(".cs-clinical-rationale", rationale);
    setText(".cs-monitoring-freq", monitoringFreq);
    setText(".cs-nursing-schedule", nurseSchedule);
    setText(".cs-fall-risk", fallPrecaution);
    setText(".cs-caregiver-hours", caregiverHours);
    setText(".cs-caregiver-skill", caregiverSkill);

    setText(".cs-comorbidities-list", comorbiditiesText);
    setText(".cs-polypharmacy-status", polyText);
    setText(".cs-target-bp", targetBP);
    setText(".cs-target-glucose", targetGlucose);
    setText(".cs-target-pain", targetPain);
    setText(".cs-target-hydration", targetHydration);

    // Katz ADL 6-Domain Breakdown Data
    const adlDomains = [
      {
        name: "Eating & Nutrition",
        icon: "fa-utensils",
        score: inp.eating !== undefined && inp.eating !== null ? inp.eating : 0,
        desc: isDependentVal(inp.eating)
          ? "Caregiver assistance required for meal preparation, feeding, and nutrition support."
          : "Self-feeds independently; maintains regular nutritional intake."
      },
      {
        name: "Bathing & Personal Hygiene",
        icon: "fa-shower",
        score: inp.bathing !== undefined && inp.bathing !== null ? inp.bathing : 0,
        desc: isDependentVal(inp.bathing)
          ? "Assistance required for bathing, personal hygiene, and safety precautions."
          : "Bathes entirely independently; safe in shower/bath."
      },
      {
        name: "Dressing & Grooming",
        icon: "fa-shirt",
        score: inp.dressing !== undefined && inp.dressing !== null ? inp.dressing : 0,
        desc: isDependentVal(inp.dressing)
          ? "Assistance needed for daily clothing, footwear, and grooming support."
          : "Selects attire and dresses independently including fasteners."
      },
      {
        name: "Toileting & Continence",
        icon: "fa-toilet",
        score: inp.toileting !== undefined && inp.toileting !== null ? inp.toileting : 0,
        desc: isDependentVal(inp.toileting)
          ? "Assistance or monitoring required for toileting, peri-care, and continence support."
          : "Independent transfer and peri-care without delay."
      },
      {
        name: "Moving / Transferring",
        icon: "fa-chair",
        score: inp.moving !== undefined && inp.moving !== null ? inp.moving : 0,
        desc: isDependentVal(inp.moving)
          ? "Assistance or physical support required for bed-to-chair transfers and posture."
          : "Independent bed-to-chair and sit-to-stand transitions."
      },
      {
        name: "Walking & Mobility",
        icon: "fa-person-walking",
        score: inp.walking !== undefined && inp.walking !== null ? inp.walking : 0,
        desc: isDependentVal(inp.walking)
          ? "Assistance or mobility aids required for walking and ambulation support."
          : "Steady independent ambulation indoors and outdoors."
      }
    ];

    const adlRowsHtml = adlDomains.map(d => {
      const isDep = isDependentVal(d.score);
      const scoreBadge = !isDep
        ? `<span class="badge-adl-table badge-independent"><i class="fa-solid fa-circle-check"></i> Independent (Self)</span>`
        : `<span class="badge-adl-table badge-dependent"><i class="fa-solid fa-triangle-exclamation"></i> Dependent (Assisted)</span>`;
      const statusText = isDep ? "Dependent" : "Independent";
      return `
        <tr>
          <td><i class="fa-solid ${d.icon} text-teal" style="margin-right: 6px;"></i><strong>${d.name}</strong></td>
          <td>${scoreBadge}</td>
          <td><strong>${statusText}</strong></td>
          <td>${escapeHtml(d.desc)}</td>
        </tr>
      `;
    }).join("");

    const csAdlBody = document.getElementById("cs-adl-table-body");
    if (csAdlBody) csAdlBody.innerHTML = adlRowsHtml;

    // Prescribed Daily Condition Recovery Activities Table (Modal & Print)
    let recs = (target && Array.isArray(target.recommendations) && target.recommendations.length > 0)
      ? target.recommendations
      : (state.currentRecommendations || []);

    if ((!recs || recs.length === 0) && inp) {
      // Dynamic condition-specific activity generation based on active comorbidities
      const generated = [];
      if (Number(inp.pain_present) === 1 || inp.pain_present === true) {
        generated.push({
          title: `Targeted ${inp.pain_location || 'Joint'} Relief & Gentle Mobility`,
          category: 'Pain Relief & Physio',
          target_condition: `${inp.pain_location || 'Joint'} Pain (Level ${inp.pain_level || 3}/10)`,
          duration_text: '15 - 20 mins',
          target_frequency: 'Twice daily',
          clinical_purpose: 'Alleviates joint stiffness, improves synovial fluid circulation, and reduces discomfort.',
          instructions: 'Perform guided passive range of motion; apply warm compress 10 mins before exercise.'
        });
      }
      if (inp.arthritis) {
        generated.push({
          title: 'Low-Impact Joint Preservation Exercises',
          category: 'Physical Therapy',
          target_condition: 'Osteoarthritis',
          duration_text: '20 mins',
          target_frequency: 'Daily morning',
          clinical_purpose: 'Preserves articular cartilage and minimizes periarticular muscle atrophy.',
          instructions: 'Seated knee extensions, ankle pumps, and gentle isometric quadriceps sets.'
        });
      }
      if (inp.hypertension) {
        generated.push({
          title: 'Cardiovascular Rest & Blood Pressure Monitoring',
          category: 'Cardio Vitality',
          target_condition: 'Hypertension',
          duration_text: '15 mins',
          target_frequency: 'Morning & Evening',
          clinical_purpose: 'Prevents hypertensive spikes and tracks circadian pressure variation.',
          instructions: 'Measure resting BP seated after 5 mins of calm breathing; log in tracker.'
        });
      }
      if (inp.diabetes) {
        generated.push({
          title: 'Post-Prandial Glycemic Walk & Foot Inspection',
          category: 'Metabolic Care',
          target_condition: 'Type 2 Diabetes',
          duration_text: '15 mins',
          target_frequency: 'After lunch & dinner',
          clinical_purpose: 'Improves insulin sensitivity and detects peripheral neuropathy ulcers early.',
          instructions: 'Gentle hallway stroll wearing padded diabetic footwear; daily inspection of heels/soles.'
        });
      }
      if (inp.stroke) {
        generated.push({
          title: 'Neuro-Rehabilitation & Bilateral Balance Drills',
          category: 'Neuro Rehab',
          target_condition: 'Post-Stroke Recovery',
          duration_text: '25 mins',
          target_frequency: 'Daily supervised',
          clinical_purpose: 'Promotes neuroplastic motor recovery and reduces fall risk during gait transitions.',
          instructions: 'Assisted weight shifting at parallel bars with caregiver hand-over-hand support.'
        });
      }
      if (generated.length > 0) {
        recs = generated;
      }
    }

    let activitiesRowsHtml = "";
    if (recs && recs.length > 0) {
      activitiesRowsHtml = recs.map(r => `
        <tr>
          <td><strong>${escapeHtml(r.title)}</strong><br><small style="color: #64748b;">${escapeHtml(r.category || 'Clinical')}</small></td>
          <td><span class="sheet-cond-chip">${escapeHtml(r.target_condition || r.condition_target || 'Senior Vitality')}</span></td>
          <td><strong>${escapeHtml(r.duration_text || `${r.duration_mins || 15} mins`)}</strong><br><small style="color: #64748b;">${escapeHtml(r.target_frequency || r.time_of_day || 'Daily')}</small></td>
          <td>
            <div style="font-weight: 500;">${escapeHtml(r.clinical_purpose || r.benefit || '')}</div>
            <small style="color: #475569; display: block; margin-top: 2px;">${escapeHtml(r.instructions || r.instruction || '')}</small>
          </td>
        </tr>
      `).join("");
    } else {
      activitiesRowsHtml = `
        <tr>
          <td><strong>Supervised Ambulation & Gentle Stretches</strong></td>
          <td>Mobility & Joints</td>
          <td>20 min daily</td>
          <td>Maintains lower limb circulation and joint mobility with gait supervision.</td>
        </tr>
        <tr>
          <td><strong>Hydration & Vital Signs Tracking</strong></td>
          <td>General Care</td>
          <td>Daily Routine</td>
          <td>Morning and evening blood pressure log and 2L fluid intake tracking.</td>
        </tr>
      `;
    }

    const csActivitiesBody = document.getElementById("cs-activities-table-body");
    if (csActivitiesBody) csActivitiesBody.innerHTML = activitiesRowsHtml;

    // Emergency Escalation Triggers
    const emergTriggers = cp.emergency_escalation_triggers || [
      "Systolic Blood Pressure > 180 mmHg or Diastolic > 110 mmHg with acute symptoms.",
      "Unwitnessed fall, suspicion of bone fracture, or acute head strike.",
      "Sudden onset unilateral limb weakness, facial asymmetry, or speech impediment.",
      "Acute chest pain, severe dyspnea, or oxygen saturation dropping below 90%."
    ];
    const emergHtml = emergTriggers.map(t => `<li><i class="fa-solid fa-triangle-exclamation text-rose"></i> ${escapeHtml(t)}</li>`).join("");
    const csEmergList = document.getElementById("cs-emergency-list");
    if (csEmergList) csEmergList.innerHTML = emergHtml;

    // 2. POPULATE PRINT SHEET (A4 Document)
    const setElem = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.innerText = val;
    };

    setElem("p-eval-date", formattedDate);
    setElem("p-record-id", recordIdStr);
    setElem("p-name", elderName);
    setElem("p-age-gender", elderAgeGender);
    setElem("p-blood-group", bloodGroup);
    setElem("p-height-weight", heightWeight);
    setElem("p-bmi", bmiText);
    setElem("p-emergency-phone", emergencyContact);
    setElem("p-adl-score", adlPct);
    setElem("p-adl-status", adlStatus);
    setElem("p-pain", painText);

    setElem("p-risk-category", riskCat);
    setElem("p-health-score", healthScore);
    setElem("p-care-tier", careTierName);
    setElem("p-tier-badge", tierBadge);
    setElem("p-tier-code-badge", `${tierCode} CLASSIFICATION`);
    setElem("p-clinical-rationale", rationale);
    setElem("p-monitoring-schedule", monitoringFreq);
    setElem("p-nurse-interval", nurseSchedule);
    setElem("p-fall-risk", fallPrecaution);
    setElem("p-caregiver-hours", caregiverHours);
    setElem("p-caregiver-skill", caregiverSkill);

    setElem("p-comorbidities", comorbiditiesText);
    setElem("p-polypharmacy", polyText);
    setElem("p-target-bp", targetBP);
    setElem("p-target-glucose", targetGlucose);
    setElem("p-target-pain", targetPain);
    setElem("p-target-hydration", targetHydration);

    const pAdlBody = document.getElementById("p-adl-table-body");
    if (pAdlBody) {
      pAdlBody.innerHTML = adlDomains.map(d => {
        const isDep = isDependentVal(d.score);
        return `
          <tr style="border-bottom: 1px solid #e2e8f0;">
            <td style="padding: 4px;"><strong>${d.name}</strong></td>
            <td style="padding: 4px;">${isDep ? 'Dependent' : 'Independent'}</td>
            <td style="padding: 4px;">${isDep ? 'Dependent' : 'Independent'}</td>
            <td style="padding: 4px;">${escapeHtml(d.desc)}</td>
          </tr>
        `;
      }).join("");
    }

    const pActivitiesBody = document.getElementById("p-activities-table-body");
    if (pActivitiesBody) {
      pActivitiesBody.innerHTML = (recs && recs.length > 0) ? recs.map(r => `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 4px;"><strong>${escapeHtml(r.title)}</strong></td>
          <td style="padding: 4px;">${escapeHtml(r.target_condition || r.condition_target || 'Senior Wellness')}</td>
          <td style="padding: 4px;">${escapeHtml(r.duration_text || `${r.duration_mins || 15} min`)} (${escapeHtml(r.target_frequency || r.time_of_day || 'Daily')})</td>
          <td style="padding: 4px;">${escapeHtml(r.clinical_purpose || r.benefit || r.instructions || r.instruction || '')}</td>
        </tr>
      `).join("") : `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 4px;"><strong>Supervised Ambulation & Gentle Stretches</strong></td>
          <td style="padding: 4px;">Mobility & Joints</td>
          <td style="padding: 4px;">20 min daily</td>
          <td style="padding: 4px;">Maintains lower limb circulation and joint mobility with gait supervision.</td>
        </tr>
      `;
    }

    const pDirectivesList = document.getElementById("p-directives-list");
    if (pDirectivesList) {
      pDirectivesList.innerHTML = [
        ...(cp.adl_action_items || []),
        ...(cp.clinical_care_actions || [])
      ].map(d => `<li style="margin-bottom: 2px;">${escapeHtml(d)}</li>`).join("");
    }

    const pEmergList = document.getElementById("p-emergency-list");
    if (pEmergList) {
      pEmergList.innerHTML = emergTriggers.map(t => `<li style="margin-bottom: 2px;">${escapeHtml(t)}</li>`).join("");
    }
  }

  // =========================================================================
  // CONDITION-BASED ACTIVITY RECOMMENDATIONS & DAILY RECOVERY TRACKER
  // =========================================================================

  async function fetchAndRenderConditionRecommendations(predData) {
    const container = document.getElementById("recommended-activities-container");
    if (!container) return;

    container.innerHTML = `
      <div style="padding: 24px; text-align: center; color: var(--text-muted);">
        <i class="fa-solid fa-spinner fa-spin text-teal"></i> Formulating clinical condition activities & auto-enrolling daily routine...
      </div>
    `;

    try {
      const payload = {
        assessment_data: {
          pain_present: state.pain_present,
          pain_location: state.pain_location,
          pain_level: state.pain_level,
          walking: state.walking,
          moving: state.moving,
          eating: state.eating,
          arthritis: state.arthritis,
          hypertension: state.hypertension,
          diabetes: state.diabetes,
          heart_disease: state.heart_disease,
          stroke: state.stroke,
          respiratory_disease: state.respiratory_disease,
          kidney_disease: state.kidney_disease
        },
        prediction_data: {
          health_risk_category: predData?.predictions?.health_risk_category || "Moderate"
        }
      };

      const res = await fetch("/api/recovery/recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!json.success || !json.data) return;

      state.currentRecommendations = json.data;
      if (state.lastCompletedAssessment) {
        state.lastCompletedAssessment.recommendations = json.data;
        populatePrintSheet(state.lastCompletedAssessment);
      }

      // Update condition badge in report
      const condBadge = document.getElementById("recs-condition-badge");
      if (condBadge) {
        const conds = [];
        if (state.pain_present) conds.push(`${state.pain_location} Pain`);
        if (state.arthritis) conds.push("Arthritis");
        if (state.hypertension) conds.push("Hypertension");
        if (state.diabetes) conds.push("Diabetes");
        if (state.stroke) conds.push("Post-Stroke");
        if (state.heart_disease) conds.push("Heart Care");
        condBadge.innerHTML = `<i class="fa-solid fa-notes-medical"></i> ${conds.length ? conds.join(" • ") : "Senior Wellness & Vitality"}`;
      }

      // Update Auto-Status Badge
      const statusBadge = document.getElementById("recs-auto-status-badge");
      if (statusBadge) {
        statusBadge.innerHTML = `<i class="fa-solid fa-circle-check text-emerald"></i> Auto-Enrolled (${state.currentRecommendations.length} Tasks)`;
      }

      // Automatically enroll into daily recovery tasks database so user never needs to manually add them!
      const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
      let userTasks = [];
      try {
        const bulkRes = await fetch("/api/recovery/tasks/bulk-add", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: userId,
            activities: state.currentRecommendations
          })
        });
        const bulkJson = await bulkRes.json();
        if (bulkJson.success && bulkJson.data && bulkJson.data.tasks) {
          userTasks = bulkJson.data.tasks;
        }
      } catch (e) {
        console.warn("Auto-enroll tasks error:", e);
      }

      // Fallback: fetch tasks if bulkRes didn't return list
      if (!userTasks.length) {
        try {
          const tRes = await fetch(`/api/recovery/tasks?user_id=${userId}`);
          const tJson = await tRes.json();
          if (tJson.success && tJson.data && tJson.data.tasks) {
            userTasks = tJson.data.tasks;
          }
        } catch (err) {}
      }

      // Render recommendation cards with active completion status
      renderRecommendationCards(state.currentRecommendations, userTasks);

      // Immediately refresh task checklist & progress chart
      loadUserRecoveryTasks();
      loadRecoveryProgressChart(currentChartDays);

    } catch (e) {
      console.warn("Error fetching recommendations", e);
    }
  }

  function renderRecommendationCards(recommendations, userTasks = []) {
    const container = document.getElementById("recommended-activities-container");
    if (!container || !recommendations) return;

    container.innerHTML = recommendations.map(act => {
      const match = (userTasks || []).find(t => t.title.toLowerCase().trim() === act.title.toLowerCase().trim());
      const isCompleted = match ? !!match.is_completed_today : false;
      const taskId = match ? match.id : null;

      return `
        <div class="activity-rec-card ${isCompleted ? 'completed' : ''}" data-act-id="${escapeHtml(act.id)}">
          <div class="rec-card-top">
            <div class="rec-title-wrap">
              <div class="rec-icon-badge"><i class="${escapeHtml(act.icon)}"></i></div>
              <div>
                <h4 style="${isCompleted ? 'text-decoration: line-through; opacity: 0.85;' : ''}">${escapeHtml(act.title)}</h4>
                <div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                  <span class="rec-condition-tag"><i class="fa-solid fa-stethoscope"></i> ${escapeHtml(act.condition_target)}</span>
                  <span class="rec-badge-pill">${escapeHtml(act.category)}</span>
                  <span class="rec-badge-pill">${escapeHtml(act.target_frequency)}</span>
                </div>
              </div>
            </div>
            <button type="button" 
              class="btn-rec-action ${isCompleted ? 'completed' : ''}" 
              onclick="window.toggleRecommendationDone(${taskId ? taskId : `'${escapeHtml(act.title)}'`})" 
              title="${isCompleted ? 'Completed today! Click to mark incomplete' : 'Click to mark completed today and update chart'}">
              ${isCompleted 
                ? '<i class="fa-solid fa-circle-check"></i> Completed Today ✓' 
                : '<i class="fa-regular fa-circle-check"></i> Mark as Done'}
            </button>
          </div>
          <div class="rec-benefit-text">
            <strong>Clinical Rationale:</strong> ${escapeHtml(act.benefit)}
          </div>
          <div class="rec-instruction-text">
            <strong>How to Do It:</strong> ${escapeHtml(act.instruction)}
          </div>
          <div class="rec-card-bottom">
            <span class="rec-duration-badge"><i class="fa-regular fa-clock"></i> Prescribed Duration: ${act.duration_mins} mins</span>
            <small class="${isCompleted ? 'text-emerald' : 'text-secondary'}">
              <i class="fa-solid ${isCompleted ? 'fa-circle-check' : 'fa-sparkles'} text-emerald"></i> 
              ${isCompleted ? 'Progress recorded on Recovery Chart' : 'Auto-added to Daily Schedule'}
            </small>
          </div>
        </div>
      `;
    }).join("");
  }

  window.toggleRecommendationDone = async function(taskIdentifier) {
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
    try {
      const payload = { user_id: userId };
      if (typeof taskIdentifier === 'number') {
        payload.task_id = taskIdentifier;
      } else {
        payload.task_title = taskIdentifier;
      }

      const res = await fetch("/api/recovery/tasks/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (json.success) {
        if (json.is_completed) {
          showToast("Well done! Activity completed. Recovery chart updated!", "success");
        } else {
          showToast("Activity marked incomplete. Recovery chart updated.", "info");
        }

        // Fetch fresh tasks and re-render cards & charts
        const tRes = await fetch(`/api/recovery/tasks?user_id=${userId}`);
        const tJson = await tRes.json();
        if (tJson.success && tJson.data && tJson.data.tasks) {
          renderRecommendationCards(state.currentRecommendations, tJson.data.tasks);
        }

        loadUserRecoveryTasks();
        loadRecoveryProgressChart(currentChartDays);
      } else {
        showToast(json.error || "Failed to update task.", "error");
      }
    } catch (e) {
      showToast("Network error updating task.", "error");
    }
  };

  function initRecoveryTrackerModule() {
    // 1. Bulk Add Button in Report (kept for backward compatibility or manual re-sync)
    const btnBulk = document.getElementById("btn-bulk-add-recs");
    if (btnBulk) {
      btnBulk.addEventListener("click", async () => {
        if (!state.currentRecommendations || !state.currentRecommendations.length) {
          showToast("No active condition activities to add.", "info");
          return;
        }
        const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
        try {
          btnBulk.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Syncing...`;
          const res = await fetch("/api/recovery/tasks/bulk-add", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              user_id: userId,
              activities: state.currentRecommendations
            })
          });
          const json = await res.json();
          btnBulk.innerHTML = `<i class="fa-solid fa-calendar-check"></i> Synced to Routine`;
          if (json.success) {
            showToast("All recommended condition activities synced with your Daily Tasks!", "success");
            if (json.data && json.data.tasks) {
              renderRecommendationCards(state.currentRecommendations, json.data.tasks);
            }
            loadUserRecoveryTasks();
            loadRecoveryProgressChart(currentChartDays);
          }
        } catch (e) {
          btnBulk.innerHTML = `<i class="fa-solid fa-calendar-plus"></i> Add All to Daily Routine`;
          showToast("Failed to sync activities.", "error");
        }
      });
    }

    // Report Chart Time Filter Pills
    document.querySelectorAll("#card-report-recovery-progress .chart-pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#card-report-recovery-progress .chart-pill-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentChartDays = parseInt(btn.getAttribute("data-report-days")) || 14;
        loadRecoveryProgressChart(currentChartDays);
      });
    });

    // In-Report "Go to Daily Tracker Tab" Button
    const btnReportGoTracker = document.getElementById("btn-report-go-tracker");
    if (btnReportGoTracker) {
      btnReportGoTracker.addEventListener("click", () => {
        const navTabs = document.querySelectorAll("#main-nav-tabs .nav-tab");
        navTabs.forEach(t => {
          if (t.getAttribute("data-tab") === "recovery-tracker-tab") t.classList.add("active");
          else t.classList.remove("active");
        });
        switchTab("recovery-tracker-tab");
      });
    }

    // 2. Jump to Recovery Tab Button
    const btnJump = document.getElementById("btn-jump-recovery-tab");
    if (btnJump) {
      btnJump.addEventListener("click", () => {
        const navTabs = document.querySelectorAll("#main-nav-tabs .nav-tab");
        navTabs.forEach(t => {
          if (t.getAttribute("data-tab") === "recovery-tracker-tab") t.classList.add("active");
          else t.classList.remove("active");
        });
        switchTab("recovery-tracker-tab");
      });
    }

    // 3. Refresh Tasks Button
    const btnRefresh = document.getElementById("btn-refresh-tasks");
    if (btnRefresh) {
      btnRefresh.addEventListener("click", () => {
        loadUserRecoveryTasks();
        loadRecoveryProgressChart(currentChartDays);
        showToast("Refreshed daily tasks & recovery progress.", "info");
      });
    }

    // 4. Time Filter Buttons for Recovery Chart
    document.querySelectorAll(".chart-time-filters .chart-filter-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".chart-time-filters .chart-filter-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentChartDays = parseInt(btn.getAttribute("data-days")) || 14;
        loadRecoveryProgressChart(currentChartDays);
      });
    });

    // 5. Add Custom Task Modal Handlers
    const modalTask = document.getElementById("modal-add-recovery-task");
    const btnOpenTaskModal = document.getElementById("btn-open-add-task-modal");
    const btnCloseTaskModal = document.getElementById("btn-close-task-modal");
    const btnCancelTaskModal = document.getElementById("btn-cancel-task-modal");
    const btnSubmitTask = document.getElementById("btn-submit-recovery-task");

    if (btnOpenTaskModal && modalTask) {
      btnOpenTaskModal.addEventListener("click", () => modalTask.classList.remove("hidden"));
    }
    if (btnCloseTaskModal && modalTask) {
      btnCloseTaskModal.addEventListener("click", () => modalTask.classList.add("hidden"));
    }
    if (btnCancelTaskModal && modalTask) {
      btnCancelTaskModal.addEventListener("click", () => modalTask.classList.add("hidden"));
    }
    if (btnSubmitTask) {
      btnSubmitTask.addEventListener("click", submitAddCustomRecoveryTask);
    }

    // 6. Save Daily Vitals Check-in
    const btnSaveVitals = document.getElementById("btn-save-daily-vitals");
    if (btnSaveVitals) {
      btnSaveVitals.addEventListener("click", submitSaveDailyVitals);
    }
  }

  async function submitAddCustomRecoveryTask() {
    const title = document.getElementById("input-task-title")?.value.trim();
    if (!title) {
      showToast("Please enter a task title.", "error");
      return;
    }
    const category = document.getElementById("input-task-category")?.value || "Mobility & Strength";
    const target_frequency = document.getElementById("input-task-frequency")?.value || "Daily";
    const condition_target = document.getElementById("input-task-condition")?.value.trim() || "General Recovery";
    const duration_mins = parseInt(document.getElementById("input-task-duration")?.value) || 15;
    const instruction = document.getElementById("input-task-instruction")?.value.trim() || "";
    const benefit = document.getElementById("input-task-benefit")?.value.trim() || "";

    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;

    try {
      const res = await fetch("/api/recovery/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          title, category, target_frequency, condition_target, duration_mins, instruction, benefit
        })
      });
      const json = await res.json();
      if (json.success) {
        showToast(`Task '${title}' added to your daily schedule!`, "success");
        document.getElementById("modal-add-recovery-task")?.classList.add("hidden");
        document.getElementById("form-add-recovery-task")?.reset();
        loadUserRecoveryTasks();
        loadRecoveryProgressChart(currentChartDays);
      }
    } catch (e) {
      showToast("Failed to save task.", "error");
    }
  }

  async function submitSaveDailyVitals() {
    const pain_level = parseFloat(document.getElementById("input-daily-pain")?.value) || 3.5;
    const notes = document.getElementById("input-daily-notes")?.value.trim() || "";
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;

    try {
      const res = await fetch("/api/recovery/log-vitals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          pain_level,
          notes
        })
      });
      const json = await res.json();
      if (json.success) {
        showToast("Daily check-in saved! Recovery progression chart updated.", "success");
        loadRecoveryProgressChart(currentChartDays);
      }
    } catch (e) {
      showToast("Failed to log daily vitals.", "error");
    }
  }

  async function loadUserRecoveryTasks(date) {
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
    const container = document.getElementById("daily-tasks-checklist-container");
    if (!container) return;

    try {
      const url = `/api/recovery/tasks?user_id=${userId}${date ? '&date=' + date : ''}`;
      const res = await fetch(url);
      const json = await res.json();
      if (!json.success || !json.data) return;

      const { tasks, total_tasks, completed_count, adherence_pct, streak_days, vitals } = json.data;

      // Update counters & meters
      const meter = document.getElementById("today-tasks-meter");
      const countEl = document.getElementById("today-tasks-count");
      const streakEl = document.getElementById("streak-days-count");
      const adherenceLabel = document.getElementById("today-adherence-label");
      const dateEl = document.getElementById("tracker-current-date");

      if (meter) meter.style.width = `${adherence_pct}%`;
      if (countEl) countEl.innerText = `${completed_count} / ${total_tasks} Completed`;
      if (streakEl) streakEl.innerText = `${streak_days}-Day`;
      if (adherenceLabel) adherenceLabel.innerText = `${adherence_pct}% Done Today`;
      if (dateEl) {
        const dObj = new Date();
        dateEl.innerText = dObj.toLocaleDateString("en-US", { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
      }

      // Update Slider value if vitals returned
      if (vitals && vitals.pain_level !== null && vitals.pain_level !== undefined) {
        const painSlider = document.getElementById("input-daily-pain");
        const painBadge = document.getElementById("val-daily-pain-badge");
        if (painSlider) painSlider.value = vitals.pain_level;
        if (painBadge) painBadge.innerText = vitals.pain_level;
      }

      if (tasks.length === 0) {
        container.innerHTML = `
          <div class="empty-placeholder text-center" style="padding: 28px 16px;">
            <i class="fa-solid fa-list-check" style="font-size: 1.8rem; color: var(--text-muted); margin-bottom: 8px;"></i>
            <p>No active tasks yet for today.</p>
            <p style="font-size: 0.8rem; color: var(--text-muted);">Run an assessment to get condition-based recommendations or click '+ Add Custom Task'.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = tasks.map(t => `
        <div class="task-card-item ${t.is_completed_today ? 'completed' : ''}" data-task-id="${t.id}">
          <div class="task-check-circle" onclick="window.toggleRecoveryTask(${t.id})" title="${t.is_completed_today ? 'Mark uncompleted' : 'Mark completed today'}">
            <i class="fa-solid fa-check"></i>
          </div>
          <div class="task-info-content">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
              <h4>${escapeHtml(t.title)}</h4>
              <button type="button" class="task-delete-btn" onclick="window.deleteRecoveryTask(${t.id})" title="Remove task">
                <i class="fa-regular fa-trash-can"></i>
              </button>
            </div>
            <p style="font-size: 0.82rem; color: var(--text-secondary); margin: 2px 0 6px;">${escapeHtml(t.instruction || t.benefit || '')}</p>
            <div class="task-tags-row">
              <span class="task-tag"><i class="fa-solid fa-tag text-teal"></i> ${escapeHtml(t.category)}</span>
              <span class="task-tag"><i class="fa-regular fa-clock"></i> ${escapeHtml(t.target_frequency)}</span>
              <span class="task-tag"><i class="fa-solid fa-notes-medical text-rose"></i> ${escapeHtml(t.condition_target)}</span>
              <span class="task-tag"><i class="fa-solid fa-hourglass-half"></i> ${t.duration_mins} min</span>
            </div>
          </div>
        </div>
      `).join("");

    } catch (e) {
      console.warn("Error loading recovery tasks", e);
    }
  }

  window.toggleRecoveryTask = async function(taskId) {
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
    try {
      const res = await fetch("/api/recovery/tasks/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, task_id: taskId })
      });
      const json = await res.json();
      if (json.success) {
        if (json.is_completed) {
          showToast("Activity completed! Recovery chart and index updated.", "success");
        } else {
          showToast("Task marked incomplete. Recovery chart updated.", "info");
        }

        // Keep report recommendation cards in sync
        if (state.currentRecommendations && state.currentRecommendations.length) {
          const tRes = await fetch(`/api/recovery/tasks?user_id=${userId}`);
          const tJson = await tRes.json();
          if (tJson.success && tJson.data && tJson.data.tasks) {
            renderRecommendationCards(state.currentRecommendations, tJson.data.tasks);
          }
        }

        loadUserRecoveryTasks();
        loadRecoveryProgressChart(currentChartDays);
      }
    } catch (e) {
      showToast("Failed to toggle task.", "error");
    }
  };

  window.deleteRecoveryTask = async function(taskId) {
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
    try {
      const res = await fetch(`/api/recovery/tasks/${taskId}?user_id=${userId}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) {
        showToast("Task removed.", "info");

        if (state.currentRecommendations && state.currentRecommendations.length) {
          const tRes = await fetch(`/api/recovery/tasks?user_id=${userId}`);
          const tJson = await tRes.json();
          if (tJson.success && tJson.data && tJson.data.tasks) {
            renderRecommendationCards(state.currentRecommendations, tJson.data.tasks);
          }
        }

        loadUserRecoveryTasks();
        loadRecoveryProgressChart(currentChartDays);
      }
    } catch (e) {
      showToast("Failed to remove task.", "error");
    }
  };

  window.addSingleRecommendationToTasks = async function(recId) {
    const act = (state.currentRecommendations || []).find(a => a.id === recId);
    if (!act) return;
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;
    try {
      const res = await fetch("/api/recovery/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          title: act.title,
          category: act.category,
          target_frequency: act.target_frequency,
          condition_target: act.condition_target,
          instruction: act.instruction,
          benefit: act.benefit,
          duration_mins: act.duration_mins,
          icon: act.icon
        })
      });
      const json = await res.json();
      if (json.success) {
        showToast(`Added to Daily Routine: ${act.title}`, "success");
        loadUserRecoveryTasks();
        loadRecoveryProgressChart(currentChartDays);
      }
    } catch (e) {
      showToast("Failed to add task.", "error");
    }
  };

  async function loadRecoveryProgressChart(days = currentChartDays) {
    const userId = state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : 1;

    try {
      const res = await fetch(`/api/recovery/progress?user_id=${userId}&days=${days}`);
      const json = await res.json();
      if (!json.success || !json.data) return;

      const chartData = json.data;
      const { labels, adherence, recovery_score, pain_levels, summary } = chartData;

      // Update stat cards in Daily Tracker Tab
      const elAdh = document.getElementById("stat-adherence-val");
      const elRec = document.getElementById("stat-recovery-score-val");
      const elPain = document.getElementById("stat-pain-val");
      const elStreak = document.getElementById("stat-streak-val");
      const elHeadline = document.getElementById("chart-status-headline");

      if (elAdh) elAdh.innerText = `${summary.avg_adherence_pct}%`;
      if (elRec) elRec.innerHTML = `${summary.current_recovery_index} <small style="font-size: 0.9rem; font-weight: 500;">/ 100</small>`;
      if (elPain) elPain.innerHTML = `${summary.current_pain} <small style="font-size: 0.9rem; font-weight: 500;">/ 10</small>`;
      if (elStreak) elStreak.innerText = `${summary.active_days_tracked} Days`;
      if (elHeadline) elHeadline.innerText = `${summary.status_headline} (${days}-Day Trajectory)`;

      // Update stat cards in Report Assessment Results
      const rAdh = document.getElementById("report-stat-adherence-val");
      const rRec = document.getElementById("report-stat-recovery-score-val");
      const rPain = document.getElementById("report-stat-pain-val");
      const rStreak = document.getElementById("report-stat-streak-val");
      const rHeadline = document.getElementById("report-chart-status-headline");
      const rTasksCount = document.getElementById("report-stat-tasks-count");
      const rRecGain = document.getElementById("report-stat-recovery-gain");
      const rPainDelta = document.getElementById("report-stat-pain-delta");

      if (rAdh) rAdh.innerText = `${adherence[adherence.length - 1] !== undefined ? adherence[adherence.length - 1] : summary.avg_adherence_pct}%`;
      if (rRec) rRec.innerHTML = `${summary.current_recovery_index} <small style="font-size: 0.9rem; font-weight: 500;">/ 100</small>`;
      if (rPain) rPain.innerHTML = `${summary.current_pain} <small style="font-size: 0.9rem; font-weight: 500;">/ 10</small>`;
      if (rStreak) rStreak.innerText = `${summary.active_days_tracked} Days Active`;
      if (rHeadline) rHeadline.innerText = `${summary.status_headline} (${days}-Day Trajectory)`;
      if (rRecGain) rRecGain.innerHTML = `<i class="fa-solid fa-arrow-trend-up"></i> +${summary.recovery_gain_pts} pts gain`;
      if (rPainDelta) {
        const relief = summary.pain_reduction_pts;
        rPainDelta.innerHTML = `<i class="fa-solid fa-arrow-down"></i> ${relief > 0 ? '-' + relief : '0.0'} pts relief`;
      }

      // Helper function to create or update a Chart.js instance on a canvas
      function buildChartInstance(canvasEl, existingInstance) {
        if (!canvasEl || !window.Chart) return null;
        if (existingInstance) {
          existingInstance.destroy();
        }

        const isDark = document.body.classList.contains("theme-dark");
        const textColor = isDark ? "#9ca3af" : "#4b5563";
        const gridColor = isDark ? "rgba(255, 255, 255, 0.07)" : "rgba(0, 0, 0, 0.06)";

        const ctx = canvasEl.getContext("2d");
        const gradientRec = ctx.createLinearGradient(0, 0, 0, 260);
        gradientRec.addColorStop(0, "rgba(16, 185, 129, 0.28)");
        gradientRec.addColorStop(1, "rgba(16, 185, 129, 0.0)");

        return new Chart(canvasEl, {
          type: "line",
          data: {
            labels: labels,
            datasets: [
              {
                label: "Recovery Vitality Index (0-100)",
                data: recovery_score,
                borderColor: "#10b981",
                backgroundColor: gradientRec,
                fill: true,
                tension: 0.35,
                borderWidth: 2.8,
                pointRadius: 4,
                pointBackgroundColor: "#10b981",
                pointHoverRadius: 6,
                yAxisID: "y"
              },
              {
                label: "Daily Adherence (%)",
                data: adherence,
                borderColor: "#22d3ee",
                backgroundColor: "transparent",
                borderDash: [4, 4],
                borderWidth: 2,
                tension: 0.25,
                pointRadius: 3,
                pointBackgroundColor: "#22d3ee",
                yAxisID: "y"
              },
              {
                label: "Pain Severity (0-10)",
                data: pain_levels,
                borderColor: "#fb7185",
                backgroundColor: "transparent",
                borderWidth: 2.2,
                tension: 0.35,
                pointRadius: 4,
                pointBackgroundColor: "#fb7185",
                yAxisID: "y1"
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
              mode: "index",
              intersect: false
            },
            plugins: {
              legend: {
                display: false
              },
              tooltip: {
                backgroundColor: isDark ? "rgba(15, 23, 42, 0.95)" : "rgba(255, 255, 255, 0.95)",
                titleColor: isDark ? "#ffffff" : "#111827",
                bodyColor: isDark ? "#e2e8f0" : "#374151",
                borderColor: isDark ? "rgba(148, 163, 184, 0.2)" : "rgba(0,0,0,0.1)",
                borderWidth: 1,
                padding: 10,
                boxPadding: 4,
                callbacks: {
                  label: function(context) {
                    let label = context.dataset.label || '';
                    if (label.includes("Index")) return ` ${label}: ${context.parsed.y} / 100`;
                    if (label.includes("Adherence")) return ` ${label}: ${context.parsed.y}%`;
                    if (label.includes("Pain")) return ` ${label}: ${context.parsed.y} / 10`;
                    return ` ${label}: ${context.parsed.y}`;
                  }
                }
              }
            },
            scales: {
              x: {
                grid: { color: gridColor },
                ticks: { color: textColor, font: { size: 11 } }
              },
              y: {
                type: "linear",
                position: "left",
                min: 0,
                max: 100,
                grid: { color: gridColor },
                ticks: {
                  color: textColor,
                  font: { size: 10 },
                  callback: (v) => `${v}`
                }
              },
              y1: {
                type: "linear",
                position: "right",
                min: 0,
                max: 10,
                grid: { display: false },
                ticks: {
                  color: "#fb7185",
                  font: { size: 10 },
                  callback: (v) => `${v}`
                }
              }
            }
          }
        });
      }

      // Render chart on Tracker Tab canvas if present
      const canvasTracker = document.getElementById("recovery-progress-chart");
      if (canvasTracker) {
        recoveryProgressChartInstance = buildChartInstance(canvasTracker, recoveryProgressChartInstance);
      }

      // Render chart on Assessment Report canvas if present
      const canvasReport = document.getElementById("report-recovery-progress-chart");
      if (canvasReport) {
        reportRecoveryProgressChartInstance = buildChartInstance(canvasReport, reportRecoveryProgressChartInstance);
      }

    } catch (e) {
      console.warn("Error loading recovery chart", e);
    }
  }

  // =========================================================================
  // 12. BILINGUAL AI VOICE ASSISTANT & AUDIO FORM AUTO-FILL
  // =========================================================================
  function initVoiceAssistantModule() {
    let selectedLang = currentAppLanguage || "en-US";
    window._syncVoiceAssistantLanguage = (lang) => {
      selectedLang = lang;
    };
    let recognition = null;
    let isRecording = false;
    let recordingBaseTranscript = "";

    const btnHindi = document.getElementById("btn-lang-hindi");
    const btnEnglish = document.getElementById("btn-lang-english");
    const btnRecord = document.getElementById("btn-voice-record");
    const recordText = document.getElementById("voice-record-btn-text");
    const soundWave = document.getElementById("voice-sound-wave");
    const statusText = document.getElementById("voice-status-text");
    const transcriptBox = document.getElementById("voice-transcript-text");
    const btnClear = document.getElementById("btn-clear-transcript");
    const btnParse = document.getElementById("btn-parse-transcript-text");
    const fileInput = document.getElementById("voice-file-upload");
    const bubble = document.getElementById("voice-feedback-bubble");
    const assistantText = document.getElementById("voice-assistant-text");
    const missingWrap = document.getElementById("voice-missing-fields-tags");
    const btnReplay = document.getElementById("btn-replay-assistant-voice");
    const btnPredict = document.getElementById("btn-predict");

    let lastAssistantSpeech = "";

    // Normalize repeated speech chunks without removing ordinary repeated words.
    // Handles cases where browsers/audio services return the same sentence twice.
    function normalizeTranscriptText(value) {
      return String(value || "").replace(/[\s\u00a0]+/g, " ").trim();
    }

    function appendTranscriptOnce(existingText, incomingText) {
      const existing = normalizeTranscriptText(existingText);
      const incoming = normalizeTranscriptText(incomingText);
      if (!existing) return incoming;
      if (!incoming) return existing;

      const norm = (text) => text.toLocaleLowerCase().replace(/[.,!?;:]+/g, " ").replace(/\s+/g, " ").trim();
      const oldNorm = norm(existing);
      const newNorm = norm(incoming);
      if (!newNorm) return existing;
      if (oldNorm === newNorm || oldNorm.endsWith(newNorm)) return existing;
      if (newNorm.startsWith(oldNorm)) return incoming;

      // Avoid duplicating overlapping final/interim chunks at the join boundary.
      const oldWords = existing.split(" ");
      const newWords = incoming.split(" ");
      const oldLower = oldWords.map(w => w.toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
      const newLower = newWords.map(w => w.toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
      const maxOverlap = Math.min(oldWords.length, newWords.length, 30);
      for (let count = maxOverlap; count > 0; count--) {
        const left = oldLower.slice(-count).join(" ");
        const right = newLower.slice(0, count).join(" ");
        if (left && left === right) return [...oldWords, ...newWords.slice(count)].join(" ").trim();
      }
      return `${existing} ${incoming}`.trim();
    }

    // Language toggle
    if (btnHindi && btnEnglish) {
      btnHindi.addEventListener("click", () => {
        switchGlobalLanguage("hi-IN", true);
      });

      btnEnglish.addEventListener("click", () => {
        switchGlobalLanguage("en-US", true);
      });
    }

    // Clear transcript
    if (btnClear && transcriptBox) {
      btnClear.addEventListener("click", () => {
        transcriptBox.value = "";
        assessmentTranscript = "";
        saveAssessmentDraft();
        if (bubble) bubble.classList.add("hidden");
        if (statusText) statusText.innerText = "Transcript cleared. Ready to record.";
      });
    }

    // Silence detection timer for hands-free voice auto-processing
    let speechSilenceTimer = null;
    function resetSilenceTimer() {
      if (speechSilenceTimer) clearTimeout(speechSilenceTimer);
      speechSilenceTimer = setTimeout(() => {
        if (isRecording && recognition) {
          if (statusText) statusText.innerText = selectedLang === "hi-IN" ? "Aap chup hue, jankari process ho rahi hai..." : "Speech paused. Processing voice...";
          try { recognition.stop(); } catch (_) {}
        }
      }, 3500); // 3.5s of natural pause allows multi-clause speech without premature cut-off
    }

    // Web Speech API
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (SpeechRec) {
      recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        recordingBaseTranscript = transcriptBox ? transcriptBox.value.trim() : "";
        isRecording = true;
        if (btnRecord) {
          btnRecord.classList.add("recording");
          if (recordText) recordText.innerText = selectedLang === "hi-IN" ? "Stop (सुन रहे हैं...)" : "Stop Speaking (Listening...)";
        }
        if (soundWave) soundWave.classList.remove("hidden");
        if (statusText) statusText.innerText = selectedLang === "hi-IN" ? "Aap bol sakte hain, sun rahe hain..." : "Listening... Speak your health details.";
      };

      recognition.onresult = (event) => {
        resetSilenceTimer();
        const finalParts = [];
        const interimParts = [];
        for (let i = 0; i < event.results.length; ++i) {
          const phrase = normalizeTranscriptText(event.results[i][0].transcript);
          if (!phrase) continue;
          if (event.results[i].isFinal) finalParts.push(phrase);
          else interimParts.push(phrase);
        }
        if (transcriptBox) {
          const sessionText = finalParts.reduce((acc, phrase) => appendTranscriptOnce(acc, phrase), "");
          const previewSession = appendTranscriptOnce(sessionText, interimParts.join(" "));
          const combined = appendTranscriptOnce(recordingBaseTranscript, previewSession);
          transcriptBox.value = combined;
          if (sessionText) {
            assessmentTranscript = appendTranscriptOnce(recordingBaseTranscript, sessionText);
            saveAssessmentDraft();
          }
        }
      };

      recognition.onerror = (event) => {
        console.warn("Speech recognition error:", event.error);
        if (speechSilenceTimer) clearTimeout(speechSilenceTimer);
        stopRecordingUI();
        if (event.error === "no-speech") {
          if (statusText) statusText.innerText = "No voice heard. Click mic or choose a quick voice phrase.";
          showToast("No speech detected. Please speak closer to mic or click a Quick Voice phrase.", "info");
        } else if (event.error === "network") {
          if (statusText) statusText.innerText = "Speech network offline. Use Quick Voice phrases or type below.";
          showToast("Mic speech service network error. You can click Quick Voice phrases or upload audio.", "warning");
        } else if (event.error === "not-allowed") {
          if (statusText) statusText.innerText = "Mic blocked. Allow mic in browser address bar.";
          showToast("Microphone permission blocked. Please allow mic in browser settings.", "error");
        } else {
          if (statusText) statusText.innerText = `Mic alert: ${event.error}`;
        }
      };

      recognition.onend = () => {
        if (speechSilenceTimer) clearTimeout(speechSilenceTimer);
        stopRecordingUI();
        const currentVal = transcriptBox ? transcriptBox.value.trim() : "";
        if (currentVal) {
          processTranscriptWithNLP(currentVal);
        }
      };
    } else {
      if (statusText) statusText.innerText = "Live mic requires Chrome/Edge Web Speech API. Audio file upload supported.";
    }

    function stopRecordingUI() {
      isRecording = false;
      if (btnRecord) {
        btnRecord.classList.remove("recording");
        if (recordText) recordText.innerText = "Start Speaking (Mic)";
      }
      if (soundWave) soundWave.classList.add("hidden");
      if (statusText) statusText.innerText = "Processing voice note...";
    }

    if (btnRecord) {
      btnRecord.addEventListener("click", () => {
        if (!recognition) {
          showToast("Live microphone requires Google Chrome or Microsoft Edge. Please upload an audio file or click quick presets.", "info");
          return;
        }
        if (!isRecording) {
          stopAllSpeechAudio();
          recognition.lang = selectedLang;
          try {
            recognition.start();
          } catch (e) {
            try { recognition.stop(); } catch (_) {}
          }
        } else {
          try { recognition.stop(); } catch (_) {}
        }
      });
    }

    // Quick Voice Preset Chips
    document.querySelectorAll(".btn-voice-preset-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        stopAllSpeechAudio();
        const phrase = chip.getAttribute("data-phrase");
        if (!phrase) return;
        const existing = transcriptBox ? transcriptBox.value.trim() : "";
        const combined = existing ? appendTranscriptOnce(existing, phrase) : phrase;
        if (transcriptBox) transcriptBox.value = combined;
        assessmentTranscript = combined;
        saveAssessmentDraft();
        if (statusText) statusText.innerText = "Preset selected. Extracting and filling form...";
        processTranscriptWithNLP(combined);
        showToast("Voice preset applied! Extracting health details...", "info");
      });
    });

    // Auto-extract on text input debounce or Enter key
    let transcriptInputDebounce = null;
    if (transcriptBox) {
      transcriptBox.addEventListener("input", () => {
        clearTimeout(transcriptInputDebounce);
        const text = transcriptBox.value.trim();
        assessmentTranscript = text;
        saveAssessmentDraft();
        if (text.length >= 6) {
          transcriptInputDebounce = setTimeout(() => {
            processTranscriptWithNLP(text);
          }, 850);
        }
      });
      transcriptBox.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const text = transcriptBox.value.trim();
          if (text) processTranscriptWithNLP(text);
        }
      });
    }

    // Audio file upload
    if (fileInput) {
      fileInput.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (statusText) statusText.innerText = "Transcribing uploaded audio...";
        if (soundWave) soundWave.classList.remove("hidden");

        const formData = new FormData();
        formData.append("audio", file);
        formData.append("language", selectedLang);

        try {
          const res = await fetch("/api/audio/upload", {
            method: "POST",
            body: formData
          });
          let json;
          try { json = await res.json(); } catch (_) { throw new Error("Server returned an unreadable audio response."); }
          if (soundWave) soundWave.classList.add("hidden");

          if (json.success) {
            if (transcriptBox && json.transcript) {
              const existing = transcriptBox.value.trim();
              transcriptBox.value = appendTranscriptOnce(existing, json.transcript);
              assessmentTranscript = transcriptBox.value.trim();
              saveAssessmentDraft();
            }
            // Re-extract from the complete cumulative transcript so earlier facts remain present.
            await processTranscriptWithNLP(transcriptBox ? transcriptBox.value : json.transcript);
          } else {
            showToast(json.error || "Audio upload could not be transcribed. Use live mic or .wav.", "error");
            if (statusText) statusText.innerText = "Audio transcription failed";
          }
        } catch (err) {
          if (soundWave) soundWave.classList.add("hidden");
          showToast("Error uploading audio file", "error");
          if (statusText) statusText.innerText = "Error uploading audio";
        }
      });
    }

    // Extract manual / edited transcript
    if (btnParse && transcriptBox) {
      btnParse.addEventListener("click", () => {
        const text = transcriptBox.value.trim();
        if (!text) {
          showToast("Please speak or write your clinical information first.", "error");
          return;
        }
        processTranscriptWithNLP(text);
      });
    }

    async function processTranscriptWithNLP(text) {
      if (statusText) statusText.innerText = selectedLang === "hi-IN" ? "Aapki jankari samjhi ja rahi hai..." : "Understanding your information...";
      try {
        assessmentTranscript = text.trim();
        saveAssessmentDraft();
        const res = await fetch("/api/audio/extract-form", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript: text, language: selectedLang, current_state: state })
        });
        const json = await res.json();
        if (json.success) {
          applyExtractedEntities(json);
        } else {
          showToast(json.error || "Failed to extract entities", "error");
        }
      } catch (e) {
        console.warn("Extraction failed", e);
        showToast("Network error extracting parameters", "error");
      }
    }

    function applyExtractedEntities(result) {
      window.applyExtractedEntities = applyExtractedEntities;
      const payload = result || {};
      const extracted = payload.extracted || (payload.age !== undefined || payload.pain_location !== undefined || payload.pain_present !== undefined ? payload : {});
      const missing_fields = payload.missing_fields || [];
      const feedback = payload.feedback || {};
      const is_ready_for_assessment = !!payload.is_ready_for_assessment;

      const markBadgeProvided = (badgeId, text) => {
        const badge = document.getElementById(badgeId);
        if (badge) {
          badge.innerText = text;
          badge.classList.add("badge-provided");
        }
      };
      const markInputProvided = (el) => {
        if (!el) return;
        markControlProvided(el);
        el.classList.add("field-just-updated");
        setTimeout(() => el.classList.remove("field-just-updated"), 900);
      };

      // Merge voice answers with prior answers; only explicit extracted values overwrite a field.
      // 1. Age
      if (extracted.age !== undefined) {
        markAssessmentFieldProvided("age");
        const ageEl = document.getElementById("input-age");
        if (ageEl) {
          ageEl.value = extracted.age;
          markInputProvided(ageEl);
        }
        markBadgeProvided("val-age", `${extracted.age} yrs`);
        state.age = extracted.age;
      }

      // 2. Gender
      if (extracted.gender !== undefined) {
        markAssessmentFieldProvided("gender");
        const gRadio = document.querySelector(`input[name="gender"][value="${extracted.gender}"]`);
        if (gRadio) {
          gRadio.checked = true;
          markControlProvided(gRadio);
          const seg = gRadio.closest(".segmented-control");
          if (seg) seg.classList.add("field-provided-wrap");
          state.gender = extracted.gender;
        }
      }

      // 3. Weight & Height
      if (extracted.weight_kg !== undefined) {
        markAssessmentFieldProvided("weight_kg");
        const wEl = document.getElementById("input-weight");
        if (wEl) {
          wEl.value = extracted.weight_kg;
          markInputProvided(wEl);
        }
        markBadgeProvided("val-weight", `${extracted.weight_kg} kg`);
        state.weight_kg = extracted.weight_kg;
      }
      if (extracted.height_cm !== undefined) {
        markAssessmentFieldProvided("height_cm");
        const hEl = document.getElementById("input-height");
        if (hEl) {
          hEl.value = extracted.height_cm;
          markInputProvided(hEl);
        }
        markBadgeProvided("val-height", `${extracted.height_cm} cm`);
        state.height_cm = extracted.height_cm;
      }

      // 4. Katz 6 ADL Domains (0: Fully Dependent, 1: Partially Dependent, 2: Independent)
      const adlDomains = ["eating", "bathing", "dressing", "toileting", "moving", "walking"];
      adlDomains.forEach(domain => {
        if (extracted[domain] !== undefined) {
          markAssessmentFieldProvided(domain);
          const rawScore = extracted[domain];
          const isDep = (rawScore === 1 || rawScore === "Dependent" || (rawScore === 0 && rawScore !== 2));
          const normScore = isDep ? 1 : 0;
          state[domain] = normScore;
          const card = document.querySelector(`.adl-item-card[data-domain="${domain}"]`);
          if (card) {
            card.classList.add("field-provided-wrap", "field-just-updated");
            setTimeout(() => card.classList.remove("field-just-updated"), 900);
            const btns = card.querySelectorAll(".adl-btn");
            btns.forEach(b => {
              const btnScore = parseInt(b.getAttribute("data-score"));
              const isActive = (btnScore === 1 ? normScore === 1 : normScore === 0);
              if (isActive) {
                b.classList.add("active");
              } else {
                b.classList.remove("active");
              }
            });
          }
        }
      });

      // 5. Pain Profile
      if (extracted.pain_present !== undefined) {
        markAssessmentFieldProvided("pain_present");
        state.pain_present = extracted.pain_present;
        const ppRadio = document.querySelector(`input[name="pain_present"][value="${extracted.pain_present}"]`);
        if (ppRadio) {
          ppRadio.checked = true;
          markControlProvided(ppRadio);
          const seg = ppRadio.closest(".segmented-control");
          if (seg) seg.classList.add("field-provided-wrap");
        }

        const details = document.getElementById("pain-details-wrap");
        if (details) {
          details.style.opacity = state.pain_present ? "1" : "0.35";
          details.style.pointerEvents = state.pain_present ? "auto" : "none";
        }
        if (Number(extracted.pain_present) === 0) {
          state.pain_location = "None";
          const otherWrap = document.getElementById("pain-other-custom-wrap");
          if (otherWrap) otherWrap.classList.add("hidden");
          const otherInput = document.getElementById("input-pain-other");
          if (otherInput) otherInput.value = "";
          document.querySelectorAll('input[name="pain_loc"]').forEach(el => el.checked = false);
        }
      }
      if (extracted.pain_level !== undefined) {
        const pNum = Number(extracted.pain_level);
        if (pNum >= 1 && pNum <= 10) {
          state.pain_level = pNum;
          markAssessmentFieldProvided("pain_level");
          const plEl = document.getElementById("input-pain-level");
          if (plEl) {
            plEl.value = pNum;
            markInputProvided(plEl);
          }
          markBadgeProvided("val-pain-level", `${pNum} / 10`);
        } else if (pNum === 0 && Number(extracted.pain_present) === 0) {
          state.pain_level = 0;
          markAssessmentFieldProvided("pain_level");
          const plEl = document.getElementById("input-pain-level");
          if (plEl) plEl.value = 0;
          markBadgeProvided("val-pain-level", `0 (No Pain)`);
        }
      } else if (Number(state.pain_present) === 1 && (!state.pain_level || Number(state.pain_level) < 1)) {
        state.pain_level = null;
        state._providedFields = (state._providedFields || []).filter(f => f !== "pain_level");
        const plVal = document.getElementById("val-pain-level");
        if (plVal) {
          plVal.innerText = "Mandatory (1-10)";
          plVal.classList.remove("badge-provided");
        }
      }
      const hasExtractedPainLoc = (extracted.pain_location !== undefined && extracted.pain_location !== 'None') || (extracted.pain_location_other && extracted.pain_location_other !== 'None');
      if (hasExtractedPainLoc) {
        markAssessmentFieldProvided("pain_location");
        const rawLoc = extracted.pain_location || extracted.pain_location_other || "";
        const standardLocs = STANDARD_PAIN_LOCATIONS;
        const normalizedLoc = normalizePainLocation(rawLoc);
        const otherRadio = document.getElementById("pain-loc-other");
        const otherWrap = document.getElementById("pain-other-custom-wrap");
        const otherInput = document.getElementById("input-pain-other");

        if (standardLocs.includes(normalizedLoc)) {
          state.pain_location = normalizedLoc;
          const locRadio = document.querySelector(`input[name="pain_loc"][value="${normalizedLoc}"]`);
          document.querySelectorAll('input[name="pain_loc"]').forEach(el => {
            el.checked = (el === locRadio);
            if (el.checked) markControlProvided(el);
          });
          if (otherRadio) otherRadio.checked = false;
          if (otherWrap) otherWrap.classList.add("hidden");
          if (otherInput) otherInput.value = "";
        } else {
          // Unlisted pain location: auto-select "Other", unhide custom wrap, and auto-type location into input
          const customLoc = (extracted.pain_location_other || (extracted.pain_location !== "Other" ? extracted.pain_location : "") || "").trim();
          const finalCustomName = (customLoc && customLoc.toLowerCase() !== "other" && customLoc.toLowerCase() !== "none") ? customLoc : "";
          state.pain_location = finalCustomName || "Other";

          document.querySelectorAll('input[name="pain_loc"]').forEach(el => {
            el.checked = (el === otherRadio);
          });
          if (otherRadio) {
            otherRadio.checked = true;
            markControlProvided(otherRadio);
          }
          if (otherWrap) {
            otherWrap.classList.remove("hidden");
            try { otherWrap.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) {}
          }
          if (otherInput) {
            otherInput.value = finalCustomName;
            otherInput.dispatchEvent(new Event("input", { bubbles: true }));
            otherInput.dispatchEvent(new Event("change", { bubbles: true }));
            if (finalCustomName) {
              markInputProvided(otherInput);
              otherInput.classList.add("field-just-updated");
              setTimeout(() => otherInput.classList.remove("field-just-updated"), 1200);
            }
          }
        }
      }

      // 6. Comorbidities (including an explicit "no disease" answer and unlisted conditions)
      const chronicMap = {
        diabetes: "comorb-diabetes", hypertension: "comorb-hypertension", heart_disease: "comorb-heart",
        arthritis: "comorb-arthritis", stroke: "comorb-stroke", respiratory_disease: "comorb-respiratory",
        kidney_disease: "comorb-kidney", other_chronic_condition: "comorb-other"
      };
      if (extracted.chronic_conditions_none || extracted.disease_status_provided || extracted.other_disease_name ||
          ["diabetes","hypertension","heart_disease","arthritis","stroke","respiratory_disease","kidney_disease"].some(k => extracted[k] !== undefined)) {
        diseaseStatusProvided = true;
        markAssessmentFieldProvided("diseases");
      }
      if (extracted.other_disease_name) {
        state.other_chronic_condition = 1;
        state.other_disease_name = extracted.other_disease_name;
        const otherCb = document.getElementById("comorb-other");
        if (otherCb) {
          otherCb.checked = true;
          const otherCard = otherCb.closest(".checkbox-card");
          if (otherCard) otherCard.classList.add("field-provided-wrap", "active");
        }
        const otherInput = document.getElementById("input-other-disease-name");
        if (otherInput) { otherInput.value = extracted.other_disease_name; markInputProvided(otherInput); }
        const otherWrap = document.getElementById("other-disease-name-wrap"); if (otherWrap) otherWrap.style.display = "block";
      }
      if (extracted.chronic_conditions_none) {
        state.chronic_conditions_none = true;
        state.other_disease_name = "";
        ["diabetes","hypertension","heart_disease","arthritis","stroke","respiratory_disease","kidney_disease","other_chronic_condition"].forEach(k => state[k] = 0);
        Object.keys(chronicMap).forEach(key => {
          const cb = document.getElementById(chronicMap[key]);
          if (cb) {
            cb.checked = false;
            const card = cb.closest(".checkbox-card");
            if (card) card.classList.remove("field-provided-wrap", "active");
          }
        });
        const otherInput = document.getElementById("input-other-disease-name"); if (otherInput) otherInput.value = "";
        const otherWrap = document.getElementById("other-disease-name-wrap"); if (otherWrap) otherWrap.style.display = "none";
        const noneBox = document.getElementById("comorb-none");
        if (noneBox) {
          noneBox.checked = true;
          const noneCard = noneBox.closest(".checkbox-card");
          if (noneCard) noneCard.classList.add("field-provided-wrap", "active");
        }
      }
      // 6. Comorbidities
      Object.keys(chronicMap).forEach(key => {
        if (extracted[key] !== undefined) {
          state[key] = extracted[key];
          const cb = document.getElementById(chronicMap[key]);
          if (cb) {
            cb.checked = Boolean(extracted[key]);
            const card = cb.closest(".checkbox-card");
            if (extracted[key]) {
              markControlProvided(cb);
              if (card) card.classList.add("field-provided-wrap", "active");
            } else {
              if (card) card.classList.remove("field-provided-wrap", "active");
            }
          }
        }
      });

      // 7. Mood and hearing, when explicitly stated in voice input
      if (extracted.depression_score !== undefined) {
        markAssessmentFieldProvided("depression_score");
        state.depression_score = extracted.depression_score;
        const moodEl = document.getElementById("input-depression");
        if (moodEl) {
          moodEl.value = extracted.depression_score;
          markInputProvided(moodEl);
        }
        markBadgeProvided("val-depression", `${extracted.depression_score} / 15`);
      }
      if (extracted.hearing_impairment !== undefined) {
        markAssessmentFieldProvided("hearing_impairment");
        state.hearing_impairment = extracted.hearing_impairment;
        const hearingRadio = document.querySelector(`input[name="hearing"][value="${extracted.hearing_impairment}"]`);
        if (hearingRadio) {
          hearingRadio.checked = true;
          markControlProvided(hearingRadio);
          const seg = hearingRadio.closest(".segmented-control");
          if (seg) seg.classList.add("field-provided-wrap");
        }
      }

      // 8. Medication Count
      if (extracted.medication_count !== undefined) {
        markAssessmentFieldProvided("medication_count");
        state.medication_count = extracted.medication_count;
        const mEl = document.getElementById("input-meds");
        if (mEl) {
          mEl.value = extracted.medication_count;
          markInputProvided(mEl);
        }
        markBadgeProvided("val-meds", `${extracted.medication_count} meds`);
      }

      // Keep all voice-derived information in the draft until final assessment.
      saveAssessmentDraft();
      updateAssessmentReadiness();
      // Update UI calculations (BMI & ADL)
      updateCalculatedUI();

      // Update Comprehensive Clinical Checklist UI
      if (result.checklist) {
        currentChecklist = result.checklist;
        currentInquiries = result.inquiries || [];
      }
      updateChecklistFromCurrentState();

      // Voice Speech Bubble & Missing Fields UI
      let voiceText = "";
      if (typeof feedback === "string") {
        voiceText = feedback;
      } else if (feedback && typeof feedback === "object") {
        voiceText = selectedLang === "hi-IN" ? (feedback.hindi || feedback.english || "") : (feedback.english || feedback.hindi || "");
      }
      lastAssistantSpeech = voiceText;

      if (bubble && assistantText && voiceText) {
        bubble.classList.remove("hidden");
        assistantText.innerText = voiceText;
        if (missingWrap) {
          missingWrap.innerHTML = "";
          const providedSet = new Set(state._providedFields || []);
          if (state.age !== null && state.age !== undefined && state.age !== "" && Number(state.age) >= 60) providedSet.add("age");
          if (state.gender) providedSet.add("gender");
          if (state.weight_kg !== null && state.weight_kg !== undefined && state.weight_kg !== "" && Number(state.weight_kg) >= 35) providedSet.add("weight_kg");
          if (state.height_cm !== null && state.height_cm !== undefined && state.height_cm !== "" && Number(state.height_cm) >= 120) providedSet.add("height_cm");
          ["eating", "bathing", "dressing", "toileting", "moving", "walking"].forEach(d => {
            if (state[d] !== null && state[d] !== undefined && Number.isFinite(Number(state[d]))) providedSet.add(d);
          });
          if (state.medication_count !== null && state.medication_count !== undefined && state.medication_count !== "") providedSet.add("medication_count");
          if (state.depression_score !== null && state.depression_score !== undefined && state.depression_score !== "") providedSet.add("depression_score");
          if (state.hearing_impairment !== null && state.hearing_impairment !== undefined && state.hearing_impairment !== "") providedSet.add("hearing_impairment");
          if (state.pain_present !== null && state.pain_present !== undefined) providedSet.add("pain_present");
          if (diseaseStatusProvided || state.chronic_conditions_none || ["diabetes", "hypertension", "heart_disease", "arthritis", "stroke", "respiratory_disease", "kidney_disease", "other_chronic_condition"].some(k => Number(state[k]) === 1)) {
            providedSet.add("diseases");
          }
          const actualMissing = REQUIRED_ASSESSMENT_FIELDS.filter(f => !providedSet.has(f));
          if (Number(state.pain_present) === 1) {
            const pLvl = Number(state.pain_level);
            if (!Number.isFinite(pLvl) || pLvl < 1 || pLvl > 10) {
              actualMissing.push("pain severity (1-10)");
            }
            if (!state.pain_location || state.pain_location === "None") {
              actualMissing.push("pain location");
            }
          }
          if (actualMissing.length > 0) {
            actualMissing.forEach(f => {
              const pill = document.createElement("span");
              pill.className = "missing-pill";
              pill.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> Missing: ${f.replace('_', ' ')}`;
              missingWrap.appendChild(pill);
            });
          }
        }
      }

      const allReady = (btnPredict && !btnPredict.disabled);
      if (statusText) {
        statusText.innerText = (is_ready_for_assessment || allReady)
          ? "Form auto-filled! Click 'Run Final Assessment' below."
          : "Details filled! Please answer remaining questions.";
      }

      // Speak Assistant Voice Aloud
      if (voiceText) {
        speakAssistantVoice(voiceText, selectedLang);
      }

      // Frontend readiness includes manually entered details as well as voice details.
      updateAssessmentReadiness();
      assessmentTranscript = transcriptBox ? transcriptBox.value.trim() : assessmentTranscript;
      saveAssessmentDraft();
      showToast("Voice details applied to the form and saved. Green fields indicate captured answers.", "success");
    }

    renderChecklistGridFn = renderChecklistGrid;
    function renderChecklistGrid(checklist, inquiries) {
      const keys = ["diseases", "eating", "toileting", "bathing", "dressing", "moving", "walking", "pain", "pain_level", "medications", "age", "gender", "weight", "height", "mood", "hearing"];
      const icons = {
        diseases: "fa-heart-pulse",
        eating: "fa-utensils",
        toileting: "fa-toilet",
        bathing: "fa-shower",
        dressing: "fa-shirt",
        moving: "fa-bed",
        walking: "fa-person-walking",
        pain: "fa-bolt",
        pain_level: "fa-gauge-high",
        medications: "fa-pills",
        age: "fa-cake-candles",
        gender: "fa-venus-mars",
        weight: "fa-weight-scale",
        height: "fa-ruler-vertical",
        mood: "fa-face-smile",
        hearing: "fa-ear-listen"
      };

      if (checklist && !checklist["pain_level"]) {
        if (Number(state.pain_present) === 0 || (checklist["pain"] && checklist["pain"].value === "None")) {
          checklist["pain_level"] = {
            title: "Pain Severity (16th)",
            status: "provided",
            value: "0 (No Pain)",
            question_hi: "Dard nahi hai (Score 0)",
            question_en: "No pain (Score 0)"
          };
        } else if (Number(state.pain_present) === 1) {
          const pLvl = Number(state.pain_level);
          const hasScore = Number.isFinite(pLvl) && pLvl >= 1 && pLvl <= 10;
          checklist["pain_level"] = {
            title: "Pain Severity (16th)",
            status: hasScore ? "provided" : "missing",
            value: hasScore ? `${pLvl} / 10` : null,
            question_hi: "Dard kitna severe hai? (1-10 number batayein)",
            question_en: "What is your pain severity level (1-10)?"
          };
        }
      }

      keys.forEach(k => {
        const badge = document.getElementById(`badge-chk-${k}`);
        if (!badge) return;
        const item = checklist ? checklist[k] : null;
        if (!item) return;

        const isAnswered = item.status === "provided";
        badge.className = `voice-check-badge ${isAnswered ? 'status-provided' : 'status-missing'}`;

        let valLabel = "";
        if (isAnswered && item.value !== null && item.value !== undefined) {
          if (k === "eating" || k === "toileting" || k === "bathing" || k === "dressing" || k === "moving" || k === "walking") {
            valLabel = item.value === 2 ? ": Indep" : item.value === 1 ? ": Assist" : ": Dep";
          } else if (k === "age") {
            valLabel = `: ${item.value}y`;
          } else if (k === "gender") {
            valLabel = item.value ? `: ${String(item.value).split(' ')[0]}` : "";
          } else if (k === "medications" || k === "weight" || k === "height" || k === "mood") {
            valLabel = `: ${item.value}${k === "weight" ? " kg" : k === "height" ? " cm" : ""}`;
          } else if (k === "pain_level") {
            valLabel = `: ${item.value}`;
          } else if (k === "hearing") {
            valLabel = item.value === 1 ? ": Needs support" : ": Normal";
          }
        }

        badge.innerHTML = `
          <span class="badge-tag-label"><i class="fa-solid ${icons[k] || 'fa-circle'}"></i> ${item.title.split(' ')[0]}${valLabel}</span>
          <span class="badge-tag-status">${isAnswered ? '<i class="fa-solid fa-check"></i> Answered' : '? Needs Info'}</span>
        `;

        // Click to ask question out loud & start listening
        badge.onclick = () => {
          const qText = selectedLang === "hi-IN" ? item.question_hi : item.question_en;
          lastAssistantSpeech = qText;
          if (bubble && assistantText) {
            bubble.classList.remove("hidden");
            assistantText.innerText = qText;
          }
          speakAssistantVoice(qText, selectedLang);
          showToast(`Asking about ${item.title}...`, "info");

          // Start speech recognition if mic available
          if (recognition && !isRecording) {
            try {
              recognition.lang = selectedLang;
              recognition.start();
            } catch (e) {}
          }
        };
      });

      // Update Checklist Count Badge (e.g. 16 of 16 Ready)
      const answeredCount = checklist ? keys.filter(k => checklist[k] && checklist[k].status === "provided").length : 0;
      const counterBadge = document.getElementById("checklist-count-badge");
      if (counterBadge) {
        counterBadge.textContent = answeredCount === 16 ? "16 of 16 Ready!" : `${answeredCount} of 16 Ready`;
        counterBadge.className = `checklist-count-badge ${answeredCount === 16 ? "all-ready" : "in-progress"}`;
      }
      const btnPill = document.getElementById("btn-validation-pill");
      if (btnPill) {
        btnPill.textContent = answeredCount === 16 ? "16 of 16 Ready!" : `${answeredCount} of 16`;
        btnPill.className = `btn-validation-pill ${answeredCount === 16 ? "ready" : "locked"}`;
      }

      // Update Ask Next Question button label
      const lblNext = document.getElementById("lbl-ask-next");
      if (lblNext) {
        lblNext.innerText = inquiries && inquiries.length > 0
          ? `Ask Next (${inquiries.length} remaining)`
          : "All Parameters Complete ✓";
      }
    }

    // Ask Next Missing Question button
    const btnAskNext = document.getElementById("btn-ask-next-inquiry");
    if (btnAskNext) {
      btnAskNext.addEventListener("click", () => {
        if (!currentInquiries || currentInquiries.length === 0) {
          const doneMsg = selectedLang === "hi-IN"
            ? "Sabhi clinical parameters poore hain! Aap Run Final Assessment par click kar sakte hain."
            : "All clinical parameters are complete! You can click Run Final Assessment.";
          speakAssistantVoice(doneMsg, selectedLang);
          if (assistantText) assistantText.innerText = doneMsg;
          showToast("All items answered!", "success");
          return;
        }

        const nextInq = currentInquiries[0];
        const qText = selectedLang === "hi-IN" ? nextInq.question_hi : nextInq.question_en;
        lastAssistantSpeech = qText;
        if (bubble && assistantText) {
          bubble.classList.remove("hidden");
          assistantText.innerText = qText;
        }
        speakAssistantVoice(qText, selectedLang);
        showToast(`Next question: ${nextInq.title}`, "info");

        if (recognition && !isRecording) {
          try {
            recognition.lang = selectedLang;
            recognition.start();
          } catch (e) {}
        }
      });
    }

    function speakAssistantVoice(text, lang) {
      if (!text) return;
      const targetLang = lang || selectedLang;
      updateVoicePlayingUI("assistant");
      playElderSpeech(text, targetLang, {
        toneType: "assistant",
        playChime: true,
        onend: () => {
          resetAllVoiceButtonsUI();
          if (statusText && !isRecording) {
            statusText.innerText = "Assistant voice finished. Ready for next query.";
          }
        },
        onerror: () => {
          resetAllVoiceButtonsUI();
        }
      });
    }

    // Form Audio Explanation (Hindi & English) & Stop Voice Handlers
    const btnExplainHi = document.getElementById("btn-explain-form-hi");
    if (btnExplainHi) {
      btnExplainHi.addEventListener("click", () => {
        playFormExplanationAudio("hi");
      });
    }

    const btnExplainEn = document.getElementById("btn-explain-form-en");
    if (btnExplainEn) {
      btnExplainEn.addEventListener("click", () => {
        playFormExplanationAudio("en");
      });
    }

    const btnStopInline = document.getElementById("btn-voice-stop-inline");
    if (btnStopInline) {
      btnStopInline.addEventListener("click", () => {
        stopAllSpeechAudioWithNotice(true);
      });
    }

    const btnStopAll = document.getElementById("btn-voice-stop-all");
    if (btnStopAll) {
      btnStopAll.addEventListener("click", () => {
        stopAllSpeechAudioWithNotice(true);
      });
    }

    const headerVoicePill = document.getElementById("header-voice-stop-pill");
    if (headerVoicePill) {
      headerVoicePill.addEventListener("click", () => {
        stopAllSpeechAudioWithNotice(true);
      });
    }

    const btnTestAssistantVoice = document.getElementById("btn-test-assistant-voice");
    if (btnTestAssistantVoice) {
      btnTestAssistantVoice.addEventListener("click", () => {
        const testMsg = selectedLang === "hi-IN"
          ? "नमस्ते! ElderCare AI voice assistant पूरी तरह से सक्रिय है और आवाज़ काम कर रही है। आप अपनी समस्या बोल सकते हैं।"
          : "Hello! ElderCare AI voice assistant is fully active and audio is working properly.";
        speakAssistantVoice(testMsg, selectedLang);
        showToast("Playing voice assistant audio sample...", "info");
      });
    }

    if (btnReplay) {
      btnReplay.addEventListener("click", () => {
        if (lastAssistantSpeech) {
          speakAssistantVoice(lastAssistantSpeech, selectedLang);
        } else {
          speakAssistantVoice("Voice assistant is ready. Please record your clinical parameters.", selectedLang);
        }
      });
    }
    window.applyExtractedEntities = applyExtractedEntities;
  }

  // =========================================================================
  // 13. STANDARD 800-RESIDENT COHORT BENCHMARK MODULE
  // =========================================================================
  async function loadCohortBenchmarkComparison(predictionData) {
    try {
      const userId = (state.currentUser && state.currentUser.id) || 1;
      const adlScore = ((state.eating + state.bathing + state.dressing + state.toileting + state.moving + state.walking) / 12 * 100).toFixed(1);
      const healthScore = (predictionData && predictionData.predictions && predictionData.predictions.health_status_score) || 70.0;
      const painLevel = state.pain_level !== undefined ? state.pain_level : 4.0;
      const age = state.age || 74;

      const res = await fetch(`/api/benchmark/compare?user_id=${userId}&adl_score=${adlScore}&health_score=${healthScore}&pain_level=${painLevel}&age=${age}`);
      const json = await res.json();
      if (!json.success) return;

      const { user_metrics, cohort_benchmarks, comparisons } = json;

      const elUserAdl = document.getElementById("bm-user-adl");
      const elPeerAdl = document.getElementById("bm-peer-adl");
      const elBarAdl = document.getElementById("bm-bar-user-adl");
      const elStatusAdl = document.getElementById("bm-status-adl");

      if (elUserAdl) elUserAdl.innerText = `${user_metrics.adl_score.toFixed(1)}%`;
      if (elPeerAdl) elPeerAdl.innerText = `Cohort Avg: ${cohort_benchmarks.average_adl_score}%`;
      if (elBarAdl) elBarAdl.style.width = `${Math.min(100, user_metrics.adl_score)}%`;
      if (elStatusAdl) {
        const diff = comparisons.adl_diff;
        elStatusAdl.className = `bm-status ${diff >= 0 ? 'positive' : 'alert'}`;
        elStatusAdl.innerHTML = diff >= 0
          ? `<i class="fa-solid fa-arrow-trend-up"></i> +${diff}% Higher Autonomy`
          : `<i class="fa-solid fa-arrow-trend-down"></i> ${diff}% Below Peer Cohort`;
      }

      const elUserHealth = document.getElementById("bm-user-health");
      const elPeerHealth = document.getElementById("bm-peer-health");
      const elBarHealth = document.getElementById("bm-bar-user-health");
      const elStatusHealth = document.getElementById("bm-status-health");

      if (elUserHealth) elUserHealth.innerText = `${user_metrics.health_score.toFixed(1)}`;
      if (elPeerHealth) elPeerHealth.innerText = `Cohort Avg: ${cohort_benchmarks.average_health_score}`;
      if (elBarHealth) elBarHealth.style.width = `${Math.min(100, user_metrics.health_score)}%`;
      if (elStatusHealth) {
        elStatusHealth.className = "bm-status positive";
        elStatusHealth.innerHTML = `<i class="fa-solid fa-shield-heart"></i> ${user_metrics.health_percentile}th Cohort Percentile`;
      }

      const elUserPain = document.getElementById("bm-user-pain");
      const elPeerPain = document.getElementById("bm-peer-pain");
      const elBarPain = document.getElementById("bm-bar-user-pain");
      const elStatusPain = document.getElementById("bm-status-pain");

      if (elUserPain) elUserPain.innerText = `${user_metrics.pain_level} / 10`;
      if (elPeerPain) elPeerPain.innerText = `Cohort Avg: ${cohort_benchmarks.average_pain_level} / 10`;
      if (elBarPain) elBarPain.style.width = `${Math.min(100, user_metrics.pain_level * 10)}%`;
      if (elStatusPain) {
        const pDiff = comparisons.pain_diff;
        elStatusPain.className = `bm-status ${pDiff <= 0 ? 'positive' : 'alert'}`;
        elStatusPain.innerHTML = pDiff <= 0
          ? `<i class="fa-solid fa-circle-check"></i> Below Cohort Pain Level`
          : `<i class="fa-solid fa-triangle-exclamation"></i> +${pDiff} pts Elevated Pain`;
      }

      const insightsBox = document.getElementById("benchmark-insights-list");
      if (insightsBox && comparisons.insights) {
        insightsBox.innerHTML = comparisons.insights.map(i => `
          <div class="bm-insight-item">
            <i class="fa-solid fa-circle-info text-teal"></i>
            <span>${escapeHtml(i)}</span>
          </div>
        `).join("");
      }
    } catch (e) {
      console.warn("Cohort benchmark error", e);
    }
  }

  // =========================================================================
  // 14. 7-DAY CLINICAL HEALTH IMPROVEMENT CYCLE MODULE
  // =========================================================================
  let activeCycleData = null;
  let activeSelectedDay = 1;
  let currentVitalityScore = 4;
  let currentViewedCycleId = null;

  function initSevenDayCycleModule() {
    const btnJumpCycle = document.getElementById("btn-jump-cycle-tab");
    if (btnJumpCycle) {
      btnJumpCycle.addEventListener("click", () => {
        switchTab("cycle-tab");
        const navTabs = document.querySelectorAll("#main-nav-tabs .nav-tab");
        navTabs.forEach(t => {
          if (t.getAttribute("data-tab") === "cycle-tab") t.classList.add("active");
          else t.classList.remove("active");
        });
      });
    }

    // Cycle History Switcher Dropdown
    const cycleHistorySelect = document.getElementById("cycle-history-select");
    if (cycleHistorySelect) {
      cycleHistorySelect.addEventListener("change", (e) => {
        const val = e.target.value;
        currentViewedCycleId = val ? parseInt(val) : null;
        loadSevenDayCycleData(currentViewedCycleId);
      });
    }

    // Re-generate Cycle Button
    async function handleCycleRegeneration() {
      const userId = (state.currentUser && state.currentUser.id) || 1;
      try {
        showToast("Generating personalized 7-day care cycle based on latest assessment...", "info");
        const res = await fetch("/api/cycle/regenerate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ user_id: userId, force: true })
        });
        const json = await res.json();
        if (json.success) {
          showToast(json.message || "New 7-Day Care Cycle generated successfully!", "success");
          currentViewedCycleId = null;
          activeSelectedDay = 1;
          await loadSevenDayCycleData();
        } else {
          showToast(json.error || "Failed to regenerate care cycle", "error");
        }
      } catch (err) {
        showToast("Error generating new care cycle", "error");
      }
    }

    const btnRegenCycle = document.getElementById("btn-regenerate-cycle");
    if (btnRegenCycle) {
      btnRegenCycle.addEventListener("click", handleCycleRegeneration);
    }

    const btnBannerRegen = document.getElementById("btn-complete-regenerate-action");
    if (btnBannerRegen) {
      btnBannerRegen.addEventListener("click", handleCycleRegeneration);
    }

    // Jump to Assessment button
    const btnJumpAssess = document.getElementById("btn-jump-new-assessment-action");
    if (btnJumpAssess) {
      btnJumpAssess.addEventListener("click", () => {
        switchTab("assessment-tab");
        const navTabs = document.querySelectorAll("#main-nav-tabs .nav-tab");
        navTabs.forEach(t => {
          if (t.getAttribute("data-tab") === "assessment-tab") t.classList.add("active");
          else t.classList.remove("active");
        });
        showToast("Complete your health assessment. Your next 7-day cycle will auto-tailor to your results!", "info");
      });
    }

    // Modal: All Cycles History
    const modalCycleHistory = document.getElementById("modal-cycle-history");
    const btnOpenHistoryModal = document.getElementById("btn-open-cycle-history-modal");
    const btnCloseHistoryModal = document.getElementById("btn-close-cycle-history-modal");

    if (btnOpenHistoryModal && modalCycleHistory) {
      btnOpenHistoryModal.addEventListener("click", () => {
        modalCycleHistory.classList.remove("hidden");
        renderCycleHistoryModal();
      });
    }

    if (btnCloseHistoryModal && modalCycleHistory) {
      btnCloseHistoryModal.addEventListener("click", () => {
        modalCycleHistory.classList.add("hidden");
      });
    }

    // Vitality star selection
    const starBtns = document.querySelectorAll("#vitality-star-group .star-btn");
    const vitalityText = document.getElementById("vitality-text");
    starBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        const val = parseInt(btn.getAttribute("data-val"));
        currentVitalityScore = val;
        starBtns.forEach(b => {
          if (parseInt(b.getAttribute("data-val")) <= val) b.classList.add("active");
          else b.classList.remove("active");
        });
        const labels = ["", "1/5 - Exhausted / Low Energy", "2/5 - Fair", "3/5 - Moderate", "4/5 - Good Vitality", "5/5 - Vibrant & Energized"];
        if (vitalityText) vitalityText.innerText = labels[val] || `${val}/5`;
      });
    });

    // Micro pain slider
    const painSlider = document.getElementById("cycle-micro-pain");
    const painVal = document.getElementById("cycle-val-pain");
    if (painSlider && painVal) {
      painSlider.addEventListener("input", () => {
        painVal.innerText = `${painSlider.value} / 10`;
      });
    }

    // 3-Way Proof System (Written Note, Audio Recording/Upload, Photo Upload)
    const btnProofText = document.getElementById("btn-proof-type-text");
    const btnProofAudio = document.getElementById("btn-proof-type-audio");
    const btnProofPhoto = document.getElementById("btn-proof-type-photo");

    const containerProofText = document.getElementById("cycle-proof-text-container");
    const containerProofAudio = document.getElementById("cycle-proof-audio-container");
    const containerProofPhoto = document.getElementById("cycle-proof-photo-container");

    const proofTextArea = document.getElementById("cycle-proof-text");
    const btnRecordAudio = document.getElementById("btn-record-cycle-audio");
    const textRecordAudio = document.getElementById("text-record-cycle-audio");
    const iconRecordAudio = document.getElementById("icon-record-cycle-audio");
    const audioTimer = document.getElementById("cycle-audio-timer");
    const btnStopAudio = document.getElementById("btn-stop-cycle-audio");
    const audioFileInput = document.getElementById("cycle-proof-audio-file");
    const audioPreviewWrap = document.getElementById("cycle-audio-preview-wrap");
    const audioPlayer = document.getElementById("cycle-audio-player");
    const btnClearAudio = document.getElementById("btn-clear-audio-proof");

    const proofFile = document.getElementById("cycle-proof-file");
    const photoPreviewWrap = document.getElementById("cycle-photo-preview-wrap");
    const photoPreviewImg = document.getElementById("cycle-photo-preview-img");
    const photoPreviewName = document.getElementById("cycle-photo-preview-name");
    const btnClearPhoto = document.getElementById("btn-clear-photo-proof");

    const proofStatusTag = document.getElementById("proof-status-tag");
    const proofMandatoryBadge = document.getElementById("proof-mandatory-badge");
    const cycleProofGroup = document.getElementById("cycle-proof-group");

    let proofType = "text";
    let recordedAudioBase64 = "";
    let uploadedPhotoBase64 = "";
    let mediaRecorder = null;
    let audioChunks = [];
    let audioRecordInterval = null;
    let audioRecordSeconds = 0;

    // Real-time verification status updater
    function updateProofStatus() {
      const textVal = proofTextArea ? proofTextArea.value.trim() : "";
      const hasText = textVal.length >= 3;
      const hasAudio = Boolean(recordedAudioBase64 || (audioFileInput && audioFileInput.files && audioFileInput.files.length > 0));
      const hasPhoto = Boolean(uploadedPhotoBase64 || (proofFile && proofFile.files && proofFile.files.length > 0));

      if (proofStatusTag && proofMandatoryBadge) {
        if (hasText || hasAudio || hasPhoto) {
          proofStatusTag.className = "proof-status-tag tag-valid";
          let proofDesc = "";
          if (hasText && hasAudio && hasPhoto) proofDesc = "Written note, audio & photo attached";
          else if (hasText && hasAudio) proofDesc = "Written note & audio recording attached";
          else if (hasText && hasPhoto) proofDesc = "Written note & photo proof attached";
          else if (hasAudio && hasPhoto) proofDesc = "Audio recording & photo proof attached";
          else if (hasAudio) proofDesc = "Audio voice note attached & verified";
          else if (hasPhoto) proofDesc = "Activity photo attached & verified";
          else proofDesc = `Written observation ready (${textVal.length} chars)`;

          proofStatusTag.innerHTML = `<i class="fa-solid fa-circle-check text-emerald"></i> Verification Proof Ready: ${escapeHtml(proofDesc)}`;
          proofMandatoryBadge.style.color = "var(--emerald)";
          proofMandatoryBadge.innerHTML = `<i class="fa-solid fa-circle-check"></i> Proof Verified`;
          if (cycleProofGroup) cycleProofGroup.classList.remove("shake-invalid");
          return true;
        } else {
          proofStatusTag.className = "proof-status-tag tag-missing";
          proofStatusTag.innerHTML = `<i class="fa-solid fa-circle-exclamation text-amber"></i> Verification proof missing — Provide written description, voice note, or photo. (कोई 1 प्रमाण अनिवार्य है)`;
          proofMandatoryBadge.style.color = "#f59e0b";
          proofMandatoryBadge.innerHTML = `<i class="fa-solid fa-asterisk"></i> 1 Proof Compulsory (अनिवार्य)`;
          return false;
        }
      }
      return Boolean(hasText || hasAudio || hasPhoto);
    }

    // Expose for workstation day switching
    window.__updateCycleProofStatus = (existingProof) => {
      if (existingProof) {
        if (proofTextArea && existingProof.proof_content) {
          proofTextArea.value = existingProof.proof_content;
        }
        if (existingProof.audio_proof_url) {
          recordedAudioBase64 = existingProof.audio_proof_url;
          if (audioPlayer) audioPlayer.src = existingProof.audio_proof_url;
          if (audioPreviewWrap) audioPreviewWrap.classList.remove("hidden");
        } else {
          recordedAudioBase64 = "";
          if (audioPreviewWrap) audioPreviewWrap.classList.add("hidden");
        }
        if (existingProof.photo_proof_url) {
          uploadedPhotoBase64 = existingProof.photo_proof_url;
          if (photoPreviewImg) photoPreviewImg.src = existingProof.photo_proof_url;
          if (photoPreviewName) photoPreviewName.innerText = "Verified Photo Record";
          if (photoPreviewWrap) photoPreviewWrap.classList.remove("hidden");
        } else {
          uploadedPhotoBase64 = "";
          if (photoPreviewWrap) photoPreviewWrap.classList.add("hidden");
        }
      } else {
        if (proofTextArea) proofTextArea.value = "";
        recordedAudioBase64 = "";
        uploadedPhotoBase64 = "";
        if (audioPreviewWrap) audioPreviewWrap.classList.add("hidden");
        if (photoPreviewWrap) photoPreviewWrap.classList.add("hidden");
      }
      updateProofStatus();
    };

    // Tab Switching
    function setProofTab(type) {
      proofType = type;
      [btnProofText, btnProofAudio, btnProofPhoto].forEach(btn => {
        if (btn) btn.classList.remove("active");
      });
      [containerProofText, containerProofAudio, containerProofPhoto].forEach(c => {
        if (c) c.classList.add("hidden");
      });

      if (type === "text") {
        if (btnProofText) btnProofText.classList.add("active");
        if (containerProofText) containerProofText.classList.remove("hidden");
      } else if (type === "audio") {
        if (btnProofAudio) btnProofAudio.classList.add("active");
        if (containerProofAudio) containerProofAudio.classList.remove("hidden");
      } else if (type === "photo") {
        if (btnProofPhoto) btnProofPhoto.classList.add("active");
        if (containerProofPhoto) containerProofPhoto.classList.remove("hidden");
      }
    }

    if (btnProofText) btnProofText.addEventListener("click", () => setProofTab("text"));
    if (btnProofAudio) btnProofAudio.addEventListener("click", () => setProofTab("audio"));
    if (btnProofPhoto) btnProofPhoto.addEventListener("click", () => setProofTab("photo"));

    if (proofTextArea) {
      proofTextArea.addEventListener("input", updateProofStatus);
    }

    // Audio Voice Note Recording
    if (btnRecordAudio && btnStopAudio) {
      btnRecordAudio.addEventListener("click", async () => {
        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            showToast("Audio recording not supported in this browser. Please upload an audio file or write a note.", "warning");
            return;
          }
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          audioChunks = [];
          mediaRecorder = new MediaRecorder(stream);

          mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) audioChunks.push(e.data);
          };

          mediaRecorder.onstop = () => {
            const blob = new Blob(audioChunks, { type: "audio/webm;codecs=opus" });
            const reader = new FileReader();
            reader.onloadend = () => {
              recordedAudioBase64 = reader.result;
              if (audioPlayer) audioPlayer.src = recordedAudioBase64;
              if (audioPreviewWrap) audioPreviewWrap.classList.remove("hidden");
              updateProofStatus();
              showToast("Voice note successfully recorded! You can listen or re-record.", "success");
            };
            reader.readAsDataURL(blob);

            // Clean up stream tracks
            stream.getTracks().forEach(track => track.stop());
            btnRecordAudio.classList.remove("recording");
            if (textRecordAudio) textRecordAudio.innerText = "Re-record Voice Note (दोबारा बोलें)";
            if (iconRecordAudio) iconRecordAudio.className = "fa-solid fa-microphone";
            if (audioTimer) audioTimer.classList.add("hidden");
            btnStopAudio.classList.add("hidden");
            clearInterval(audioRecordInterval);
          };

          mediaRecorder.start();
          btnRecordAudio.classList.add("recording");
          if (textRecordAudio) textRecordAudio.innerText = "Recording... (बोल रहे हैं...)";
          if (iconRecordAudio) iconRecordAudio.className = "fa-solid fa-microphone-lines text-rose";
          if (audioTimer) {
            audioTimer.classList.remove("hidden");
            audioRecordSeconds = 0;
            audioTimer.innerText = "00:00";
            audioRecordInterval = setInterval(() => {
              audioRecordSeconds++;
              const m = String(Math.floor(audioRecordSeconds / 60)).padStart(2, '0');
              const s = String(audioRecordSeconds % 60).padStart(2, '0');
              audioTimer.innerText = `${m}:${s}`;
            }, 1000);
          }
          btnStopAudio.classList.remove("hidden");
        } catch (err) {
          console.warn("Microphone access error:", err);
          showToast("Microphone access denied. You can still upload an audio file or provide a written note.", "warning");
        }
      });

      btnStopAudio.addEventListener("click", () => {
        if (mediaRecorder && mediaRecorder.state === "recording") {
          mediaRecorder.stop();
        }
      });
    }

    // Audio File Upload
    if (audioFileInput) {
      audioFileInput.addEventListener("change", () => {
        const file = audioFileInput.files && audioFileInput.files[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = () => {
            recordedAudioBase64 = reader.result;
            if (audioPlayer) audioPlayer.src = recordedAudioBase64;
            if (audioPreviewWrap) audioPreviewWrap.classList.remove("hidden");
            updateProofStatus();
            showToast(`Audio file '${file.name}' attached!`, "success");
          };
          reader.readAsDataURL(file);
        }
      });
    }

    if (btnClearAudio) {
      btnClearAudio.addEventListener("click", () => {
        recordedAudioBase64 = "";
        if (audioFileInput) audioFileInput.value = "";
        if (audioPlayer) audioPlayer.src = "";
        if (audioPreviewWrap) audioPreviewWrap.classList.add("hidden");
        if (textRecordAudio) textRecordAudio.innerText = "Record Voice Note (बोलकर रिकॉर्ड करें)";
        updateProofStatus();
      });
    }

    // Photo Upload & Preview
    if (proofFile) {
      proofFile.addEventListener("change", () => {
        const file = proofFile.files && proofFile.files[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = () => {
            uploadedPhotoBase64 = reader.result;
            if (photoPreviewImg) photoPreviewImg.src = uploadedPhotoBase64;
            if (photoPreviewName) photoPreviewName.innerText = file.name;
            if (photoPreviewWrap) photoPreviewWrap.classList.remove("hidden");
            updateProofStatus();
            showToast(`Photo '${file.name}' successfully attached!`, "success");
          };
          reader.readAsDataURL(file);
        }
      });
    }

    if (btnClearPhoto) {
      btnClearPhoto.addEventListener("click", () => {
        uploadedPhotoBase64 = "";
        if (proofFile) proofFile.value = "";
        if (photoPreviewImg) photoPreviewImg.src = "";
        if (photoPreviewWrap) photoPreviewWrap.classList.add("hidden");
        updateProofStatus();
      });
    }

    // Submit daily proof & micro-assessment (Strict 1-Proof Enforcement)
    const btnSubmitProof = document.getElementById("btn-submit-cycle-proof");
    if (btnSubmitProof) {
      btnSubmitProof.addEventListener("click", async () => {
        if (activeCycleData && activeCycleData.status === "Completed") {
          showToast("This cycle is archived and completed. Start a new cycle from latest assessment to log proofs.", "warning");
          return;
        }

        const isProofValid = updateProofStatus();
        if (!isProofValid) {
          showToast("Verification proof required! Please provide either a written description, voice audio note, or photo proof before completing this task. (कम से कम 1 प्रमाण देना अनिवार्य है: विवरण, ऑडियो या फ़ोटो)", "error");
          if (cycleProofGroup) {
            cycleProofGroup.classList.remove("shake-invalid");
            void cycleProofGroup.offsetWidth; // Trigger reflow for animation restart
            cycleProofGroup.classList.add("shake-invalid");
          }
          if (proofTextArea && proofType === "text") proofTextArea.focus();
          return;
        }

        const userId = (state.currentUser && state.currentUser.id) || 1;
        const completedTaskIds = [];
        document.querySelectorAll(".cycle-task-check:checked").forEach(cb => {
          const tid = cb.getAttribute("data-task-id");
          if (tid && tid !== "undefined" && tid !== "null") {
            completedTaskIds.push(tid);
          }
        });

        const textVal = proofTextArea ? proofTextArea.value.trim() : "";
        let effectiveType = "text";
        let effectiveContent = textVal;

        if (uploadedPhotoBase64) {
          effectiveType = "photo";
          effectiveContent = textVal || "Activity photo proof verified and logged.";
        } else if (recordedAudioBase64) {
          effectiveType = "audio";
          effectiveContent = textVal || "Voice audio note proof recorded and logged.";
        }

        const painLevel = painSlider ? parseFloat(painSlider.value) : 3.0;
        const mobilityComfort = document.getElementById("cycle-micro-mobility") ? document.getElementById("cycle-micro-mobility").value : "Smooth and steady";
        const targetDay = activeSelectedDay || (activeCycleData && activeCycleData.current_day) || 1;

        const payload = {
          user_id: userId,
          day_number: targetDay,
          completed_task_ids: completedTaskIds,
          proof_type: effectiveType,
          proof_content: effectiveContent,
          audio_proof_url: recordedAudioBase64 || "",
          photo_proof_url: uploadedPhotoBase64 || "",
          pain_level: painLevel,
          vitality_score: currentVitalityScore,
          mobility_comfort: mobilityComfort
        };

        try {
          const res = await fetch("/api/cycle/daily-log", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
          const json = await res.json();
          if (json.success) {
            activeCycleData = json.summary;
            renderCycleUI(json.summary);

            // Decompensation Check
            if (json.data && json.data.decompensation_detected) {
              triggerDecompensationAlert(json.data.decompensation_reason);
            } else {
              showToast(`Day ${targetDay} proof & micro-assessment successfully updated!`, "success");
            }
          } else {
            showToast(json.error || "Failed to log daily proof", "error");
            if (json.proof_required && cycleProofGroup) {
              cycleProofGroup.classList.add("shake-invalid");
            }
          }
        } catch (err) {
          showToast("Error saving daily proof", "error");
        }
      });
    }
  }

  async function loadSevenDayCycleData(targetCycleId = null) {
    const userId = (state.currentUser && state.currentUser.id) || 1;
    try {
      const url = targetCycleId
        ? `/api/cycle/current?user_id=${userId}&cycle_id=${targetCycleId}`
        : `/api/cycle/current?user_id=${userId}`;
      const res = await fetch(url);
      const json = await res.json();
      if (json.success && json.data) {
        activeCycleData = json.data;
        populateCycleHistoryDropdown(json.data.history || [], json.data.cycle_id);
        renderCycleUI(json.data);
      }
    } catch (e) {
      console.warn("Failed loading 7-day cycle", e);
    }
  }

  function populateCycleHistoryDropdown(history, activeId) {
    const select = document.getElementById("cycle-history-select");
    if (!select || !history || history.length === 0) return;

    select.innerHTML = history.map(h => {
      const isSel = h.id === activeId;
      const statusIcon = h.status === "Active" ? "🔄 Active" : "📜 Completed";
      const dates = h.completed_at
        ? `${h.start_date} to ${h.completed_at.slice(0, 10)}`
        : `Started ${h.start_date}`;
      const cleanFocus = h.target_focus.length > 35 ? h.target_focus.slice(0, 32) + "..." : h.target_focus;

      return `<option value="${h.id}" ${isSel ? 'selected' : ''}>
        Cycle #${h.cycle_number} (${statusIcon}) — ${escapeHtml(cleanFocus)} [${dates}]
      </option>`;
    }).join("");
  }

  function renderCycleHistoryModal() {
    const list = document.getElementById("cycle-history-modal-list");
    if (!list || !activeCycleData || !activeCycleData.history) return;

    list.innerHTML = activeCycleData.history.map(c => {
      const isCurrent = c.id === activeCycleData.cycle_id;
      const isActive = c.status === "Active";
      const badgeCls = isActive ? "active-badge" : "completed-badge";
      const statusText = isActive ? "Active In-Progress" : "Completed & Archived";
      const dates = c.completed_at
        ? `Timeline: ${c.start_date} to ${c.completed_at.slice(0, 10)}`
        : `Timeline: Started ${c.start_date} (Ongoing)`;

      return `
        <div class="cycle-history-card ${isCurrent ? 'current-active' : ''}">
          <div class="cycle-card-header">
            <div class="cycle-card-title-group">
              <span class="cycle-num-badge ${badgeCls}">${escapeHtml(statusText)}</span>
              <strong class="cycle-card-title">Cycle #${c.cycle_number}: ${escapeHtml(c.target_focus)}</strong>
            </div>
            <span class="cycle-card-dates"><i class="fa-solid fa-calendar-days text-teal"></i> ${dates}</span>
          </div>

          <div class="cycle-card-metrics-grid">
            <div class="cycle-card-stat">
              <span class="stat-label">Progress</span>
              <span class="stat-value text-teal">${c.completed_days_count} / 7 Days</span>
            </div>
            <div class="cycle-card-stat">
              <span class="stat-label">Adherence</span>
              <span class="stat-value text-cyan">${c.adherence_pct}%</span>
            </div>
            <div class="cycle-card-stat">
              <span class="stat-label">Pain Relief</span>
              <span class="stat-value text-emerald">-${c.pain_reduction_pct}%</span>
            </div>
            <div class="cycle-card-stat">
              <span class="stat-label">Pain Range</span>
              <span class="stat-value text-rose">${c.initial_pain} ➔ ${c.current_pain}</span>
            </div>
          </div>

          <div class="cycle-card-footer">
            <small style="color: var(--text-muted);">
              ${isCurrent ? '⭐ Currently viewing this cycle in workstation' : 'Saved history record • Click to review'}
            </small>
            <button type="button" class="btn-load-cycle" data-cycle-id="${c.id}">
              <i class="fa-solid fa-folder-open"></i> ${isCurrent ? 'Currently Viewing' : 'Review This Cycle'}
            </button>
          </div>
        </div>
      `;
    }).join("");

    list.querySelectorAll(".btn-load-cycle").forEach(btn => {
      btn.addEventListener("click", () => {
        const cid = parseInt(btn.getAttribute("data-cycle-id"));
        currentViewedCycleId = cid;
        loadSevenDayCycleData(cid);
        const modal = document.getElementById("modal-cycle-history");
        if (modal) modal.classList.add("hidden");
        showToast(`Loaded Cycle #${cid} for review`, "info");
      });
    });
  }

  function renderCycleUI(cycleData) {
    if (!cycleData) return;

    const isArchived = cycleData.status === "Completed";
    const isCompletedMilestone = Boolean(cycleData.is_cycle_completed);

    // Status Badge
    const statusBadge = document.getElementById("cycle-status-badge");
    if (statusBadge) {
      if (isArchived) {
        statusBadge.className = "live-save-status";
        statusBadge.innerHTML = `<i class="fa-solid fa-box-archive text-amber"></i> Cycle #${cycleData.cycle_number} Completed (Archived)`;
      } else {
        statusBadge.className = "live-save-status";
        statusBadge.innerHTML = `<i class="fa-solid fa-circle-check text-emerald"></i> Cycle #${cycleData.cycle_number} Active`;
      }
    }

    // Completion / Milestone Celebration Banner
    const completionBanner = document.getElementById("cycle-completion-banner");
    const bannerTitle = document.getElementById("completion-banner-title");
    const bannerDesc = document.getElementById("completion-banner-desc");

    if (completionBanner) {
      if (isCompletedMilestone || isArchived) {
        completionBanner.classList.remove("hidden");
        if (bannerTitle) {
          bannerTitle.innerText = `🎉 7-Day Clinical Health Cycle #${cycleData.cycle_number} Completed!`;
        }
        if (bannerDesc) {
          bannerDesc.innerText = `All 7 days of clinical restorative tasks have been submitted and verified (${cycleData.adherence_pct}% task adherence, ${cycleData.trajectory ? cycleData.trajectory.pain_reduction_pct : 0}% pain relief). Your previous cycle history is permanently saved. You can now re-generate your next cycle based on your latest assessment!`;
        }
      } else {
        completionBanner.classList.add("hidden");
      }
    }

    // Header trajectory metrics
    const progText = document.getElementById("cycle-progress-text");
    if (progText) {
      progText.innerText = isArchived
        ? `Cycle #${cycleData.cycle_number} (7 of 7 Days Complete)`
        : `Day ${cycleData.current_day} of 7`;
    }

    const focusEl = document.getElementById("cycle-target-focus");
    if (focusEl) {
      focusEl.innerText = cycleData.target_focus || "Functional Independence & Pain Relief";
    }

    const traj = cycleData.trajectory || {};
    const painTraj = document.getElementById("cycle-pain-trajectory");
    if (painTraj) painTraj.innerText = `${traj.initial_pain} ➔ ${traj.current_pain}`;

    const painRelief = document.getElementById("cycle-pain-relief-pct");
    if (painRelief) painRelief.innerHTML = `<i class="fa-solid fa-arrow-trend-down"></i> ${traj.pain_reduction_pct}% Relief`;

    const adlTraj = document.getElementById("cycle-adl-trajectory");
    if (adlTraj) adlTraj.innerText = `${traj.initial_adl}% ➔ ${traj.current_adl}%`;

    const adlGain = document.getElementById("cycle-adl-gain-pts");
    if (adlGain) adlGain.innerHTML = `<i class="fa-solid fa-arrow-trend-up"></i> +${traj.adl_gain_pts} pts Gain`;

    const adhPct = document.getElementById("cycle-adherence-pct");
    if (adhPct) adhPct.innerText = `${cycleData.adherence_pct}%`;

    // 7-Day Timeline Cards
    const timeline = document.getElementById("cycle-days-timeline");
    if (timeline && cycleData.days) {
      timeline.innerHTML = cycleData.days.map(d => {
        const isCompleted = d.is_completed;
        const isActive = d.day === (activeSelectedDay || cycleData.current_day);
        const icon = isCompleted
          ? '<i class="fa-solid fa-circle-check text-emerald cycle-day-state-icon"></i>'
          : (isActive ? '<i class="fa-solid fa-circle-dot text-teal cycle-day-state-icon"></i>' : '<i class="fa-regular fa-circle text-muted cycle-day-state-icon"></i>');

        const rawTitle = d.title || d.theme || `Day ${d.day}`;
        const cleanName = rawTitle.includes(':') ? rawTitle.split(':')[1].trim() : rawTitle;

        return `
          <div class="cycle-day-card ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}" data-day="${d.day}">
            <span class="cycle-day-num">Day ${d.day}</span>
            ${icon}
            <span class="cycle-day-name">${escapeHtml(cleanName)}</span>
          </div>
        `;
      }).join("");

      timeline.querySelectorAll(".cycle-day-card").forEach(card => {
        card.addEventListener("click", () => {
          timeline.querySelectorAll(".cycle-day-card").forEach(c => c.classList.remove("active"));
          card.classList.add("active");
          const dayNum = parseInt(card.getAttribute("data-day"));
          activeSelectedDay = dayNum;
          selectDayInWorkstation(cycleData, dayNum);
        });
      });
    }

    // Workstation active day tasks
    selectDayInWorkstation(cycleData, activeSelectedDay || cycleData.current_day);

    // Archived Notice in Workstation
    const archivedNotice = document.getElementById("cycle-archived-notice");
    const btnSubmit = document.getElementById("btn-submit-cycle-proof");
    if (archivedNotice) {
      if (isArchived) {
        archivedNotice.classList.remove("hidden");
        if (btnSubmit) {
          btnSubmit.classList.add("disabled");
          btnSubmit.innerHTML = `<i class="fa-solid fa-lock"></i> <span>Cycle #${cycleData.cycle_number} Completed (Archive Review Mode)</span>`;
        }
      } else {
        archivedNotice.classList.add("hidden");
        if (btnSubmit) {
          btnSubmit.classList.remove("disabled");
          btnSubmit.innerHTML = `<i class="fa-solid fa-cloud-arrow-up"></i> <span>Log Daily Proof & Submit Micro-Assessment</span>`;
        }
      }
    }

    // Baseline vs Today Trajectory Table
    const trajDay1Adl = document.getElementById("traj-day1-adl");
    const trajDay1Pain = document.getElementById("traj-day1-pain");
    const trajDay1Vitality = document.getElementById("traj-day1-vitality");
    const trajTodayAdl = document.getElementById("traj-today-adl");
    const trajTodayPain = document.getElementById("traj-today-pain");
    const trajTodayVitality = document.getElementById("traj-today-vitality");
    const trajNetGain = document.getElementById("traj-net-gain");
    const trajCurrentDayNum = document.getElementById("traj-current-day-num");

    if (trajDay1Adl) trajDay1Adl.innerText = `${traj.initial_adl}%`;
    if (trajDay1Pain) trajDay1Pain.innerText = `${traj.initial_pain} / 10`;
    if (trajDay1Vitality) trajDay1Vitality.innerText = `${traj.initial_vitality} / 5 ⭐`;
    if (trajTodayAdl) trajTodayAdl.innerText = `${traj.current_adl}%`;
    if (trajTodayPain) trajTodayPain.innerText = `${traj.current_pain} / 10`;
    if (trajTodayVitality) trajTodayVitality.innerText = `${traj.current_vitality} / 5 ⭐`;
    if (trajNetGain) trajNetGain.innerText = `+${traj.health_score_gain}%`;
    if (trajCurrentDayNum) trajCurrentDayNum.innerText = isArchived ? 7 : cycleData.current_day;
  }

  function selectDayInWorkstation(cycleData, dayNum) {
    if (!cycleData || !cycleData.days) return;
    const dayObj = cycleData.days.find(d => d.day === dayNum) || cycleData.days[0];
    if (!dayObj) return;

    const rawTitle = dayObj.title || dayObj.theme || `Day ${dayObj.day}`;
    const titleEl = document.getElementById("current-day-title");
    const objEl = document.getElementById("current-day-objective");
    if (titleEl) titleEl.innerText = rawTitle;
    if (objEl) objEl.innerText = dayObj.objective || "Daily therapeutic progression";

    const tasksContainer = document.getElementById("current-day-tasks-list");
    if (tasksContainer && dayObj.tasks) {
      const proof = dayObj.proof;
      const completedIds = (proof && proof.completed_task_ids) || [];
      const isArchived = cycleData.status === "Completed";

      tasksContainer.innerHTML = dayObj.tasks.map(t => {
        const taskId = t.task_id || t.id || `task_${dayNum}`;
        const taskName = t.name || t.title || "Restorative Activity";
        const taskDur = t.duration || t.time || "15 min";
        const taskDesc = t.instruction || t.benefit || "";
        const taskBenefit = t.benefit || t.instruction || "Supports vitality";
        const isDone = completedIds.includes(taskId) || completedIds.includes(t.id) || completedIds.includes(t.task_id);

        return `
          <div class="cycle-task-item ${isDone ? 'completed' : ''}">
            <input type="checkbox" class="cycle-task-check" data-task-id="${escapeHtml(taskId)}" ${isDone ? 'checked' : ''} ${isArchived ? 'disabled' : ''}>
            <div class="cycle-task-body">
              <div class="cycle-task-top">
                <span class="cycle-task-title">${escapeHtml(taskName)}</span>
                <span class="cycle-task-dur">${escapeHtml(taskDur)}</span>
              </div>
              <p class="cycle-task-desc">${escapeHtml(taskDesc)}</p>
              <div class="cycle-task-benefit">
                <i class="fa-solid fa-circle-check"></i> ${escapeHtml(taskBenefit)}
              </div>
            </div>
          </div>
        `;
      }).join("");

      if (!isArchived) {
        tasksContainer.querySelectorAll(".cycle-task-item").forEach(item => {
          const cb = item.querySelector(".cycle-task-check");
          if (cb) {
            cb.addEventListener("change", () => {
              if (cb.checked) item.classList.add("completed");
              else item.classList.remove("completed");
            });
          }
        });
      }

      // Pre-fill micro assessment fields and proof status if day has logged proof
      if (window.__updateCycleProofStatus) {
        window.__updateCycleProofStatus(proof);
      }

      if (proof) {
        const painSlider = document.getElementById("cycle-micro-pain");
        const painVal = document.getElementById("cycle-val-pain");
        const mobilitySel = document.getElementById("cycle-micro-mobility");

        if (painSlider && proof.pain_level !== undefined) {
          painSlider.value = proof.pain_level;
          if (painVal) painVal.innerText = `${proof.pain_level} / 10`;
        }
        if (mobilitySel && proof.mobility_comfort) {
          mobilitySel.value = proof.mobility_comfort;
        }
        if (proof.vitality_score) {
          currentVitalityScore = proof.vitality_score;
          const starBtns = document.querySelectorAll("#vitality-star-group .star-btn");
          starBtns.forEach(b => {
            if (parseInt(b.getAttribute("data-val")) <= proof.vitality_score) b.classList.add("active");
            else b.classList.remove("active");
          });
          const vitalityText = document.getElementById("vitality-text");
          const labels = ["", "1/5 - Exhausted / Low Energy", "2/5 - Fair", "3/5 - Moderate", "4/5 - Good Vitality", "5/5 - Vibrant & Energized"];
          if (vitalityText) vitalityText.innerText = labels[proof.vitality_score] || `${proof.vitality_score}/5`;
        }
      }
    }
  }

  // =========================================================================
  // 15. EMERGENCY SOS PROTOCOL & DECOMPENSATION COMMAND CENTER
  // =========================================================================
  function initEmergencySOSModule() {
    const btnHeaderSOS = document.getElementById("btn-header-emergency-sos");
    const modalSOS = document.getElementById("modal-emergency-sos");
    const btnCloseSOS = document.getElementById("btn-close-sos-modal");

    const modalDecom = document.getElementById("modal-decompensation-alert");
    const btnDecomYes = document.getElementById("btn-decompensation-yes");
    const btnDecomNo = document.getElementById("btn-decompensation-no");

    const gpsCoords = document.getElementById("sos-gps-coords");
    const gpsAddress = document.getElementById("sos-gps-address");
    const gpsMapsLink = document.getElementById("sos-maps-link");
    const btnRefreshGps = document.getElementById("btn-refresh-gps");
    const hospitalBadge = document.getElementById("sos-hospital-count-badge");

    const voiceNotice = document.getElementById("sos-voice-notice");
    const voicePill = document.getElementById("sos-voice-pill");
    const btnMic = document.getElementById("btn-sos-mic-record");
    const micLabel = document.getElementById("sos-mic-label");
    const soundWave = document.getElementById("sos-soundwave");
    const micStatus = document.getElementById("sos-speech-status");
    const transcriptBox = document.getElementById("sos-transcript-text");
    const btnDispatch = document.getElementById("btn-trigger-sos-dispatch");
    const btnDispatchText = document.getElementById("btn-dispatch-sos-text");
    const dispatchHint = document.getElementById("dispatch-hint");
    const feedContainer = document.getElementById("emergency-feed-container");

    const ambulanceGrid = document.getElementById("sos-ambulance-grid");
    const familyList = document.getElementById("sos-family-list");
    const hospitalList = document.getElementById("sos-hospitals-list");
    const hindiFirstAid = document.getElementById("sos-first-aid-hindi");
    const englishFirstAid = document.getElementById("sos-first-aid-english");
    const medsFirstAid = document.getElementById("sos-first-aid-meds");
    const actionsHindiList = document.getElementById("sos-first-aid-actions-hindi");
    const actionsEnglishList = document.getElementById("sos-first-aid-actions-english");
    const precautionsBox = document.getElementById("sos-first-aid-precautions");

    const btnSpeakBoth = document.getElementById("btn-speak-both");
    const btnSpeakHindi = document.getElementById("btn-speak-hindi");
    const btnSpeakEnglish = document.getElementById("btn-speak-english");
    const btnStopSpeech = document.getElementById("btn-stop-speech");
    const btnMiniHindi = document.getElementById("btn-mini-hindi");
    const btnMiniEnglish = document.getElementById("btn-mini-english");
    const speechLiveStatus = document.getElementById("sos-speech-live-status");
    const speechLiveText = document.getElementById("sos-speech-live-text");
    const blockHindi = document.getElementById("block-fa-hindi");
    const blockEnglish = document.getElementById("block-fa-english");
    const citySelector = document.getElementById("sos-city-selector");
    const detectedCityName = document.getElementById("sos-detected-city-name");
    const btnTestSosVoice = document.getElementById("btn-test-sos-voice");

    let isSosRecording = false;
    let hasVoiceInput = false;
    let sosRecognition = null;
    let currentLiveLocation = null;
    let currentSelectedCity = "";
    let isManualCitySelected = false;
    let currentHindiText = "";
    let currentEnglishText = "";

    // City Selector listener for manual override vs auto-detect
    if (citySelector) {
      citySelector.addEventListener("change", (e) => {
        const val = e.target.value;
        if (val === "auto") {
          isManualCitySelected = false;
          showToast("Re-detecting exact location from device GPS...", "info");
          acquireElderLiveLocation(true);
        } else {
          isManualCitySelected = true;
          currentSelectedCity = val;
          if (detectedCityName) detectedCityName.innerText = currentSelectedCity;
          const statusTag = document.getElementById("sos-city-tag");
          if (statusTag) {
            statusTag.innerHTML = `<i class="fa-solid fa-hand-pointer text-amber"></i> Selected: <strong id="sos-detected-city-name" style="margin-left: 3px;">${escapeHtml(currentSelectedCity)}</strong>`;
          }
          if (currentLiveLocation) currentLiveLocation.city = currentSelectedCity;
          showToast(`Browsing verified emergency hospitals in ${currentSelectedCity}...`, "info");
          const lat = currentLiveLocation ? currentLiveLocation.latitude : 28.9800;
          const lon = currentLiveLocation ? currentLiveLocation.longitude : 77.7064;
          loadRealNearbyHospitals(lat, lon, currentSelectedCity);
        }
      });
    }

    // Helper: update voice verified state and enable/disable transmit button
    function setVoiceVerifiedState(isVerified, noteText = "") {
      hasVoiceInput = Boolean(isVerified);
      if (voicePill) {
        if (hasVoiceInput) {
          voicePill.className = "voice-status-pill verified";
          voicePill.innerHTML = '<i class="fa-solid fa-circle-check"></i> Voice Verified';
        } else {
          voicePill.className = "voice-status-pill unverified";
          voicePill.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i> Voice Pending';
        }
      }

      if (btnDispatch) {
        if (hasVoiceInput) {
          btnDispatch.classList.remove("disabled");
          if (btnDispatchText) {
            btnDispatchText.innerText = "TRANSMIT EMERGENCY SOS (VOICE VERIFIED)";
          }
        } else {
          btnDispatch.classList.add("disabled");
          if (btnDispatchText) {
            btnDispatchText.innerText = "SPEAK INTO MIC TO UNLOCK SOS DISPATCH";
          }
        }
      }

      if (dispatchHint) {
        if (hasVoiceInput) {
          const sample = noteText.length > 50 ? noteText.slice(0, 47) + "..." : noteText;
          dispatchHint.innerHTML = `<span class="text-emerald" style="font-weight: 600;"><i class="fa-solid fa-lock-open"></i> Voice Input Captured: "${escapeHtml(sample)}". Ready to dispatch.</span>`;
        } else {
          dispatchHint.innerHTML = '<i class="fa-solid fa-lock text-amber"></i> SOS transmission is locked until voice input is received.';
        }
      }
    }

    // Acquire Elder's Live Geolocation - GPS FIRST FOR ACCURATE CITY & HOSPITALS
    async function acquireElderLiveLocation(forceGps = false) {
      if (gpsCoords) gpsCoords.innerHTML = `<i class="fa-solid fa-satellite fa-spin text-teal"></i> Requesting elder's high-precision GPS...`;
      if (gpsAddress) gpsAddress.innerText = "Querying live device location...";
      const statusTag = document.getElementById("sos-city-tag");
      if (statusTag && !isManualCitySelected) {
        statusTag.innerHTML = `<i class="fa-solid fa-location-crosshairs text-teal"></i> Detecting: <strong id="sos-detected-city-name" style="margin-left: 3px;">Live GPS</strong>`;
      }

      // PRIMARY: Browser High-Accuracy GPS (navigator.geolocation)
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            const lat = pos.coords.latitude;
            const lon = pos.coords.longitude;
            const acc = Math.round(pos.coords.accuracy || 15);

            currentLiveLocation = {
              latitude: lat,
              longitude: lon,
              accuracy: acc,
              source: "GPS Live Fix"
            };

            if (gpsCoords) {
              gpsCoords.innerHTML = `<strong>${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E</strong> <small>(±${acc}m Live GPS fix)</small>`;
            }
            if (gpsMapsLink) {
              gpsMapsLink.href = `https://www.google.com/maps?q=${lat},${lon}`;
              gpsMapsLink.classList.remove("hidden");
            }

            // CRITICAL: When user has not manually picked a city, pass city = null
            // so the backend reverse-geocodes the exact GPS coordinates to find the true city!
            const queryCity = isManualCitySelected ? currentSelectedCity : null;
            await loadRealNearbyHospitals(lat, lon, queryCity);
          },
          async (err) => {
            console.warn("Navigator GPS denied or unavailable:", err);
            if (gpsCoords) {
              gpsCoords.innerHTML = `<span class="text-amber"><i class="fa-solid fa-circle-info"></i> GPS unavailable (${err.message || 'permission required'}); trying network location...</span>`;
            }
            // Fallback: IP Geolocation API ONLY when device GPS is unavailable
            await fallbackToIpLocation();
          },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 }
        );
      } else {
        await fallbackToIpLocation();
      }
    }

    async function fallbackToIpLocation() {
      try {
        const ipRes = await fetch("/api/location/detect");
        const ipData = await ipRes.json();
        if (ipData.success && ipData.city) {
          const lat = ipData.latitude || 27.5222;
          const lon = ipData.longitude || 77.6564;
          const city = ipData.city;

          if (!currentLiveLocation) {
            currentLiveLocation = {
              latitude: lat,
              longitude: lon,
              city: city,
              region: ipData.region,
              accuracy: 50,
              address: ipData.address || `${city}, India`
            };
          }

          if (gpsCoords) {
            gpsCoords.innerHTML = `<strong>${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E</strong> <small>(Network / IP Location)</small>`;
          }
          if (gpsAddress) {
            gpsAddress.innerHTML = `<i class="fa-solid fa-tower-broadcast text-amber"></i> ${escapeHtml(ipData.address || `${city}, India`)}`;
          }
          if (gpsMapsLink) {
            gpsMapsLink.href = `https://www.google.com/maps?q=${lat},${lon}`;
            gpsMapsLink.classList.remove("hidden");
          }

          const queryCity = isManualCitySelected ? currentSelectedCity : city;
          await loadRealNearbyHospitals(lat, lon, queryCity);
        }
      } catch (e) {
        console.warn("Fallback IP location error:", e);
      }
    }

    async function loadRealNearbyHospitals(lat, lon, city) {
      try {
        const queryCity = city || "";
        if (hospitalList && (!feedContainer || feedContainer.classList.contains("hidden"))) {
          hospitalList.innerHTML = `<div style="text-align: center; padding: 14px; color: var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Locating verified emergency hospitals near your location...</div>`;
        }
        const cityParam = queryCity ? `&city=${encodeURIComponent(queryCity)}` : "";
        const res = await fetch(`/api/hospitals/nearby?lat=${lat}&lon=${lon}${cityParam}&radius=25000&limit=5`);
        const json = await res.json();
        if (json.success) {
          const detectedCity = json.city || json.detected_city || "Mathura";
          currentSelectedCity = detectedCity;
          if (currentLiveLocation) currentLiveLocation.city = detectedCity;

          if (detectedCityName) detectedCityName.innerText = detectedCity;
          const statusTag = document.getElementById("sos-city-tag");
          if (statusTag) {
            if (isManualCitySelected) {
              statusTag.innerHTML = `<i class="fa-solid fa-hand-pointer text-amber"></i> Selected: <strong id="sos-detected-city-name" style="margin-left: 3px;">${escapeHtml(detectedCity)}</strong>`;
            } else {
              statusTag.innerHTML = `<i class="fa-solid fa-location-crosshairs text-emerald"></i> GPS City: <strong id="sos-detected-city-name" style="margin-left: 3px;">${escapeHtml(detectedCity)}</strong>`;
            }
          }

          // Sync selector dropdown
          if (citySelector) {
            if (!isManualCitySelected) {
              // If auto-detect, keep or set selector to auto or detected city
              for (let i = 0; i < citySelector.options.length; i++) {
                if (citySelector.options[i].value.toLowerCase() === detectedCity.toLowerCase()) {
                  citySelector.selectedIndex = i;
                  break;
                }
              }
            } else {
              for (let i = 0; i < citySelector.options.length; i++) {
                if (citySelector.options[i].value.toLowerCase() === detectedCity.toLowerCase()) {
                  citySelector.selectedIndex = i;
                  break;
                }
              }
            }
          }

          if (json.user_location && json.user_location.address && gpsAddress) {
            gpsAddress.innerHTML = `<i class="fa-solid fa-location-dot text-emerald"></i> ${escapeHtml(json.user_location.address)}`;
            if (currentLiveLocation) currentLiveLocation.address = json.user_location.address;
          }
          if (hospitalBadge) {
            const count = (json.hospitals && json.hospitals.length) || 0;
            hospitalBadge.innerText = `${count} verified in ${detectedCity}`;
          }
          renderRealHospitals(json.hospitals || []);
          if (json.ambulance_services) {
            renderAmbulanceServices(json.ambulance_services);
          }
        }
      } catch (e) {
        console.warn("Error fetching real nearby hospitals:", e);
      }
    }

    function renderAmbulanceServices(ambulances) {
      if (!ambulanceGrid || !ambulances || ambulances.length === 0) return;
      ambulanceGrid.innerHTML = ambulances.map(a => {
        const phone = String(a.phone || "").trim();
        let ambClass = "btn-amb-other";
        let icon = "fa-truck-medical";
        let title = a.name || `Ambulance ${phone}`;
        let badge = a.badge || "24/7";
        let desc = a.category || "Emergency Medical Dispatch";

        if (phone === "108") {
          ambClass = "btn-amb-108";
          icon = "fa-truck-medical";
          title = "National Ambulance";
          badge = "ALS / BLS";
          desc = "Free 24/7 Emergency Dispatch • Oxygen & Paramedic";
        } else if (phone === "112") {
          ambClass = "btn-amb-112";
          icon = "fa-shield-halved";
          title = "Universal Emergency";
          badge = "ERSS";
          desc = "Pan-India Police, Fire & Medical GPS Triage";
        } else if (phone === "102") {
          ambClass = "btn-amb-102";
          icon = "fa-wheelchair";
          title = "Elder Transport";
          badge = "Free Van";
          desc = "Senior Citizen & Patient Transport Ambulance";
        } else if (phone.includes("1099") || (a.name && a.name.includes("CATS"))) {
          ambClass = "btn-amb-1099";
          icon = "fa-kit-medical";
          title = "CATS Trauma Ambulance";
          badge = "Trauma ICU";
          desc = "Centralized Accident, Disaster & Critical Care";
        }

        return `
          <a href="${escapeHtml(a.direct_dial || `tel:${phone}`)}" class="btn-ambulance-item ${ambClass}">
            <div class="amb-icon-wrap"><i class="fa-solid ${icon}"></i></div>
            <div class="amb-info">
              <div class="amb-title-row">
                <span class="amb-number-badge">${escapeHtml(phone)}</span>
                <span class="amb-card-title">${escapeHtml(title)}</span>
                <span class="amb-chip">${escapeHtml(badge)}</span>
              </div>
              <div class="amb-card-desc">${escapeHtml(desc)}</div>
            </div>
            <div class="amb-action-wrap">
              <span class="amb-call-pill"><i class="fa-solid fa-phone"></i> Call ${escapeHtml(phone)}</span>
            </div>
          </a>
        `;
      }).join("");
    }

    function renderRealHospitals(hospitals) {
      if (!hospitalList) return;
      if (!hospitals || hospitals.length === 0) {
        hospitalList.innerHTML = `<p style="font-size: 0.8rem; color: var(--text-muted); margin: 0;">No hospitals found within range. Call National Ambulance 108 immediately.</p>`;
        return;
      }

      hospitalList.innerHTML = hospitals.map(h => {
        const isNear = h.distance_km !== undefined ? h.distance_km <= 20.0 : true;
        const distStr = h.distance_km !== undefined ? `${h.distance_km} km` : 'Near 20 km';
        const ambPhone = h.ambulance_phone || h.phone || '108';

        return `
        <div class="real-hospital-card ${isNear ? 'in-range-20km' : ''}">
          <div class="hospital-card-top">
            <div class="hospital-name-block">
              <strong class="hospital-name">${escapeHtml(h.name)}</strong>
              <small class="hospital-category">${escapeHtml(h.category || '24/7 Emergency Center')} • ${escapeHtml(h.source || 'Verified ER')}</small>
            </div>
            <span class="hospital-dist-badge ${isNear ? 'dist-green' : ''}">
              <i class="fa-solid fa-route"></i> ${distStr}
            </span>
          </div>

          <div class="hospital-address-line">
            <i class="fa-solid fa-location-dot text-rose"></i>
            <span>${escapeHtml(h.address)}</span>
          </div>

          <div class="hospital-msg-status">
            <i class="fa-solid fa-paper-plane text-emerald"></i>
            <span>${escapeHtml(h.message_status || 'Emergency SOS Message Dispatched to ER Desk')}</span>
          </div>

          <div class="hospital-action-row">
            <a href="tel:${escapeHtml(h.phone || '108')}" class="btn-hospital-call" title="Call Hospital Emergency">
              <i class="fa-solid fa-phone"></i> Call ER
            </a>
            <a href="tel:${escapeHtml(ambPhone)}" class="btn-hospital-amb" title="Call Hospital Ambulance">
              <i class="fa-solid fa-truck-medical"></i> Ambulance (${escapeHtml(ambPhone)})
            </a>
            <a href="${escapeHtml(h.google_maps_directions_url || `https://www.google.com/maps?q=${h.latitude},${h.longitude}`)}" target="_blank" class="btn-hospital-nav" title="Directions">
              <i class="fa-solid fa-compass"></i> Maps
            </a>
          </div>
        </div>
      `;
      }).join("");
    }

    // Refresh GPS location button
    if (btnRefreshGps) {
      btnRefreshGps.addEventListener("click", () => {
        showToast("Re-acquiring live GPS coordinates...", "info");
        acquireElderLiveLocation();
      });
    }

    // Header SOS button opens modal & automatically acquires live GPS location
    if (btnHeaderSOS && modalSOS) {
      btnHeaderSOS.addEventListener("click", () => {
        modalSOS.classList.remove("hidden");
        // Ensure dispatched emergency feed is strictly hidden until SOS is generated
        if (feedContainer) feedContainer.classList.add("hidden");
        // Reset voice verification state each time modal opens fresh
        if (!transcriptBox || !transcriptBox.value.trim()) {
          setVoiceVerifiedState(false);
        }
        acquireElderLiveLocation();
      });
    }

    if (btnCloseSOS && modalSOS) {
      btnCloseSOS.addEventListener("click", () => {
        modalSOS.classList.add("hidden");
        if (feedContainer) feedContainer.classList.add("hidden");
        stopVoiceGuidance();
      });
    }

    // Decompensation modal buttons
    if (btnDecomYes) {
      btnDecomYes.addEventListener("click", () => {
        if (modalDecom) modalDecom.classList.add("hidden");
        if (modalSOS) modalSOS.classList.remove("hidden");
        acquireElderLiveLocation();
        const note = "Health Decompensation Alert Detected in Daily Check-In";
        if (transcriptBox) transcriptBox.value = note;
        setVoiceVerifiedState(true, note);
        dispatchSOSAlert(note);
      });
    }

    if (btnDecomNo) {
      btnDecomNo.addEventListener("click", () => {
        if (modalDecom) modalDecom.classList.add("hidden");
        showToast("Check-in acknowledged: Continuing regular recovery routine.", "info");
      });
    }

    // Symptom tags & Instant Clinical First-Aid Presets
    const SOS_CLINICAL_PRESETS = {
      "chest": {
        label: "Cardiac / Chest Pain",
        hindi: "1. तुरंत 45-डिग्री कोण (Fowler's posture) पर पीठ को सहारा देकर आराम से बैठ जाएं।\n2. गर्दन, छाती और कमर के कपड़े ढीले करें ताकि सांस लेने में आसानी हो।\n3. यदि डॉक्टर द्वारा पहले से Sorbitrate 5mg (जीभ के नीचे) या Aspirin 300mg चबाने की सलाह दी गई हो, तो तुरंत लें।\n4. बिल्कुल न चलें और न ही झुकें। शांत रहकर गहरी सांसें लें, एम्बुलेंस रास्ते में है।",
        english: "1. Rest immediately in a semi-upright (45° Fowler's) posture with back firmly supported.\n2. Loosen tight neckwear, collars, and belts to maximize open airflow.\n3. If previously prescribed by your cardiologist, chew one Aspirin 300mg or place Sorbitrate 5mg under the tongue.\n4. Avoid any physical walking or exertion. Stay calm; emergency assistance has been alerted.",
        actions_hindi: [
          "पीठ को 45° तकिए का सहारा देकर आराम से बैठाएं",
          "तंग कपड़े ढीले करें और कमरे में खुली ताजी हवा आने दें",
          "डॉक्टर द्वारा निर्धारित Sorbitrate (जीभ के नीचे) या Aspirin चबाएं",
          "चलने-फिरने से बिल्कुल रोकें, शांत रहकर गहरी सांसें लें"
        ],
        actions_english: [
          "Position patient in semi-reclined 45° Fowler's posture",
          "Loosen tight necklines, collars, and belts immediately",
          "Administer chewable Aspirin 300mg if authorized by physician",
          "Prohibit any walking or standing exertion while waiting"
        ],
        medications: "Aspirin 300mg chewable (if prescribed / no bleeding); Sublingual Sorbitrate 5mg under tongue (if BP is stable). Paramedic oxygen support on arrival.",
        precautions_hindi: "रोगी को अकेला न छोड़ें। ठंडा पानी, चाय या भारी भोजन मुंह से बिल्कुल न दें।",
        precautions_english: "Do NOT leave the patient unattended. Strictly no oral water or food if semi-conscious."
      },
      "fall": {
        label: "Fall & Suspected Fracture",
        hindi: "1. जमीन से हड़बड़ाहट में उठने की कोशिश बिल्कुल न करें।\n2. यदि सिर, गर्दन या कूल्हे में चोट है, तो शरीर को बिल्कुल सीधा रखें और न हिलाएं।\n3. यदि खून बह रहा है, तो साफ कपड़े या पट्टी से घाव पर लगातार हल्का दबाव बनाए रखें।\n4. ठंड और शॉक से बचाने के लिए शरीर को चादर या हल्के कंबल से ढककर रखें।",
        english: "1. Do NOT attempt to stand up abruptly; remain still on the floor to prevent skeletal or spinal trauma.\n2. Immobilize the injured limb or joint in the position found; do NOT force or straighten it.\n3. If active bleeding is present, apply gentle continuous pressure using a clean cloth.\n4. Keep patient warm with a light blanket to prevent hypothermia and shock.",
        actions_hindi: [
          "मरीज को जमीन पर शांत लेटे रहने दें, जबरदस्ती न उठाएं",
          "चोट वाले हिस्से को स्थिर रखें, हिलाने या मोड़ने की कोशिश न करें",
          "खून बहने पर साफ कपड़े से हल्का लगातार दबाव बनाएं",
          "कंबल ओढ़ाकर शरीर को गर्म रखें और शांत वातावरण बनाएं"
        ],
        actions_english: [
          "Keep elder still on the floor; do not attempt sudden lifting",
          "Immobilize the affected limb in place; do not straighten",
          "Apply gentle direct pressure if external bleeding occurs",
          "Cover with a blanket to prevent shock and hypothermia"
        ],
        medications: "Cold compress for localized swelling; Paracetamol 500mg if conscious; Cervical collar and spinal immobilization by paramedics.",
        precautions_hindi: "टूटी हुई हड्डी को सीधा करने की कोशिश न करें। गर्दन को मोड़ने न दें।",
        precautions_english: "Do NOT attempt to realign fractured bones. Keep head and cervical spine immobilized."
      },
      "breathing": {
        label: "Respiratory Distress",
        hindi: "1. रोगी को सीधा बिठाएं, हल्का आगे की ओर झुकने दें (Tripod Position)। लेटने न दें।\n2. खिड़कियां और दरवाजे खोलकर ताजी हवा सुनिश्चित करें, आसपास भीड़ न लगाएं।\n3. यदि रोगी को अस्थमा या सीओपीडी का इनहेलर (Inhaler) प्रिस्क्राइब है, तो तुरंत 2 पफ लें।\n4. मुंह से होंठ गोल करके (Pursed-Lip) धीरे-धीरे सांस छोड़ने को कहें।",
        english: "1. Keep patient in an upright, slightly forward-leaning posture (Tripod position). Do NOT lie flat.\n2. Ensure maximum open fresh airflow; clear the room of crowd and smoke.\n3. If prescribed, administer 2 puffs of rescue inhaler (Salbutamol / Asthalin) with spacer immediately.\n4. Encourage slow pursed-lip breathing to relieve bronchial spasms.",
        actions_hindi: [
          "रोगी को सीधा बिठाएं (Tripod Position), लेटने बिल्कुल न दें",
          "खिड़कियां खोलकर ताजी हवा आने दें, भीड़ हटाएं",
          "प्रिस्क्राइब्ड इनहेलर (Asthalin/Budecort) के 2 पफ तुरंत लें",
          "होंठ गोल करके धीरे-धीरे सांस बाहर निकालने को कहें"
        ],
        actions_english: [
          "Sit strictly upright or forward-leaning (Tripod posture)",
          "Open windows for fresh air and keep surrounding space clear",
          "Administer prescribed rescue inhaler (2 puffs) immediately",
          "Coach patient through slow, rhythmic pursed-lip exhalations"
        ],
        medications: "Salbutamol (Asthalin) Inhaler 2 puffs with spacer; Budesonide nebulization if equipment available; Paramedic oxygen support at 2-4 L/min.",
        precautions_hindi: "रोगी को सीधा पीठ के बल कभी न लिटाएं, इससे सांस की नली बंद हो सकती है।",
        precautions_english: "Never allow patient to lie flat on their back as it worsens respiratory airway collapse."
      },
      "dizziness": {
        label: "Dizziness & Low BP",
        hindi: "1. रोगी को तुरंत पीठ के बल लिटाएं और पैरों को तकिए से 12 इंच ऊपर उठाएं (Trendelenburg position)।\n2. गर्दन और कमर के कपड़े ढीले करें ताकि रक्त प्रवाह मस्तिष्क तक आसानी से पहुंचे।\n3. यदि रोगी होश में है और निगल सकता है, तो 1 गिलास ओआरएस (ORS) या हल्का नमक-चीनी का पानी दें।\n4. अचानक उठने या चलने न दें, उठते समय पहले 5 मिनट बैठें।",
        english: "1. Lie flat immediately and elevate legs 12 inches above heart level on pillows (Trendelenburg posture).\n2. Loosen restrictive clothing around neck and waist to enhance cerebral circulation.\n3. If fully conscious and swallowing easily, sip ORS electrolyte water or salt-lemon solution.\n4. Strictly avoid standing up abruptly; transition slowly from lying to sitting.",
        actions_hindi: [
          "पीठ के बल लिटाकर पैरों को 12 इंच ऊपर उठाएं",
          "कॉलर और बेल्ट ढीले करें ताकि सिर तक खून पहुंचे",
          "होश में होने पर ओआरएस (ORS) या नमक-चीनी पानी पिलाएं",
          "अचानक खड़ा न होने दें, आराम करने दें"
        ],
        actions_english: [
          "Lie flat on back and elevate legs 12 inches with pillows",
          "Loosen tight neckwear and waistband to boost blood flow to brain",
          "Provide oral ORS rehydration solution if patient is alert",
          "Prohibit sudden standing; rise gradually in slow stages"
        ],
        medications: "Oral Rehydration Salts (ORS) / Electrolyte solution / Sweetened lemon water if conscious. IV saline on paramedic arrival if BP < 90/60.",
        precautions_hindi: "यदि रोगी बेहोश या सुस्त है, तो मुंह में कोई भी तरल या दवाई न डालें।",
        precautions_english: "Do NOT pour liquids or medication into mouth if elder is semi-conscious or unresponsive."
      },
      "stroke": {
        label: "Suspected Stroke / Paralysis",
        hindi: "1. B.E.F.A.S.T. चेक करें: Balance (संतुलन), Eyes (धुंधलापन), Face (चेहरा टेढ़ा), Arms (कमजोरी), Speech (लड़खड़ाहट)।\n2. रोगी को बाएं करवट (Left lateral recovery position) में लिटाएं ताकि लार श्वासनली में न जाए।\n3. लक्षण शुरू होने का सटीक समय नोट करें (गोल्डन ऑवर 4.5 घंटे के भीतर अस्पताल पहुंचना जरूरी है)।\n4. मुंह से कुछ भी (पानी, चाय या एस्पिरिन भी नहीं) न दें।",
        english: "1. Apply B.E.F.A.S.T. test: Balance, Eyes, Face drooping, Arm weakness, Speech difficulty, Time to call 108.\n2. Place patient in left lateral recovery position to safeguard open airway from aspiration.\n3. Note exact time symptoms began; CT thrombolysis window is within 4.5 hours (Golden Hour).\n4. Strictly Nil By Mouth (NPO); do NOT administer water, food, or blood-thinners.",
        actions_hindi: [
          "बाएं करवट (Recovery Position) में लिटाएं ताकि लार बाहर निकले",
          "लक्षण शुरू होने का सही समय घड़ी में नोट करें",
          "मुंह से पानी, खाना या एस्पिरिन बिल्कुल न दें",
          "मरीज को शांत रखें और सिर को 30° ऊंचा रखें"
        ],
        actions_english: [
          "Place in left lateral recovery posture to keep airway clear",
          "Record precise timestamp when neurological deficit started",
          "Strictly NPO: Do NOT give water, food, or aspirin before CT scan",
          "Keep head elevated 30° and keep calm while ambulance arrives"
        ],
        medications: "STRICTLY NIL BY MOUTH (NPO). No oral anticoagulants or aspirin before hospital CT scan confirms ischemic vs hemorrhagic stroke.",
        precautions_hindi: "लक्षण ठीक होने का इंतजार न करें। हर मिनट में लाखों ब्रेन सेल्स नष्ट होते हैं।",
        precautions_english: "Do NOT wait to see if symptoms improve. Time lost is brain lost; ER CT scan needed immediately."
      },
      "sugar": {
        label: "Hypoglycemia / Low Sugar",
        hindi: "1. 15-15 का नियम लागू करें: तुरंत 15-20 ग्राम तेज असर वाली चीनी दें (3-4 चम्मच चीनी का पानी, फ्रूट जूस, शहद या 4 टॉफी)।\n2. रोगी को सुरक्षित कुर्सी पर बिठाएं ताकि चक्कर आने पर गिरे नहीं।\n3. 15 मिनट बाद दोबारा स्थिति देखें; यदि सुस्ती बनी रहे, तो दोबारा मीठा दें।\n4. स्थिति सुधरने पर एक रोटी या बिस्कुट दें ताकि शुगर दोबारा न गिरे।",
        english: "1. Rule of 15: Immediately consume 15-20 grams of fast-acting carbohydrate (half cup fruit juice, 3-4 tsp sugar in water, or honey).\n2. Keep patient seated safely to prevent sudden syncopal fall.\n3. Re-evaluate alertness after 15 minutes; repeat fast sugar if trembling persists.\n4. Follow with complex carbohydrate (roti or biscuits) once stabilized.",
        actions_hindi: [
          "तुरंत 3-4 चम्मच चीनी का पानी, फ्रूट जूस या शहद खिलाएं",
          "रोगी को आराम से बिठाएं, गिरने से बचाएं",
          "15 मिनट इंतजार करें, सुधार न होने पर दोबारा मीठा दें",
          "सुधार के बाद बिस्कुट या रोटी खिलाएं"
        ],
        actions_english: [
          "Administer 15-20g fast-acting sugar (fruit juice or sugar water)",
          "Keep patient safely seated to avoid syncopal fall trauma",
          "Wait 15 minutes; re-administer fast sugar if still shaky",
          "Provide a solid snack (roti or biscuits) once alert"
        ],
        medications: "Oral glucose powder / Honey / Fruit juice / Glucagon 1mg IM injection (if trained caregiver and elder is unconscious).",
        precautions_hindi: "यदि रोगी बेहोश है या झटका आ रहा है, तो मुंह से तरल पदार्थ बिल्कुल न दें (दम घुटने का खतरा)।",
        precautions_english: "Do NOT force liquids or food into mouth if patient is unconscious due to choking risk."
      }
    };

    function applyFirstAidPreset(key) {
      const p = SOS_CLINICAL_PRESETS[key];
      if (!p) return;

      currentHindiText = p.hindi;
      currentEnglishText = p.english;

      if (hindiFirstAid) hindiFirstAid.innerText = p.hindi;
      if (englishFirstAid) englishFirstAid.innerText = p.english;
      if (medsFirstAid) medsFirstAid.innerText = p.medications;

      if (actionsHindiList) {
        actionsHindiList.innerHTML = p.actions_hindi.map(a => `<li><i class="fa-solid fa-circle-check text-teal"></i> ${escapeHtml(a)}</li>`).join("");
      }
      if (actionsEnglishList) {
        actionsEnglishList.innerHTML = p.actions_english.map(a => `<li><i class="fa-solid fa-circle-check text-blue"></i> ${escapeHtml(a)}</li>`).join("");
      }
      if (precautionsBox) {
        precautionsBox.innerHTML = `
          <div class="precaution-pill">
            <i class="fa-solid fa-triangle-exclamation text-amber"></i>
            <div>
              <strong>Savdhani (Precaution):</strong> ${escapeHtml(p.precautions_hindi)} / ${escapeHtml(p.precautions_english)}
            </div>
          </div>
        `;
      }

      const faPreviewText = document.getElementById("fa-preview-btn-text");
      if (faPreviewText) {
        faPreviewText.innerText = `Protocol Active: ${p.label}`;
      }

      const faCard = document.getElementById("sos-first-aid-card");
      if (faCard) {
        faCard.classList.remove("fa-card-highlight");
        void faCard.offsetWidth;
        faCard.classList.add("fa-card-highlight");
      }
    }


    // SOS Voice Language Switcher (English vs Hindi Speech Recognition)
    const btnSosLangEn = document.getElementById("btn-sos-lang-en");
    const btnSosLangHi = document.getElementById("btn-sos-lang-hi");
    let sosVoiceLang = localStorage.getItem("eldercare_sos_voice_lang") || "en-IN";

    function updateSosVoiceLang(lang) {
      sosVoiceLang = lang || "en-IN";
      try {
        localStorage.setItem("eldercare_sos_voice_lang", sosVoiceLang);
      } catch (e) {}

      const isEn = sosVoiceLang.startsWith("en");
      if (btnSosLangEn) {
        if (isEn) btnSosLangEn.classList.add("active");
        else btnSosLangEn.classList.remove("active");
      }
      if (btnSosLangHi) {
        if (!isEn) btnSosLangHi.classList.add("active");
        else btnSosLangHi.classList.remove("active");
      }

      if (transcriptBox) {
        transcriptBox.placeholder = isEn
          ? "Speak into microphone in English... e.g., 'Patient has severe chest pain and cannot breathe...'"
          : "माइक्रोफ़ोन में हिंदी में बोलें... जैसे 'मरीज को सीने में तेज दर्द हो रहा है...'";
      }

      if (micStatus && !isSosRecording) {
        micStatus.innerText = isEn
          ? "Mic Ready (English) - Tap to speak in English"
          : "माइक तैयार है (हिंदी) - बोलकर परेशानी बताएं";
      }

      if (micLabel && !isSosRecording) {
        micLabel.innerText = isEn ? "Record Voice Note (English)" : "Record Voice Note (बोलें)";
      }

      if (sosRecognition) {
        sosRecognition.lang = sosVoiceLang;
      }
    }

    if (btnSosLangEn) {
      btnSosLangEn.addEventListener("click", () => {
        updateSosVoiceLang("en-IN");
        showToast("Emergency mic set to English voice recognition (🇬🇧)", "info");
      });
    }
    if (btnSosLangHi) {
      btnSosLangHi.addEventListener("click", () => {
        updateSosVoiceLang("hi-IN");
        showToast("Emergency mic set to Hindi voice recognition (🇮🇳)", "info");
      });
    }

    // Symptom tags - clicking one sets the transcript, marks voice as verified, and updates First Aid immediately!
    document.querySelectorAll(".sos-tag-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const isEn = sosVoiceLang.startsWith("en");
        const tag = (isEn ? btn.getAttribute("data-tag-en") : btn.getAttribute("data-tag-hi")) || btn.getAttribute("data-tag") || "";
        if (transcriptBox) {
          transcriptBox.value = tag;
          setVoiceVerifiedState(true, tag);
          if (micStatus) micStatus.innerText = `Preset Loaded (${isEn ? "English" : "Hindi"}): "${tag.slice(0, 32)}..."`;
        }

        const lower = (tag || "").toLowerCase();
        if (lower.includes("chest") || lower.includes("heart") || lower.includes("cardiac") || lower.includes("angina") || lower.includes("seene") || lower.includes("dil")) {
          applyFirstAidPreset("chest");
        } else if (lower.includes("fall") || lower.includes("fracture") || lower.includes("injury") || lower.includes("gir") || lower.includes("chot")) {
          applyFirstAidPreset("fall");
        } else if (lower.includes("breathing") || lower.includes("breath") || lower.includes("asthma") || lower.includes("saans") || lower.includes("dam")) {
          applyFirstAidPreset("breathing");
        } else if (lower.includes("dizziness") || lower.includes("dizzy") || lower.includes("faint") || lower.includes("chakkar") || lower.includes("behoshi")) {
          applyFirstAidPreset("dizziness");
        } else if (lower.includes("stroke") || lower.includes("paralysis") || lower.includes("tedha")) {
          applyFirstAidPreset("stroke");
        } else if (lower.includes("sugar") || lower.includes("glucose") || lower.includes("hypoglycemia") || lower.includes("pasina")) {
          applyFirstAidPreset("sugar");
        }
      });
    });

    // Transcript text area manual typing also updates verification status
    if (transcriptBox) {
      transcriptBox.addEventListener("input", () => {
        const val = transcriptBox.value.trim();
        if (val.length > 2) {
          setVoiceVerifiedState(true, val);
        } else {
          setVoiceVerifiedState(false);
        }
      });
    }

    // Emergency Mic Voice Recognition (Web Speech API)
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec && btnMic) {
      sosRecognition = new SpeechRec();
      sosRecognition.continuous = true;
      sosRecognition.interimResults = true;
      sosRecognition.lang = sosVoiceLang;

      sosRecognition.onstart = () => {
        isSosRecording = true;
        btnMic.classList.add("recording");
        const isEn = sosVoiceLang.startsWith("en");
        if (micLabel) micLabel.innerText = isEn ? "Listening (English)..." : "Listening... (बोलिए)";
        if (soundWave) soundWave.classList.remove("hidden");
        if (micStatus) {
          micStatus.innerText = isEn
            ? "Listening in English... Speak your problem clearly now."
            : "Listening in Hindi... अपनी समस्या बोलकर बताएं।";
        }
      };

      sosRecognition.onresult = (e) => {
        let t = "";
        for (let i = e.resultIndex; i < e.results.length; ++i) {
          t += e.results[i][0].transcript + " ";
        }
        const clean = t.trim();
        if (transcriptBox && clean) {
          transcriptBox.value = clean;
          setVoiceVerifiedState(true, clean);

          // Real-time clinical symptom matching for immediate First Aid
          const lower = clean.toLowerCase();
          if (lower.includes("chest") || lower.includes("heart") || lower.includes("cardiac") || lower.includes("angina") || lower.includes("seene") || lower.includes("dil")) {
            applyFirstAidPreset("chest");
          } else if (lower.includes("fall") || lower.includes("fracture") || lower.includes("injury") || lower.includes("gir") || lower.includes("chot")) {
            applyFirstAidPreset("fall");
          } else if (lower.includes("breath") || lower.includes("asthma") || lower.includes("chok") || lower.includes("saans") || lower.includes("dam")) {
            applyFirstAidPreset("breathing");
          } else if (lower.includes("dizzy") || lower.includes("dizziness") || lower.includes("faint") || lower.includes("chakkar") || lower.includes("behoshi")) {
            applyFirstAidPreset("dizziness");
          } else if (lower.includes("stroke") || lower.includes("paralysis") || lower.includes("slur") || lower.includes("tedha") || lower.includes("face")) {
            applyFirstAidPreset("stroke");
          } else if (lower.includes("sugar") || lower.includes("glucose") || lower.includes("diabet") || lower.includes("hypoglycemia") || lower.includes("pasina")) {
            applyFirstAidPreset("sugar");
          }
        }
      };

      sosRecognition.onerror = (e) => {
        console.warn("Speech recognition error:", e);
        if (micStatus) {
          micStatus.innerText = sosVoiceLang.startsWith("en")
            ? "Microphone error or permission denied. Please retry or click preset."
            : "माइक में त्रुटि। कृपया दोबारा प्रयास करें या संकेत बटन दबाएं।";
        }
      };

      sosRecognition.onend = () => {
        isSosRecording = false;
        btnMic.classList.remove("recording");
        const isEn = sosVoiceLang.startsWith("en");
        if (micLabel) micLabel.innerText = isEn ? "Record Voice Note (English)" : "Record Voice Note (बोलें)";
        if (soundWave) soundWave.classList.add("hidden");

        const val = transcriptBox ? transcriptBox.value.trim() : "";
        if (val) {
          setVoiceVerifiedState(true, val);
          if (micStatus) micStatus.innerText = `Voice note recorded (${isEn ? "English" : "Hindi"}): "${val.slice(0, 35)}..."`;
        } else {
          if (micStatus) {
            micStatus.innerText = isEn
              ? "Mic stopped. No speech detected. Please tap mic and speak."
              : "माइक बंद हुआ। कोई आवाज नहीं मिली। दोबारा बोलें।";
          }
        }
      };

      btnMic.addEventListener("click", () => {
        if (!isSosRecording) {
          try {
            sosRecognition.lang = sosVoiceLang;
            sosRecognition.start();
          } catch (e) {
            try {
              sosRecognition.stop();
            } catch (err) {}
          }
        } else {
          sosRecognition.stop();
        }
      });
    }

    // Initialize SOS voice UI with saved or default language
    updateSosVoiceLang(sosVoiceLang);

    // Transmit SOS Action - STRICTLY ENFORCES VOICE INPUT
    if (btnDispatch) {
      btnDispatch.addEventListener("click", () => {
        const text = transcriptBox ? transcriptBox.value.trim() : "";
        if (!text) {
          // Voice input is missing! Warn user and trigger mic
          if (voiceNotice) {
            voiceNotice.classList.add("shake-warning");
            setTimeout(() => voiceNotice.classList.remove("shake-warning"), 800);
          }
          if (btnMic) {
            btnMic.classList.add("recording");
            setTimeout(() => btnMic.classList.remove("recording"), 600);
          }
          showToast("⚠️ Voice input is mandatory to trigger Emergency SOS! Please speak into the mic (अपनी समस्या बोलकर बताएं).", "warning");

          // Auto-start speech recognition so the elder can simply start speaking
          if (sosRecognition && !isSosRecording) {
            try { sosRecognition.start(); } catch (e) {}
          }
          return;
        }

        dispatchSOSAlert(text);
      });
    }

    async function dispatchSOSAlert(audioTranscript) {
      const cleanTranscript = (audioTranscript || "").trim();
      if (!cleanTranscript) {
        showToast("⚠️ Voice input is mandatory to trigger Emergency SOS. Please record your speech.", "error");
        return;
      }

      const userId = (state.currentUser && state.currentUser.id) || 1;
      if (btnDispatch) {
        btnDispatch.classList.add("disabled");
        if (btnDispatchText) btnDispatchText.innerText = "TRANSMITTING SOS TO 20KM HOSPITALS...";
      }

      try {
        const res = await fetch("/api/sos/trigger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: userId,
            audio_transcript: cleanTranscript,
            emergency_type: "Acute Health Distress",
            user_location: currentLiveLocation
          })
        });
        const json = await res.json();

        if (btnDispatch) {
          btnDispatch.classList.remove("disabled");
          if (btnDispatchText) btnDispatchText.innerText = "TRANSMIT EMERGENCY SOS (VOICE VERIFIED)";
        }

        if (json.success) {
          if (feedContainer) {
            feedContainer.classList.remove("hidden");
            feedContainer.scrollIntoView({ behavior: "smooth", block: "start" });
          }

          // Update GPS display if returned
          if (json.user_location && json.user_location.address && gpsAddress) {
            gpsAddress.innerHTML = `<i class="fa-solid fa-location-dot text-emerald"></i> ${escapeHtml(json.user_location.address)}`;
          }

          // 1. Family contacts & REAL Call / Real SMS / Real WhatsApp dispatch
          const primaryKin = json.primary_emergency_contact || (json.family_notified && json.family_notified[0]);
          if (primaryKin && primaryKin.phone) {
            const rawPhone = primaryKin.clean_phone || primaryKin.phone;
            const dialPhone = rawPhone.replace(/[^0-9+]/g, '');

            // Render high-priority Real Call & SMS Announcement Banner
            let callBanner = document.getElementById("sos-auto-call-banner");
            if (!callBanner && feedContainer) {
              callBanner = document.createElement("div");
              callBanner.id = "sos-auto-call-banner";
              callBanner.className = "sos-auto-call-banner";
              feedContainer.prepend(callBanner);
            }
            if (callBanner) {
              callBanner.innerHTML = `
                <div class="call-banner-inner">
                  <div class="call-banner-icon"><i class="fa-solid fa-phone-volume fa-shake"></i></div>
                  <div class="call-banner-text">
                    <strong>REAL CALL &amp; SMS ALERT DISPATCHED TO KIN:</strong>
                    <span>Calling Primary Contact <strong>${escapeHtml(primaryKin.name)}</strong> (${escapeHtml(primaryKin.phone)}) &amp; Real SMS Dispatched with Live GPS</span>
                  </div>
                  <div class="call-banner-btn-group">
                    <a href="tel:${escapeHtml(dialPhone)}" class="btn-banner-call"><i class="fa-solid fa-phone"></i> Dial Call Now</a>
                    <a href="${escapeHtml(primaryKin.direct_sms_url || `sms:${dialPhone}`)}" class="btn-banner-sms"><i class="fa-solid fa-comment-sms"></i> Send Real SMS</a>
                    <a href="${escapeHtml(primaryKin.whatsapp_url || `https://api.whatsapp.com/send?phone=${dialPhone.replace('+', '')}`)}" target="_blank" class="btn-banner-whatsapp"><i class="fa-brands fa-whatsapp"></i> WhatsApp SOS</a>
                  </div>
                </div>
              `;
            }

            // Automatically prompt the real telephone call via browser protocol
            try {
              window.location.href = `tel:${dialPhone}`;
            } catch (err) {
              console.log("Auto-dial triggered:", dialPhone);
            }
          }

          if (familyList && json.family_notified) {
            familyList.innerHTML = json.family_notified.map(f => {
              const cleanPhone = (f.clean_phone || f.phone || '').replace(/[^0-9+]/g, '');
              const callUrl = f.direct_call_url || `tel:${cleanPhone}`;
              const smsUrl = f.direct_sms_url || `sms:${cleanPhone}`;
              const waUrl = f.whatsapp_url || `https://api.whatsapp.com/send?phone=${cleanPhone.replace('+', '')}`;

              return `
              <div class="sos-kin-contact-card">
                <div class="sos-kin-info">
                  <div class="sos-kin-title-row">
                    <strong class="sos-kin-name">${escapeHtml(f.name)}</strong>
                    <span class="badge badge-emerald"><i class="fa-solid fa-check-double"></i> Alert Dispatched</span>
                  </div>
                  <div class="sos-kin-meta">
                    <span><i class="fa-solid fa-user-tag"></i> ${escapeHtml(f.relationship || 'Emergency Kin')}</span>
                    <span><i class="fa-solid fa-phone text-emerald"></i> ${escapeHtml(f.phone)}</span>
                  </div>
                  <div class="sos-kin-status-line">
                    <i class="fa-solid fa-tower-broadcast text-teal"></i>
                    <small>${escapeHtml(f.gateway_delivery || 'Real Call & SMS Alert Dispatched')}</small>
                  </div>
                </div>
                <div class="sos-kin-actions">
                  <a href="${escapeHtml(callUrl)}" class="btn-kin-call" title="Place Direct Voice Call to ${escapeHtml(f.name)}">
                    <i class="fa-solid fa-phone"></i> <span>Call</span>
                  </a>
                  <a href="${escapeHtml(smsUrl)}" class="btn-kin-sms" title="Send Real Emergency SMS with Live GPS">
                    <i class="fa-solid fa-comment-sms"></i> <span>SMS</span>
                  </a>
                  <a href="${escapeHtml(waUrl)}" target="_blank" class="btn-kin-whatsapp" title="Send WhatsApp Emergency Distress Message">
                    <i class="fa-brands fa-whatsapp"></i> <span>WhatsApp</span>
                  </a>
                </div>
              </div>
            `;
            }).join("");
          }

          // 2. Real Hospitals alerted (strictly <= 20 km)
          if (json.hospitals_alerted) {
            renderRealHospitals(json.hospitals_alerted);
          }

          // 3. Ambulance Services
          if (json.ambulance_services) {
            renderAmbulanceServices(json.ambulance_services);
          }

          // 4. Problem-Specific First Aid
          const fa = json.first_aid || {};
          currentHindiText = fa.hindi || "";
          currentEnglishText = fa.english || "";

          if (hindiFirstAid) hindiFirstAid.innerText = currentHindiText;
          if (englishFirstAid) englishFirstAid.innerText = currentEnglishText;
          if (medsFirstAid) medsFirstAid.innerText = fa.medications || "Prescribed emergency support.";

          // Step-by-step actions
          if (actionsHindiList) {
            const hindiActions = fa.actions_hindi || [];
            actionsHindiList.innerHTML = hindiActions.map(a => `<li><i class="fa-solid fa-circle-check text-teal"></i> ${escapeHtml(a)}</li>`).join("");
          }
          if (actionsEnglishList) {
            const engActions = fa.actions_english || [];
            actionsEnglishList.innerHTML = engActions.map(a => `<li><i class="fa-solid fa-circle-check text-teal"></i> ${escapeHtml(a)}</li>`).join("");
          }

          // Precautions
          if (precautionsBox) {
            const pHi = fa.precautions_hindi || "";
            const pEn = fa.precautions_english || "";
            if (pHi || pEn) {
              precautionsBox.innerHTML = `
                <div class="precaution-pill">
                  <i class="fa-solid fa-triangle-exclamation text-amber"></i>
                  <div>
                    <strong>Savdhani (Precaution):</strong> ${escapeHtml(pHi)} / ${escapeHtml(pEn)}
                  </div>
                </div>
              `;
            } else {
              precautionsBox.innerHTML = "";
            }
          }

          showToast("🚨 EMERGENCY SOS TRANSMITTED TO 20KM HOSPITALS & AMBULANCES!", "success");

          // Automatically play bilingual voice guidance (Hindi first, then English)
          speakBilingualFirstAid(currentHindiText, currentEnglishText);
        } else {
          showToast(json.error || "Emergency dispatch could not be processed.", "error");
        }
      } catch (e) {
        if (btnDispatch) {
          btnDispatch.classList.remove("disabled");
          if (btnDispatchText) btnDispatchText.innerText = "TRANSMIT EMERGENCY SOS (VOICE VERIFIED)";
        }
        showToast("Network error transmitting SOS dispatch. Please call 108 directly.", "error");
      }
    }

    // =========================================================================
    // Bilingual Text-to-Speech Engine (Hindi & English Voice Instructions)
    // =========================================================================
    function setSpeechVisual(status, label, activeBlock) {
      if (speechLiveStatus) {
        if (status === "active") {
          speechLiveStatus.classList.remove("hidden");
          if (speechLiveText) speechLiveText.innerText = label;
        } else {
          speechLiveStatus.classList.add("hidden");
        }
      }
      if (blockHindi) blockHindi.classList.toggle("speaking-active", activeBlock === "hindi");
      if (blockEnglish) blockEnglish.classList.toggle("speaking-active", activeBlock === "english");
    }

    function stopVoiceGuidance() {
      stopAllSpeechAudio();
      setSpeechVisual("idle", "", null);
    }

    function speakBilingualFirstAid(hindiText, englishText) {
      const cleanHi = (hindiText || "Aap aaram se baith jayein. Gehri saans lein. Sahayata aa rahi hai.").replace(/\n/g, " ");
      const cleanEn = (englishText || "Please remain seated comfortably in a semi-upright posture. Emergency assistance has been dispatched.").replace(/\n/g, " ");

      setSpeechVisual("active", "Speaking Emergency Guidance (Hindi)...", "hindi");

      playElderSpeech("आपातकालीन निर्देश: " + cleanHi, "hi-IN", {
        toneType: "emergency",
        playChime: true,
        onend: () => {
          setSpeechVisual("active", "Speaking Emergency Guidance (English)...", "english");
          playElderSpeech("Emergency First-Aid Guidance: " + cleanEn, "en", {
            toneType: "emergency",
            playChime: false,
            onend: () => setSpeechVisual("idle", "", null),
            onerror: () => setSpeechVisual("idle", "", null)
          });
        },
        onerror: () => {
          setSpeechVisual("active", "Speaking Emergency Guidance (English)...", "english");
          playElderSpeech("Emergency First-Aid Guidance: " + cleanEn, "en", {
            toneType: "emergency",
            playChime: false,
            onend: () => setSpeechVisual("idle", "", null),
            onerror: () => setSpeechVisual("idle", "", null)
          });
        }
      });
    }

    function speakHindiOnly(hindiText) {
      const cleanHi = (hindiText || "Aap aaram se baith jayein. Gehri saans lein. Sahayata aa rahi hai.").replace(/\n/g, " ");
      setSpeechVisual("active", "Speaking in Hindi...", "hindi");
      playElderSpeech("आपातकालीन निर्देश: " + cleanHi, "hi-IN", {
        toneType: "emergency",
        playChime: true,
        onend: () => setSpeechVisual("idle", "", null),
        onerror: () => setSpeechVisual("idle", "", null)
      });
    }

    function speakEnglishOnly(englishText) {
      const cleanEn = (englishText || "Please remain seated comfortably. Emergency assistance has been dispatched.").replace(/\n/g, " ");
      setSpeechVisual("active", "Speaking in English...", "english");
      playElderSpeech("Emergency First-Aid Guidance: " + cleanEn, "en", {
        toneType: "emergency",
        playChime: true,
        onend: () => setSpeechVisual("idle", "", null),
        onerror: () => setSpeechVisual("idle", "", null)
      });
    }

    // Audio button click handlers
    if (btnSpeakBoth) {
      btnSpeakBoth.addEventListener("click", () => {
        speakBilingualFirstAid(currentHindiText, currentEnglishText);
      });
    }
    if (btnSpeakHindi) {
      btnSpeakHindi.addEventListener("click", () => {
        speakHindiOnly(currentHindiText);
      });
    }
    if (btnMiniHindi) {
      btnMiniHindi.addEventListener("click", () => {
        speakHindiOnly(currentHindiText);
      });
    }
    if (btnSpeakEnglish) {
      btnSpeakEnglish.addEventListener("click", () => {
        speakEnglishOnly(currentEnglishText);
      });
    }
    if (btnMiniEnglish) {
      btnMiniEnglish.addEventListener("click", () => {
        speakEnglishOnly(currentEnglishText);
      });
    }
    if (btnTestSosVoice) {
      btnTestSosVoice.addEventListener("click", () => {
        setSpeechVisual("active", "Playing emergency siren & voice test...", "english");
        playAudioTone("emergency");
        playElderSpeech("ElderCare emergency sound and speech synthesis are fully active and connected to 24/7 hospitals.", "en", {
          playChime: false,
          onend: () => setSpeechVisual("idle", "", null),
          onerror: () => setSpeechVisual("idle", "", null)
        });
        showToast("Playing emergency voice and siren test...", "info");
      });
    }
    if (btnStopSpeech) {
      btnStopSpeech.addEventListener("click", () => {
        stopVoiceGuidance();
      });
    }

    // Pre-populate SpeechSynthesis voices
    if (window.speechSynthesis && window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }

  function triggerDecompensationAlert(reason) {
    const modal = document.getElementById("modal-decompensation-alert");
    const reasonText = document.getElementById("decompensation-reason-text");
    if (reasonText && reason) {
      reasonText.innerHTML = `<i class="fa-solid fa-circle-exclamation text-rose"></i> <span>${escapeHtml(reason)}</span>`;
    }
    if (modal) modal.classList.remove("hidden");

    playElderSpeech("आपकी तबियत खराब लग रही है। क्या आप ठीक हैं?", "hi-IN", {
      toneType: "emergency",
      playChime: true
    });
  }

  // =========================================================================
  // UTILITIES: TOAST & HTML ESCAPING
  // =========================================================================
  function showToast(message, type = "info") {
    const toast = document.getElementById("toast-notification");
    if (!toast) return;
    toast.className = `toast-notification show toast-${type}`;
    let icon = "fa-circle-info";
    if (type === "success") icon = "fa-circle-check text-emerald";
    else if (type === "error") icon = "fa-circle-exclamation text-rose";
    toast.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${escapeHtml(message)}</span>`;
    setTimeout(() => {
      toast.classList.remove("show");
    }, 3500);
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  window.__elderAppBridge = {
    getTargetUserId: () => state.currentUser ? (state.currentUser.linked_elder_id || state.currentUser.id) : null,
    getLoggedByLabel: () => {
      if (!state.currentUser) return "Self (Elder)";
      if (state.currentUser.is_family || state.currentUser.role === "family") {
        const rel = state.currentUser.relationship ? ` (${state.currentUser.relationship})` : " (Family)";
        return `${state.currentUser.full_name}${rel}`;
      }
      return "Self (Elder)";
    },
    getElderName: () => {
      if (!state.currentUser) return "Elder Resident";
      return state.currentUser.elder_name || state.currentUser.full_name || "Elder Resident";
    },
    switchTab,
    showToast,
    escapeHtml,
    speakText: (text, lang = "en-US") => speakRobustText(text, lang, { playChime: true, toneType: "assistant" }),
    openEmergencySos: () => {
      document.getElementById("btn-header-emergency-sos")?.click();
    }
  };

  document.getElementById("btn-prof-open-vitals-tracker")?.addEventListener("click", () => {
    switchTab("vitals-tracker-tab");
  });
});

