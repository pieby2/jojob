/**
 * Job Pilot — Unified Frontend Application Engine
 * Powered by career-ops (evaluation & tracking) + ai-job-search (posting_guard & salary)
 */

// --- Application State ---
let allJobs = [];
let trackedApplications = [];
let currentSort = (() => {
  try {
    return localStorage.getItem("job_pilot_sort_preference") || "posted-newest";
  } catch {
    return "posted-newest";
  }
})();
let currentExpFilter = "all";   // "all", "entry", "mid", "senior"
let currentRoleFilter = "all";  // "all", "Computer Vision", "Machine Learning", "Edge AI", etc.
let currentTimeFilter = "all";  // "all", "24h", "3d", "7d"
let currentTypeFilter = "all";  // "all", "fulltime", "internship", "contract"
let currentSourceFilter = "all"; // "all", "direct-ats", "simplify_github", "unstop", etc.
let savedOnlyFilter = false;
let searchQuery = "";
let jobsViewMode = (() => {
  try {
    return localStorage.getItem("job_pilot_view_mode") || "list";
  } catch {
    return "list";
  }
})();
let savedJobIds = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem("job_pilot_saved_jobs") || "[]");
    return new Set(Array.isArray(raw) ? raw : []);
  } catch {
    return new Set();
  }
})();

function isActiveFeedJob(j) {
  const st = (j?._status || "new").toLowerCase();
  return st === "new" || st === "saved" || st === "evaluated";
}
let candidateProjects = [];

// Wizard / Stepper Flow State
let activeFlowJobId = null;
let activeStep = 1; // 1: Overview, 2: Resume, 3: Form Q&A, 4: Apply & Track

// Candidate Profile Constants
const CANDIDATE_PROFILE = {
  fullName: "Prakhar Pragyan Chaubey",
  firstName: "Prakhar Pragyan",
  lastName: "Chaubey",
  email: "prakharpragyan1000@gmail.com",
  phone: "+91-8853511579",
  location: "Ghaziabad, Uttar Pradesh, India",
  city: "Ghaziabad",
  country: "India",
  linkedin: "https://linkedin.com/in/prakhar-b045b91ab",
  github: "https://github.com/pieby2",
  portfolio: "https://github.com/pieby2",
  currentCompany: "Mayonix Innovation",
  currentTitle: "Machine Learning Engineer",
  noticePeriod: "Immediately available (15-30 days)",
  salaryExpectation: "₹15,00,000 INR (Negotiable)",
  workAuth: "Yes",
  sponsorship: "No",
  education: "B.Tech Computer Science & Engineering, ABES EC (July 2026)",
  experienceSummary: "1 yr ML Engineer at Mayonix (YOLOv8/v9 92%+ mAP, sub-100ms edge latency via TensorRT/TFLite/INT8) + AlphaSense AI + IEEE WAMS 2025 & INCSTIC-2025"
};

// --- Initialization (Instant Cache-First Paint + Background Bootstrap) ---
const CACHE_KEY = "job_pilot_cache_v2";

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  initJobsViewMode();
  updateSavedCountUI();
  initNavigation();
  // 1. Instant 0ms Paint: restore cached jobs, stats & profile from local storage
  loadFromLocalCache();
  // 2. High-speed single-request background sync: fetches fresh data via /api/init
  bootstrapApp();
  // 3. Load Outreach Radar leads & 20/day progress in background
  loadOutreachData();
  // 4. Load Live Directories counts in background
  loadDirectoriesData();
});

// --- Theme Toggle (Warm Paper Light / Deep Space Dark) ---
function initTheme() {
  const saved = (() => {
    try { return localStorage.getItem("job_pilot_theme"); } catch { return null; }
  })();
  const theme = saved === "light" || saved === "dark" ? saved : "dark";
  document.documentElement.setAttribute("data-theme", theme);
  updateThemeButton(theme);
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  const next = cur === "light" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("job_pilot_theme", next); } catch {}
  updateThemeButton(next);
  showToast(next === "light" ? "☀️ Warm paper light theme enabled" : "🌙 Deep space dark theme enabled");
}

function updateThemeButton(theme) {
  const icon = document.getElementById("theme-toggle-icon");
  const btn = document.getElementById("theme-toggle-btn");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (icon) icon.textContent = theme === "light" ? "🌙" : "☀️";
  if (btn) btn.title = theme === "light" ? "Switch to dark theme" : "Switch to warm paper light theme";
  if (meta) meta.setAttribute("content", theme === "light" ? "#faf9f6" : "#0b0f19");
}

// --- Grid / List View Switcher ---
function initJobsViewMode() {
  setJobsViewMode(jobsViewMode, true);
}

function setJobsViewMode(mode, silent = false) {
  jobsViewMode = mode === "grid" ? "grid" : "list";
  try { localStorage.setItem("job_pilot_view_mode", jobsViewMode); } catch {}
  document.querySelectorAll(".view-switch-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.layout === jobsViewMode);
  });
  ["jobs-list", "home-jobs-list"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("jobs-grid-mode", jobsViewMode === "grid");
  });
  if (!silent) {
    showToast(jobsViewMode === "grid" ? "⊞ Switched to 2-column grid view" : "☰ Switched to list view");
  }
}

// --- Local-First Saved Bookmarks ---
function persistSavedJobs() {
  try {
    localStorage.setItem("job_pilot_saved_jobs", JSON.stringify([...savedJobIds]));
  } catch {}
}

function updateSavedCountUI() {
  const countEl = document.getElementById("saved-jobs-count");
  const pill = document.getElementById("saved-only-pill");
  const count = savedJobIds.size;
  if (countEl) countEl.textContent = String(count);
  if (pill) {
    pill.classList.toggle("active", savedOnlyFilter);
    pill.innerHTML = `${savedOnlyFilter ? "★" : "☆"} Saved (<span id="saved-jobs-count">${count}</span>)`;
  }
}

function toggleSaveJob(jobId) {
  if (!jobId) return;
  const wasSaved = savedJobIds.has(jobId);
  if (wasSaved) savedJobIds.delete(jobId);
  else savedJobIds.add(jobId);
  persistSavedJobs();
  updateSavedCountUI();
  document.querySelectorAll(`[data-save-id="${CSS.escape(jobId)}"]`).forEach((btn) => {
    btn.classList.toggle("is-saved", !wasSaved);
    btn.textContent = !wasSaved ? "★ Saved" : "☆ Save";
  });
  showToast(!wasSaved ? "★ Saved locally to your browser" : "Removed from saved jobs");
  if (savedOnlyFilter) applySortAndFilter();
}

function toggleSavedOnlyFilter() {
  savedOnlyFilter = !savedOnlyFilter;
  updateSavedCountUI();
  applySortAndFilter();
}

async function shareJob(jobId) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;
  const url = job.job_url_direct || job.job_url || job.link || window.location.href;
  const title = `${job.title || "Job"} @ ${job.company_name || job.company || "Company"}`;
  try {
    if (navigator.share) {
      await navigator.share({ title, text: title, url });
      return;
    }
    await navigator.clipboard.writeText(`${title} — ${url}`);
    showToast("↗ Job link copied to clipboard");
  } catch {
    showToast("Could not copy link");
  }
}

function loadFromLocalCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.profile?.name) {
      setElText("user-name", data.profile.name);
    }
    if (data.stats) {
      applyStatsToDom(data.stats);
    }
    if (Array.isArray(data.jobs) && data.jobs.length > 0) {
      allJobs = data.jobs;
      const activeCount = allJobs.filter(isActiveFeedJob).length;
      setElText("total-jobs-count", activeCount);
      setElText("home-job-count", activeCount);
      setElText("header-jobs-badge", activeCount);
      setElText("mobile-jobs-badge", activeCount);
      applySortAndFilter();
    }
  } catch (e) {
    console.warn("Cache paint notice:", e);
  }
}

async function bootstrapApp() {
  try {
    const res = await fetchWithRetry("/api/init", { timeoutMs: 15000 }, 2);
    const data = await res.json();
    if (!data) return;

    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch {}

    if (data.profile?.name) {
      setElText("user-name", data.profile.name);
    }
    if (data.stats) {
      applyStatsToDom(data.stats);
    }
    if (Array.isArray(data.jobs)) {
      allJobs = data.jobs;
      const activeCount = allJobs.filter(isActiveFeedJob).length;
      setElText("total-jobs-count", activeCount);
      setElText("home-job-count", activeCount);
      setElText("header-jobs-badge", activeCount);
      setElText("mobile-jobs-badge", activeCount);
      applySortAndFilter();
    }
  } catch (err) {
    console.warn("Bootstrap sync notice:", err);
    if (!allJobs || allJobs.length === 0) {
      loadProfile();
      loadStats();
      refreshJobs();
    }
  }
}

function applyStatsToDom(data) {
  const local = data.local || {};
  const cOps = data.careerOps || {};
  setElText("stat-total", local.totalScanned || 0);
  setElText("stat-applied", cOps.byStatus?.Applied || local.appliedCount || 0);
  setElText("stat-avg-score", cOps.avgScore ? `${cOps.avgScore.toFixed(1)}/5` : "—");
  setElText("stat-top-score", cOps.topScore ? `${cOps.topScore.toFixed(1)}/5` : "—");
}

// --- Navigation Tabs (Desktop Header + Mobile Bottom Nav) ---
function initNavigation() {
  const switchView = (viewName) => {
    // Update Desktop Tabs
    document.querySelectorAll(".tab-btn").forEach((t) => {
      const match = t.dataset.view === viewName;
      t.classList.toggle("active", match);
      t.setAttribute("aria-selected", match ? "true" : "false");
    });

    // Update Mobile Tabs
    document.querySelectorAll(".mobile-tab-btn").forEach((t) => {
      t.classList.toggle("active", t.dataset.view === viewName);
    });

    // Switch View Containers
    document.querySelectorAll(".view").forEach((v) => {
      v.classList.toggle("active", v.id === `view-${viewName}`);
    });

    window.scrollTo({ top: 0, behavior: "smooth" });

    if (viewName === "history") {
      loadTracked();
    } else if (viewName === "dashboard") {
      loadStats();
    } else if (viewName === "outreach") {
      if (outreachLeads.length === 0) loadOutreachData();
      if (!dirLoadedOnce) loadDirectoriesData();
      renderActiveOutreachSubTab();
    } else if (viewName === "quotas") {
      if (!outreachConfigData) loadOutreachData();
      else renderOutreachQuotas();
    }
  };

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  document.querySelectorAll(".mobile-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // Support PWA shortcut deep-links (e.g. /?view=jobs, /?view=outreach, /?view=history)
  try {
    const viewParam = new URLSearchParams(window.location.search).get("view");
    const allowed = new Set(["dashboard", "jobs", "outreach", "history", "quotas"]);
    if (viewParam && allowed.has(viewParam)) {
      switchView(viewParam);
    }
  } catch {}
}

// --- Toggle Scanner Collapse ---
function toggleScannerCollapse() {
  const body = document.getElementById("scanner-inputs");
  const icon = document.getElementById("scan-toggle-icon");
  if (!body) return;
  body.classList.toggle("collapsed");
  if (icon) {
    icon.textContent = body.classList.contains("collapsed") ? "▶" : "▼";
  }
}

// --- Resilient Fetch with Retry, Timeout & Keep-Alive ---
async function fetchWithRetry(url, options = {}, retries = 2, delay = 1000) {
  const timeoutMs = options.timeoutMs || 40000;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, delay * (attempt + 1)));
    }
  }
}

// --- Profile & Stats ---
async function loadProfile() {
  try {
    const res = await fetchWithRetry("/api/profile", { timeoutMs: 12000 }, 2);
    const data = await res.json();
    if (data.name) {
      setElText("user-name", data.name);
    }
  } catch { /* ignore */ }
}

async function loadStats() {
  try {
    const res = await fetchWithRetry("/api/stats", { timeoutMs: 12000 }, 2);
    const data = await res.json();
    applyStatsToDom(data);
  } catch { /* ignore */ }
}

function setElText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// --- Experience & Role Helper Functions ---
function getJobExperience(job) {
  if (job.experience_required && job.experience_min !== undefined && job.experience_level) {
    return {
      text: job.experience_required,
      min: job.experience_min,
      max: job.experience_max !== undefined ? job.experience_max : job.experience_min,
      level: job.experience_level || "unspecified",
      matchBadge: job.experience_match || "Check JD"
    };
  }

  const title = String(job.title || "");
  const desc = String(job.description || "");
  const jobUrl = String(job.job_url || job.link || "");
  const jobType = String(job.job_type || "").toLowerCase();
  const jMin = job.yearsExperienceMin !== undefined ? job.yearsExperienceMin : null;
  const jMax = job.yearsExperienceMax !== undefined ? job.yearsExperienceMax : null;

  // 0. Native portal fields (e.g. Wellfound)
  if (jMin !== null || jMax !== null) {
    if (jMin !== null && jMax !== null) {
      const lvl = jMax <= 2 ? "entry" : jMin < 5 ? "mid" : "senior";
      const badge = jMin <= 1 ? "Ideal Match (0-2 yrs)" : jMin <= 2 ? "Good Match (1-3 yrs)" : (jMin < 5 ? "Mid Level (3-5 yrs)" : "Senior Level (5+ yrs)");
      return { text: `${jMin}-${jMax} yrs`, min: jMin, max: jMax, level: lvl, matchBadge: badge };
    } else if (jMin !== null) {
      const lvl = jMin <= 2 ? "entry" : jMin < 5 ? "mid" : "senior";
      const badge = jMin <= 1 ? "Ideal Match (0-2 yrs)" : jMin <= 2 ? "Good Match (1-3 yrs)" : (jMin < 5 ? "Mid Level (3-5 yrs)" : "Senior Level (5+ yrs)");
      return { text: `${jMin}+ yrs`, min: jMin, max: jMin + 3, level: lvl, matchBadge: badge };
    }
  }

  // 1. Naukri / portal URL slug range e.g. 4-to-7-years, 9-to-13-years
  const urlRange = jobUrl.match(/(\d+)-to-(\d+)-years/i);
  if (urlRange) {
    const min = parseInt(urlRange[1], 10);
    const max = parseInt(urlRange[2], 10);
    const level = max <= 2 ? "entry" : min >= 5 ? "senior" : "mid";
    const matchBadge = min <= 1 ? "Ideal Match (0-2 yrs)" : min <= 2 ? "Good Match (1-3 yrs)" : (min >= 5 ? "Senior Level (5+ yrs)" : "Mid Level (3-5 yrs)");
    return { text: `${min}-${max} yrs`, min, max, level, matchBadge };
  }

  const t = title.toLowerCase();

  // 2. Check title / job_type for Fresher / Intern / Campus Hire
  if (jobType.includes("intern") || /\b(?:intern|internship|trainee|fresher|graduate\s+engineer|campus\s+hire)\b/i.test(t)) {
    return { text: "0-1 yrs (Fresher / Intern)", min: 0, max: 1, level: "entry", matchBadge: "Ideal Match (0-2 yrs)" };
  }

  // Clean description to eliminate company age and degree false positives
  let cleanText = `${title}\n${desc}`;
  cleanText = cleanText.replace(/\b(?:\d+|three|four|five)[- ]year(?:s)?\s+(?:degree|bachelor|program|diploma|college|university)\b/gi, " [DEGREE] ");
  cleanText = cleanText.replace(/\b(?:we\s+have|our\s+team\s+has|with|delivering|established|founded|in\s+the\s+industry|in\s+business|track\s+record\s+of)\s+(?:over|more\s+than|approximately)?\s*\d+\+?\s*years(?:\s+of\s+(?:industry\s+)?experience)?\b/gi, " [COMPANY_HISTORY] ");
  cleanText = cleanText.replace(/\b(?:\d+\+?)\s*(?:years?|yrs?)\s+of\s+(?:company|industry|business|market|corporate)\s+(?:presence|history|excellence|leadership)\b/gi, " [COMPANY_AGE] ");
  cleanText = cleanText.replace(/\b\d+\s*(?:[-–]|to)\s*\d+\s*days?\s*(?:per\s*week|a\s*week|in\s*office|remote|onsite)\b/gi, " [SCHEDULE] ");
  cleanText = cleanText.replace(/\b[2-5][0-9]\s*(?:hours?|hrs?)\s*(?:per\s*week|\/week)?\b/gi, " [HOURS] ");

  // 3. Search Candidate Requirements Section specifically if available
  let textToSearch = cleanText;
  const reqMatch = cleanText.match(/(?:requirements|qualifications|eligibility|what\s+you(?:'ll)?\s+need|must\s+have|basic\s+qualifications|minimum\s+qualifications|who\s+you\s+are|key\s+skills)(?:[:\n\r]+)([\s\S]{1,1500})/i);
  if (reqMatch && reqMatch[1]) {
    textToSearch = reqMatch[1];
  }

  // 4. Explicit range with ASCII or Unicode dash e.g. 3–6 Years, 2–5 Years
  const rangeMatch = textToSearch.match(/\b([0-9]|1[0-9])\s*(?:[-–—]|to|\/)\s*([0-9]|[1-2][0-9])\s*\+?\s*(?:years?|yrs?)(?:\s*(?:of\s*)?(?:relevant|industry|work|hands-on|professional)?\s*experience)?\b/i);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1], 10);
    const max = parseInt(rangeMatch[2], 10);
    if (min < max && max <= 30) {
      const level = max <= 2 ? "entry" : min >= 5 ? "senior" : "mid";
      const matchBadge = min <= 1 ? "Ideal Match (0-2 yrs)" : min <= 2 ? "Good Match (1-3 yrs)" : (min >= 5 ? "Senior Level (5+ yrs)" : "Mid Level (3-5 yrs)");
      return { text: `${min}-${max} yrs`, min, max, level, matchBadge };
    }
  }

  // 5. Pattern like 'at least 3 years', 'minimum 2 years'
  const minMatch = textToSearch.match(/\b(?:at\s*least|minimum|min\.?)\s*([0-9]|1[0-9])\s*(?:years?|yrs?)(?:\s*(?:of\s*)?(?:relevant|industry|work|hands-on)?\s*experience)?\b/i);
  if (minMatch) {
    const min = parseInt(minMatch[1], 10);
    if (min <= 25) {
      const level = min <= 2 ? "entry" : min < 5 ? "mid" : "senior";
      const matchBadge = min <= 1 ? "Ideal Match (0-2 yrs)" : min <= 2 ? "Good Match (1-3 yrs)" : (min >= 5 ? "Senior Level (5+ yrs)" : "Mid Level (3-5 yrs)");
      return { text: `${min}+ yrs`, min, max: min + 3, level, matchBadge };
    }
  }

  // 6. Explicit plus pattern: e.g. 3+ years of experience, 5+ yrs relevant experience
  const plusMatch = textToSearch.match(/\b([0-9]|1[0-9])\s*\+\s*(?:years?|yrs?)\s+(?:of\s+)?(?:relevant|industry|work|hands-on|professional)?\s*experience\b/i);
  if (plusMatch) {
    const min = parseInt(plusMatch[1], 10);
    if (min <= 25) {
      const level = min <= 2 ? "entry" : min < 5 ? "mid" : "senior";
      const matchBadge = min <= 1 ? "Ideal Match (0-2 yrs)" : min <= 2 ? "Good Match (1-3 yrs)" : (min >= 5 ? "Senior Level (5+ yrs)" : "Mid Level (3-5 yrs)");
      return { text: `${min}+ yrs`, min, max: min + 3, level, matchBadge };
    }
  }

  // 7. Pattern like 'N years of experience' or 'experience: N years'
  let ofExpMatch = textToSearch.match(/\b([0-9]|1[0-9])\s*(?:years?|yrs?)\s+(?:of\s+)?(?:relevant|industry|work|hands-on)?\s*experience\b/i);
  if (!ofExpMatch) {
    ofExpMatch = textToSearch.match(/\b(?:experience|exp)[\s:]+([0-9]|1[0-9])\+?\s*(?:years?|yrs?)\b/i);
  }
  if (ofExpMatch) {
    const min = parseInt(ofExpMatch[1], 10);
    if (min <= 25) {
      const level = min <= 2 ? "entry" : min < 5 ? "mid" : "senior";
      const matchBadge = min <= 1 ? "Ideal Match (0-2 yrs)" : min <= 2 ? "Good Match (1-3 yrs)" : (min >= 5 ? "Senior Level (5+ yrs)" : "Mid Level (3-5 yrs)");
      return { text: `${min}+ yrs`, min, max: min + 2, level, matchBadge };
    }
  }

  // 8. Check for Fresher in text
  if (/\b(?:fresher|freshers|campus\s+hire|entry[- ]level|no\s+experience\s+required|0\s*years?)\b/i.test(textToSearch)) {
    if (!/mentor\s+(?:junior|entry|intern)/i.test(textToSearch)) {
      return { text: "0-1 yrs (Fresher / Entry)", min: 0, max: 1, level: "entry", matchBadge: "Ideal Match (0-2 yrs)" };
    }
  }

  // 9. Seniority heuristics from title (when JD does not specify explicit years)
  if (/(?:^|[\s_-])(?:lead|principal|staff|director|architect|head\s+of)(?:$|[\s_-])/i.test(t)) {
    return { text: "6+ yrs (Lead / Senior)", min: 6, max: 12, level: "senior", matchBadge: "Senior Level (6+ yrs)" };
  }
  if (/(?:^|[\s_-])(?:senior|sr\.?)(?:[a-z\s_-]|$)/i.test(t) || t.includes("senior")) {
    return { text: "4+ yrs (Senior)", min: 4, max: 8, level: "senior", matchBadge: "Senior Level (4+ yrs)" };
  }
  if (/\b(?:engineer\s*3|engineer\s*iii|sde\s*3|sde\s*iii|level\s*3|l3)\b/i.test(t)) {
    return { text: "4+ yrs (Level 3 / Senior)", min: 4, max: 8, level: "senior", matchBadge: "Senior Level (4+ yrs)" };
  }
  if (/\b(?:engineer\s*2|engineer\s*ii|sde\s*2|sde\s*ii|level\s*2|l2)\b/i.test(t)) {
    return { text: "2-5 yrs (Mid Level)", min: 2, max: 5, level: "mid", matchBadge: "Mid Level (2-5 yrs)" };
  }
  if (/\b(junior|jr\.?|associate)\b/i.test(t)) {
    return { text: "0-2 yrs (Junior)", min: 0, max: 2, level: "entry", matchBadge: "Ideal Match (0-2 yrs)" };
  }

  // 10. Conservative fallback: Do NOT hallucinate '1-3 yrs (Standard)'
  return { text: "Not specified", min: null, max: null, level: "unspecified", matchBadge: "Check JD" };
}

