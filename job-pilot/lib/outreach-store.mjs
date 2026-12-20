/**
 * outreach-store.mjs — Local JSON + Python pipeline bridge for Outreach Radar.
 * Auto-seeds 8 realistic AI/CV/Seed demo records via pipeline/db.py if data/outreach.json does not exist.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { spawnSync, spawn } from "child_process";
import { randomUUID } from "crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");
const OUTREACH_FILE = join(DATA_DIR, "outreach.json");
const PIPELINE_DIR = join(__dirname, "..", "pipeline");

export const DAILY_OUTREACH_GOAL = 20;
export const DEFAULT_FOLLOWUP_DELAY_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

function normalizeDelayDays(val, fallback = DEFAULT_FOLLOWUP_DELAY_DAYS) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(14, Math.round(n));
}

export function computeFollowupMeta(contact) {
  if (!contact || contact.status !== "emailed" || !contact.emailed_at) {
    return {
      isScheduled: false,
      isDue: false,
      isOverdue: false,
      daysSinceSent: 0,
      daysUntilDue: null,
      dueAt: contact?.followup_due_at || null,
      delayDays: normalizeDelayDays(contact?.followup_delay_days, DEFAULT_FOLLOWUP_DELAY_DAYS),
      label: "",
    };
  }
  const sentMs = new Date(contact.emailed_at).getTime();
  const nowMs = Date.now();
  const delayDays = normalizeDelayDays(contact.followup_delay_days, DEFAULT_FOLLOWUP_DELAY_DAYS);
  const dueMs = contact.followup_due_at
    ? new Date(contact.followup_due_at).getTime()
    : sentMs + delayDays * DAY_MS;

  if (Number.isNaN(sentMs) || Number.isNaN(dueMs)) {
    return {
      isScheduled: false,
      isDue: false,
      isOverdue: false,
      daysSinceSent: 0,
      daysUntilDue: null,
      dueAt: null,
      delayDays,
      label: "",
    };
  }

  const daysSinceSent = Math.max(0, Math.floor((nowMs - sentMs) / DAY_MS));
  const msLeft = dueMs - nowMs;
  const isDue = msLeft <= 0;
  const isOverdue = msLeft < -DAY_MS;
  const daysUntilDue = isDue ? 0 : Math.ceil(msLeft / DAY_MS);

  let label = "";
  if (contact.followup_sent_at && new Date(contact.followup_sent_at).getTime() >= sentMs) {
    label = isDue ? `Follow-up #${(contact.followup_count || 1) + 1} due` : `Followed up · next in ${daysUntilDue}d`;
  } else if (isOverdue) {
    label = `Follow-up overdue (${Math.abs(Math.floor(msLeft / DAY_MS))}d)`;
  } else if (isDue) {
    label = "Follow-up due today";
  } else {
    label = `Follow-up in ${daysUntilDue}d`;
  }

  return {
    isScheduled: true,
    isDue,
    isOverdue,
    daysSinceSent,
    daysUntilDue,
    dueAt: new Date(dueMs).toISOString(),
    delayDays,
    label,
  };
}

export const OUTREACH_CONFIG = {
  candidateName: "Prakhar Pragyan Chaubey",
  dailyGoal: DAILY_OUTREACH_GOAL,
  serperQueries: [
    'site:linkedin.com/posts ("we\'re hiring" OR "hiring for") ("ML Engineer" OR "AI Engineer" OR "Applied AI" OR "Founding AI") ("Bengaluru" OR "Bangalore" OR "Delhi" OR "Gurgaon" OR "Noida" OR "Remote" OR "India") -staff -principal -"5+ years" -"7+ years" -recruiting -staffing',
    'site:linkedin.com/posts ("hiring" OR "looking for") ("Computer Vision" OR "Edge AI" OR "On-device" OR "TFLite" OR "ONNX" OR "MediaPipe" OR "PyTorch") ("startup" OR "seed" OR "India" OR "Remote") -staff -director -"5+ years"',
    'site:linkedin.com/posts ("hiring" OR "building") ("Voice AI" OR "Speech" OR "NLP" OR "Multimodal" OR "FastAPI" OR "RAG") ("ML Engineer" OR "AI Engineer") ("India" OR "Bengaluru" OR "Remote") -agency -consultancy',
    'site:linkedin.com/posts ("DM me" OR "email me" OR "reach out" OR "send your resume") ("AI" OR "Machine Learning" OR "PyTorch") ("0-2" OR "1-2" OR "fresher" OR "founding" OR "early stage") ("India" OR "Remote")',
    'site:x.com ("we\'re hiring" OR "hiring an") ("ML engineer" OR "AI engineer" OR "computer vision" OR "founding engineer") ("PyTorch" OR "FastAPI" OR "LLM" OR "edge" OR "remote" OR "India")',
    'site:linkedin.com/posts ("YC" OR "Y Combinator" OR "seed round" OR "just raised") ("hiring") ("AI" OR "ML" OR "Computer Vision" OR "Backend") ("India" OR "Remote")',
  ],
  rssFeeds: [
    { platform: "Inc42", url: "https://inc42.com/buzz/feed/" },
    { platform: "Entrackr", url: "https://entrackr.com/rss" },
    { platform: "YourStory", url: "https://yourstory.com/feed" },
    { platform: "TechCrunch Startups", url: "https://techcrunch.com/category/startups/feed/" },
  ],
  proofPoints: [
    {
      title: "Edge AI & On-Device Computer Vision",
      hook: "Shipped 5 offline CV apps at <50ms & $0 GPU; cut SSD MobileNet V2 97.4%",
    },
    {
      title: "Offline Voice & Indic NLP",
      hook: "Built offline Hinglish/en-IN voice parser + 2D finger-counting classifier",
    },
    {
      title: "Applied GenAI, Backend & MLOps",
      hook: "Production PyTorch, FastAPI, RAG/FAISS, Docker/K8s & CI/CD pipelines",
    },
    {
      title: "Quant / Time-Series ML & Research",
      hook: "AlphaSense AI (TFT+Bi-Mamba, 67.1% acc) + IEEE WAMS/INCSTIC medical fusion",
    },
  ],
  monthlyLimits: {
    serper: 2500,
    prospeo: 100,
    apollo: 75,
    hunter: 50,
    snov: 50,
    gemini: 1500,
  },
};

function istDayString(dateInput = new Date()) {
  try {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return "";
  }
}

export function loadOutreachState(pythonBin = "python") {
  if (!existsSync(DATA_DIR)) {
    mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!existsSync(OUTREACH_FILE)) {
    // Seed via pipeline/db.py so Python & Node share the exact same 8 demo leads
    try {
      spawnSync(pythonBin, ["-c", "import sys; sys.path.insert(0, '.'); from db import OutreachDB; OutreachDB()"], {
        cwd: PIPELINE_DIR,
        windowsHide: true,
        timeout: 8000,
      });
    } catch {
      // ignore and fall back if needed
    }
  }
  if (existsSync(OUTREACH_FILE)) {
    try {
      const parsed = JSON.parse(readFileSync(OUTREACH_FILE, "utf-8"));
      if (parsed && Array.isArray(parsed.signals)) {
        return parsed;
      }
    } catch {
      // fall through
    }
  }
  return { companies: [], signals: [], contacts: [], api_usage: {} };
}

export function saveOutreachState(state) {
  if (!existsSync(DATA_DIR)) {
    mkdirSync(DATA_DIR, { recursive: true });
  }
  writeFileSync(OUTREACH_FILE, JSON.stringify(state, null, 2), "utf-8");
}

export function buildOutreachPayload(state) {
  const companiesById = new Map((state.companies || []).map((c) => [c.id, c]));
  const signalsById = new Map((state.signals || []).map((s) => [s.id, s]));
  const contactsBySignal = new Map();
  const contactsByCompany = new Map();

  for (const ct of state.contacts || []) {
    const enriched = { ...ct, followup: computeFollowupMeta(ct) };
    if (ct.signal_id) {
      if (!contactsBySignal.has(ct.signal_id)) contactsBySignal.set(ct.signal_id, []);
      contactsBySignal.get(ct.signal_id).push(enriched);
    }
    if (ct.company_id) {
      if (!contactsByCompany.has(ct.company_id)) contactsByCompany.set(ct.company_id, []);
      contactsByCompany.get(ct.company_id).push(enriched);
    }
  }

  const leads = (state.signals || [])
    .map((sig) => {
      const comp = companiesById.get(sig.company_id) || {};
      const sigContacts = contactsBySignal.get(sig.id) || contactsByCompany.get(sig.company_id) || [];
      return {
        ...sig,
        company_name: comp.name || "Startup",
        company_domain: comp.domain || null,
        one_line_summary: comp.one_line_summary || sig.title || "",
        contacts: sigContacts.slice(0, 3),
      };
    })
    .sort((a, b) => {
      const tA = new Date(a.published_at || a.created_at || 0).getTime() || 0;
      const tB = new Date(b.published_at || b.created_at || 0).getTime() || 0;
      if (tB !== tA) return tB - tA;
      return (b.relevance_score || 0) - (a.relevance_score || 0);
    });

  const todayIst = istDayString(new Date());
  const allContacts = state.contacts || [];
  const sentToday = allContacts.filter(
    (c) => (c.status === "emailed" || c.status === "replied") && c.emailed_at && istDayString(c.emailed_at) === todayIst
  ).length;
  const totalEmailed = allContacts.filter((c) => c.status === "emailed" || c.status === "replied").length;
  const repliedCount = allContacts.filter((c) => c.status === "replied").length;
  const replyRate = totalEmailed > 0 ? Math.round((repliedCount / totalEmailed) * 100) : 0;

  const followupQueue = allContacts
    .filter((c) => c.status === "emailed" && c.emailed_at)
    .map((c) => {
      const comp = companiesById.get(c.company_id) || {};
      const sig = signalsById.get(c.signal_id) || {};
      const followup = computeFollowupMeta(c);
      return {
        ...c,
        followup,
        company_name: comp.name || "Startup",
        company_domain: comp.domain || null,
        one_line_summary: comp.one_line_summary || sig.raw_snippet || sig.title || "",
        role_mentioned: sig.role_mentioned || c.role || "AI / ML Engineer",
        matched_proof_hook: sig.matched_proof_hook || "",
        source_url: sig.source_url || "",
        signal_type: sig.signal_type || "hiring_post",
      };
    })
    .sort((a, b) => {
      if (a.followup.isDue !== b.followup.isDue) return a.followup.isDue ? -1 : 1;
      const dA = new Date(a.followup.dueAt || 0).getTime() || 0;
      const dB = new Date(b.followup.dueAt || 0).getTime() || 0;
      return dA - dB;
    });

  const followupsDue = followupQueue.filter((c) => c.followup.isDue).length;
  const followupsScheduled = followupQueue.length;
  const followupsSent = allContacts.reduce((acc, c) => acc + Number(c.followup_count || 0), 0);

  const highScoreSignalIds = new Set(
    (state.signals || []).filter((s) => (s.relevance_score || 0) >= 7).map((s) => s.id)
  );
  const pendingHighScore = allContacts.filter(
    (c) => c.status === "new" && (!c.signal_id || highScoreSignalIds.has(c.signal_id))
  ).length;

  const monthKey = new Date().toISOString().slice(0, 7);
  const apiUsage = Object.entries(OUTREACH_CONFIG.monthlyLimits).map(([provider, limit]) => {
    const rec = state.api_usage?.[provider] || {};
    return {
      provider,
      month_key: rec.month_key || monthKey,
      used_count: Number(rec.used_count || 0),
      monthly_limit: Number(rec.monthly_limit || limit),
    };
  });

  return {
    leads,
    followupQueue,
    stats: {
      sentToday,
      dailyGoal: DAILY_OUTREACH_GOAL,
      totalEmailed,
      repliedCount,
      replyRate,
      pendingHighScore,
      totalLeads: leads.length,
      followupsDue,
      followupsScheduled,
      followupsSent,
    },
    apiUsage,
    config: OUTREACH_CONFIG,
  };
}

export function quickAddOutreachLead(payload, pythonBin = "python") {
  const state = loadOutreachState(pythonBin);
  const companyName = String(payload.company_name || "").trim();
  if (!companyName) throw new Error("Company name is required.");

  const domain = String(payload.company_domain || "").trim().toLowerCase() || null;
  const summary = String(payload.one_line_summary || "").trim() || `${companyName} — manually added lead`;
  const signalType = payload.signal_type === "seed_funding" ? "seed_funding" : "hiring_post";
  const sourcePlatform = String(payload.source_platform || "manual").trim() || "manual";
  const sourceUrl = String(payload.source_url || "").trim() || `https://manual.outreach-radar.local/${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const roleMentioned = String(payload.role_mentioned || "AI / ML Engineer").trim();
  const relevanceScore = Math.max(0, Math.min(10, Number(payload.relevance_score ?? 9)));
  const proofHook = String(payload.matched_proof_hook || OUTREACH_CONFIG.proofPoints[0].hook).trim();

  let company = state.companies.find(
    (c) => (domain && (c.domain || "").toLowerCase() === domain) || c.name.toLowerCase() === companyName.toLowerCase()
  );
  if (!company) {
    company = {
      id: randomUUID(),
      name: companyName,
      domain,
      one_line_summary: summary,
      known_email_pattern: null,
    };
    state.companies.push(company);
  } else {
    if (domain && !company.domain) company.domain = domain;
    if (summary) company.one_line_summary = summary;
  }

  const signal = {
    id: randomUUID(),
    company_id: company.id,
    signal_type: signalType,
    source_platform: sourcePlatform,
    source_url: sourceUrl,
    title: `${roleMentioned} — ${companyName}`,
    raw_snippet: summary,
    role_mentioned: roleMentioned,
    relevance_score: relevanceScore,
    matched_proof_hook: proofHook,
    published_at: new Date().toISOString(),
  };
  state.signals.unshift(signal);

  const contactName = String(payload.contact_name || `${companyName} Founder`).trim();
  const contactRole = String(payload.contact_role || "Founder / CTO").trim();
  const contactEmail = String(payload.contact_email || "").trim().toLowerCase() || null;

  const contact = {
    id: randomUUID(),
    company_id: company.id,
    signal_id: signal.id,
    name: contactName,
    role: contactRole,
    email: contactEmail,
    email_source: contactEmail ? "manual" : "none",
    confidence: contactEmail ? "verified" : "missing",
    status: "new",
    notes: "",
    emailed_at: null,
  };
  state.contacts.push(contact);

  saveOutreachState(state);
  return buildOutreachPayload(state);
}

export function findOutreachContactContext(contactId, pythonBin = "python") {
  const state = loadOutreachState(pythonBin);
  const contact = (state.contacts || []).find((c) => c.id === contactId);
  if (!contact) return null;
  const company = (state.companies || []).find((c) => c.id === contact.company_id) || {};
  const signal = (state.signals || []).find((s) => s.id === contact.signal_id) || {};
  return { state, contact, company, signal };
}

export function updateOutreachContact(contactId, updates, pythonBin = "python") {
  const state = loadOutreachState(pythonBin);
  const contact = (state.contacts || []).find((c) => c.id === contactId);
  if (!contact) return null;

  if (updates.followup_delay_days !== undefined) {
    contact.followup_delay_days = normalizeDelayDays(updates.followup_delay_days, DEFAULT_FOLLOWUP_DELAY_DAYS);
  }
  if (updates.status !== undefined) {
    const allowed = new Set(["new", "emailed", "replied", "skipped"]);
    const nextStatus = String(updates.status).toLowerCase();
    if (!allowed.has(nextStatus)) throw new Error(`Invalid status: ${nextStatus}`);
    contact.status = nextStatus;
    if (nextStatus === "emailed") {
      if (!contact.emailed_at) contact.emailed_at = new Date().toISOString();
      const delay = normalizeDelayDays(updates.followup_delay_days ?? contact.followup_delay_days, DEFAULT_FOLLOWUP_DELAY_DAYS);
      contact.followup_delay_days = delay;
      if (!contact.followup_due_at) {
        contact.followup_due_at = new Date(Date.now() + delay * DAY_MS).toISOString();
      }
    } else if (nextStatus === "new" || nextStatus === "skipped") {
      contact.emailed_at = null;
      contact.followup_due_at = null;
    } else if (nextStatus === "replied") {
      contact.followup_due_at = null;
    }
  }
  if (updates.followup_due_at !== undefined) {
    contact.followup_due_at = updates.followup_due_at || null;
  }
  if (updates.notes !== undefined) {
    contact.notes = String(updates.notes || "");
  }
  if (updates.email !== undefined) {
    const em = String(updates.email || "").trim().toLowerCase();
    contact.email = em || null;
    if (em && contact.confidence === "missing") {
      contact.email_source = "manual";
      contact.confidence = "verified";
    }
  }

  saveOutreachState(state);
  return { contact: { ...contact, followup: computeFollowupMeta(contact) }, ...buildOutreachPayload(state) };
}

export function saveOutreachDraft(contactId, { subject, body, model, isFollowUp = false, delayDays, email } = {}, pythonBin = "python") {
  const state = loadOutreachState(pythonBin);
  const contact = (state.contacts || []).find((c) => c.id === contactId);
  if (!contact) return null;

  const nowIso = new Date().toISOString();
  if (email !== undefined) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (cleanEmail) {
      contact.email = cleanEmail;
      if (contact.confidence === "missing") {
        contact.email_source = "manual";
        contact.confidence = "verified";
      }
    }
  }
  if (delayDays !== undefined) {
    contact.followup_delay_days = normalizeDelayDays(delayDays, DEFAULT_FOLLOWUP_DELAY_DAYS);
  }
  if (isFollowUp) {
    contact.followup_subject = String(subject || "").trim();
    contact.followup_body = String(body || "").trim();
    contact.followup_generated_at = nowIso;
    contact.followup_model = model || "deepseek-chat";
  } else {
    contact.draft_subject = String(subject || "").trim();
    contact.draft_body = String(body || "").trim();
    contact.draft_generated_at = nowIso;
    contact.draft_model = model || "deepseek-chat";
  }

  saveOutreachState(state);
  const company = (state.companies || []).find((c) => c.id === contact.company_id) || {};
  const signal = (state.signals || []).find((s) => s.id === contact.signal_id) || {};
  return {
    contact: { ...contact, followup: computeFollowupMeta(contact) },
    company,
    signal,
    ...buildOutreachPayload(state),
  };
}

export function recordOutreachEmailSent(
  contactId,
  { to = "", subject = "", body = "", sendMethod = "gmail_web", isFollowUp = false, delayDays = DEFAULT_FOLLOWUP_DELAY_DAYS } = {},
  pythonBin = "python"
) {
  const state = loadOutreachState(pythonBin);
  const contact = (state.contacts || []).find((c) => c.id === contactId);
  if (!contact) return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const delay = normalizeDelayDays(delayDays, DEFAULT_FOLLOWUP_DELAY_DAYS);

  const cleanTo = String(to || "").trim().toLowerCase();
  if (cleanTo) {
    contact.email = cleanTo;
    contact.sent_to_email = cleanTo;
    if (contact.confidence === "missing") {
      contact.email_source = "manual";
      contact.confidence = "verified";
    }
  }

  contact.send_method = sendMethod;
  contact.followup_delay_days = delay;

  if (isFollowUp) {
    contact.status = contact.status === "replied" ? "replied" : "emailed";
    if (!contact.emailed_at) contact.emailed_at = nowIso;
    contact.followup_subject = String(subject || contact.followup_subject || "").trim();
    contact.followup_body = String(body || contact.followup_body || "").trim();
    contact.followup_sent_at = nowIso;
    contact.followup_count = Number(contact.followup_count || 0) + 1;
    // Schedule another check-in nudge only if they still haven't replied
    contact.followup_due_at = new Date(nowMs + delay * DAY_MS).toISOString();
  } else {
    contact.status = contact.status === "replied" ? "replied" : "emailed";
    contact.emailed_at = nowIso;
    contact.initial_subject = String(subject || contact.draft_subject || "").trim();
    contact.initial_body = String(body || contact.draft_body || "").trim();
    contact.draft_subject = contact.initial_subject;
    contact.draft_body = contact.initial_body;
    contact.followup_due_at = new Date(nowMs + delay * DAY_MS).toISOString();
  }

  saveOutreachState(state);
  return {
    contact: { ...contact, followup: computeFollowupMeta(contact) },
    ...buildOutreachPayload(state),
  };
}

export function snoozeOutreachFollowup(contactId, delayDays = DEFAULT_FOLLOWUP_DELAY_DAYS, pythonBin = "python") {
  const state = loadOutreachState(pythonBin);
  const contact = (state.contacts || []).find((c) => c.id === contactId);
  if (!contact) return null;
  const delay = normalizeDelayDays(delayDays, DEFAULT_FOLLOWUP_DELAY_DAYS);
  contact.followup_delay_days = delay;
  contact.followup_due_at = new Date(Date.now() + delay * DAY_MS).toISOString();
  saveOutreachState(state);
  return {
    contact: { ...contact, followup: computeFollowupMeta(contact) },
    ...buildOutreachPayload(state),
  };
}

export function runOutreachPipeline({ source = "all", dryRun = false, pythonBin = "python" } = {}) {
  return new Promise((resolve, reject) => {
    const args = [join(PIPELINE_DIR, "main.py"), "--source", source, "--json"];
    if (dryRun) args.push("--dry-run");

    const py = spawn(pythonBin, args, {
      cwd: PIPELINE_DIR,
      env: { ...process.env },
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try { py.kill("SIGTERM"); } catch {}
      reject(new Error("Outreach pipeline timed out after 45s"));
    }, 45000);

    py.stdout.on("data", (d) => (stdout += d.toString()));
    py.stderr.on("data", (d) => (stderr += d.toString()));
    py.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    py.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(stderr || `Outreach pipeline exited with code ${code}`));
      }
      try {
        let result;
        const trimmed = stdout.trim();
        try {
          result = JSON.parse(trimmed);
        } catch {
          // Guard against stray library output before the JSON payload
          const start = trimmed.indexOf("{");
          const end = trimmed.lastIndexOf("}");
          if (start === -1 || end <= start) {
            throw new Error(`No JSON object found in stdout (${trimmed.slice(0, 120)})`);
          }
          result = JSON.parse(trimmed.slice(start, end + 1));
        }
        const state = loadOutreachState(pythonBin);
        resolve({ result, ...buildOutreachPayload(state) });
      } catch (e) {
        reject(new Error(`Failed to parse pipeline JSON: ${e.message}`));
      }
    });
  });
}
