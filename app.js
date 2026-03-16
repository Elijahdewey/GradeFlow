// GradeFlow frontend app logic
// Talks to the backend API (Node/Express/SQLite) instead of using hard-coded/local-only data.

const API_BASE_URL = String(globalThis.GRADEFLOW_API_BASE_URL || globalThis.window?.GRADEFLOW_API_BASE_URL || "")
  .trim()
  .replace(/\/$/, "");

function apiUrl(path) {
  // If API_BASE_URL is empty, we assume same-origin (useful if you later host frontend+backend together).
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

function $(id) {
  return document.getElementById(id);
}

function show(el) {
  el.classList.remove("hidden");
}

function hide(el) {
  el.classList.add("hidden");
}

function setError(message) {
  const el = $("authError");
  if (!message) {
    hide(el);
    el.textContent = "";
    return;
  }
  el.textContent = message;
  show(el);
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

async function apiRequest(path, { method = "GET", body, token } = {}) {
  const res = await fetch(apiUrl(path), {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    // ignore non-JSON responses
  }

  if (!res.ok) {
    const msg = data && data.error ? data.error : `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }

  return data;
}

const STORAGE_TOKEN = "gradeflow:token:v1";
const STORAGE_TOKEN_SESSION = "gradeflow:token:session:v1";
const STORAGE_LAST_EMAIL = "gradeflow:lastEmail:v1";

function loadToken() {
  return localStorage.getItem(STORAGE_TOKEN) || sessionStorage.getItem(STORAGE_TOKEN_SESSION) || "";
}

function saveToken(token, remember) {
  if (remember) {
    localStorage.setItem(STORAGE_TOKEN, token);
    sessionStorage.removeItem(STORAGE_TOKEN_SESSION);
  } else {
    sessionStorage.setItem(STORAGE_TOKEN_SESSION, token);
    localStorage.removeItem(STORAGE_TOKEN);
  }
}

function clearToken() {
  localStorage.removeItem(STORAGE_TOKEN);
  sessionStorage.removeItem(STORAGE_TOKEN_SESSION);
}

function renderSchool() {
  // School header (name + logo). Logo is loaded from ocs-logo.png if present.
  for (const slot of document.querySelectorAll("[data-school-logo]")) {
    slot.textContent = "";
    const img = document.createElement("img");
    img.alt = "School logo";
    img.src = "ocs-logo.png";
    img.onerror = () => {
      slot.textContent = "OC";
    };
    slot.appendChild(img);
  }
}

function clampScore(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

function letterForAverage(avg) {
  if (avg >= 90) return "A";
  if (avg >= 80) return "B";
  if (avg >= 70) return "C";
  if (avg >= 60) return "D";
  return "F";
}

function colorForScore(score) {
  if (score === null) return "var(--unknown)";
  if (score >= 90) return "var(--good)";
  if (score >= 80) return "var(--ok)";
  return "var(--bad)";
}

function getGradeInputs() {
  return Array.from(document.querySelectorAll(".gradeInput"));
}

function subjectKeyFromInputId(id) {
  // input ids match backend subject_key values
  return id;
}

function updateAverageAndColors(locked) {
  const scores = {};
  for (const input of getGradeInputs()) {
    const score = clampScore(input.value);
    scores[input.id] = score;
    input.style.background = colorForScore(score);
    input.disabled = !!locked;
  }

  const validScores = Object.values(scores).filter((s) => typeof s === "number");
  const avgEl = $("avg");
  const avgBigEl = $("avgBig");
  if (validScores.length === 0) {
    avgEl.innerHTML = 'Average: --<small>Letter: --</small>';
    if (avgBigEl) avgBigEl.textContent = "--";
    return;
  }
  const average = validScores.reduce((a, b) => a + b, 0) / validScores.length;
  const letter = letterForAverage(average);
  avgEl.innerHTML = `Average: ${average.toFixed(1)}<small>Letter: ${letter}</small>`;
  if (avgBigEl) avgBigEl.textContent = `${average.toFixed(1)} (${letter})`;
}

function setLockStatus(locked) {
  const el = $("lockStatus");
  if (!el) return;
  el.textContent = locked ? "Locked" : "Unlocked";
  el.classList.remove("ok", "warn");
  el.classList.add(locked ? "ok" : "warn");
}

function setSaveStatus(text) {
  const el = $("saveStatus");
  if (!el) return;
  el.textContent = text;
}

let gradesChart = null;

function updateChart() {
  const wrap = $("chartWrap");
  const canvas = $("gradesChart");
  if (!wrap || !canvas) return;

  // If Chart.js didn't load (offline/CDN blocked), hide the chart area.
  if (typeof globalThis.Chart !== "function") {
    wrap.classList.add("hidden");
    return;
  }

  const labels = [];
  const values = [];
  for (const input of getGradeInputs()) {
    labels.push(input.id.toUpperCase());
    const score = clampScore(input.value);
    values.push(typeof score === "number" ? score : 0);
  }

  if (!gradesChart) {
    gradesChart = new globalThis.Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Score",
            data: values,
            borderWidth: 1,
            backgroundColor: "rgba(29, 78, 216, 0.25)",
            borderColor: "rgba(29, 78, 216, 0.6)",
          },
        ],
      },
      options: {
        responsive: true,
        animation: { duration: 250 },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: true },
        },
        scales: {
          y: { min: 0, max: 100, ticks: { stepSize: 20 } },
          x: { ticks: { font: { size: 10 } } },
        },
      },
    });
  } else {
    gradesChart.data.labels = labels;
    gradesChart.data.datasets[0].data = values;
    gradesChart.update();
  }
}

function renderAvatar(user) {
  const avatar = $("avatar");
  avatar.textContent = "";
  if (user && typeof user.photoDataUrl === "string" && user.photoDataUrl.startsWith("data:")) {
    const img = document.createElement("img");
    img.alt = "Profile picture";
    img.src = user.photoDataUrl;
    avatar.appendChild(img);
    return;
  }
  const email = (user && typeof user.email === "string" ? user.email : "").trim();
  avatar.textContent = email ? email[0].toUpperCase() : "U";
}

function setTab(mode) {
  const isCreate = mode === "create";
  $("tabSignIn").setAttribute("aria-selected", isCreate ? "false" : "true");
  $("tabCreate").setAttribute("aria-selected", isCreate ? "true" : "false");
  $("submitBtn").textContent = isCreate ? "Create Account" : "Sign In";
  $("password").setAttribute("autocomplete", isCreate ? "new-password" : "current-password");
  if (isCreate) show($("photoField"));
  else hide($("photoField"));
  setError("");
}

function showAuth() {
  show($("authView"));
  hide($("portalView"));
  setError("");
  $("password").value = "";
}

async function readPhotoAsDataUrl(file) {
  if (!file) return null;
  if (!file.type || !file.type.startsWith("image/")) return null;
  if (file.size > 2_000_000) return null; // keep it small for DB + request size

  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read photo"));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

function syncLockButtons(locked) {
  if (locked) {
    hide($("setBtn"));
    show($("unlockBtn"));
  } else {
    show($("setBtn"));
    hide($("unlockBtn"));
  }
}

async function showPortalFromApi(token) {
  const me = await apiRequest("/api/me", { token });
  const gradesResp = await apiRequest("/api/grades", { token });

  hide($("authView"));
  show($("portalView"));
  $("whoEmail").textContent = me.user.email;
  renderAvatar(me.user);

  // Fill inputs based on API data (subject_key maps to input id)
  for (const input of getGradeInputs()) {
    const row = gradesResp.grades.find((g) => g.subject_key === subjectKeyFromInputId(input.id));
    input.value = row && typeof row.score === "number" ? String(row.score) : "";
  }

  let locked = !!gradesResp.locked;
  syncLockButtons(locked);
  setLockStatus(locked);
  updateAverageAndColors(locked);
  updateChart();
  setSaveStatus("Loaded from server");

  // Configure grade inputs to update UI instantly and persist on change.
  for (const input of getGradeInputs()) {
    input.type = "number";
    input.min = "0";
    input.max = "100";
    input.step = "1";
    input.autocomplete = "off";
    input.spellcheck = false;

    input.oninput = () => {
      updateAverageAndColors(locked);
      updateChart();
    };
    input.onchange = async () => {
      if (locked) return;
      const score = clampScore(input.value);
      input.value = score === null ? "" : String(score);
      updateAverageAndColors(locked);
      updateChart();

      const subjectKey = subjectKeyFromInputId(input.id);
      try {
        if (score === null) {
          await apiRequest(`/api/grades/${encodeURIComponent(subjectKey)}`, { method: "DELETE", token });
        } else {
          await apiRequest(`/api/grades/${encodeURIComponent(subjectKey)}`, {
            method: "PUT",
            token,
            body: { score },
          });
        }
        setSaveStatus(`Saved ${new Date().toLocaleTimeString()}`);
      } catch (e) {
        // If backend rejects (e.g. locked), re-fetch to stay consistent.
        const latest = await apiRequest("/api/grades", { token });
        locked = !!latest.locked;
        syncLockButtons(locked);
        setLockStatus(locked);
        for (const inp of getGradeInputs()) {
          const row = latest.grades.find((g) => g.subject_key === subjectKeyFromInputId(inp.id));
          inp.value = row && typeof row.score === "number" ? String(row.score) : "";
        }
        updateAverageAndColors(locked);
        updateChart();
        setError(String(e.message || "Failed to save grade"));
      }
    };
  }

  $("setBtn").onclick = async () => {
    const resp = await apiRequest("/api/grades-lock", { method: "PUT", token, body: { locked: true } });
    locked = !!resp.locked;
    syncLockButtons(locked);
    setLockStatus(locked);
    updateAverageAndColors(locked);
    setSaveStatus(`Locked ${new Date().toLocaleTimeString()}`);
  };

  $("unlockBtn").onclick = async () => {
    const resp = await apiRequest("/api/grades-lock", { method: "PUT", token, body: { locked: false } });
    locked = !!resp.locked;
    syncLockButtons(locked);
    setLockStatus(locked);
    updateAverageAndColors(locked);
    setSaveStatus(`Unlocked ${new Date().toLocaleTimeString()}`);
  };
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function main() {
  renderSchool();

  // Default tab: Sign In if user previously used the app, otherwise Create Account.
  setTab(localStorage.getItem(STORAGE_LAST_EMAIL) ? "signin" : "create");
  const lastEmail = localStorage.getItem(STORAGE_LAST_EMAIL);
  if (lastEmail) $("email").value = lastEmail;

  $("tabSignIn").addEventListener("click", () => setTab("signin"));
  $("tabCreate").addEventListener("click", () => setTab("create"));

  $("logoutBtn").addEventListener("click", () => {
    clearToken();
    showAuth();
    setTab("signin");
  });

  // Auto-restore session if token exists
  const token = loadToken();
  if (token) {
    try {
      await showPortalFromApi(token);
      return;
    } catch {
      clearToken();
      showAuth();
    }
  }

  showAuth();

  $("authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    setError("");

    const mode = $("tabCreate").getAttribute("aria-selected") === "true" ? "create" : "signin";
    const email = normalizeEmail($("email").value);
    const password = String($("password").value || "");
    const remember = $("rememberPw").checked; // "Save password" checkbox acts as "stay signed in"

    if (!validateEmail(email)) return setError("Enter a valid email address.");
    if (password.length < 4) return setError("Password must be at least 4 characters.");

    localStorage.setItem(STORAGE_LAST_EMAIL, email);

    if (mode === "create") {
      const photoFile = $("photo").files && $("photo").files[0] ? $("photo").files[0] : null;
      let photoDataUrl = null;
      try {
        photoDataUrl = await readPhotoAsDataUrl(photoFile);
      } catch {
        return setError("Could not read that photo. Try a different image.");
      }
      if (photoFile && !photoDataUrl) return setError("Photo must be an image under 2MB.");

      try {
        await apiRequest("/api/users", { method: "POST", body: { email, password, photoDataUrl } });
        setTab("signin");
        $("email").value = email;
        setError("Account created. Click Sign In.");
      } catch (err) {
        setError(err.message);
      }
      return;
    }

    try {
      const resp = await apiRequest("/api/auth/login", { method: "POST", body: { email, password } });
      saveToken(resp.token, remember);
      await showPortalFromApi(resp.token);
    } catch (err) {
      setError(err.message);
    }
  });
}

main();