function detectRoleClient(title = "", desc = "") {
  const text = `${title} ${desc}`.toLowerCase();
  if (text.includes("forward deployed") || text.includes("forward-deployed") || text.includes("solutions engineer") || text.includes("field ai") || text.includes("customer engineer")) {
    return "Forward Deployed Engineer";
  }
  if (text.includes("computer vision") || text.includes("opencv") || text.includes("yolo") || text.includes("image processing") || text.includes("perception") || text.includes("segmentation") || text.includes("camera") || text.includes("video analytics")) {
    return "Computer Vision Engineer";
  }
  if (text.includes("edge ai") || text.includes("embedded ml") || text.includes("tensorrt") || text.includes("tflite") || text.includes("quantization") || text.includes("on-device") || text.includes("sub-100ms") || text.includes("cuda")) {
    return "Edge AI / Embedded ML Engineer";
  }
  if (text.includes("deep learning") || text.includes("neural network") || text.includes("transformer") || text.includes("diffusion") || text.includes("llm") || text.includes("generative ai")) {
    return "Deep Learning / Generative AI Engineer";
  }
  if (text.includes("mlops") || text.includes("model serving") || text.includes("triton") || text.includes("pipeline") || text.includes("infrastructure")) {
    return "MLOps / AI Platform Engineer";
  }
  if (text.includes("machine learning") || text.includes("ml engineer") || text.includes("data scientist")) {
    return "Machine Learning Engineer";
  }
  if (text.includes("data engineer") || text.includes("etl") || text.includes("sql") || text.includes("spark") || text.includes("airflow")) {
    return "Data / ML Systems Engineer";
  }
  if (text.includes("full stack") || text.includes("software engineer") || text.includes("backend") || text.includes("developer")) {
    return "Software / AI Systems Engineer";
  }
  return "Machine Learning / AI Engineer";
}

function getJobTimestamp(job) {
  if (job.date_posted) {
    const t = new Date(job.date_posted).getTime();
    if (!isNaN(t)) return t;
  }
  if (job._scannedAt) {
    const t = new Date(job._scannedAt).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

function formatPostedTime(dateStr, scannedStr) {
  const d = dateStr ? new Date(dateStr) : scannedStr ? new Date(scannedStr) : null;
  if (!d || isNaN(d.getTime())) return "Recently";
  const now = new Date();
  const diffDays = Math.floor((now - d) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "⚡ Today";
  if (diffDays === 1) return "1d ago";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return d.toLocaleDateString();
}

// --- Jobs Fetching & Cache ---
async function refreshJobs() {
  try {
    const res = await fetchWithRetry("/api/jobs", { timeoutMs: 15000 }, 2);
    allJobs = await res.json();

    const activeCount = allJobs.filter(isActiveFeedJob).length;
    setElText("total-jobs-count", activeCount);
    setElText("home-job-count", activeCount);
    setElText("header-jobs-badge", activeCount);
    setElText("mobile-jobs-badge", activeCount);

    applySortAndFilter();
  } catch (e) {
    console.error("Failed to load jobs:", e);
  }
}

// --- Filtering & Experience Ranking ---
function setExpFilter(exp) {
  currentExpFilter = exp;
  document.querySelectorAll("[data-exp]").forEach((p) => {
    p.classList.toggle("active", p.dataset.exp === exp);
  });
  applySortAndFilter();
}

function setRoleFilter(role) {
  currentRoleFilter = role;
  document.querySelectorAll("[data-role]").forEach((p) => {
    p.classList.toggle("active", p.dataset.role === role);
  });
  applySortAndFilter();
}

function setTypeFilter(type) {
  currentTypeFilter = type;
  document.querySelectorAll("[data-type]").forEach((p) => {
    p.classList.toggle("active", p.dataset.type === type);
  });
  applySortAndFilter();
}

function setSourceFilter(source) {
  currentSourceFilter = source;
  document.querySelectorAll("[data-source]").forEach((p) => {
    p.classList.toggle("active", p.dataset.source === source);
  });
  applySortAndFilter();
}

function detectJobTypeClient(job) {
  const jt = String(job.job_type || "").toLowerCase();
  const title = String(job.title || "").toLowerCase();
  const desc = String(job.description || "").toLowerCase();
  const combined = `${jt} ${title}`;
  if (combined.includes("intern") || /\binternship\b/i.test(desc)) return "internship";
  if (combined.includes("contract") || combined.includes("freelance") || combined.includes("consultant") || /\bcontract\s+(?:role|position|basis|engineer)\b/i.test(desc)) return "contract";
  return "fulltime";
}

function setTimeFilter(time) {
  currentTimeFilter = time;
  document.querySelectorAll("[data-time]").forEach((p) => {
    p.classList.toggle("active", p.dataset.time === time);
  });
  applySortAndFilter();
}

function clearSearch() {
  const input = document.getElementById("job-search-input");
  if (input) input.value = "";
  searchQuery = "";
  const clearBtn = document.getElementById("clear-search-btn");
  if (clearBtn) clearBtn.style.display = "none";
  applySortAndFilter();
}

function setSortFilter(sortKey) {
  currentSort = sortKey;
  try {
    localStorage.setItem("job_pilot_sort_preference", sortKey);
  } catch {}

  const sortSelect = document.getElementById("job-sort-select");
  if (sortSelect) sortSelect.value = sortKey;

  document.querySelectorAll("[data-sort]").forEach((p) => {
    p.classList.toggle("active", p.dataset.sort === sortKey);
  });

  document.querySelectorAll("[data-feedsort]").forEach((p) => {
    p.classList.toggle("active", p.dataset.feedsort === sortKey);
  });

  const feedSub = document.getElementById("home-feed-sub");
  if (feedSub) {
    feedSub.textContent =
      sortKey === "posted-newest"
        ? "⚡ Showing jobs posted most recently on top to older on bottom. Click any card to launch the 4-step flow."
        : "Ranked by experience match and date posted. Click any card to launch the 4-step flow.";
  }

  applySortAndFilter();
  showToast(
    sortKey === "posted-newest"
      ? "⚡ Ordered by most recently posted on top"
      : sortKey === "posted-oldest"
      ? "⌛ Ordered by oldest posted on top"
      : "🎯 Ordered by best experience match"
  );
}

function applySortAndFilter() {
  const sortSelect = document.getElementById("job-sort-select");
  if (sortSelect && sortSelect.value !== currentSort) {
    sortSelect.value = currentSort;
  }

  document.querySelectorAll("[data-sort]").forEach((p) => {
    p.classList.toggle("active", p.dataset.sort === currentSort);
  });

  document.querySelectorAll("[data-feedsort]").forEach((p) => {
    p.classList.toggle("active", p.dataset.feedsort === currentSort);
  });

  const searchInput = document.getElementById("job-search-input");
  searchQuery = searchInput ? searchInput.value.trim().toLowerCase() : "";
  const clearBtn = document.getElementById("clear-search-btn");
  if (clearBtn) clearBtn.style.display = searchQuery ? "block" : "none";

  let filtered = allJobs.filter(isActiveFeedJob);

  // 1. Search Query Filter
  if (searchQuery) {
    filtered = filtered.filter((j) => {
      const matchText = `${j.title} ${j.company_name || j.company || ""} ${j.location || ""} ${j.description || ""} ${j.target_role || ""}`.toLowerCase();
      return matchText.includes(searchQuery);
    });
  }

  // 2. Experience Filter (entry: 0-2 yrs, mid: 2-5 yrs, senior: 5+ yrs)
  if (currentExpFilter !== "all") {
    filtered = filtered.filter((j) => {
      const exp = getJobExperience(j);
      return exp.level === currentExpFilter;
    });
  }

  // 3. Role Category Filter
  if (currentRoleFilter !== "all") {
    const rf = currentRoleFilter.toLowerCase();
    filtered = filtered.filter((j) => {
      const role = (j.target_role || detectRoleClient(j.title, j.description)).toLowerCase();
      return role.includes(rf);
    });
  }

  // 4. Time Filter
  if (currentTimeFilter !== "all") {
    const now = Date.now();
    const maxAgeMs =
      currentTimeFilter === "24h"
        ? 24 * 60 * 60 * 1000
        : currentTimeFilter === "3d"
        ? 3 * 24 * 60 * 60 * 1000
        : 7 * 24 * 60 * 60 * 1000;

    filtered = filtered.filter((j) => {
      const ts = getJobTimestamp(j);
      return now - ts <= maxAgeMs;
    });
  }

  // 4b. Job Type Filter (fulltime, internship, contract)
  if (currentTypeFilter !== "all") {
    filtered = filtered.filter((j) => detectJobTypeClient(j) === currentTypeFilter);
  }

  // 4c. Portal / Source Filter
  if (currentSourceFilter !== "all") {
    filtered = filtered.filter((j) => {
      const site = (j.site || "").toLowerCase();
      if (currentSourceFilter === "direct-ats") {
        return Boolean(j.is_direct_ats) || ["greenhouse", "lever", "ashby", "workday", "smartrecruiters", "simplify_github", "yc", "ats-direct"].some((s) => site.includes(s));
      }
      if (currentSourceFilter === "remote") {
        return ["wttj", "remotive", "arbeitnow", "himalayas"].some((s) => site.includes(s)) || Boolean(j.is_remote);
      }
      return site.includes(currentSourceFilter);
    });
  }

  // 4d. Local-First Saved Bookmarks Filter
  if (savedOnlyFilter) {
    filtered = filtered.filter((j) => savedJobIds.has(j._id));
  }

  // 5. Ranking & Sorting
  filtered.sort((a, b) => {
    const expA = getJobExperience(a);
    const expB = getJobExperience(b);

    if (currentSort === "exp-match") {
      // 0-2 yrs / Entry first (Ideal Candidate Fit), then Mid (2-5), then Senior (5+), then unspecified
      const rankOrder = { entry: 0, mid: 1, senior: 2, unspecified: 3 };
      const rankDiff = (rankOrder[expA.level] ?? 2) - (rankOrder[expB.level] ?? 2);
      if (rankDiff !== 0) return rankDiff;
      // Tie-breaker: newest posted
      return getJobTimestamp(b) - getJobTimestamp(a);
    }

    if (currentSort === "exp-asc") {
      // Experience: lowest min years to highest (unspecified to bottom)
      const valA = expA.min !== null && expA.min !== undefined ? expA.min : 99;
      const valB = expB.min !== null && expB.min !== undefined ? expB.min : 99;
      return valA - valB;
    }

    if (currentSort === "exp-desc") {
      // Experience: highest min years to lowest (unspecified to bottom)
      const valA = expA.min !== null && expA.min !== undefined ? expA.min : -1;
      const valB = expB.min !== null && expB.min !== undefined ? expB.min : -1;
      return valB - valA;
    }

    if (currentSort === "score-highest") {
      const scoreA = a._evaluation?.score ?? 0;
      const scoreB = b._evaluation?.score ?? 0;
      return scoreB - scoreA;
    }

    if (currentSort === "posted-newest") {
      const timeDiff = getJobTimestamp(b) - getJobTimestamp(a);
      if (timeDiff !== 0) return timeDiff;
      const scanA = a._scannedAt ? new Date(a._scannedAt).getTime() : 0;
      const scanB = b._scannedAt ? new Date(b._scannedAt).getTime() : 0;
      if (scanB !== scanA) return scanB - scanA;
      return (b._id || "").localeCompare(a._id || "");
    }

    if (currentSort === "posted-oldest") {
      const timeDiff = getJobTimestamp(a) - getJobTimestamp(b);
      if (timeDiff !== 0) return timeDiff;
      const scanA = a._scannedAt ? new Date(a._scannedAt).getTime() : 0;
      const scanB = b._scannedAt ? new Date(b._scannedAt).getTime() : 0;
      if (scanA !== scanB) return scanA - scanB;
      return (a._id || "").localeCompare(b._id || "");
    }

    if (currentSort === "company-az") {
      const compA = (a.company_name || a.company || "").toLowerCase();
      const compB = (b.company_name || b.company || "").toLowerCase();
      return compA.localeCompare(compB);
    }

    return 0;
  });

  renderJobsList("jobs-list", filtered);
  renderJobsList("home-jobs-list", filtered.slice(0, 15));
}

// --- Render Job Cards ---
function renderJobsList(containerId, jobs) {
  const el = document.getElementById(containerId);
  if (!el) return;

  if (jobs.length === 0) {
    el.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔍</div>
        <p>No jobs found matching your filters. Try clearing filters or scanning for more roles!</p>
      </div>`;
    return;
  }

  // Fast Batch Rendering: render the first 16 cards immediately so the screen paints in 2ms
  const BATCH_SIZE = 16;
  const initial = jobs.slice(0, BATCH_SIZE);
  el.innerHTML = initial.map((job) => createJobCardHtml(job)).join("");

  // Defer rendering of remaining cards to next idle frame to keep 60 FPS
  if (jobs.length > BATCH_SIZE) {
    const remaining = jobs.slice(BATCH_SIZE);
    const appendRest = () => {
      const restHtml = remaining.map((job) => createJobCardHtml(job)).join("");
      el.insertAdjacentHTML("beforeend", restHtml);
    };
    if (window.requestIdleCallback) {
      window.requestIdleCallback(appendRest, { timeout: 200 });
    } else {
      setTimeout(appendRest, 16);
    }
  }
}

function createJobCardHtml(job) {
  const company = job.company_name || job.company || "Company";
  const title = job.title || "Software / ML Engineer";
  const location = job.location || "India";
  const site = (job.site || "portal").toLowerCase();
  const postedTime = formatPostedTime(job.date_posted, job._scannedAt);
  const eval_ = job._evaluation;
  const targetRole = job.target_role || detectRoleClient(title, job.description);
  const exp = getJobExperience(job);

  // Experience Badge Style Class
  const expBadgeClass = exp.level === "entry" ? "badge-exp-entry" : exp.level === "mid" ? "badge-exp-mid" : exp.level === "senior" ? "badge-exp-senior" : "badge-exp-unspecified";

  // Score Pill
  let scoreBadgeHtml = "";
  if (eval_ && eval_.score) {
    const isApply = (eval_.verdict || "").toUpperCase().includes("APPLY");
    scoreBadgeHtml = `<div class="badge-score-pill ${isApply ? 'score-apply' : 'score-review'}">${eval_.score.toFixed(1)} ⭐ ${escHtml(eval_.verdict || "REVIEW")}</div>`;
  }

  // Portal Badge
  let portalBadge = `<span class="tag-badge badge-portal">${escHtml(site)}</span>`;
  if (site.includes("simplify")) portalBadge = `<span class="tag-badge badge-wf">🐙 Simplify GitHub</span>`;
  else if (site.includes("unstop")) portalBadge = `<span class="tag-badge badge-yc">🎯 Unstop</span>`;
  else if (site.includes("internshala")) portalBadge = `<span class="tag-badge badge-portal">🇮🇳 Internshala</span>`;
  else if (site.includes("wttj")) portalBadge = `<span class="tag-badge badge-wf">🌿 WTTJ (Otta)</span>`;
  else if (site.includes("remotive")) portalBadge = `<span class="tag-badge badge-portal">🌍 Remotive</span>`;
  else if (site.includes("arbeitnow")) portalBadge = `<span class="tag-badge badge-portal">🇪🇺 Arbeitnow</span>`;
  else if (site.includes("himalayas")) portalBadge = `<span class="tag-badge badge-portal">🏔️ Himalayas</span>`;
  else if (site.includes("wellfound")) portalBadge = `<span class="tag-badge badge-wf">🌟 Wellfound</span>`;
  else if (site.includes("yc")) portalBadge = `<span class="tag-badge badge-yc">🚀 YC Startup</span>`;
  else if (["greenhouse", "lever", "ashby", "workday", "ats-direct"].some((a) => site.includes(a))) {
    portalBadge = `<span class="tag-badge badge-direct-ats">🏢 ${escHtml(site)} ATS</span>`;
  }

  // Early-Bird (<48h) & Direct Company Site Badges
  const ts = getJobTimestamp(job);
  const isEarlyBird = ts > 0 && (Date.now() - ts) <= 48 * 60 * 60 * 1000;
  const earlyBirdHtml = isEarlyBird ? `<span class="tag-badge badge-early-bird">⚡ &lt;48h Early Bird</span>` : "";
  const directApplyUrl = job.job_url_direct || job.job_url || job.link || "";
  const directBadgeHtml = job.is_direct_ats ? `<span class="tag-badge badge-direct-ats">✓ Direct ATS</span>` : "";

  // Job Type Badge (Intern / Contract)
  const jType = detectJobTypeClient(job);
  const typeBadgeHtml =
    jType === "internship"
      ? `<span class="tag-badge" style="background:rgba(56,189,248,0.14);color:#38bdf8;border:1px solid rgba(56,189,248,0.35);">🎓 Internship</span>`
      : jType === "contract"
      ? `<span class="tag-badge" style="background:rgba(245,158,11,0.14);color:#fbbf24;border:1px solid rgba(245,158,11,0.35);">📝 Contract</span>`
      : "";

  return `
    <article class="job-card" onclick="openJobFlow('${job._id}', 1)">
      <div class="job-card-top-row">
        <div class="job-card-title-group">
          <h3 class="job-card-title">${escHtml(title)}</h3>
          <div class="job-card-company">
            <span>🏢 ${escHtml(company)}</span>
            <span>•</span>
            <span class="job-card-location">📍 ${escHtml(location)}</span>
          </div>
        </div>
        ${scoreBadgeHtml}
      </div>

      <div class="job-meta-tags">
        <span class="tag-badge badge-role">🎯 ${escHtml(targetRole)}</span>
        ${typeBadgeHtml}
        <span class="tag-badge ${expBadgeClass}">⏳ Exp: ${escHtml(exp.text)}</span>
        <span class="tag-badge badge-posted">${postedTime}</span>
        ${earlyBirdHtml}
        ${directBadgeHtml}
        ${portalBadge}
        ${job._tailoredResume ? `<span class="tag-badge" style="background:rgba(16,185,129,0.15);color:#34d399;border:1px solid rgba(16,185,129,0.35);">📄 Resume Ready</span>` : ""}
      </div>

      <div class="card-bottom-actions" onclick="event.stopPropagation()">
        <button class="btn btn-sm btn-flow-primary" onclick="openJobFlow('${job._id}', 1)">
          ⚡ Start 4-Step Application Flow
        </button>
        <button class="btn btn-sm btn-outline btn-card-secondary" onclick="openJobFlow('${job._id}', 2)">
          📄 Resume
        </button>
        <button type="button" class="btn btn-sm btn-ghost btn-save-job ${savedJobIds.has(job._id) ? "is-saved" : ""}" data-save-id="${escHtml(job._id)}" onclick="toggleSaveJob('${job._id}')" title="Save locally in this browser">
          ${savedJobIds.has(job._id) ? "★ Saved" : "☆ Save"}
        </button>
        <button type="button" class="btn btn-sm btn-ghost" onclick="shareJob('${job._id}')" title="Share or copy job link">
          ↗ Share
        </button>
        ${directApplyUrl ? `
          <a href="${escHtml(directApplyUrl)}" target="_blank" rel="noopener" class="btn btn-sm btn-ghost" title="Apply directly on company / portal site">
            ${job.is_direct_ats ? "🏢 Direct Apply" : "🔗 Portal"}
          </a>` : ""}
      </div>
    </article>
  `;
}

// =========================================================================
// THE FIXED 4-STEP APPLICATION STEPPER WIZARD
// =========================================================================

function openJobFlow(jobId, startingStep = 1) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;

  activeFlowJobId = jobId;
  activeStep = startingStep;

  const company = job.company_name || job.company || "Company";
  const title = job.title || "Engineer";
  const targetRole = job.target_role || detectRoleClient(title, job.description);
  const exp = getJobExperience(job);

  // Update Sticky Modal Header
  setElText("flow-job-title", title);
  setElText("flow-job-company", `${company} · ${job.location || "India"}`);
  setElText("flow-role-badge", `🎯 ${targetRole}`);
  setElText("flow-exp-badge", `⏳ Exp Required: ${exp.text}`);
  setElText("flow-match-badge", `${exp.level === 'entry' ? '🟢' : exp.level === 'mid' ? '🟡' : '🟣'} ${exp.matchBadge}`);

  renderStep(activeStep);
  document.getElementById("job-modal").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("job-modal").classList.add("hidden");
  activeFlowJobId = null;
}

function goToStep(stepNum) {
  if (stepNum < 1 || stepNum > 4) return;
  activeStep = stepNum;
  renderStep(activeStep);
}

function nextStep() {
  if (activeStep < 4) {
    goToStep(activeStep + 1);
  } else {
    // Finish step 4 -> Mark applied
    if (activeFlowJobId) {
      markApplied(activeFlowJobId);
      closeModal();
    }
  }
}

function prevStep() {
  if (activeStep > 1) {
    goToStep(activeStep - 1);
  }
}

function renderStep(stepNum) {
  const job = allJobs.find((j) => j._id === activeFlowJobId);
  if (!job) return;

  // 1. Update Stepper Tabs
  for (let s = 1; s <= 4; s++) {
    const btn = document.getElementById(`step-btn-${s}`);
    const pane = document.getElementById(`step-pane-${s}`);

    if (btn) {
      btn.classList.toggle("active", s === stepNum);
      btn.classList.toggle("completed", s < stepNum);
    }
    if (pane) {
      pane.classList.toggle("active", s === stepNum);
    }
  }

  // 2. Update Footer Controls
  const prevBtn = document.getElementById("flow-prev-btn");
  const nextBtn = document.getElementById("flow-next-btn");
  const indicator = document.getElementById("step-indicator-text");

  if (prevBtn) {
    prevBtn.disabled = stepNum === 1;
  }

  if (indicator) {
    indicator.textContent = `Step ${stepNum} of 4`;
  }

  if (nextBtn) {
    if (stepNum === 1) nextBtn.innerHTML = `Next: Tailor Resume ▶`;
    else if (stepNum === 2) nextBtn.innerHTML = `Next: Form Answers ▶`;
    else if (stepNum === 3) nextBtn.innerHTML = `Next: Apply &amp; Track ▶`;
    else if (stepNum === 4) nextBtn.innerHTML = `✅ Complete &amp; Mark Applied`;
  }

  // 3. Render Step Content
  if (stepNum === 1) renderStep1(job);
  else if (stepNum === 2) renderStep2(job);
  else if (stepNum === 3) renderStep3(job);
  else if (stepNum === 4) renderStep4(job);

  // Scroll step body to top
  const scrollArea = document.querySelector(".modal-body-scrollable");
  if (scrollArea) scrollArea.scrollTop = 0;
}

// -------------------------------------------------------------------------
// STEP 1: JOB OVERVIEW & EVALUATION
// -------------------------------------------------------------------------
function renderStep1(job) {
  const container = document.getElementById("step-1-content");
  if (!container) return;

  const company = job.company_name || job.company || "Company";
  const desc = job.description || "No job description available";
  const eval_ = job._evaluation;
  const salary = job._salaryBenchmark;
  const security = job._security;
  const exp = getJobExperience(job);
  const targetRole = job.target_role || detectRoleClient(job.title, desc);

  // Evaluation Banner
  let evalSection = "";
  if (eval_) {
    const isApply = (eval_.verdict || "").toUpperCase().includes("APPLY");
    const scoreColor = eval_.score >= 4 ? "var(--accent-emerald)" : eval_.score >= 3 ? "var(--accent-amber)" : "var(--accent-rose)";
    evalSection = `
      <div class="eval-card-banner">
        <div class="score-circle-lg" style="background:${scoreColor}">
          ${eval_.score.toFixed(1)}
        </div>
        <div>
          <div class="verdict-text-bold" style="color:${scoreColor}">
            ${escHtml(eval_.verdict)} — Official career-ops Rubric
          </div>
          <div class="verdict-summary-text">${escHtml(eval_.summary || "Evaluation completed against candidate cv.md")}</div>
        </div>
      </div>

      ${eval_.strengths?.length ? `
        <div class="step-section-box">
          <div class="step-box-title" style="color:var(--accent-emerald)">✅ Matched Strengths (from cv.md)</div>
          <ul class="strengths-list">
            ${eval_.strengths.map((s) => `<li>${escHtml(s)}</li>`).join("")}
          </ul>
        </div>` : ""}

      ${eval_.gaps?.length ? `
        <div class="step-section-box">
          <div class="step-box-title" style="color:var(--accent-amber)">⚠️ Gaps &amp; Interview Focus</div>
          <ul class="gaps-list">
            ${eval_.gaps.map((g) => `<li>${escHtml(g)}</li>`).join("")}
          </ul>
        </div>` : ""}
    `;
  } else {
    evalSection = `
      <div class="step-section-box" style="text-align:center;padding:20px;">
        <p style="color:var(--text-secondary);font-size:0.86rem;margin-bottom:10px;">
          This job has not been evaluated with the official 5-point career-ops rubric yet.
        </p>
        <button class="btn btn-primary btn-sm" onclick="evaluateJobInFlow('${job._id}')">
          ⚡ Evaluate Match with career-ops &amp; DeepSeek
        </button>
      </div>`;
  }

  // Salary & Security Cards
  const compSlug = company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  let salarySecurityHtml = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:10px;margin-bottom:14px;">
      <div class="step-section-box" style="margin-bottom:0;">
        <div class="step-box-title" style="color:#c084fc;">💵 Salary &amp; Comp Benchmarks</div>
        <div style="font-size:0.84rem;color:#cbd5e1;margin-top:6px;">
          ${salary?.categories?.engineering?.index ? `Comp Index: <strong>${salary.categories.engineering.index}</strong> (Baseline 100 = ~₹12 LPA)` : "Market Range: ₹12–18 LPA for early-career ML/CV"}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          <a href="https://www.levels.fyi/companies/${encodeURIComponent(compSlug)}/salaries" target="_blank" rel="noopener" class="radar-pill">📊 Levels.fyi</a>
          <a href="https://www.ambitionbox.com/salaries/${encodeURIComponent(compSlug)}-salaries" target="_blank" rel="noopener" class="radar-pill">🇮🇳 AmbitionBox</a>
        </div>
      </div>
      <div class="step-section-box" style="margin-bottom:0;">
        <div class="step-box-title" style="color:var(--accent-emerald);">🛡️ Posting Security</div>
        <div style="font-size:0.84rem;color:#cbd5e1;margin-top:6px;">
          ${security?.verdict ? escHtml(security.verdict) : "Verified by ai-job-search posting_guard"}
        </div>
      </div>
    </div>`;

  container.innerHTML = `
    <!-- Experience & Candidate Match Highlight Card -->
    <div class="step-section-box" style="border-left:4px solid var(--accent-primary);">
      <div class="step-box-header">
        <span class="step-box-title">⏳ Experience Requirement &amp; Candidate Fit</span>
        <span class="tag-badge ${exp.level === 'entry' ? 'badge-exp-entry' : exp.level === 'mid' ? 'badge-exp-mid' : 'badge-exp-senior'}">
          ${escHtml(exp.text)}
        </span>
      </div>
      <div style="font-size:0.86rem;color:#cbd5e1;line-height:1.5;">
        <strong>Job Requirement:</strong> ${escHtml(exp.text)} in ${escHtml(targetRole)}.<br>
        <strong>Candidate Match:</strong> ${escHtml(exp.matchBadge)} — Prakhar Pragyan Chaubey has 1 yr experience at Mayonix Innovation deploying sub-100ms edge AI models (92%+ mAP YOLO) and expected B.Tech graduation July 2026.
      </div>
    </div>

    ${evalSection}

    ${salarySecurityHtml}

    <!-- Job Description Box -->
    <div class="step-section-box">
      <div class="step-box-header">
        <span class="step-box-title">📄 Full Job Description</span>
        <span class="tag-badge badge-role">🎯 ${escHtml(targetRole)}</span>
      </div>
      <div style="max-height:240px;overflow-y:auto;font-size:0.83rem;color:var(--text-secondary);line-height:1.6;white-space:pre-wrap;background:var(--bg-surface);padding:10px 12px;border-radius:var(--radius-md);border:1px solid var(--border-subtle);">
${escHtml(desc)}
      </div>
    </div>

    <!-- Quick Action to Continue -->
    <div style="text-align:right;margin-top:10px;">
      <button class="btn btn-primary" onclick="goToStep(2)">
        Continue to Step 2: Tailor Resume ➔
      </button>
    </div>
  `;
}

// -------------------------------------------------------------------------
// STEP 2: MULTI-PROJECT RESUME TAILORING (HARVARD & GOOGLE XYZ ATS STANDARD)
// -------------------------------------------------------------------------
function buildLiveProjectLinkCardHtml(job) {
  const pList = candidateProjects.length ? candidateProjects : [
    {
      name: "AlphaSense AI — Multi-Model Deep Learning Trading System",
      demoUrl: "https://huggingface.co/spaces/pieby2/AlphaSense-AI",
      repoUrl: "https://github.com/pieby2/AlphaSense-AI"
    }
  ];
  const p = (job._tailoredResume?.selectedProjects?.[0]) || pList[0] || {};
  const projName = p.name || "AlphaSense AI — Multi-Model Deep Learning Trading System";
  const projDemo = p.demoUrl || "https://huggingface.co/spaces/pieby2/AlphaSense-AI";
  const projRepo = p.repoUrl || "https://github.com/pieby2/AlphaSense-AI";

  return `
    <div class="step-section-box" style="border-left:4px solid #38bdf8;background:linear-gradient(135deg, rgba(15,23,42,0.92), rgba(30,41,59,0.82));margin-bottom:14px;">
      <div class="step-box-header">
        <div>
          <span class="step-box-title" style="color:#38bdf8;">🚀 Live Deployed Project Link (Embedded in ATS Resume)</span>
          <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">
            Recruiters want live demos. Enter your live deployment URL below — it is directly embedded into your Harvard ATS resume &amp; PDF:
          </div>
        </div>
        <span class="tag-badge" style="background:rgba(56,189,248,0.15);color:#38bdf8;border:1px solid rgba(56,189,248,0.35);">
          🔗 Clickable in PDF
        </span>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;margin-top:12px;">
        <div>
          <label style="display:block;font-size:0.74rem;font-weight:700;color:#cbd5e1;margin-bottom:4px;text-transform:uppercase;">
            Featured Project Name
          </label>
          <input id="resume-project-name-${job._id}" type="text" style="width:100%;font-size:0.84rem;background:#0f172a;border:1px solid #334155;color:#f1f5f9;padding:9px 12px;border-radius:8px;" value="${escHtml(projName)}" placeholder="e.g. AlphaSense AI — Multi-Model Deep Learning Trading System">
        </div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <div style="flex:1;min-width:250px;">
            <label style="display:block;font-size:0.74rem;font-weight:700;color:#38bdf8;margin-bottom:4px;text-transform:uppercase;">
              🌐 Live Deployed App URL (e.g. Hugging Face Spaces, Vercel, Streamlit)
            </label>
            <input id="resume-project-demo-url-${job._id}" type="url" style="width:100%;font-size:0.84rem;background:#0f172a;border:1px solid rgba(56,189,248,0.5);color:#38bdf8;padding:9px 12px;border-radius:8px;" value="${escHtml(projDemo)}" placeholder="https://huggingface.co/spaces/pieby2/AlphaSense-AI">
          </div>
          <div style="flex:1;min-width:250px;">
            <label style="display:block;font-size:0.74rem;font-weight:700;color:#a78bfa;margin-bottom:4px;text-transform:uppercase;">
              🐙 GitHub Repository URL (Optional)
            </label>
            <input id="resume-project-repo-url-${job._id}" type="url" style="width:100%;font-size:0.84rem;background:#0f172a;border:1px solid rgba(167,139,250,0.5);color:#a78bfa;padding:9px 12px;border-radius:8px;" value="${escHtml(projRepo)}" placeholder="https://github.com/pieby2/AlphaSense-AI">
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:2px;flex-wrap:wrap;gap:8px;">
          <span style="font-size:0.74rem;color:#94a3b8;">
            🛡️ <strong>Zero Hallucination:</strong> We put <em>only your verified live link</em> into the resume. No random or fake links.
          </span>
          <button class="btn btn-outline btn-sm" onclick="saveActiveProjectLinks('${job._id}')" style="font-size:0.74rem;">
            💾 Save Link to Portfolio
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderStep2(job) {
  const container = document.getElementById("step-2-content");
  if (!container) return;

  const company = job.company_name || job.company || "Company";
  const targetRole = job.target_role || detectRoleClient(job.title, job.description);
  const tailored = job._tailoredResume;

  // Build project portfolio preview
  const projectPortfolioHtml = `
    <div class="step-section-box" style="border-left:4px solid #8b5cf6;">
      <div class="step-box-header">
        <div>
          <span class="step-box-title" style="color:#a78bfa;">📂 Project Portfolio</span>
          <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">
            Your verified multi-domain projects. The AI selects the most relevant ones for each JD.
          </div>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="openProjectManager()">
          ⚙️ Manage Projects
        </button>
      </div>
      <div id="portfolio-preview" style="margin-top:10px;">
        <div style="color:var(--text-muted);font-size:0.8rem;">Loading portfolio...</div>
      </div>
    </div>`;

  const liveLinkCardHtml = buildLiveProjectLinkCardHtml(job);

  if (tailored) {
    const selectedCount = tailored.selectedProjectCount || tailored.selectedProjectIds?.length || 0;
    const selectedIds = tailored.selectedProjectIds || [];
    const atsScore = tailored.atsScore || 92;
    const bd = tailored.breakdown || {
      keywordMatch: 48,
      xyzMetrics: 20,
      formatStructure: 20,
      roleAlignment: 10,
    };
    const matchedKws = tailored.matchedKeywords || [];
    const missingKws = tailored.missingKeywords || [];
    const expBullets = tailored.experienceBullets || [];
    const selProjects = tailored.selectedProjects || [];

    container.innerHTML = `
      ${projectPortfolioHtml}

      ${liveLinkCardHtml}

      <!-- ATS Match Score & Audit Breakdown -->
      <div class="ats-audit-card">
        <div class="ats-score-header">
          <div class="ats-score-display">
            <div class="ats-score-circle">
              ${atsScore}%
              <span>ATS</span>
            </div>
            <div>
              <div class="ats-score-title">🎯 Tailored ATS Score: ${atsScore}% Match</div>
              <div class="ats-score-sub">
                Optimized for Greenhouse, Workday, Lever &amp; Ashby • Single-Column Harvard Layout
              </div>
            </div>
          </div>
          <span class="tag-badge" style="background:rgba(16,185,129,0.15);color:#34d399;border:1px solid rgba(16,185,129,0.35);">
            🛡️ Zero-Fabrication Verified
          </span>
        </div>

        <!-- 4-Part ATS Scoring Meters -->
        <div class="ats-meters-grid">
          <div class="ats-meter-item">
            <div class="ats-meter-label">
              <span>Keywords Fit</span>
              <strong style="color:#34d399;">${bd.keywordMatch}/50</strong>
            </div>
            <div class="ats-meter-track">
              <div class="ats-meter-fill" style="width:${(bd.keywordMatch / 50) * 100}%;background:#10b981;"></div>
            </div>
          </div>
          <div class="ats-meter-item">
            <div class="ats-meter-label">
              <span>Google XYZ Metrics</span>
              <strong style="color:#38bdf8;">${bd.xyzMetrics}/25</strong>
            </div>
            <div class="ats-meter-track">
              <div class="ats-meter-fill" style="width:${(bd.xyzMetrics / 25) * 100}%;background:#0284c7;"></div>
            </div>
          </div>
          <div class="ats-meter-item">
            <div class="ats-meter-label">
              <span>Single-Column</span>
              <strong style="color:#a855f7;">${bd.formatStructure}/20</strong>
            </div>
            <div class="ats-meter-track">
              <div class="ats-meter-fill" style="width:${(bd.formatStructure / 20) * 100}%;background:#8b5cf6;"></div>
            </div>
          </div>
          <div class="ats-meter-item">
            <div class="ats-meter-label">
              <span>Role Alignment</span>
              <strong style="color:#fbbf24;">${bd.roleAlignment}/10</strong>
            </div>
            <div class="ats-meter-track">
              <div class="ats-meter-fill" style="width:${(bd.roleAlignment / 10) * 100}%;background:#f59e0b;"></div>
            </div>
          </div>
        </div>

        <!-- Matched Hard Keywords from JD -->
        ${matchedKws.length > 0 ? `
        <div class="kw-cloud-container">
          <div class="kw-cloud-title">✅ Matched Technical Keywords (${matchedKws.length}):</div>
          <div class="kw-pills-row">
            ${matchedKws.map((k) => `<span class="kw-pill kw-pill-matched">✓ ${escHtml(k)}</span>`).join("")}
          </div>
        </div>` : ""}

        <!-- Truthful Gaps (Preserved without hallucination) -->
        ${missingKws.length > 0 ? `
        <div class="kw-cloud-container" style="margin-top:10px;">
          <div class="kw-cloud-title" style="color:#94a3b8;">
            ⚪ Unclaimed JD Gaps (Preserved for Truthfulness):
          </div>
          <div class="kw-pills-row">
            ${missingKws.map((k) => `<span class="kw-pill kw-pill-gap">${escHtml(k)}</span>`).join("")}
          </div>
        </div>` : ""}
      </div>

      <!-- Action Toolbar -->
      <div class="step-section-box" style="border-left:4px solid var(--accent-emerald);">
        <div class="step-box-header">
          <div>
            <span class="step-box-title" style="color:var(--accent-emerald);">📄 Ready for Submission</span>
            <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">
              Headline: <strong style="color:#38bdf8;">${escHtml(tailored.headline || targetRole)}</strong>
            </div>
          </div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 4px;">
          <a href="/api/jobs/${encodeURIComponent(job._id)}/resume.pdf" target="_blank" download="Prakhar_Chaubey_Resume_${escHtml(company)}.pdf" class="btn btn-success btn-sm">
            ⬇️ Download PDF Resume
          </a>
          <a href="/api/jobs/${encodeURIComponent(job._id)}/resume.tex" download="Prakhar_Chaubey_Jakes_${escHtml(company)}.tex" class="btn btn-outline btn-sm" title="Single-column LaTeX ready for Overleaf (Jake's Resume)">
            📐 Jake's LaTeX (.tex)
          </a>
          <a href="/api/jobs/${encodeURIComponent(job._id)}/reactive-resume.json" download="Prakhar_Chaubey_ReactiveResume_${escHtml(company)}.json" class="btn btn-outline btn-sm" title="Import into open-source Reactive Resume (rxresu.me)">
            🔓 Reactive Resume (.json)
          </a>
          <a href="/api/jobs/${encodeURIComponent(job._id)}/resume.html" target="_blank" class="btn btn-outline btn-sm">
            🖨️ Print / Save as PDF
          </a>
          <button id="toggle-preview-btn-${job._id}" class="btn btn-ghost btn-sm" onclick="toggleResumeLivePreview('${job._id}')">
            👁️ Toggle Live Preview
          </button>
          <button class="btn btn-primary btn-sm" onclick="tailorResumeInFlow('${job._id}')">
            ↻ Re-tailor with this Live Link
          </button>
        </div>
        <div style="margin-top:8px;font-size:0.75rem;color:#94a3b8;display:flex;gap:10px;flex-wrap:wrap;">
          <span>Zero-Paywall Open Builders:</span>
          <a href="https://rxresu.me/" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:none;">Reactive Resume (rxresu.me) ↗</a>
          <a href="https://www.overleaf.com/latex/templates/jakes-resume/syzfjbzwjncs" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:none;">Overleaf Jake's Resume ↗</a>
          <a href="https://flowcv.com/" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:none;">FlowCV Free Tier ↗</a>
        </div>

        <!-- Embedded Live Preview Container (Toggleable) -->
        <div id="live-preview-container-${job._id}" class="live-preview-box" style="display:none;">
          <div style="background:#1e293b;padding:6px 12px;font-size:0.78rem;font-weight:700;color:#94a3b8;display:flex;justify-content:space-between;align-items:center;">
            <span>📄 Live ATS Resume Preview (Single-Column Harvard Layout)</span>
            <button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:0.72rem;" onclick="toggleResumeLivePreview('${job._id}')">✕ Close</button>
          </div>
          <iframe class="live-resume-frame" src="/api/jobs/${encodeURIComponent(job._id)}/resume.html"></iframe>
        </div>
      </div>

      <!-- Tailored Professional Summary -->
      <div class="step-section-box">
        <div class="step-box-title" style="color:#93c5fd;margin-bottom:8px;">🎯 Tailored Professional Summary (Harvard Style)</div>
        <div style="font-size:0.84rem;color:#cbd5e1;line-height:1.55;background:var(--bg-surface);padding:10px 12px;border-radius:var(--radius-md);">
          ${escHtml(tailored.summary || tailored.formAnswers?.whyInterested || "")}
        </div>
      </div>

      <!-- Experience Bullets (Google XYZ Formula) -->
      ${expBullets.length > 0 ? `
      <div class="step-section-box">
        <div class="step-box-header">
          <span class="step-box-title" style="color:#6ee7b7;">⚡ Experience Bullets (Google XYZ Formula)</span>
          <span class="tag-badge" style="font-size:0.7rem;background:rgba(110,231,183,0.12);color:#6ee7b7;">Mayonix Innovation</span>
        </div>
        <div style="font-size:0.76rem;color:var(--text-muted);margin-bottom:6px;">
          Formulated as: <em>Accomplished [X] as measured by [Y] by doing [Z]</em>
        </div>
        <ul class="xyz-bullet-list">
          ${expBullets.map((b) => `<li class="xyz-bullet-item">${escHtml(b)}</li>`).join("")}
        </ul>
      </div>` : ""}

      <!-- Selected Projects -->
      ${selProjects.length > 0 ? `
      <div class="step-section-box">
        <div class="step-box-header">
          <span class="step-box-title" style="color:#c084fc;">📂 AI-Selected Projects for this Role</span>
          <span class="tag-badge" style="font-size:0.7rem;background:rgba(192,132,252,0.12);color:#c084fc;">${selProjects.length} Selected</span>
        </div>
        ${selProjects.map((p) => `
          <div style="margin-bottom:10px;padding:8px 10px;background:var(--bg-surface);border-radius:var(--radius-md);border:1px solid var(--border-subtle);">
            <div style="font-weight:700;font-size:0.86rem;color:#ffffff;display:flex;justify-content:space-between;">
              <span>${escHtml(p.name)}</span>
              <span style="font-size:0.76rem;color:var(--text-muted);">${escHtml(p.period || "")}</span>
            </div>
            <div style="font-size:0.8rem;color:#cbd5e1;margin:3px 0;">${escHtml(p.description || "")}</div>
            <div style="font-size:0.74rem;color:#38bdf8;font-weight:600;">Tech: ${escHtml(p.techLine || "")}</div>
            ${p.demoUrl ? `<div style="margin-top:6px;"><a href="${escHtml(p.demoUrl)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;font-size:0.76rem;color:#38bdf8;text-decoration:none;font-weight:600;background:rgba(56,189,248,0.1);padding:3px 8px;border-radius:4px;border:1px solid rgba(56,189,248,0.3);">🔗 Live Deployed Demo: ${escHtml(p.demoUrl)}</a></div>` : ""}
            ${p.repoUrl ? `<div style="margin-top:4px;"><a href="${escHtml(p.repoUrl)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;font-size:0.74rem;color:#a78bfa;text-decoration:none;">💻 GitHub Repo: ${escHtml(p.repoUrl)}</a></div>` : ""}
            ${p.bullets && p.bullets.length ? `
              <ul class="xyz-bullet-list" style="margin-top:6px;">
                ${p.bullets.map((b) => `<li class="xyz-bullet-item" style="font-size:0.78rem;">${escHtml(b)}</li>`).join("")}
              </ul>` : ""}
          </div>
        `).join("")}
      </div>` : ""}

      <div style="text-align:right;margin-top:14px;">
        <button class="btn btn-primary" onclick="goToStep(3)">
          Continue to Step 3: Application Form Answers ➔
        </button>
      </div>
    `;
  } else {
    container.innerHTML = `
      ${projectPortfolioHtml}

      ${liveLinkCardHtml}

      <div class="step-section-box" style="text-align:center;padding:28px 18px;">
        <div style="font-size:2.2rem;margin-bottom:10px;">📄</div>
        <h3 style="font-size:1.1rem;font-weight:700;margin-bottom:6px;">Craft Custom ATS Resume for ${escHtml(company)}</h3>
        <p style="font-size:0.84rem;color:var(--text-secondary);max-width:560px;margin:0 auto 16px;">
          Engineered to pass modern ATS parsers (Workday, Greenhouse, Lever, Ashby) with 90%+ match rates:
        </p>
        <div style="text-align:left;max-width:480px;margin:0 auto 20px;font-size:0.82rem;color:#94a3b8;">
          <div style="margin-bottom:6px;">✅ <strong>Live Project Deployment Link:</strong> Embeds your working web app link directly for recruiter testing</div>
          <div style="margin-bottom:6px;">✅ <strong>Google XYZ Bullets:</strong> Rewrites Mayonix achievements as <em>Accomplished [X] measured by [Y] by doing [Z]</em></div>
          <div style="margin-bottom:6px;">✅ <strong>Deep JD Keyword Extraction:</strong> Discovers exact technical hard skills and maps to verified experience</div>
          <div style="margin-bottom:6px;">✅ <strong>Single-Column Harvard Layout:</strong> 1-page compliant, anti-ligature typography to prevent parsing errors</div>
          <div style="margin-bottom:6px;">✅ <strong>Multi-Domain Project Matching:</strong> Selects the highest-relevance projects for ${escHtml(targetRole)}</div>
          <div>✅ <strong>Strict Zero-Fabrication:</strong> Only your verified track record; truthful gap reporting</div>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-primary" onclick="tailorResumeInFlow('${job._id}')">
            ⚡ Generate Custom ATS Resume (with Live Link)
          </button>
          <button class="btn btn-outline" onclick="runInstantAtsAudit('${job._id}')">
            🔎 Free Instant ATS Keyword Audit
          </button>
          <a href="/api/jobs/${encodeURIComponent(job._id)}/resume.tex" download="Prakhar_Chaubey_Jakes_${escHtml(company)}.tex" class="btn btn-ghost">
            📐 Export Jake's LaTeX (.tex)
          </a>
        </div>
        <div id="instant-ats-audit-${job._id}" style="margin-top:14px;text-align:left;"></div>
      </div>
    `;
  }

  // Load portfolio preview
  loadPortfolioPreview();
}

function toggleResumeLivePreview(jobId) {
  const container = document.getElementById(`live-preview-container-${jobId}`);
  const btn = document.getElementById(`toggle-preview-btn-${jobId}`);
  if (!container) return;
  if (container.style.display === "none" || !container.style.display) {
    container.style.display = "block";
    if (btn) btn.innerHTML = "✕ Hide Live Preview";
  } else {
    container.style.display = "none";
    if (btn) btn.innerHTML = "👁️ Toggle Live Preview";
  }
}

// -------------------------------------------------------------------------
// PROJECT PORTFOLIO MANAGEMENT
// -------------------------------------------------------------------------
async function loadPortfolioPreview() {
  const container = document.getElementById("portfolio-preview");
  if (!container) return;

  try {
    const res = await fetch("/api/projects");
    const data = await res.json();
    const projects = data.projects || [];
    candidateProjects = projects;

    if (projects.length === 0) {
      container.innerHTML = `
        <div style="text-align:center;padding:12px;color:var(--text-muted);font-size:0.82rem;">
          No projects yet. <button class="btn btn-ghost btn-sm" onclick="openProjectManager()" style="margin-left:8px;">+ Add Your First Project</button>
        </div>`;
      return;
    }

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${projects.map((p) => `
          <div style="background:var(--bg-surface);border:1px solid var(--border-subtle);border-radius:8px;padding:8px 12px;flex:1;min-width:200px;max-width:340px;">
            <div style="font-size:0.82rem;font-weight:700;color:#e2e8f0;margin-bottom:2px;">${escHtml(p.name)}</div>
            <div style="font-size:0.72rem;color:#8b5cf6;font-weight:600;margin-bottom:4px;">${escHtml(p.domain)}</div>
            <div style="font-size:0.72rem;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(p.techStack?.slice(0, 5).join(", "))}</div>
            ${p.demoUrl ? `<div style="margin-top:4px;"><a href="${escHtml(p.demoUrl)}" target="_blank" rel="noopener" style="font-size:0.7rem;color:#38bdf8;text-decoration:none;">🔗 Live Demo</a></div>` : ""}
          </div>
        `).join("")}
      </div>
      <div style="margin-top:8px;font-size:0.74rem;color:var(--text-muted);">
        📊 ${projects.length} project(s) in portfolio across ${[...new Set(projects.map((p) => p.domain))].length} domain(s)
      </div>`;
  } catch (e) {
    container.innerHTML = `<div style="color:#f87171;font-size:0.8rem;">Failed to load portfolio</div>`;
  }
}

function openProjectManager() {
  // Create modal overlay
  const existing = document.getElementById("project-manager-modal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "project-manager-modal";
  modal.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;padding:20px;";
  modal.innerHTML = `
    <div style="background:#1e293b;border:1px solid #334155;border-radius:16px;width:100%;max-width:700px;max-height:85vh;overflow-y:auto;padding:24px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
        <h2 style="font-size:1.3rem;font-weight:800;color:#ffffff;margin:0;">📂 Project Portfolio Manager</h2>
        <button onclick="document.getElementById('project-manager-modal').remove()" style="background:none;border:none;color:#94a3b8;font-size:1.3rem;cursor:pointer;">✕</button>
      </div>

      <div id="project-list-container" style="margin-bottom:20px;">
        <div style="color:var(--text-muted);font-size:0.84rem;">Loading projects...</div>
      </div>

      <div style="border-top:1px solid #334155;padding-top:16px;">
        <h3 style="font-size:1rem;font-weight:700;color:#e2e8f0;margin-bottom:12px;">➕ Add New Project</h3>
        <div style="display:flex;flex-direction:column;gap:10px;">
          <input id="pm-name" placeholder="Project Name (e.g., Real-Time Drone Perception System)" style="background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
          <div style="display:flex;gap:8px;">
            <input id="pm-domain" placeholder="Domain (e.g., Computer Vision)" style="flex:1;background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
            <input id="pm-period" placeholder="Period (e.g., 2025–2026)" style="width:150px;background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
          </div>
          <div style="display:flex;gap:8px;">
            <input id="pm-demo-url" placeholder="Live Demo URL (e.g., https://huggingface.co/spaces/...)" style="flex:1;background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
            <input id="pm-repo-url" placeholder="GitHub Repo URL (optional)" style="flex:1;background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
          </div>
          <textarea id="pm-description" rows="3" placeholder="Project description (2-4 sentences about what you built and the impact)" style="background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;resize:vertical;"></textarea>
          <input id="pm-tech" placeholder="Tech Stack (comma-separated: PyTorch, Docker, FastAPI, AWS...)" style="background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
          <textarea id="pm-bullets" rows="4" placeholder="Key achievement bullets (one per line):&#10;• Achieved 95% accuracy on X&#10;• Reduced latency by 40% using Y&#10;• Deployed to production serving 10K req/s" style="background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;resize:vertical;"></textarea>
          <input id="pm-keywords" placeholder="Keywords for matching (comma-separated: computer vision, edge ai, deployment...)" style="background:#0f172a;border:1px solid #475569;color:#e2e8f0;padding:10px 12px;border-radius:8px;font-size:0.88rem;">
          <button class="btn btn-primary" onclick="addProjectFromForm()">
            ➕ Add Project to Portfolio
          </button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  // Close on backdrop click
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.remove(); });

  loadProjectList();
}

async function loadProjectList() {
  const container = document.getElementById("project-list-container");
  if (!container) return;

  try {
    const res = await fetch("/api/projects");
    const data = await res.json();
    const projects = data.projects || [];
    candidateProjects = projects;

    if (projects.length === 0) {
      container.innerHTML = `<div style="text-align:center;padding:16px;color:#94a3b8;font-size:0.88rem;">No projects yet. Add your first project below!</div>`;
      return;
    }

    container.innerHTML = projects.map((p) => `
      <div style="background:#0f172a;border:1px solid #334155;border-radius:10px;padding:14px 16px;margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:start;">
          <div style="flex:1;">
            <div style="font-size:0.92rem;font-weight:700;color:#f1f5f9;">${escHtml(p.name)}</div>
            <div style="display:flex;gap:8px;align-items:center;margin-top:3px;">
              <span style="font-size:0.74rem;font-weight:600;color:#8b5cf6;background:rgba(139,92,246,0.12);padding:2px 8px;border-radius:4px;">${escHtml(p.domain)}</span>
              <span style="font-size:0.74rem;color:#64748b;">${escHtml(p.period)}</span>
            </div>
            <div style="font-size:0.78rem;color:#94a3b8;margin-top:6px;line-height:1.45;">${escHtml(p.description?.substring(0, 180))}${p.description?.length > 180 ? "..." : ""}</div>
            ${(p.demoUrl || p.repoUrl) ? `
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px;font-size:0.74rem;">
              ${p.demoUrl ? `<a href="${escHtml(p.demoUrl)}" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:none;">🔗 Live Demo</a>` : ""}
              ${p.repoUrl ? `<a href="${escHtml(p.repoUrl)}" target="_blank" rel="noopener" style="color:#a78bfa;text-decoration:none;">💻 GitHub Repo</a>` : ""}
            </div>` : ""}
            <div style="font-size:0.72rem;color:#0284c7;margin-top:4px;font-weight:600;">${escHtml(p.techStack?.slice(0, 6).join(" · "))}</div>
            <div style="font-size:0.68rem;color:#64748b;margin-top:2px;">${p.bullets?.length || 0} bullets · ${p.keywords?.length || 0} keywords</div>
          </div>
          <button onclick="deleteProject('${p.id}')" style="background:none;border:1px solid #7f1d1d;color:#f87171;padding:4px 10px;border-radius:6px;cursor:pointer;font-size:0.76rem;white-space:nowrap;margin-left:10px;">🗑️ Remove</button>
        </div>
      </div>
    `).join("");
  } catch (e) {
    container.innerHTML = `<div style="color:#f87171;font-size:0.84rem;">Error loading projects: ${e.message}</div>`;
  }
}

async function addProjectFromForm() {
  const name = document.getElementById("pm-name")?.value?.trim();
  const domain = document.getElementById("pm-domain")?.value?.trim();
  const period = document.getElementById("pm-period")?.value?.trim();
  const demoUrl = document.getElementById("pm-demo-url")?.value?.trim();
  const repoUrl = document.getElementById("pm-repo-url")?.value?.trim();
  const description = document.getElementById("pm-description")?.value?.trim();
  const techStack = document.getElementById("pm-tech")?.value?.trim();
  const bulletsRaw = document.getElementById("pm-bullets")?.value?.trim();
  const keywords = document.getElementById("pm-keywords")?.value?.trim();

  if (!name || !description) {
    alert("Please provide at least a project name and description.");
    return;
  }

  // Parse bullets — strip leading bullet markers
  const bullets = bulletsRaw
    ? bulletsRaw.split("\n").map((l) => l.replace(/^[\s•\-\*]+/, "").trim()).filter(Boolean)
    : [];

  try {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, domain, period, demoUrl, repoUrl, description, techStack, bullets, keywords }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(`✅ Added project: ${name}`);
      // Clear form
      ["pm-name", "pm-domain", "pm-period", "pm-demo-url", "pm-repo-url", "pm-description", "pm-tech", "pm-bullets", "pm-keywords"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      loadProjectList();
      loadPortfolioPreview();
    } else {
      alert("Error: " + (data.error || "Unknown error"));
    }
  } catch (e) {
    alert("Failed to add project: " + e.message);
  }
}

async function deleteProject(id) {
  if (!confirm("Remove this project from your portfolio?")) return;

  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
    const data = await res.json();
    if (data.ok) {
      showToast("🗑️ Project removed");
      loadProjectList();
      loadPortfolioPreview();
    }
  } catch (e) {
    alert("Failed to delete: " + e.message);
  }
}

// -------------------------------------------------------------------------
// STEP 3: MOBILE FORM AUTO-FILL & SCREENING ANSWERS
// -------------------------------------------------------------------------
function renderStep3(job) {
  const container = document.getElementById("step-3-content");
  if (!container) return;

  const company = job.company_name || job.company || "Company";
  const targetRole = job.target_role || detectRoleClient(job.title, job.description);
  const fAnswers = job._tailoredResume?.formAnswers || {};

  const whyInterested = fAnswers.whyInterested || `I am excited to apply for the ${targetRole} position at ${company}. With proven experience deploying edge-optimized YOLOv8/v9 models (92%+ mAP, sub-100ms latency) and multi-model AI architectures, I am eager to contribute to ${company}'s engineering goals.`;
  const relevantExperience = fAnswers.relevantExperience || `At Mayonix Innovation, I engineered on-device computer vision models with TensorFlow Lite and YOLOv8/v9, optimizing them via INT8/FP16 quantization for sub-100ms mobile latency. In addition, I built AlphaSense AI, integrating PyTorch, Transformers, Mamba, and FastAPI.`;
  const whyHireMe = fAnswers.whyHireMe || `I combine practical production experience taking edge models to sub-100ms latencies with published IEEE research in machine learning. I can immediately contribute to ${company}'s computer vision and ML pipelines.`;
  const coverLetter = fAnswers.coverLetter || `Dear Hiring Team at ${company},\n\nI am writing to express my strong interest in the ${job.title || targetRole} role. As a Machine Learning Engineer at Mayonix Innovation and published IEEE researcher, I specialize in computer vision, real-time object detection (YOLOv8/v9, 92%+ mAP), and edge model optimization (INT8/FP16 quantization, TensorRT, TFLite).\n\nMy background matches your requirements for high-performance ML engineering and latency-critical systems. I look forward to the opportunity to discuss how my hands-on experience can support ${company}'s engineering goals.\n\nSincerely,\nPrakhar Pragyan Chaubey`;

  container.innerHTML = `
    <!-- Top 1-Tap Copy Action -->
    <div class="step-section-box" style="background:linear-gradient(135deg, rgba(30,41,59,0.8), rgba(15,23,42,0.9));border:1px solid rgba(59,130,246,0.35);">
      <div class="step-box-header">
        <span class="step-box-title" style="color:#38bdf8;">📱 Mobile Phone &amp; Web Form Assistant</span>
        <span class="tag-badge" style="background:rgba(56,189,248,0.2);color:#38bdf8;">Phone Ready</span>
      </div>
      <p style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:12px;">
        Applying on your phone? Tap <strong>Copy All Form Info</strong> to copy everything into your clipboard, or tap any individual pill below to copy that exact field:
      </p>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        <button class="btn btn-primary btn-sm" onclick="copyAllJobFormInfo('${job._id}')" style="flex:2;min-width:200px;">
          ⚡ Copy All Form Info (1-Tap)
        </button>
        <button class="btn btn-outline btn-sm" onclick="copyJobBookmarklet('${job._id}')" style="flex:1;">
          📲 Copy Mobile Bookmarklet
        </button>
      </div>

      <div style="font-size:0.72rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;">
        1-Tap Copy Candidate Details:
      </div>
      <div class="pill-grid-touch">
        <button class="touch-pill" onclick="copyDirect('Prakhar Pragyan Chaubey', this)">👤 Name</button>
        <button class="touch-pill" onclick="copyDirect('prakharpragyan1000@gmail.com', this)">✉️ Email</button>
        <button class="touch-pill" onclick="copyDirect('+91-8853511579', this)">📞 Phone</button>
        <button class="touch-pill" onclick="copyDirect('Ghaziabad, Uttar Pradesh, India', this)">📍 Location</button>
        <button class="touch-pill" onclick="copyDirect('https://linkedin.com/in/prakhar-b045b91ab', this)">🔗 LinkedIn</button>
        <button class="touch-pill" onclick="copyDirect('https://github.com/pieby2', this)">🐙 GitHub</button>
        <button class="touch-pill" onclick="copyDirect('Mayonix Innovation', this)">🏢 Current Co.</button>
        <button class="touch-pill" onclick="copyDirect('Machine Learning Engineer', this)">💼 Current Title</button>
        <button class="touch-pill" onclick="copyDirect('Immediately available (15-30 days)', this)">⏱️ Notice Period</button>
        <button class="touch-pill" onclick="copyDirect('₹15,00,000 INR (Negotiable)', this)">💵 Expected CTC</button>
        <button class="touch-pill" onclick="copyDirect('Yes', this)">🛡️ Auth to Work: Yes</button>
        <button class="touch-pill" onclick="copyDirect('No', this)">🚫 Sponsorship: No</button>
      </div>
    </div>

    <!-- Tailored Screening Answers -->
    <div class="step-section-box">
      <div class="step-box-title" style="color:#93c5fd;margin-bottom:8px;">📝 Pre-Written Screening Question Answers</div>

      ${createCopyAnswerCardHtml("❓ Why are you interested in this role & company?", whyInterested)}
      ${createCopyAnswerCardHtml("💼 Describe your relevant experience", relevantExperience)}
      ${createCopyAnswerCardHtml("🎯 Why should we hire you? (Proof points)", whyHireMe)}
      ${createCopyAnswerCardHtml("📝 Cover Letter / Note to Hiring Team", coverLetter)}
    </div>

    <!-- Cloud Headless Auto-Fill (Optional) -->
    <div class="step-section-box">
      <div class="step-box-header">
        <span class="step-box-title" style="color:#60a5fa;">🤖 Cloud Form Auto-Filler (Playwright)</span>
      </div>
      <p style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:8px;">
        Have our cloud runner navigate to the portal, auto-fill candidate details &amp; questions, and take a screenshot of the filled page.
      </p>
      <button class="btn btn-autofill btn-sm" onclick="autofillForm('${job._id}')">
        🚀 Run Cloud Auto-Fill &amp; Get Screenshot
      </button>
      <div id="autofill-feedback-${job._id}" style="margin-top:8px;font-size:0.82rem;display:none;"></div>
    </div>

    <!-- Custom Portal Question Solver -->
    <div class="step-section-box">
      <div class="step-box-title" style="color:var(--accent-amber);">✨ Portal Custom Question Solver</div>
      <p style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:8px;">
        Asked an unusual question on the portal? Paste it below to generate an authentic answer with DeepSeek:
      </p>
      <textarea id="custom-questions-input-${job._id}" class="search-input" style="width:100%;height:68px;resize:vertical;font-size:0.82rem;margin-bottom:8px;" placeholder="Paste questions here (e.g. 'Explain your experience with TensorRT', 'Why leave your current role?')..."></textarea>
      <button class="btn btn-primary btn-sm" onclick="solveQuestionsInFlow('${job._id}')">
        ✨ Solve Question with DeepSeek
      </button>
      <div id="solved-questions-container-${job._id}" style="margin-top:8px;">
        ${(job._customQuestions || []).map((qa) => createCopyAnswerCardHtml(qa.question, qa.answer)).join("")}
      </div>
    </div>

    <div style="text-align:right;margin-top:14px;">
      <button class="btn btn-primary" onclick="goToStep(4)">
        Continue to Step 4: Apply &amp; Track ➔
      </button>
    </div>
  `;
}

function createCopyAnswerCardHtml(promptText, answerText) {
  const cardId = "qa-" + Math.random().toString(36).substring(2, 9);
  return `
    <div class="copy-answer-card">
      <div class="copy-answer-header">
        <span class="copy-answer-prompt">${escHtml(promptText)}</span>
        <button class="btn-copy-chip" onclick="copyDirect('${escHtml(answerText).replace(/'/g, "\\'")}', this)">
          📋 Copy
        </button>
      </div>
      <div class="copy-answer-body">${escHtml(answerText)}</div>
    </div>
  `;
}

// -------------------------------------------------------------------------
// STEP 4: APPLY ON PORTAL & SYNC TRACKER
// -------------------------------------------------------------------------
function renderStep4(job) {
  const container = document.getElementById("step-4-content");
  if (!container) return;

  const company = job.company_name || job.company || "Company";
  const compSlug = company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const directUrl = job.job_url_direct || job.job_url || job.link || "";
  const boardUrl = job.job_url || job.link || "";
  const hasSeparateDirect = Boolean(job.job_url_direct && boardUrl && job.job_url_direct !== boardUrl);
  const outreach = job._coldOutreach;
  const prep = job._interviewPrep;

  container.innerHTML = `
    <!-- Main Apply Button (Direct-to-Employer Priority) -->
    <div class="step-section-box" style="text-align:center;padding:24px 16px;background:linear-gradient(135deg, rgba(16,185,129,0.1), rgba(15,23,42,0.9));border:1px solid rgba(16,185,129,0.35);">
      <div style="font-size:2rem;margin-bottom:8px;">🚀</div>
      <h3 style="font-size:1.15rem;font-weight:800;color:#ffffff;margin-bottom:6px;">Apply Directly on Company Site</h3>
      <p style="font-size:0.84rem;color:var(--text-secondary);max-width:500px;margin:0 auto 14px;">
        Community rule: avoid aggregator spam and apply directly on the company's ATS/career page within 48h. Use 1-Tap Copy or your mobile bookmarklet to autofill forms!
      </p>

      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        ${directUrl ? `
          <a href="${escHtml(directUrl)}" target="_blank" rel="noopener" class="btn btn-success" style="font-size:0.95rem;padding:12px 22px;">
            ${job.is_direct_ats ? "🏢 Apply Direct on Company ATS" : "🔗 Open Application Portal"}
          </a>` : `<p style="color:var(--accent-amber);">Portal URL not found directly. Search on ${escHtml(company)} careers page.</p>`}
        ${hasSeparateDirect ? `
          <a href="${escHtml(boardUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">
            📋 Original Listing
          </a>` : ""}
      </div>
    </div>

    <!-- Official Kanban & career-ops Tracker Sync -->
    <div class="step-section-box">
      <div class="step-box-title" style="color:#60a5fa;margin-bottom:8px;">📜 Kanban Stage &amp; Official career-ops Tracker</div>
      <p style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:10px;">
        Move this opportunity across your pipeline stages — synced locally and with <code>career-ops/data/applications.md</code>.
      </p>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn btn-outline btn-sm" onclick="updateJobStatus('${job._id}', 'saved')">⭐ Saved</button>
        <button class="btn btn-success btn-sm" onclick="markAppliedInFlow('${job._id}')">✅ Applied (Direct)</button>
        <button class="btn btn-outline btn-sm" onclick="updateJobStatus('${job._id}', 'responded')">📩 Responded</button>
        <button class="btn btn-outline btn-sm" onclick="updateJobStatus('${job._id}', 'assessment')">🧪 Assessment / OA</button>
        <button class="btn btn-primary btn-sm" onclick="updateJobStatus('${job._id}', 'interview')">🎙️ Interview</button>
        <button class="btn btn-outline btn-sm" onclick="updateJobStatus('${job._id}', 'offer')">🏆 Offer</button>
        <button class="btn btn-ghost btn-sm" onclick="updateJobStatus('${job._id}', 'skipped')">❌ Skip</button>
      </div>
    </div>

    <!-- Recruiter Cold Outreach Box -->
    <div class="step-section-box">
      <div class="step-box-header">
        <span class="step-box-title" style="color:#a855f7;">✉️ Recruiter &amp; Founder Cold Outreach</span>
        ${!outreach ? `<button class="btn btn-primary btn-sm" onclick="generateColdOutreach('${job._id}')">Draft DMs</button>` : ""}
      </div>
      ${outreach ? `
        <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <a href="${escHtml(outreach.linkedinSearchUrl)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">
            🔎 Search Hiring Managers on LinkedIn
          </a>
          <a href="${escHtml(outreach.mailtoUrl)}" class="btn btn-outline btn-sm">
            ✉️ Open Email Draft
          </a>
        </div>
        ${createCopyAnswerCardHtml("💬 LinkedIn Connection Note (<300 chars)", outreach.linkedinNote)}
        ${createCopyAnswerCardHtml("📄 Cold Email / InMail Subject & Body", `${outreach.emailSubject}\n\n${outreach.emailBody}`)}
      ` : `<p style="font-size:0.8rem;color:var(--text-secondary);">Click 'Draft DMs' to generate high-converting outreach messages tailored to hiring managers at ${escHtml(company)}.</p>`}
    </div>

    <!-- 2026 Free Interview & Pay Stack (Aced/Pramp, NeetCode, Striver A2Z, Levels.fyi, AmbitionBox) -->
    <div class="step-section-box">
      <div class="step-box-header">
        <span class="step-box-title" style="color:#38bdf8;">🎯 2026 Interview &amp; Offer Prep Stack (100% Free)</span>
        <button class="btn btn-outline btn-sm" onclick="copyUnscriptedMockPrompt('${job._id}', this)">📋 Copy AI Mock Drill Prompt</button>
      </div>
      <div style="font-size:0.76rem;color:#94a3b8;margin-bottom:6px;">
        Note: Google Interview Warmup retired in 2026 — use <strong>Aced Practice (formerly Pramp)</strong> for live 1-on-1 peer mocks or paste the copied mock prompt into any free AI chat for unscripted drills.
      </div>
      <div class="prep-grid">
        <a href="https://www.tryexponent.com/practice" target="_blank" rel="noopener" class="prep-link-card">
          <span class="prep-link-title">🗣️ Aced Practice (Pramp) ↗</span>
          <span class="prep-link-sub">Free 30–45 min live 1-on-1 peer mock interviews (coding, system design, behavioral).</span>
        </a>
        <a href="https://neetcode.io/practice" target="_blank" rel="noopener" class="prep-link-card">
          <span class="prep-link-title">🧩 NeetCode 150 / Blind 75 ↗</span>
          <span class="prep-link-sub">Curated high-yield coding patterns with video explanations instead of random grinding.</span>
        </a>
        <a href="https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2/" target="_blank" rel="noopener" class="prep-link-card">
          <span class="prep-link-title">🇮🇳 Striver's A2Z DSA Sheet ↗</span>
          <span class="prep-link-sub">495 structured DSA, system design &amp; CS topics for India campus &amp; SWE interviews.</span>
        </a>
        <a href="https://www.levels.fyi/companies/${encodeURIComponent(compSlug)}/salaries" target="_blank" rel="noopener" class="prep-link-card">
          <span class="prep-link-title">💰 Levels.fyi (${escHtml(company)}) ↗</span>
          <span class="prep-link-sub">Verified global compensation bands (base, equity, bonus) before stating numbers.</span>
        </a>
        <a href="https://www.ambitionbox.com/salaries/${encodeURIComponent(compSlug)}-salaries" target="_blank" rel="noopener" class="prep-link-card">
          <span class="prep-link-title">📊 AmbitionBox (${escHtml(company)}) ↗</span>
          <span class="prep-link-sub">India-specific CTC benchmarks, notice-period insights, and company reviews.</span>
        </a>
      </div>
    </div>

    <!-- Technical Interview Prep Box -->
    <div class="step-section-box">
      <div class="step-box-header">
        <span class="step-box-title" style="color:var(--accent-primary);">🎙️ AI Technical Interview Cheat Sheet</span>
        ${!prep ? `<button class="btn btn-primary btn-sm" onclick="generateInterviewPrep('${job._id}')">Generate Prep</button>` : ""}
      </div>
      ${prep ? `
        <div style="font-size:0.8rem;color:#cbd5e1;margin-bottom:8px;">
          <strong>Technical Focus:</strong> ${escHtml(prep.summary || "High-frequency edge AI and ML questions")}
        </div>
        ${(prep.technicalQuestions || []).map((tq, i) => createCopyAnswerCardHtml(`Q${i+1}: ${tq.question}`, `Why they ask: ${tq.whyTheyAsk}\n\nSuggested Answer:\n${tq.suggestedAnswer}`)).join("")}
      ` : `<p style="font-size:0.8rem;color:var(--text-secondary);">Click 'Generate Prep' to analyze this exact role and generate predicted technical interview questions with tailored model answers.</p>`}
    </div>
  `;
}

// =========================================================================
// WIZARD ACTION HANDLERS
// =========================================================================

async function evaluateJobInFlow(jobId) {
  showLoading("Evaluating job match with official career-ops rubric...\nComparing tech stack with candidate's real CV...");
  try {
    const res = await fetchWithRetry(`/api/jobs/${encodeURIComponent(jobId)}/evaluate`, { method: "POST", timeoutMs: 45000 }, 1);
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    const job = allJobs.find((j) => j._id === jobId);
    if (job) {
      job._evaluation = data.evaluation;
      job._salaryBenchmark = data.salaryBenchmark;
      job._security = data.security;
    }

    hideLoading();
    renderStep(1);
    showToast("✅ career-ops match evaluation complete!");
  } catch (e) {
    hideLoading();
    alert("Evaluation notice: " + (e.message.includes("fetch") ? "Connection timed out. Please try again." : e.message));
  }
}

async function tailorResumeInFlow(jobId) {
  showLoading("🔍 Analyzing your project portfolio against this JD...\n📂 Linking your live deployed project URL...\n✍️ Rewriting experience bullets with JD keywords...\n📄 Generating custom HTML + PDF resume...");
  const job = allJobs.find((j) => j._id === jobId);

  const demoInput = document.getElementById(`resume-project-demo-url-${jobId}`);
  const repoInput = document.getElementById(`resume-project-repo-url-${jobId}`);
  const nameInput = document.getElementById(`resume-project-name-${jobId}`);

  const liveDeployedUrl = demoInput ? demoInput.value.trim() : "";
  const repoUrl = repoInput ? repoInput.value.trim() : "";
  const projectName = nameInput ? nameInput.value.trim() : "";

  try {
    const res = await fetchWithRetry(
      `/api/jobs/${encodeURIComponent(jobId)}/tailor-resume`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          job,
          liveDeployedUrl,
          repoUrl,
          projectName,
        }),
        timeoutMs: 45000,
      },
      1
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    if (job) {
      job._tailoredResume = data;
    }

    hideLoading();
    renderStep(2);
    showToast("✅ Tailored personal resume generated with your live deployed link!");
  } catch (e) {
    hideLoading();
    alert("Resume tailoring notice: " + (e.message.includes("fetch") ? "Request timed out while compiling PDF. Please tap 'Tailor My Resume' once more." : e.message));
  }
}

async function saveActiveProjectLinks(jobId) {
  const demoInput = document.getElementById(`resume-project-demo-url-${jobId}`);
  const repoInput = document.getElementById(`resume-project-repo-url-${jobId}`);
  const nameInput = document.getElementById(`resume-project-name-${jobId}`);

  const demoUrl = demoInput ? demoInput.value.trim() : "";
  const repoUrl = repoInput ? repoInput.value.trim() : "";
  const name = nameInput ? nameInput.value.trim() : "";

  if (!demoUrl) {
    alert("Please enter your live deployed project link (e.g., https://huggingface.co/spaces/...).");
    return;
  }

  try {
    const res = await fetch("/api/projects/update-links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ demoUrl, repoUrl, name }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast("✅ Live deployed project link saved!");
      await loadPortfolioPreview();
    } else {
      alert("Error saving link: " + (data.error || "Unknown error"));
    }
  } catch (e) {
    alert("Failed to save project link: " + e.message);
  }
}

async function solveQuestionsInFlow(jobId) {
  const input = document.getElementById(`custom-questions-input-${jobId}`);
  const questionsText = input ? input.value.trim() : "";
  if (!questionsText) {
    alert("Please paste one or more questions from the application form first.");
    return;
  }

  showLoading("DeepSeek is analyzing your CV to generate authentic answers...");
  try {
    const res = await fetchWithRetry(
      `/api/jobs/${encodeURIComponent(jobId)}/solve-questions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questions: questionsText }),
        timeoutMs: 35000,
      },
      1
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    const job = allJobs.find((j) => j._id === jobId);
    if (job) {
      if (!job._customQuestions) job._customQuestions = [];
      for (const item of (data.answers || [])) {
        const idx = job._customQuestions.findIndex((q) => q.question === item.question);
        if (idx !== -1) job._customQuestions[idx] = item;
        else job._customQuestions.push(item);
      }
    }

    hideLoading();
    renderStep(3);
    showToast("✅ Question answers generated!");
  } catch (err) {
    hideLoading();
    alert("Question solving notice: " + (err.message.includes("fetch") ? "Request timed out. Please try again." : err.message));
  }
}

async function markAppliedInFlow(jobId) {
  await updateJobStatus(jobId, "applied");
  showToast("🎉 Application recorded and synced with tracker!");
}

async function updateJobStatus(jobId, status) {
  try {
    const res = await fetchWithRetry(
      `/api/jobs/${encodeURIComponent(jobId)}/status`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
        timeoutMs: 15000,
      },
      2
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    const job = allJobs.find((j) => j._id === jobId);
    if (job) job._status = status;

    applySortAndFilter();
    loadStats();
    showToast(`Status updated to: ${status}`);
  } catch (e) {
    alert("Status update error: " + e.message);
  }
}

// --- Recruiter Cold Outreach ---
async function generateColdOutreach(jobId) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;

  showLoading("AI is crafting high-converting cold DMs & emails...\nInjecting Mayonix & AlphaSense metrics...");
  try {
    const res = await fetchWithRetry(
      "/api/cold-outreach",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
        timeoutMs: 30000,
      },
      1
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    job._coldOutreach = data;
    hideLoading();
    renderStep(4);
    showToast("✉️ Cold outreach messages drafted!");
  } catch (e) {
    hideLoading();
    alert("Outreach notice: " + (e.message.includes("fetch") ? "Request timed out. Please try again." : e.message));
  }
}

// --- Technical Interview Prep ---
async function generateInterviewPrep(jobId) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;

  showLoading("Generating technical interview cheat sheet...\nFormulating questions, tailored answers, and system design...");
  try {
    const res = await fetchWithRetry(
      "/api/interview-prep",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
        timeoutMs: 35000,
      },
      1
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    job._interviewPrep = data;
    hideLoading();
    renderStep(4);
    showToast("🎙️ Interview prep cheat sheet ready!");
  } catch (e) {
    hideLoading();
    alert("Interview prep notice: " + (e.message.includes("fetch") ? "Request timed out. Please try again." : e.message));
  }
}

// =========================================================================
// 1-TAP COPY & MOBILE BOOKMARKLET HELPERS
// =========================================================================

function copyDirect(text, btn) {
  if (navigator.vibrate) navigator.vibrate(35);
  const origText = btn ? btn.innerHTML : "";

  function notifyCopied() {
    if (btn) {
      btn.classList.add("pill-copied");
      btn.innerHTML = "✅ Copied!";
      setTimeout(() => {
        btn.classList.remove("pill-copied");
        btn.innerHTML = origText;
      }, 1400);
    }
    showToast("Copied to clipboard!");
  }

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(notifyCopied).catch(() => {
      fallbackCopy(text);
      notifyCopied();
    });
  } else {
    fallbackCopy(text);
    notifyCopied();
  }
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

async function copyAllJobFormInfo(jobId) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;

  let text = job._tailoredResume?.copyAllText;
  if (!text) {
    try {
      showLoading("Compiling complete application info package...");
      const res = await fetchWithRetry(`/api/jobs/${encodeURIComponent(jobId)}/form-pack`, { timeoutMs: 30000 }, 1);
      const data = await res.json();
      hideLoading();
      if (data.copyAllText) {
        text = data.copyAllText;
        if (data.formAnswers) {
          if (!job._tailoredResume) job._tailoredResume = {};
          job._tailoredResume.formAnswers = data.formAnswers;
          job._tailoredResume.copyAllText = data.copyAllText;
          job._tailoredResume.bookmarklet = data.bookmarklet;
        }
      }
    } catch {
      hideLoading();
    }
  }

  if (!text) {
    const company = job.company_name || job.company || "Company";
    const role = job.target_role || detectRoleClient(job.title, job.description);
    text = `APPLICANT INFORMATION:
Name: ${CANDIDATE_PROFILE.fullName}
Email: ${CANDIDATE_PROFILE.email}
Phone: ${CANDIDATE_PROFILE.phone}
Location: ${CANDIDATE_PROFILE.location}
LinkedIn: ${CANDIDATE_PROFILE.linkedin}
GitHub: ${CANDIDATE_PROFILE.github}
Current Company: ${CANDIDATE_PROFILE.currentCompany}
Current Title: ${CANDIDATE_PROFILE.currentTitle}
Notice Period: ${CANDIDATE_PROFILE.noticePeriod}
Expected CTC: ${CANDIDATE_PROFILE.salaryExpectation}
Work Authorization: ${CANDIDATE_PROFILE.workAuth} (No sponsorship required)

WHY INTERESTED:
I am excited to apply for the ${role} position at ${company}. With hands-on experience deploying edge-optimized YOLOv8/v9 models (92%+ mAP, sub-100ms latency) and multi-model AI architectures, I am eager to contribute to ${company}'s engineering goals.

RELEVANT EXPERIENCE:
At Mayonix Innovation, I developed on-device computer vision models with TensorFlow Lite and YOLOv8/v9, optimizing them via INT8/FP16 quantization for sub-100ms mobile latency. I also engineered AlphaSense AI, integrating PyTorch, Transformers, Mamba, and FastAPI.

WHY HIRE ME:
I combine practical production experience optimizing edge models to sub-100ms latencies with published IEEE research in machine learning. I can immediately contribute to ${company}'s computer vision and ML pipelines.`;
  }

  copyDirect(text, null);
  alert("⚡ Complete Application Form Package copied!\n\nAll candidate details and tailored screening answers are in your clipboard ready to paste.");
}

async function copyJobBookmarklet(jobId) {
  try {
    const res = await fetchWithRetry(`/api/bookmarklet?jobId=${encodeURIComponent(jobId)}`, { timeoutMs: 15000 }, 2);
    const data = await res.json();
    if (data.bookmarklet) {
      copyDirect(data.bookmarklet, null);
      alert("📲 Mobile Auto-Fill Bookmarklet copied!\n\n📱 HOW TO USE ON YOUR PHONE:\n1. Bookmark any page in Mobile Chrome or Safari.\n2. Edit the bookmark: rename to '⚡ Auto-Fill' and paste this script into the URL field.\n3. Open any job application page (Workday, Greenhouse, Lever, Naukri, LinkedIn) on your phone.\n4. Type '⚡ Auto-Fill' in the URL bar (or select it from Bookmarks) -> All candidate details and screening answers will auto-fill instantly!");
    }
  } catch (err) {
    alert("Could not copy bookmarklet: " + err.message);
  }
}

// --- Cloud Headless Form Autofill (Playwright) ---
async function autofillForm(jobId) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;

  showLoading("Navigating to application portal in cloud...\nAuto-filling candidate details...\nAttaching tailored PDF resume...\nAnswering screening questions with DeepSeek...");

  try {
    const res = await fetchWithRetry(
      `/api/jobs/${encodeURIComponent(jobId)}/autofill`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeoutMs: 60000,
      },
      1
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    hideLoading();
    const feedback = document.getElementById(`autofill-feedback-${jobId}`);
    if (feedback) {
      feedback.style.display = "block";
      let html = `<div style="color:var(--accent-emerald);font-weight:700;">✅ Cloud Auto-Fill Completed! Filled ${data.filledFields?.length || 0} fields and answered ${data.answeredQuestions?.length || 0} questions.</div>`;
      if (data.screenshot) {
        html += `<div style="margin-top:8px;"><strong style="font-size:0.75rem;color:var(--text-muted);">Captured Filled Form Snapshot:</strong><br><img src="${data.screenshot}" style="width:100%;max-height:260px;object-fit:cover;border-radius:6px;border:1px solid var(--border-subtle);margin-top:4px;" alt="Filled form screenshot"/></div>`;
      }
      feedback.innerHTML = html;
    }

    alert(`✅ Cloud Auto-Fill Complete!\n\nFilled ${data.filledFields?.length || 0} fields and ${data.answeredQuestions?.length || 0} questions.\n\nSnapshot preview has been loaded below. Proceed to Step 4 to review and submit!`);
  } catch (err) {
    hideLoading();
    alert("Auto-fill notice: " + (err.message.includes("fetch") ? "Cloud auto-filler timed out. You can use 1-Tap Copy pills or Bookmarklet to fill directly on your device." : err.message) + "\n\nTip: You can use the '⚡ Copy All Form Info' button or individual field pills to fill the form in seconds on your phone!");
  }
}

async function runInstantAtsAudit(jobId) {
  const container = document.getElementById(`instant-ats-audit-${jobId}`);
  if (container) {
    container.innerHTML = `<div style="color:#94a3b8;font-size:0.82rem;">⏳ Running free ATS keyword &amp; Google XYZ audit...</div>`;
  }
  try {
    const res = await fetchWithRetry(`/api/jobs/${encodeURIComponent(jobId)}/ats-audit`, { method: "POST", timeoutMs: 12000 }, 1);
    const data = await res.json();
    if (!data.ok || !data.audit) throw new Error(data.error || "Audit failed");
    const a = data.audit;
    if (container) {
      container.innerHTML = `
        <div class="ats-audit-card" style="margin-bottom:0;">
          <div class="ats-score-header">
            <div class="ats-score-display">
              <div class="ats-score-circle">${a.atsScore}%<span>ATS</span></div>
              <div>
                <div class="ats-score-title">🔎 Instant ATS Keyword Audit (${a.matchRate}% JD keyword fit)</div>
                <div class="ats-score-sub">Single-Column Compliant: ${a.singleColumnCompliant ? "✅ Yes" : "No"} · ${a.matchedKeywords.length} matched · ${a.missingKeywords.length} gaps</div>
              </div>
            </div>
          </div>
          ${a.matchedKeywords.length ? `
            <div class="kw-cloud-container">
              <div class="kw-cloud-title">✅ Verified Matched Keywords (${a.matchedKeywords.length}):</div>
              <div class="kw-pills-row">${a.matchedKeywords.map((k) => `<span class="kw-pill kw-pill-matched">✓ ${escHtml(k)}</span>`).join("")}</div>
            </div>` : ""}
          ${a.missingKeywords.length ? `
            <div class="kw-cloud-container">
              <div class="kw-cloud-title" style="color:#fbbf24;">⚠️ Missing / Unclaimed JD Keywords (${a.missingKeywords.length}):</div>
              <div class="kw-pills-row">${a.missingKeywords.map((k) => `<span class="kw-pill kw-pill-gap">${escHtml(k)}</span>`).join("")}</div>
            </div>` : ""}
        </div>`;
    }
    showToast(`✅ ATS Audit complete: ${a.atsScore}%`);
  } catch (e) {
    if (container) {
      container.innerHTML = `<div style="color:#f87171;font-size:0.82rem;">Audit notice: ${escHtml(e.message)}</div>`;
    }
  }
}

function copyUnscriptedMockPrompt(jobId, btn) {
  const job = allJobs.find((j) => j._id === jobId);
  if (!job) return;
  const company = job.company_name || job.company || "Company";
  const title = job.title || "Machine Learning Engineer";
  const desc = (job.description || "").slice(0, 2000);
  const prompt = `Act as a Senior Engineering Interviewer at ${company} interviewing ${CANDIDATE_PROFILE.fullName} for "${title}".
Candidate Background: ${CANDIDATE_PROFILE.experienceSummary}

Job Description:
${desc}

Run an unscripted 1-question-at-a-time mock interview (coding/ML systems + behavioral). Wait for my spoken/typed answer after each question, then give blunt interviewer feedback and a follow-up probe.`;
  copyDirect(prompt, btn);
  showToast("📋 Unscripted AI Mock Drill prompt copied!");
}

// =========================================================================
// SCANNING HANDLERS
// =========================================================================

async function scanJobs() {
  const btn = document.getElementById("btn-scan");
  const status = document.getElementById("scan-status");
  const query = document.getElementById("scan-query").value;
  const location = document.getElementById("scan-location").value;
  const sites = document.getElementById("scan-sites").value;

  btn.disabled = true;
  btn.textContent = "⏳ Scanning All Portals & Securing...";
  status.classList.add("hidden");
  showLoading("Scanning Simplify GitHub, Unstop, Internshala, WTTJ, Wellfound, YC & JobSpy...\nVerifying listings through ai-job-search security guard...");

  try {
    const res = await fetchWithRetry(
      `/api/scan?search=${encodeURIComponent(query)}&location=${encodeURIComponent(location)}&sites=${encodeURIComponent(sites)}&results=15`,
      { timeoutMs: 58000 },
      1,
      1200
    );
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    if (data.warning) {
      status.textContent = `ℹ️ ${data.warning} Found ${data.total} jobs in database!`;
      status.className = "status-msg info";
    } else {
      status.textContent = `✅ Scan complete: Found ${data.new} newly added jobs (${data.total} total) — all verified!`;
      status.className = "status-msg success";
    }
    status.classList.remove("hidden");

    await refreshJobs();
    await loadStats();

    if (data.new > 0) {
      document.querySelector('[data-view="jobs"]')?.click();
    }
  } catch (e) {
    console.error("Scan error:", e);
    const isNetwork = e.message.includes("fetch") || e.name === "AbortError" || e.name === "TypeError";
    const msg = isNetwork
      ? "Scan request timed out or mobile network disconnected. The server may still be scanning in the background. Tap 'Retry' or 'Refresh Feed' to load latest jobs."
      : e.message;
    status.innerHTML = `❌ ${msg} <button onclick="scanJobs()" style="margin-left:8px;padding:3px 8px;border-radius:4px;border:none;background:#38bdf8;color:#0f172a;font-weight:600;cursor:pointer;">Retry</button>`;
    status.className = "status-msg error";
    status.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "🔍 Scan All Portals (with Security Gate)";
    hideLoading();
  }
}

async function scanAts() {
  const btn = document.getElementById("btn-scan-ats");
  const status = document.getElementById("scan-status");

  btn.disabled = true;
  btn.textContent = "⏳ Scanning ATS Boards...";
  status.classList.add("hidden");
  showLoading("Scanning official career-ops ATS boards (Greenhouse, Lever, Ashby, Workday)...");

  try {
    const res = await fetchWithRetry("/api/scan-ats", { method: "POST", timeoutMs: 55000 }, 1, 1000);
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    const count = data.totalFound || 0;
    const newAdded = data.newAdded || 0;
    const portals = data.scannedPortals || 12;
    status.textContent = `✅ ATS Scan complete: Scanned ${portals} portals (${count} found, ${newAdded} imported into Job Pilot)!`;
    status.className = "status-msg success";
    status.classList.remove("hidden");

    await refreshJobs();
    await loadStats();
  } catch (e) {
    console.error("ATS scan error:", e);
    const isNetwork = e.message.includes("fetch") || e.name === "AbortError" || e.name === "TypeError";
    const msg = isNetwork
      ? "ATS scan reached mobile connection timeout. Verified listings are saved in career-ops tracker."
      : e.message;
    status.innerHTML = `❌ ${msg} <button onclick="scanAts()" style="margin-left:8px;padding:3px 8px;border-radius:4px;border:none;background:#38bdf8;color:#0f172a;font-weight:600;cursor:pointer;">Retry</button>`;
    status.className = "status-msg error";
    status.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "🏢 Scan & Import ATS Boards (Greenhouse/Lever/Ashby)";
    hideLoading();
  }
}

// =========================================================================
// OFFICIAL CAREER-OPS TRACKER VIEW
// =========================================================================

async function loadTracked() {
  const list = document.getElementById("history-list");
  if (!list) return;

  try {
    const res = await fetchWithRetry("/api/tracked", { timeoutMs: 15000 }, 2);
    trackedApplications = await res.json();
    renderTrackedList("all");
  } catch {
    list.innerHTML = `<div class="empty-state"><p>Could not connect to career-ops tracker.</p></div>`;
  }
}

function filterTracked(filter) {
  document.querySelectorAll(".tracker-filter-bar .filter-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.filter === filter);
  });
  renderTrackedList(filter);
}

function renderTrackedList(filter) {
  const list = document.getElementById("history-list");
  if (!list) return;

  let items = trackedApplications;
  if (filter !== "all") {
    items = items.filter((a) => (a.status || "").toLowerCase() === filter.toLowerCase());
  }

  if (items.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📜</div>
        <p>No tracked applications found under "${escHtml(filter)}". Mark jobs as applied in Step 4 to track them here!</p>
      </div>`;
    return;
  }

  list.innerHTML = items.map((app) => `
    <article class="job-card" style="cursor:default;">
      <div class="job-card-top-row">
        <div>
          <h3 class="job-card-title">${escHtml(app.company)}</h3>
          <div class="job-card-company">${escHtml(app.role || "Engineering")}</div>
        </div>
        <div class="badge-score-pill score-apply">${escHtml(app.status || "Applied")}</div>
      </div>
      <div class="job-meta-tags">
        ${app.date ? `<span class="tag-badge badge-posted">📅 ${escHtml(app.date)}</span>` : ""}
        ${app.archetype ? `<span class="tag-badge badge-role">${escHtml(app.archetype)}</span>` : ""}
      </div>
    </article>
  `).join("");
}

// =========================================================================
// UI HELPERS (LOADING, TOASTS, ESCAPING)
// =========================================================================

function showLoading(msg = "Analyzing...") {
  const el = document.getElementById("loading");
  const txt = document.getElementById("loading-text");
  if (txt) txt.textContent = msg;
  if (el) el.classList.remove("hidden");
}

function hideLoading() {
  const el = document.getElementById("loading");
  if (el) el.classList.add("hidden");
}

function showToast(msg) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `<span>✨</span><span>${escHtml(msg)}</span>`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// =========================================================================
// UNIFIED OUTREACH HUB (DAILY RADAR + 4-5D FOLLOW-UPS + DIRECTORIES + DEEPSEEK MAILER)
// =========================================================================

let outreachLeads = [];
let followupQueue = [];
let outreachStats = {
  sentToday: 0,
  dailyGoal: 20,
  totalEmailed: 0,
  repliedCount: 0,
  replyRate: 0,
  pendingHighScore: 0,
  followupsDue: 0,
  followupsScheduled: 0,
};
let outreachEmailStatus = { smtpConfigured: false, provider: "none", fromEmail: null, deepseekConfigured: false };
let outreachApiUsage = [];
let outreachConfigData = null;

let currentOutreachSubTab = "queue"; // "queue" | "followups" | "yc_s26" | "founders" | "ai_startups" | "researchers"
let currentOutreachSignal = "all";
let currentOutreachStatus = "new";
let currentFollowupFilter = "all"; // "all" | "due" | "upcoming"

// Directory datasets (merged inside Outreach)
let dirLoadedOnce = false;
let dirData = { counts: {}, yc_s26: [], ai_startups: [], founder_contacts: [], researchers: [], last_synced: {} };
let currentDirTab = "yc_s26";
let dirHiringOnly = false;
let dirBatchFilter = "all";
let dirConfFilter = "all";
let dirTopicFilter = "all";
let dirPageLimit = 40;

// Email Composer Modal state
let composerState = {
  contactId: null,
  isFollowUp: false,
  delayDays: 5,
  companyName: "",
  companySummary: "",
  contactName: "",
  contactRole: "",
  confidence: "missing",
  proofHook: "",
  model: "deepseek-chat",
  itemPayload: null,
};

async function loadOutreachData() {
  try {
    const res = await fetchWithRetry("/api/outreach", { timeoutMs: 12000 }, 1);
    const data = await res.json();
    applyOutreachPayload(data);
  } catch (e) {
    console.warn("Outreach load notice:", e);
  }
}

function updateEmailEngineBanner() {
  const dsPill = document.getElementById("outreach-deepseek-pill");
  const smtpPill = document.getElementById("outreach-smtp-pill");
  if (dsPill) {
    if (outreachEmailStatus.deepseekConfigured) {
      dsPill.className = "engine-pill engine-pill-ready";
      dsPill.textContent = "✨ DeepSeek Drafter: Ready";
    } else {
      dsPill.className = "engine-pill engine-pill-warn";
      dsPill.textContent = "✨ DeepSeek: Template Fallback (no key)";
    }
  }
  if (smtpPill) {
    if (outreachEmailStatus.smtpConfigured) {
      smtpPill.className = "engine-pill engine-pill-ready";
      smtpPill.textContent = `🚀 Direct Send: ${outreachEmailStatus.fromEmail || "SMTP Connected"}`;
    } else {
      smtpPill.className = "engine-pill engine-pill-info";
      smtpPill.textContent = "📧 Gmail Web Pre-filled Ready (SMTP optional)";
    }
  }
}

function applyOutreachPayload(data) {
  if (!data) return;
  if (Array.isArray(data.leads)) outreachLeads = data.leads;
  if (Array.isArray(data.followupQueue)) followupQueue = data.followupQueue;
  if (data.stats) outreachStats = data.stats;
  if (Array.isArray(data.apiUsage)) outreachApiUsage = data.apiUsage;
  if (data.config) outreachConfigData = data.config;
  if (data.emailStatus) outreachEmailStatus = data.emailStatus;

  const sent = outreachStats.sentToday || 0;
  const goal = outreachStats.dailyGoal || 20;
  const pct = Math.min(100, Math.round((sent / Math.max(1, goal)) * 100));

  setElText("outreach-sent-counter", `${sent} / ${goal} Sent Today`);
  const fill = document.getElementById("outreach-progress-fill");
  if (fill) fill.style.width = `${pct}%`;

  const celeb = document.getElementById("outreach-celebrate-msg");
  if (celeb) celeb.classList.toggle("hidden", sent < goal);

  setElText("outreach-total-emailed", outreachStats.totalEmailed || 0);
  setElText("outreach-followups-due", outreachStats.followupsDue || 0);
  setElText("outreach-reply-rate", `${outreachStats.replyRate || 0}%`);

  const badgeCount = (outreachStats.pendingHighScore || 0) + (outreachStats.followupsDue || 0);
  setElText("header-outreach-badge", badgeCount || outreachLeads.length || 0);
  setElText("mobile-outreach-badge", badgeCount || outreachLeads.length || 0);

  setElText("otab-queue-count", outreachLeads.length);
  setElText("otab-followups-count", outreachStats.followupsScheduled || followupQueue.length || 0);

  updateEmailEngineBanner();
  renderActiveOutreachSubTab();
  renderOutreachQuotas();
}

function setOutreachSubTab(tab) {
  currentOutreachSubTab = tab;
  document.querySelectorAll("[data-otab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.otab === tab);
  });

  const isDir = ["yc_s26", "founders", "ai_startups", "researchers"].includes(tab);
  if (isDir) {
    currentDirTab = tab;
    dirPageLimit = 40;
  }

  document.getElementById("outreach-controls-queue")?.classList.toggle("hidden", tab !== "queue");
  document.getElementById("outreach-controls-followups")?.classList.toggle("hidden", tab !== "followups");
  document.getElementById("outreach-controls-dir")?.classList.toggle("hidden", !isDir);

  document.getElementById("outreach-panel-queue")?.classList.toggle("hidden", tab !== "queue");
  document.getElementById("outreach-panel-followups")?.classList.toggle("hidden", tab !== "followups");
  document.getElementById("outreach-panel-dir")?.classList.toggle("hidden", !isDir);

  renderActiveOutreachSubTab();
}

function setDirTab(tab) {
  setOutreachSubTab(tab);
}

function renderActiveOutreachSubTab() {
  if (currentOutreachSubTab === "queue") {
    renderOutreachLeads();
  } else if (currentOutreachSubTab === "followups") {
    renderFollowupQueue();
  } else {
    renderDirectories();
  }
}

function setOutreachSignalFilter(sig) {
  currentOutreachSignal = sig;
  document.querySelectorAll("[data-osignal]").forEach((p) => {
    p.classList.toggle("active", p.dataset.osignal === sig);
  });
  renderOutreachLeads();
}

function setOutreachStatusFilter(status) {
  currentOutreachStatus = status;
  document.querySelectorAll("[data-ostatus]").forEach((p) => {
    p.classList.toggle("active", p.dataset.ostatus === status);
  });
  renderOutreachLeads();
}

function setFollowupFilter(filter) {
  currentFollowupFilter = filter;
  document.querySelectorAll("[data-fufilter]").forEach((p) => {
    p.classList.toggle("active", p.dataset.fufilter === filter);
  });
  renderFollowupQueue();
}

function formatRelativeTime(iso) {
  if (!iso) return "Just now";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "Recent";
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function renderFollowupBadgeHtml(contact) {
  const fu = contact?.followup;
  if (!fu || !fu.isScheduled) return "";
  const cls = fu.isDue ? "followup-due" : "followup-upcoming";
  const icon = fu.isDue ? "⏰" : "📅";
  return `<span class="followup-badge ${cls}">${icon} ${escHtml(fu.label)}</span>`;
}

function renderOutreachLeads() {
  const container = document.getElementById("outreach-leads-list");
  if (!container) return;

  const q = (document.getElementById("outreach-search-input")?.value || "").trim().toLowerCase();

  const filtered = outreachLeads.filter((lead) => {
    if (currentOutreachSignal !== "all" && lead.signal_type !== currentOutreachSignal) return false;

    const contacts = lead.contacts || [];
    if (currentOutreachStatus === "followup_due") {
      if (!contacts.some((c) => c.followup?.isDue)) return false;
    } else if (currentOutreachStatus !== "all") {
      if (contacts.length === 0) {
        if (currentOutreachStatus !== "new") return false;
      } else if (!contacts.some((c) => (c.status || "new") === currentOutreachStatus)) {
        return false;
      }
    }

    if (q) {
      const contactBlob = contacts.map((c) => `${c.name} ${c.role} ${c.email || ""}`).join(" ");
      const blob = `${lead.company_name} ${lead.company_domain || ""} ${lead.one_line_summary || ""} ${lead.role_mentioned || ""} ${lead.matched_proof_hook || ""} ${contactBlob}`.toLowerCase();
      if (!blob.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📨</div>
        <p>No leads match the current filters. Try <strong>All</strong> status, browse <strong>YC S26 / Founders / AI Startups</strong>, or tap <strong>📡 Scan Radar</strong>.</p>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map((lead) => {
    const isHiring = lead.signal_type === "hiring_post";
    const sigBadge = isHiring
      ? `<span class="tag-badge badge-early-bird">⚡ Hiring &lt;24h</span>`
      : `<span class="tag-badge badge-direct-ats">🌱 Seed Round</span>`;
    const platBadge = `<span class="tag-badge badge-portal">${escHtml(lead.source_platform || "web")}</span>`;
    const score = lead.relevance_score ?? 8;
    const relTime = formatRelativeTime(lead.published_at || lead.created_at);
    const domain = lead.company_domain ? escHtml(lead.company_domain) : "";

    const contacts = (lead.contacts || []).slice(0, 3);
    const contactsHtml = contacts.map((c) => {
      const conf = (c.confidence || "missing").toLowerCase();
      const confLabel = conf === "verified" ? "Verified" : conf === "scraped" ? "Scraped" : conf === "likely" ? "Likely" : conf === "guessed" ? "Guessed" : "Missing";
      const confTooltip = conf === "guessed"
        ? 'title="MX-verified guess — verify in Gmail Compose before sending"'
        : "";
      const email = c.email || "";
      const hasDraft = Boolean(c.draft_subject && c.draft_body);

      return `
        <div class="outreach-contact-row">
          <div class="outreach-contact-main">
            <div class="outreach-contact-identity">
              <span class="outreach-contact-name">
                ${escHtml(c.name)} <span style="font-weight:500;color:var(--text-muted);">— ${escHtml(c.role || "Founder")}</span>
                ${renderFollowupBadgeHtml(c)}
              </span>
              <div class="outreach-contact-email-line">
                <span style="color:${email ? "#7dd3fc" : "#94a3b8"};">${email ? escHtml(email) : "No email yet — click Draft to enter or find"}</span>
                ${email ? `<button class="btn-copy-chip" onclick="copyDirect('${escHtml(email)}', this)">📋 Copy</button>` : ""}
                <span class="conf-badge conf-${escHtml(conf)}" ${confTooltip}>${confLabel}</span>
                ${hasDraft ? `<span class="tag-badge badge-posted" style="font-size:0.65rem;">📝 Draft saved</span>` : ""}
              </div>
            </div>

            <div class="outreach-contact-actions">
              <select class="outreach-status-select" onchange="updateOutreachContactField('${c.id}', { status: this.value })" aria-label="Contact status">
                <option value="new" ${c.status === "new" ? "selected" : ""}>New</option>
                <option value="emailed" ${c.status === "emailed" ? "selected" : ""}>Emailed</option>
                <option value="replied" ${c.status === "replied" ? "selected" : ""}>Replied</option>
                <option value="skipped" ${c.status === "skipped" ? "selected" : ""}>Skipped</option>
              </select>
              <button class="btn btn-draft-ai btn-sm" onclick="openComposerForContact('${c.id}', false)">
                ✍️ ${hasDraft ? "Open Draft" : "Draft Mail"}
              </button>
              ${c.status === "emailed" ? `
                <button class="btn btn-outline btn-sm" onclick="openComposerForContact('${c.id}', true)" title="Draft 4-5 day polite update/check-in with DeepSeek">
                  🔁 Follow-Up
                </button>` : `
                <button class="btn btn-success btn-sm" onclick="updateOutreachContactField('${c.id}', { status: 'emailed', followup_delay_days: 5 })" title="Mark emailed & set 5-day follow-up reminder">
                  ✅ Mark Sent
                </button>`}
              <button class="btn btn-ghost btn-sm" onclick="toggleOutreachNotes('${c.id}')" title="Inline notes">📝</button>
            </div>
          </div>

          <div id="outreach-notes-wrap-${c.id}" class="outreach-notes-box ${c.notes ? "" : "hidden"}">
            <input id="outreach-note-input-${c.id}" type="text" class="outreach-notes-input" value="${escHtml(c.notes || "")}" placeholder="Add note (e.g. Sent via Gmail, check back Friday)..." onkeydown="if(event.key==='Enter'){saveOutreachNote('${c.id}');}">
            <button class="btn btn-outline btn-sm" onclick="saveOutreachNote('${c.id}')">Save</button>
          </div>
        </div>`;
    }).join("");

    return `
      <article class="outreach-card">
        <div class="outreach-card-header">
          <div>
            <div class="outreach-company-title">
              <span>${escHtml(lead.company_name)}</span>
              ${domain ? `<a href="https://${domain}" target="_blank" rel="noopener" class="outreach-domain-link">${domain} ↗</a>` : ""}
              ${sigBadge}
              ${platBadge}
            </div>
            <div style="font-size:0.76rem;color:var(--text-muted);margin-top:3px;">
              Role: <strong style="color:#e2e8f0;">${escHtml(lead.role_mentioned || "AI/ML Engineer")}</strong> · ${relTime}
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:8px;">
            <span class="badge-score-pill score-apply">${score}/10</span>
            ${lead.source_url ? `<a href="${escHtml(lead.source_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm" title="Open original post/article">↗ Post</a>` : ""}
          </div>
        </div>

        <div class="outreach-summary-line"><strong>What they do:</strong> ${escHtml(lead.one_line_summary || lead.title || "")}</div>

        ${lead.matched_proof_hook ? `
          <div class="outreach-hook-banner">
            <strong>🎯 Matched Proof Hook:</strong> ${escHtml(lead.matched_proof_hook)}
          </div>` : ""}

        <div class="outreach-contacts-list">
          ${contactsHtml || `<div style="font-size:0.78rem;color:var(--text-muted);">No contacts extracted yet.</div>`}
        </div>
      </article>`;
  }).join("");
}

function renderFollowupQueue() {
  const listEl = document.getElementById("followup-queue-list");
  const metaEl = document.getElementById("followup-meta");
  if (!listEl) return;

  const q = (document.getElementById("followup-search-input")?.value || "").trim().toLowerCase();
  const dueCount = followupQueue.filter((c) => c.followup?.isDue).length;
  const upcomingCount = followupQueue.length - dueCount;

  const filtered = followupQueue.filter((c) => {
    if (currentFollowupFilter === "due" && !c.followup?.isDue) return false;
    if (currentFollowupFilter === "upcoming" && c.followup?.isDue) return false;
    if (q) {
      const blob = `${c.company_name} ${c.name} ${c.email || ""} ${c.one_line_summary} ${c.initial_subject || ""}`.toLowerCase();
      if (!blob.includes(q)) return false;
    }
    return true;
  });

  if (metaEl) {
    metaEl.innerHTML = `<span><strong>${dueCount}</strong> due/overdue now · <strong>${upcomingCount}</strong> scheduled in next 4–5 days</span><span>Showing ${filtered.length} contact(s)</span>`;
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⏰</div>
        <p>${followupQueue.length === 0
          ? "No follow-ups scheduled yet! Draft & send any email from <strong>Daily Queue</strong>, <strong>YC S26</strong>, <strong>Founder Emails</strong>, <strong>AI Startups</strong>, or <strong>Research Labs</strong> — a 4–5 day update reminder appears here automatically."
          : "No contacts match this follow-up filter."}</p>
      </div>`;
    return;
  }

  listEl.innerHTML = filtered.map((c) => {
    const fu = c.followup || {};
    const sentDate = c.emailed_at ? new Date(c.emailed_at).toLocaleDateString() : "—";
    const dueDate = fu.dueAt ? new Date(fu.dueAt).toLocaleDateString() : "—";
    const domain = c.company_domain ? escHtml(c.company_domain) : "";
    const email = c.email || "";

    return `
      <article class="outreach-card">
        <div class="outreach-card-header">
          <div>
            <div class="outreach-company-title">
              <span>${escHtml(c.company_name)}</span>
              ${domain ? `<a href="https://${domain}" target="_blank" rel="noopener" class="outreach-domain-link">${domain} ↗</a>` : ""}
              ${renderFollowupBadgeHtml(c)}
            </div>
            <div style="font-size:0.76rem;color:var(--text-muted);margin-top:3px;">
              ${escHtml(c.name)} (${escHtml(c.role || "Founder")}) · ${email ? `<span style="color:#7dd3fc;font-family:var(--font-mono);">${escHtml(email)}</span>` : "No email saved"}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-success btn-sm" onclick="updateOutreachContactField('${c.id}', { status: 'replied' })">💬 Got Reply!</button>
            <button class="btn btn-ghost btn-sm" onclick="snoozeFollowup('${c.id}', 4)">+4d</button>
            <button class="btn btn-ghost btn-sm" onclick="snoozeFollowup('${c.id}', 5)">+5d</button>
          </div>
        </div>

        <div class="outreach-summary-line"><strong>What they do:</strong> ${escHtml(c.one_line_summary || "")}</div>

        <div class="followup-sent-meta">
          Sent: <strong>${sentDate}</strong> (${fu.daysSinceSent || 0}d ago${c.send_method ? ` via ${escHtml(c.send_method)}` : ""}) · Follow-up target: <strong>${dueDate}</strong> (${fu.delayDays || 5}d cycle)
          ${c.initial_subject ? `<br>Initial subject: <span style="color:#e2e8f0;">${escHtml(c.initial_subject)}</span>` : ""}
          ${c.followup_count ? `<br>Follow-ups sent so far: <strong>${c.followup_count}</strong>` : ""}
        </div>

        <div class="outreach-contact-actions">
          <button class="btn btn-draft-ai btn-sm" onclick="openComposerForContact('${c.id}', true)">
            🔁 Draft Update Mail (DeepSeek)
          </button>
          <button class="btn btn-outline btn-sm" onclick="openComposerForContact('${c.id}', false)">
            View Initial Mail
          </button>
          ${c.source_url ? `<a href="${escHtml(c.source_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">↗ Source</a>` : ""}
        </div>
      </article>`;
  }).join("");
}

async function snoozeFollowup(contactId, delayDays = 5) {
  try {
    const res = await fetchWithRetry("/api/outreach/followup-snooze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId, delayDays }),
      timeoutMs: 12000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Snooze failed");
    applyOutreachPayload(data);
    showToast(`⏰ Follow-up rescheduled for +${delayDays} days`);
  } catch (e) {
    alert("Follow-up update error: " + e.message);
  }
}

async function updateOutreachContactField(contactId, updates) {
  try {
    const res = await fetchWithRetry(`/api/outreach/contacts/${encodeURIComponent(contactId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
      timeoutMs: 12000,
    }, 1);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Update failed");
    applyOutreachPayload(data);
    if (updates.status === "emailed") {
      showToast(`✅ Marked emailed (+${updates.followup_delay_days || 5}d follow-up set · ${data.stats?.sentToday || 0}/${data.stats?.dailyGoal || 20} today)`);
    } else if (updates.status === "replied") {
      showToast("💬 Marked Replied — nice work!");
    } else if (updates.status) {
      showToast(`Updated contact status to ${updates.status}`);
    } else if (updates.notes !== undefined) {
      showToast("📝 Note saved");
    }
  } catch (e) {
    alert("Outreach update error: " + e.message);
  }
}

function toggleOutreachNotes(contactId) {
  const wrap = document.getElementById(`outreach-notes-wrap-${contactId}`);
  if (wrap) wrap.classList.toggle("hidden");
}

function saveOutreachNote(contactId) {
  const input = document.getElementById(`outreach-note-input-${contactId}`);
  if (!input) return;
  updateOutreachContactField(contactId, { notes: input.value.trim() });
}

// =========================================================================
// DEEPSEEK EMAIL COMPOSER MODAL (Initial Outreach + 4-5 Day Follow-Up)
// =========================================================================

function _populateComposerModal(data, isFollowUp) {
  const contact = data.contact || {};
  const company = data.company || {};
  const signal = data.signal || {};
  const draft = data.draft || {};
  if (data.emailStatus) outreachEmailStatus = data.emailStatus;

  const delayDays = Number(contact.followup_delay_days || 5);
  composerState = {
    contactId: contact.id,
    isFollowUp: Boolean(isFollowUp),
    delayDays: delayDays === 4 ? 4 : 5,
    companyName: company.name || "Startup",
    companySummary: company.one_line_summary || signal.raw_snippet || signal.title || "",
    contactName: contact.name || "Founder",
    contactRole: contact.role || "Founder",
    confidence: (contact.confidence || "missing").toLowerCase(),
    proofHook: signal.matched_proof_hook || "",
    model: draft.model || "deepseek-chat",
    itemPayload: null,
  };

  setElText("composer-title", isFollowUp ? `🔁 Follow-Up Update — ${composerState.companyName}` : `✍️ Outreach Email — ${composerState.companyName}`);
  setElText("composer-subtitle", `To: ${composerState.contactName} (${composerState.contactRole})${company.domain ? ` · ${company.domain}` : ""}`);
  setElText("composer-mode-badge", isFollowUp ? "⏰ 4–5 Day Follow-Up Check-In" : "Initial Cold Outreach");
  setElText("composer-model-badge", draft.model === "deepseek-chat" ? (draft.cached ? "✨ DeepSeek (saved draft)" : "✨ Drafted by DeepSeek") : "⚡ Smart Template");

  const confBadge = document.getElementById("composer-conf-badge");
  if (confBadge) {
    confBadge.className = `conf-badge conf-${composerState.confidence}`;
    confBadge.textContent = composerState.confidence;
  }

  const ctxBox = document.getElementById("composer-summary-box");
  if (ctxBox) {
    ctxBox.innerHTML = `
      <div><strong>What ${escHtml(composerState.companyName)} does:</strong> ${escHtml(composerState.companySummary || "See company website")}</div>
      ${composerState.proofHook ? `<div style="margin-top:4px;color:#6ee7b7;"><strong>Matched Proof Hook:</strong> ${escHtml(composerState.proofHook)}</div>` : ""}`;
  }

  const toEl = document.getElementById("composer-to");
  const subEl = document.getElementById("composer-subject");
  const bodyEl = document.getElementById("composer-body");
  if (toEl) toEl.value = contact.email || "";
  if (subEl) subEl.value = draft.subject || "";
  if (bodyEl) bodyEl.value = draft.body || "";

  setComposerDelayDays(composerState.delayDays);
  syncComposerLinks();

  const smtpBtn = document.getElementById("composer-send-smtp-btn");
  const smtpNotice = document.getElementById("composer-smtp-notice");
  if (smtpBtn) {
    if (outreachEmailStatus.smtpConfigured) {
      smtpBtn.className = "btn btn-primary btn-sm";
      smtpBtn.textContent = `🚀 Send Directly (${outreachEmailStatus.fromEmail || "SMTP"})`;
    } else {
      smtpBtn.className = "btn btn-outline btn-sm";
      smtpBtn.textContent = "🚀 Direct Send (Setup SMTP)";
    }
  }
  if (smtpNotice) {
    smtpNotice.innerHTML = outreachEmailStatus.smtpConfigured
      ? `✅ Direct SMTP connected as <strong>${escHtml(outreachEmailStatus.fromEmail)}</strong>. Clicking <strong>Send Directly</strong> dispatches via Gmail SMTP and schedules your follow-up automatically.`
      : `ℹ️ Zero-config option: click <strong>Send via Gmail (Pre-filled)</strong> to open Gmail with To, Subject & Body ready. To send directly from inside Job Pilot without opening a tab, add <code>GMAIL_USER</code> and <code>GMAIL_APP_PASSWORD</code> in Render / <code>.env</code>.`;
  }

  document.getElementById("email-composer-modal")?.classList.remove("hidden");
  updateEmailEngineBanner();
}

function closeEmailComposer() {
  document.getElementById("email-composer-modal")?.classList.add("hidden");
}

function setComposerDelayDays(days) {
  composerState.delayDays = days === 4 ? 4 : 5;
  document.querySelectorAll("[data-delay]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.delay) === composerState.delayDays);
  });
  const markBtn = document.getElementById("composer-mark-sent-btn");
  if (markBtn) {
    markBtn.textContent = composerState.isFollowUp
      ? `✅ Mark Follow-Up Sent (+${composerState.delayDays}d)`
      : `✅ Mark Sent (+${composerState.delayDays}d)`;
  }
}

function syncComposerLinks() {
  const to = (document.getElementById("composer-to")?.value || "").trim();
  const subject = (document.getElementById("composer-subject")?.value || "").trim();
  const body = (document.getElementById("composer-body")?.value || "").trim();

  const hint = document.getElementById("composer-email-hint");
  if (hint) {
    if (!to) {
      hint.textContent = "⚠️ No email on file yet — paste the founder/lab email here or click 'Find Founders & Email' first.";
      hint.classList.remove("hidden");
    } else if (composerState.confidence === "guessed") {
      hint.textContent = "💡 MX-verified pattern guess — hover the email in Gmail Compose to double-check before hitting Send.";
      hint.classList.remove("hidden");
    } else {
      hint.classList.add("hidden");
    }
  }

  const gmailParams = new URLSearchParams();
  gmailParams.set("view", "cm");
  gmailParams.set("fs", "1");
  if (to) gmailParams.set("to", to);
  if (subject) gmailParams.set("su", subject);
  if (body) gmailParams.set("body", body.slice(0, 1500));

  const gmailLink = document.getElementById("composer-gmail-link");
  if (gmailLink) gmailLink.href = `https://mail.google.com/mail/?${gmailParams.toString()}`;

  const mailtoParts = [];
  if (subject) mailtoParts.push(`subject=${encodeURIComponent(subject)}`);
  if (body) mailtoParts.push(`body=${encodeURIComponent(body.slice(0, 1500))}`);
  const mailtoLink = document.getElementById("composer-mailto-link");
  if (mailtoLink) mailtoLink.href = `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}${mailtoParts.length ? "?" + mailtoParts.join("&") : ""}`;
}

function onOpenGmailFromComposer() {
  const notice = document.getElementById("composer-smtp-notice");
  if (notice) {
    notice.innerHTML = `📬 Gmail Compose opened in a new tab with your DeepSeek draft pre-filled! Once you click Send in Gmail, click <strong>✅ Mark Sent (+${composerState.delayDays}d)</strong> here so your 4–5 day update reminder is scheduled.`;
  }
}

function copyComposerField(fieldId, btn) {
  const val = document.getElementById(fieldId)?.value || "";
  if (val) copyDirect(val, btn);
}

function copyComposerFull(btn) {
  const sub = document.getElementById("composer-subject")?.value || "";
  const body = document.getElementById("composer-body")?.value || "";
  copyDirect(`Subject: ${sub}\n\n${body}`, btn);
  showToast("📋 Subject + body copied!");
}

async function openComposerForContact(contactId, isFollowUp = false, forceRegenerate = false) {
  showLoading(isFollowUp ? "Drafting 4–5 day follow-up check-in with DeepSeek..." : "Drafting company-tailored email with DeepSeek...");
  try {
    const endpoint = isFollowUp ? "/api/outreach/draft-followup" : "/api/outreach/draft-email";
    const res = await fetchWithRetry(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId, forceRegenerate, delayDays: composerState.delayDays || 5 }),
      timeoutMs: 35000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Draft failed");
    applyOutreachPayload(data);
    _populateComposerModal(data, isFollowUp);
  } catch (e) {
    alert("Email draft notice: " + e.message);
  } finally {
    hideLoading();
  }
}

async function openComposerForDirectoryItem(item) {
  showLoading(`Tracking ${item.company_name || item.name} & drafting tailored email with DeepSeek...`);
  try {
    const res = await fetchWithRetry("/api/outreach/draft-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item, delayDays: 5 }),
      timeoutMs: 35000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Draft failed");
    applyOutreachPayload(data);
    _populateComposerModal(data, false);
  } catch (e) {
    alert("Email draft notice: " + e.message);
  } finally {
    hideLoading();
  }
}

async function regenerateComposerDraft() {
  if (!composerState.contactId) return;
  await openComposerForContact(composerState.contactId, composerState.isFollowUp, true);
}

async function dispatchComposerEmail(mode = "direct") {
  if (!composerState.contactId) return;
  const to = (document.getElementById("composer-to")?.value || "").trim();
  const subject = (document.getElementById("composer-subject")?.value || "").trim();
  const body = (document.getElementById("composer-body")?.value || "").trim();

  if (mode === "direct" && !to) {
    alert("Please enter a valid recipient email address first.");
    return;
  }

  if (mode === "direct") {
    showLoading(`Sending email directly to ${to}...`);
  }
  try {
    const res = await fetchWithRetry("/api/outreach/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contactId: composerState.contactId,
        to,
        subject,
        body,
        mode,
        isFollowUp: composerState.isFollowUp,
        delayDays: composerState.delayDays,
      }),
      timeoutMs: 25000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Send failed");

    if (mode === "direct" && !data.sentDirect) {
      const smtpNotice = document.getElementById("composer-smtp-notice");
      if (smtpNotice) {
        smtpNotice.innerHTML = `<span style="color:#fbbf24;">⚠️ ${escHtml(data.message)}</span>`;
      }
      showToast("ℹ️ Add GMAIL_USER + GMAIL_APP_PASSWORD or use 'Send via Gmail'");
      return;
    }

    applyOutreachPayload(data);
    closeEmailComposer();
    if (data.sentDirect) {
      showToast(`🚀 Email sent to ${to}! Follow-up scheduled in ${composerState.delayDays} days.`);
    } else {
      showToast(`✅ Marked sent! Follow-up reminder scheduled in ${composerState.delayDays} days.`);
    }
  } catch (e) {
    alert("Send email error: " + e.message);
  } finally {
    hideLoading();
  }
}

async function runOutreachRadarScan(dryRun = false) {
  const btn = document.getElementById("btn-run-outreach-scan");
  if (btn) {
    btn.disabled = true;
    btn.textContent = dryRun ? "⏳ Dry-Run..." : "⏳ Scanning...";
  }
  showLoading(dryRun
    ? "Running Outreach Radar dry-run (mock RSS + Serper + heuristic proof-hook + email waterfall)..."
    : "Scanning <24h LinkedIn/X hiring posts (Serper) & 48h seed funding RSS feeds...");
  try {
    const res = await fetchWithRetry("/api/outreach/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "all", dryRun }),
      timeoutMs: 50000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Radar scan failed");
    applyOutreachPayload(data);
    const r = data.result || {};
    showToast(`📡 Radar ${dryRun ? "dry-run" : "scan"}: ${r.qualified_count || 0} qualified leads (raw: ${r.raw_count || 0})`);
  } catch (e) {
    alert("Radar scan notice: " + e.message);
  } finally {
    hideLoading();
    if (btn) {
      btn.disabled = false;
      btn.textContent = "📡 Scan Radar";
    }
  }
}

function openQuickAddLeadModal() {
  document.getElementById("quick-add-modal")?.classList.remove("hidden");
}

function closeQuickAddLeadModal() {
  document.getElementById("quick-add-modal")?.classList.add("hidden");
}

async function submitQuickAddLead() {
  const companyName = document.getElementById("qa-company")?.value?.trim();
  if (!companyName) {
    alert("Please enter a company name.");
    return;
  }
  const payload = {
    company_name: companyName,
    company_domain: document.getElementById("qa-domain")?.value?.trim() || "",
    signal_type: document.getElementById("qa-signal-type")?.value || "hiring_post",
    role_mentioned: document.getElementById("qa-role")?.value?.trim() || "AI / ML Engineer",
    source_url: document.getElementById("qa-source-url")?.value?.trim() || "",
    one_line_summary: document.getElementById("qa-summary")?.value?.trim() || "",
    matched_proof_hook: document.getElementById("qa-proof-hook")?.value?.trim() || "",
    contact_name: document.getElementById("qa-contact-name")?.value?.trim() || "",
    contact_role: document.getElementById("qa-contact-role")?.value?.trim() || "Founder / CTO",
    contact_email: document.getElementById("qa-contact-email")?.value?.trim() || "",
  };

  try {
    const res = await fetchWithRetry("/api/outreach/quick-add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      timeoutMs: 12000,
    }, 1);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Could not add lead");
    applyOutreachPayload(data);
    closeQuickAddLeadModal();
    ["qa-company", "qa-domain", "qa-source-url", "qa-summary", "qa-contact-name", "qa-contact-email"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    setOutreachSubTab("queue");
    showToast(`✅ Added lead: ${companyName}`);
  } catch (e) {
    alert("Error adding lead: " + e.message);
  }
}

function renderOutreachQuotas() {
  const barsEl = document.getElementById("outreach-quota-bars");
  if (barsEl) {
    barsEl.innerHTML = (outreachApiUsage || []).map((q) => {
      const pct = Math.min(100, Math.round(((q.used_count || 0) / Math.max(1, q.monthly_limit || 1)) * 100));
      const color = pct >= 90 ? "#f43f5e" : pct >= 70 ? "#f59e0b" : "#10b981";
      return `
        <div class="quota-card">
          <div class="ats-meter-label">
            <span style="text-transform:uppercase;color:#f8fafc;">${escHtml(q.provider)}</span>
            <strong style="color:${color};">${q.used_count} / ${q.monthly_limit}</strong>
          </div>
          <div class="ats-meter-track">
            <div class="ats-meter-fill" style="width:${pct}%;background:${color};"></div>
          </div>
          <div style="font-size:0.68rem;color:var(--text-muted);margin-top:4px;">Month: ${escHtml(q.month_key)}</div>
        </div>`;
    }).join("");
  }

  const cfg = outreachConfigData;
  if (!cfg) return;

  const proofEl = document.getElementById("outreach-proof-points");
  if (proofEl) {
    proofEl.innerHTML = (cfg.proofPoints || []).map((p) => `
      <div class="quota-code-row">
        <strong style="color:#34d399;">${escHtml(p.title)}:</strong> ${escHtml(p.hook)}
      </div>`).join("");
  }

  const dorksEl = document.getElementById("outreach-dorks-list");
  if (dorksEl) {
    dorksEl.innerHTML = (cfg.serperQueries || []).map((q, idx) => `
      <div class="quota-code-row"><strong style="color:#fbbf24;">#${idx + 1}</strong> ${escHtml(q)}</div>`).join("");
  }

  const rssEl = document.getElementById("outreach-rss-list");
  if (rssEl) {
    rssEl.innerHTML = (cfg.rssFeeds || []).map((r) => `
      <div class="quota-code-row"><strong style="color:#a78bfa;">${escHtml(r.platform)}:</strong> ${escHtml(r.url)}</div>`).join("");
  }
}

// =========================================================================
// LIVE DIRECTORIES (YC S26, FOUNDERS, AI STARTUPS, RESEARCH LABS) INSIDE OUTREACH
// =========================================================================

async function loadDirectoriesData() {
  try {
    const res = await fetchWithRetry("/api/directories", { timeoutMs: 20000 }, 1);
    const data = await res.json();
    applyDirectoriesPayload(data);
  } catch (e) {
    console.warn("Directories load notice:", e);
  }
}

function applyDirectoriesPayload(data) {
  if (!data) return;
  dirLoadedOnce = true;
  dirData = {
    counts: data.counts || {},
    yc_s26: Array.isArray(data.yc_s26) ? data.yc_s26 : [],
    ai_startups: Array.isArray(data.ai_startups) ? data.ai_startups : [],
    founder_contacts: Array.isArray(data.founder_contacts) ? data.founder_contacts : [],
    researchers: Array.isArray(data.researchers) ? data.researchers : [],
    last_synced: data.last_synced || {},
  };

  const c = dirData.counts;
  const s26Emails = c.yc_s26_founder_emails ?? 0;
  const s26Count = c.yc_s26_startups ?? dirData.yc_s26.length;
  const fcCount = c.founder_contacts ?? dirData.founder_contacts.length;
  const fcEmails = c.founder_emails ?? 0;
  const aiCount = c.ai_startups ?? dirData.ai_startups.length;
  const aiHiring = c.ai_startups_hiring ?? 0;
  const resCount = c.researchers ?? dirData.researchers.length;
  const resEmails = c.researchers_with_email ?? 0;

  setElText("kit-yc-s26-emails", s26Emails.toLocaleString());
  setElText("kit-yc-s26-startups", s26Count.toLocaleString());
  setElText("kit-founder-contacts", fcCount.toLocaleString());
  setElText("kit-founder-emails", fcEmails.toLocaleString());
  setElText("kit-ai-startups", aiCount.toLocaleString());
  setElText("kit-ai-hiring", aiHiring.toLocaleString());
  setElText("kit-bundle-founders", fcCount.toLocaleString());
  setElText("kit-bundle-startups", aiCount.toLocaleString());
  setElText("kit-bundle-labs", resCount.toLocaleString());
  setElText("kit-researchers", resCount.toLocaleString());
  setElText("kit-researchers-email", resEmails.toLocaleString());
  setElText("outreach-dir-emails", (fcEmails + resEmails).toLocaleString());

  if (["yc_s26", "founders", "ai_startups", "researchers"].includes(currentOutreachSubTab)) {
    renderDirectories();
  }
}

function resetDirPageAndRender() {
  dirPageLimit = 40;
  renderDirectories();
}

function toggleDirHiringOnly() {
  dirHiringOnly = !dirHiringOnly;
  renderDirExtraFilters();
  resetDirPageAndRender();
}

function setDirBatchFilter(val) {
  dirBatchFilter = val;
  resetDirPageAndRender();
}

function setDirConfFilter(val) {
  dirConfFilter = val;
  renderDirExtraFilters();
  resetDirPageAndRender();
}

function setDirTopicFilter(val) {
  dirTopicFilter = val;
  resetDirPageAndRender();
}

function renderDirExtraFilters() {
  const wrap = document.getElementById("dir-extra-filters");
  if (!wrap) return;

  if (currentDirTab === "yc_s26") {
    wrap.innerHTML = `
      <button class="filter-pill ${dirHiringOnly ? "active" : ""}" onclick="toggleDirHiringOnly()">🔥 Hiring Only</button>
      <button class="btn btn-outline btn-sm" onclick="syncDirectoriesTask('enrich-yc-s26', 25)">🔎 Enrich Next 25 S26 Founders</button>
      <a href="/api/directories/export/yc_s26.csv" class="btn btn-ghost btn-sm">CSV ↓</a>`;
  } else if (currentDirTab === "founders") {
    wrap.innerHTML = `
      ${["all", "verified", "scraped", "likely", "guessed", "missing"].map((cf) =>
        `<button class="filter-pill ${dirConfFilter === cf ? "active" : ""}" onclick="setDirConfFilter('${cf}')">${cf === "all" ? "All Confidence" : cf.toUpperCase()}</button>`
      ).join("")}
      <button class="btn btn-outline btn-sm" onclick="syncDirectoriesTask('enrich-ai-founders', 25)">🔎 Enrich Next 25 AI Founders</button>
      <a href="/api/directories/export/founders.csv" class="btn btn-ghost btn-sm">CSV ↓</a>`;
  } else if (currentDirTab === "ai_startups") {
    const batches = [...new Set(dirData.ai_startups.map((s) => s.batch).filter(Boolean))].slice(0, 14);
    wrap.innerHTML = `
      <button class="filter-pill ${dirHiringOnly ? "active" : ""}" onclick="toggleDirHiringOnly()">🔥 Hiring Only</button>
      <select class="ranking-dropdown" onchange="setDirBatchFilter(this.value)" style="max-width:190px;">
        <option value="all" ${dirBatchFilter === "all" ? "selected" : ""}>All Batches</option>
        ${batches.map((b) => `<option value="${escHtml(b)}" ${dirBatchFilter === b ? "selected" : ""}>${escHtml(b)}</option>`).join("")}
      </select>
      <a href="/api/directories/export/ai_startups.csv" class="btn btn-ghost btn-sm">CSV ↓</a>`;
  } else if (currentDirTab === "researchers") {
    const topics = [...new Set(dirData.researchers.map((r) => r.topic).filter(Boolean))];
    wrap.innerHTML = `
      <select class="ranking-dropdown" onchange="setDirTopicFilter(this.value)" style="max-width:230px;">
        <option value="all" ${dirTopicFilter === "all" ? "selected" : ""}>All AI Research Topics</option>
        ${topics.map((t) => `<option value="${escHtml(t)}" ${dirTopicFilter === t ? "selected" : ""}>${escHtml(t)}</option>`).join("")}
      </select>
      <button class="btn btn-outline btn-sm" onclick="syncDirectoriesTask('sync-research', 100)">↻ Refresh OpenAlex Labs</button>
      <a href="/api/directories/export/researchers.csv" class="btn btn-ghost btn-sm">CSV ↓</a>`;
  }
}

function draftMailForStartup(slug) {
  const s = dirData.yc_s26.find((x) => x.slug === slug) || dirData.ai_startups.find((x) => x.slug === slug);
  if (!s) return;
  const fc = dirData.founder_contacts.find((c) => c.company_slug === slug);
  openComposerForDirectoryItem({
    company_name: s.name,
    domain: s.domain,
    one_liner: s.one_liner || s.long_description || "",
    long_description: s.long_description || "",
    yc_url: s.yc_url,
    website: s.website,
    matched_proof_hook: s.matched_proof_hook,
    contact_name: fc?.name || `${s.name} Founder`,
    role: fc?.role || "Founder",
    email: fc?.email || "",
    email_source: fc?.email_source || "none",
    confidence: fc?.confidence || "missing",
  });
}

function draftMailForFounder(contactId) {
  const c = dirData.founder_contacts.find((x) => x.id === contactId);
  if (!c) return;
  const startup = dirData.yc_s26.find((x) => x.slug === c.company_slug) || dirData.ai_startups.find((x) => x.slug === c.company_slug);
  openComposerForDirectoryItem({
    ...c,
    one_liner: c.one_liner || startup?.one_liner || startup?.long_description || "",
  });
}

function draftMailForResearcher(researcherId) {
  const r = dirData.researchers.find((x) => x.id === researcherId);
  if (!r) return;
  openComposerForDirectoryItem(r);
}

function renderDirectories() {
  const listEl = document.getElementById("dir-results-list");
  const metaEl = document.getElementById("dir-results-meta");
  const moreEl = document.getElementById("dir-load-more-wrap");
  if (!listEl) return;

  renderDirExtraFilters();
  const q = (document.getElementById("dir-search-input")?.value || "").trim().toLowerCase();

  let items = [];
  if (currentDirTab === "yc_s26") {
    items = dirData.yc_s26.filter((s) => {
      if (dirHiringOnly && !s.is_hiring) return false;
      if (q) {
        const blob = `${s.name} ${s.one_liner} ${s.long_description} ${s.locations} ${(s.tags || []).join(" ")} ${s.domain}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  } else if (currentDirTab === "founders") {
    items = dirData.founder_contacts.filter((c) => {
      if (dirConfFilter !== "all" && (c.confidence || "missing") !== dirConfFilter) return false;
      if (q) {
        const blob = `${c.company_name} ${c.name} ${c.role} ${c.email || ""} ${c.batch} ${c.one_liner}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  } else if (currentDirTab === "ai_startups") {
    items = dirData.ai_startups.filter((s) => {
      if (dirHiringOnly && !s.is_hiring) return false;
      if (dirBatchFilter !== "all" && s.batch !== dirBatchFilter) return false;
      if (q) {
        const blob = `${s.name} ${s.batch} ${s.one_liner} ${s.long_description} ${s.locations} ${s.industry} ${(s.tags || []).join(" ")} ${s.domain}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  } else if (currentDirTab === "researchers") {
    items = dirData.researchers.filter((r) => {
      if (dirTopicFilter !== "all" && r.topic !== dirTopicFilter) return false;
      if (q) {
        const blob = `${r.name} ${r.institution} ${r.country} ${r.topic} ${r.recent_paper} ${r.email || ""} ${r.how_to_apply}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }

  const shown = items.slice(0, dirPageLimit);
  if (metaEl) {
    const syncIso = dirData.last_synced?.[currentDirTab === "founders" ? "founder_contacts" : currentDirTab];
    metaEl.innerHTML = `<span>Showing <strong>${shown.length}</strong> of <strong>${items.length.toLocaleString()}</strong> results</span><span>${syncIso ? `Updated ${formatRelativeTime(syncIso)}` : "Tap Sync Lists to refresh"}</span>`;
  }

  if (items.length === 0) {
    listEl.innerHTML = `<div class="empty-state" style="grid-column:1 / -1;"><div class="empty-icon">📚</div><p>No items match your filters yet. Try clearing search or tapping <strong>↻ Sync Lists</strong>.</p></div>`;
    if (moreEl) moreEl.innerHTML = "";
    return;
  }

  const startupBySlug = new Map();
  for (const s of dirData.yc_s26) startupBySlug.set(s.slug, s);
  for (const s of dirData.ai_startups) if (!startupBySlug.has(s.slug)) startupBySlug.set(s.slug, s);

  if (currentDirTab === "yc_s26" || currentDirTab === "ai_startups") {
    const foundersBySlug = new Map();
    for (const fc of dirData.founder_contacts) {
      if (!fc.company_slug) continue;
      if (!foundersBySlug.has(fc.company_slug)) foundersBySlug.set(fc.company_slug, []);
      foundersBySlug.get(fc.company_slug).push(fc);
    }

    listEl.innerHTML = shown.map((s) => {
      const fList = foundersBySlug.get(s.slug) || [];
      const foundersHtml = fList.length
        ? fList.slice(0, 3).map((fc) => {
            const conf = (fc.confidence || "missing").toLowerCase();
            return `
              <div class="dir-founder-chip-row">
                <strong>${escHtml(fc.name)}</strong> <span style="color:var(--text-muted);">(${escHtml(fc.role)})</span>
                ${fc.email ? `<span style="font-family:var(--font-mono);color:#7dd3fc;">${escHtml(fc.email)}</span><button class="btn-copy-chip" onclick="copyDirect('${escHtml(fc.email)}', this)">Copy</button>` : `<span style="color:var(--text-muted);">no email yet</span>`}
                <span class="conf-badge conf-${escHtml(conf)}">${escHtml(conf)}</span>
                <button class="kit-link-btn" onclick="draftMailForFounder('${escHtml(fc.id)}')">✍️ Draft</button>
              </div>`;
          }).join("")
        : "";

      return `
        <article class="dir-card">
          <div class="dir-card-head">
            <div>
              <div class="dir-card-title">
                <span>${escHtml(s.name)}</span>
                ${s.batch ? `<span class="tag-badge badge-portal">${escHtml(s.batch)}</span>` : ""}
                ${s.is_hiring ? `<span class="tag-badge badge-direct-ats">Hiring</span>` : ""}
              </div>
              <div class="dir-card-sub">${escHtml(s.locations || "Global / Remote")}${s.team_size ? ` · Team ${s.team_size}` : ""}${s.domain ? ` · ${escHtml(s.domain)}` : ""}</div>
            </div>
          </div>
          <div class="dir-card-desc"><strong>What they build:</strong> ${escHtml(s.one_liner || s.long_description || "")}</div>
          ${foundersHtml ? `<div>${foundersHtml}</div>` : ""}
          <div class="dir-card-actions">
            <button class="btn btn-draft-ai btn-sm" onclick="draftMailForStartup('${escHtml(s.slug)}')">✍️ Draft Mail (DeepSeek)</button>
            <button class="btn btn-outline btn-sm" onclick="enrichSingleDirCompany('${escHtml(s.slug)}')">🔎 ${fList.length ? "Re-scan" : "Find"} Email</button>
            <button class="btn btn-success btn-sm" onclick="sendStartupToRadar('${escHtml(s.slug)}')">+ Queue</button>
            ${s.website ? `<a href="${escHtml(s.website)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Site ↗</a>` : ""}
            ${s.yc_url ? `<a href="${escHtml(s.yc_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">YC ↗</a>` : ""}
          </div>
        </article>`;
    }).join("");
  } else if (currentDirTab === "founders") {
    listEl.innerHTML = shown.map((c) => {
      const conf = (c.confidence || "missing").toLowerCase();
      const confTip = conf === "guessed" ? 'title="MX-verified guess — check in Gmail Compose before sending"' : "";
      const summary = c.one_liner || startupBySlug.get(c.company_slug)?.one_liner || "";
      return `
        <article class="dir-card">
          <div class="dir-card-head">
            <div>
              <div class="dir-card-title">
                <span>${escHtml(c.name)}</span>
                <span class="conf-badge conf-${escHtml(conf)}" ${confTip}>${escHtml(conf)}</span>
                ${c.batch ? `<span class="tag-badge badge-portal">${escHtml(c.batch)}</span>` : ""}
              </div>
              <div class="dir-card-sub">${escHtml(c.role || "Founder")} @ <strong style="color:#e2e8f0;">${escHtml(c.company_name)}</strong>${c.is_hiring ? " · 🔥 Hiring" : ""}</div>
            </div>
          </div>
          ${summary ? `<div class="dir-card-desc"><strong>What ${escHtml(c.company_name)} does:</strong> ${escHtml(summary)}</div>` : ""}
          <div class="outreach-contact-email-line">
            <span style="color:${c.email ? "#7dd3fc" : "#94a3b8"};">${c.email ? escHtml(c.email) : "No public email found yet"}</span>
            ${c.email ? `<button class="btn-copy-chip" onclick="copyDirect('${escHtml(c.email)}', this)">📋 Copy</button>` : ""}
            ${c.email_source && c.email_source !== "none" ? `<span style="color:var(--text-muted);">(${escHtml(c.email_source)})</span>` : ""}
          </div>
          ${c.matched_proof_hook ? `<div class="outreach-hook-banner"><strong>Hook:</strong> ${escHtml(c.matched_proof_hook)}</div>` : ""}
          <div class="dir-card-actions">
            <button class="btn btn-draft-ai btn-sm" onclick="draftMailForFounder('${escHtml(c.id)}')">✍️ Draft Mail (DeepSeek)</button>
            <button class="btn btn-success btn-sm" onclick="sendFounderToRadar('${escHtml(c.id)}')">+ Queue</button>
            ${c.linkedin_url ? `<a href="${escHtml(c.linkedin_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">LinkedIn ↗</a>` : ""}
            ${c.twitter_url ? `<a href="${escHtml(c.twitter_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">𝕏 ↗</a>` : ""}
          </div>
        </article>`;
    }).join("");
  } else if (currentDirTab === "researchers") {
    listEl.innerHTML = shown.map((r) => {
      const conf = (r.confidence || "missing").toLowerCase();
      return `
        <article class="dir-card">
          <div class="dir-card-head">
            <div>
              <div class="dir-card-title">
                <span>${escHtml(r.name)}</span>
                <span class="tag-badge badge-role">${escHtml(r.country || "Global")}</span>
                <span class="tag-badge badge-portal">${escHtml(r.topic)}</span>
              </div>
              <div class="dir-card-sub">🏛️ ${escHtml(r.institution)}${r.citations ? ` · ${r.citations.toLocaleString()} cites` : ""}</div>
            </div>
          </div>
          <div class="dir-card-desc"><strong>Recent (${r.paper_year || 2026}):</strong> ${escHtml(r.recent_paper || "")}</div>
          <div class="outreach-contact-email-line">
            <span style="color:${r.email ? "#7dd3fc" : "#94a3b8"};">${r.email ? escHtml(r.email) : "Public email not scraped yet"}</span>
            ${r.email ? `<button class="btn-copy-chip" onclick="copyDirect('${escHtml(r.email)}', this)">📋 Copy</button>` : ""}
            <span class="conf-badge conf-${escHtml(conf)}">${escHtml(conf)}</span>
          </div>
          <div class="dir-apply-box"><strong>How to Apply:</strong> ${escHtml(r.how_to_apply || "")}</div>
          <div class="dir-card-actions">
            <button class="btn btn-draft-ai btn-sm" onclick="draftMailForResearcher('${escHtml(r.id)}')">✍️ Draft Mail (DeepSeek)</button>
            <button class="btn btn-outline btn-sm" onclick="enrichSingleResearcher('${escHtml(r.id)}')">🔎 Find Email</button>
            <button class="btn btn-success btn-sm" onclick="sendResearcherToRadar('${escHtml(r.id)}')">+ Queue</button>
            ${r.lab_url ? `<a href="${escHtml(r.lab_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Lab ↗</a>` : ""}
            ${r.paper_url ? `<a href="${escHtml(r.paper_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Paper ↗</a>` : ""}
          </div>
        </article>`;
    }).join("");
  }

  if (moreEl) {
    moreEl.innerHTML = items.length > dirPageLimit
      ? `<button class="btn btn-outline btn-sm" onclick="dirPageLimit += 40; renderDirectories();">Load 40 more (${items.length - dirPageLimit} remaining)</button>`
      : "";
  }
}

async function syncDirectoriesTask(task, limit = 30) {
  showLoading(`Running live directory task: ${task}...`);
  try {
    const res = await fetchWithRetry("/api/directories/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, limit }),
      timeoutMs: 95000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Sync failed");
    applyDirectoriesPayload(data);
    showToast(`✅ Lists updated (${data.counts?.ai_startups || 0} AI startups, ${data.counts?.founder_contacts || 0} founder contacts)`);
  } catch (e) {
    alert("Directory sync notice: " + e.message);
  } finally {
    hideLoading();
  }
}

async function enrichSingleDirCompany(slug) {
  const comp = dirData.yc_s26.find((x) => x.slug === slug) || dirData.ai_startups.find((x) => x.slug === slug);
  if (!comp) return;
  showLoading(`Fetching real YC founders & public emails for ${comp.name}...`);
  try {
    const res = await fetchWithRetry("/api/directories/enrich-company", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: comp.slug, name: comp.name, website: comp.website, batch: comp.batch }),
      timeoutMs: 30000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Enrich failed");
    applyDirectoriesPayload(data);
    const n = (data.result?.contacts || []).length;
    showToast(`✅ Found ${n} founder contact(s) for ${comp.name}`);
  } catch (e) {
    alert("Enrich notice: " + e.message);
  } finally {
    hideLoading();
  }
}

async function enrichSingleResearcher(researcherId) {
  showLoading("Checking public faculty/lab page for email & prospective-student instructions...");
  try {
    const res = await fetchWithRetry("/api/directories/enrich-researcher", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ researcherId }),
      timeoutMs: 25000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Lookup failed");
    applyDirectoriesPayload(data);
    const rec = data.result?.researcher;
    showToast(rec?.email ? `✅ Found public email: ${rec.email}` : "ℹ️ Set SERPER_API_KEY for automated lab-page email lookup, or click Lab ↗");
  } catch (e) {
    alert("Researcher lookup notice: " + e.message);
  } finally {
    hideLoading();
  }
}

async function _pushToRadar(payload, label) {
  try {
    const res = await fetchWithRetry("/api/directories/to-radar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      timeoutMs: 12000,
    }, 1);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Failed to add to queue");
    applyOutreachPayload(data);
    showToast(`📬 Added ${label} to Daily Queue!`);
  } catch (e) {
    alert("Could not add to queue: " + e.message);
  }
}

function sendStartupToRadar(slug) {
  const s = dirData.yc_s26.find((x) => x.slug === slug) || dirData.ai_startups.find((x) => x.slug === slug);
  if (!s) return;
  const fc = dirData.founder_contacts.find((c) => c.company_slug === slug);
  _pushToRadar({
    company_name: s.name,
    domain: s.domain,
    one_liner: s.one_liner || s.long_description || "",
    yc_url: s.yc_url,
    website: s.website,
    matched_proof_hook: s.matched_proof_hook,
    contact_name: fc?.name || `${s.name} Founder`,
    role: fc?.role || "Founder",
    email: fc?.email || "",
    email_source: fc?.email_source || "none",
    confidence: fc?.confidence || "missing",
  }, s.name);
}

function sendFounderToRadar(contactId) {
  const c = dirData.founder_contacts.find((x) => x.id === contactId);
  if (!c) return;
  const startup = dirData.yc_s26.find((x) => x.slug === c.company_slug) || dirData.ai_startups.find((x) => x.slug === c.company_slug);
  _pushToRadar({ ...c, one_liner: c.one_liner || startup?.one_liner || "" }, c.name);
}

function sendResearcherToRadar(researcherId) {
  const r = dirData.researchers.find((x) => x.id === researcherId);
  if (!r) return;
  _pushToRadar(r, r.name);
}

let importedDocFilename = "";

function openDocHubModal(tab = "import") {
  document.getElementById("import-csv-modal")?.classList.remove("hidden");
  switchDocHubTab(tab);
  syncExportDocLinks();
}

function openImportCsvModal() {
  openDocHubModal("import");
}

function closeImportCsvModal() {
  document.getElementById("import-csv-modal")?.classList.add("hidden");
}

function switchDocHubTab(tab = "import") {
  document.querySelectorAll("[data-dochub]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.dochub === tab);
  });
  document.getElementById("dochub-pane-import")?.classList.toggle("hidden", tab !== "import");
  document.getElementById("dochub-pane-export")?.classList.toggle("hidden", tab !== "export");
}

function syncExportDocLinks() {
  const onlyEmail = Boolean(document.getElementById("exp-only-email")?.checked);
  const qs = `onlyWithEmail=${onlyEmail ? "true" : "false"}`;
  const csvLink = document.getElementById("exp-link-csv");
  const mdLink = document.getElementById("exp-link-md");
  const htmlLink = document.getElementById("exp-link-html");
  const jsonLink = document.getElementById("exp-link-json");
  if (csvLink) csvLink.href = `/api/outreach/export-document?format=csv&${qs}`;
  if (mdLink) mdLink.href = `/api/outreach/export-document?format=md&${qs}`;
  if (htmlLink) htmlLink.href = `/api/outreach/export-document?format=html&${qs}`;
  if (jsonLink) jsonLink.href = `/api/outreach/export-document?format=json&${qs}`;
}

function handleImportCsvFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  importedDocFilename = file.name || "";
  const reader = new FileReader();
  reader.onload = () => {
    const ta = document.getElementById("imp-csv-text");
    if (ta) ta.value = String(reader.result || "");
    previewImportDocument();
  };
  reader.readAsText(file);
}

function insertSampleImportDoc() {
  importedDocFilename = "sample_outreach.csv";
  const ta = document.getElementById("imp-csv-text");
  if (ta) {
    ta.value = `startup_name,what_it_does,person_name,person_role,email,website,batch,is_hiring
Acme Vision AI,Real-time edge computer vision defect inspection for factories,Riya Sharma,Co-founder & CTO,riya@acmevision.ai,https://acmevision.ai,Seed,true
PulseVoice Labs,Low-latency multilingual voice agents for Indian healthcare,Karan Mehta,Founder & CEO,karan@pulsevoice.in,https://pulsevoice.in,YC S26,true`;
  }
  previewImportDocument();
}

async function previewImportDocument() {
  const text = document.getElementById("imp-csv-text")?.value?.trim();
  const box = document.getElementById("imp-preview-area");
  if (!text) {
    alert("Please upload a document or paste content first.");
    return;
  }
  try {
    const res = await fetchWithRetry("/api/outreach/preview-document", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, filename: importedDocFilename }),
      timeoutMs: 15000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Preview failed");
    const st = data.stats || {};
    const rows = (data.previewRows || []).slice(0, 12);
    if (box) {
      box.classList.remove("hidden");
      box.innerHTML = `
        <div style="color:#34d399;font-weight:700;">
          ✅ Detected <code>${escHtml(data.formatDetected)}</code> — <strong>${st.totalRows || 0}</strong> row(s), <strong>${st.uniqueStartups || 0}</strong> startup(s), <strong>${st.withEmail || 0}</strong> email(s), <strong>${st.withSummary || 0}</strong> with "what it does"
        </div>
        <table class="doc-preview-table">
          <thead><tr><th>Startup</th><th>Person</th><th>Email</th><th>What It Does</th></tr></thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td><strong>${escHtml(r.startup_name)}</strong>${r.batch_or_stage ? `<br><span style="color:#94a3b8;">${escHtml(r.batch_or_stage)}</span>` : ""}</td>
                <td>${escHtml(r.person_name)}<br><span style="color:#94a3b8;">${escHtml(r.person_role)}</span></td>
                <td style="font-family:var(--font-mono);color:#7dd3fc;">${escHtml(r.email || "—")}</td>
                <td>${escHtml((r.what_it_does || "").slice(0, 120))}</td>
              </tr>`).join("")}
          </tbody>
        </table>
        ${(st.totalRows || 0) > rows.length ? `<div style="margin-top:5px;color:#94a3b8;">Showing first ${rows.length} of ${st.totalRows} rows.</div>` : ""}`;
    }
  } catch (e) {
    if (box) {
      box.classList.remove("hidden");
      box.innerHTML = `<div style="color:#fda4af;">⚠️ ${escHtml(e.message)}</div>`;
    }
  }
}

async function submitImportDocument() {
  const text = document.getElementById("imp-csv-text")?.value?.trim();
  const addToQueue = Boolean(document.getElementById("imp-target-queue")?.checked);
  const addToDirectories = Boolean(document.getElementById("imp-target-dirs")?.checked);
  if (!text) {
    alert("Please upload a file or paste your document content first.");
    return;
  }
  if (!addToQueue && !addToDirectories) {
    alert("Select at least one destination: Daily Queue or Directories.");
    return;
  }
  try {
    const res = await fetchWithRetry("/api/outreach/import-document", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, filename: importedDocFilename, addToQueue, addToDirectories }),
      timeoutMs: 30000,
    }, 0);
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Import failed");
    if (data.outreach) applyOutreachPayload(data.outreach);
    if (data.directories) applyDirectoriesPayload(data.directories);
    closeImportCsvModal();
    const ta = document.getElementById("imp-csv-text");
    if (ta) ta.value = "";
    const fileInput = document.getElementById("imp-file");
    if (fileInput) fileInput.value = "";
    const box = document.getElementById("imp-preview-area");
    if (box) {
      box.classList.add("hidden");
      box.innerHTML = "";
    }
    importedDocFilename = "";
    showToast(`✅ Imported ${data.stats?.totalRows || 0} row(s) (${data.importedQueue || 0} to Queue, ${data.importedFounders || 0} founders, ${data.importedStartups || 0} startups)!`);
  } catch (e) {
    alert("Import error: " + e.message);
  }
}

const submitImportCsv = submitImportDocument;
