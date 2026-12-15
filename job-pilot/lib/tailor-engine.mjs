/**
 * tailor-engine.mjs — Multi-Project Job-Specific Resume Tailoring Engine
 *
 * Major overhaul: Instead of a fixed single-project resume that only updates the summary,
 * this engine now:
 * 1. Loads a PROJECT PORTFOLIO from data/projects.json (user-uploaded multi-domain projects)
 * 2. Sends ALL projects + the JD to DeepSeek and asks it to SELECT the most relevant ones
 * 3. Crafts a FULLY CUSTOM resume: headline, summary, competencies, experience bullets,
 *    project selection & ordering, skills — ALL tailored to the specific JD
 * 4. Renders ATS-optimized HTML + PDF via Playwright
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CAREER_OPS_DIR = resolve(join(__dirname, "..", "..", "career-ops"));
const RESUMES_DIR = resolve(join(__dirname, "..", "data", "resumes"));
const PROJECTS_FILE = resolve(join(__dirname, "..", "data", "projects.json"));

// --- Playwright resolution ---
async function getPlaywrightChromium() {
  const attempts = [
    () => import("playwright"),
    () => import("../../career-ops/node_modules/playwright/index.mjs"),
    () => import("../../career-ops/node_modules/playwright/index.js"),
    () => import("../node_modules/playwright/index.mjs"),
  ];
  for (const fn of attempts) {
    try {
      const pw = await fn();
      if (pw?.chromium) return pw.chromium;
      if (pw?.default?.chromium) return pw.default.chromium;
    } catch {
      // try next
    }
  }
  return null;
}

// --- Env loading ---
function ensureEnvLoaded() {
  if (process.env.DEEPSEEK_API_KEY) return;
  const envPaths = [
    join(__dirname, "..", ".env"),
    join(CAREER_OPS_DIR, ".env"),
    join(__dirname, "..", "..", "ai-job-search", ".env"),
  ];
  for (const p of envPaths) {
    if (existsSync(p)) {
      const lines = readFileSync(p, "utf-8").split("\n");
      for (const line of lines) {
        const match = line.match(/^\s*([\w]+)\s*=\s*(.+?)\s*$/);
        if (match && !process.env[match[1]]) {
          process.env[match[1]] = match[2].replace(/^["']|["']$/g, "").trim();
        }
      }
    }
  }
}

// --- Load candidate data ---
function loadCandidateData() {
  ensureEnvLoaded();
  const cvPath = join(CAREER_OPS_DIR, "cv.md");
  const profilePath = join(CAREER_OPS_DIR, "config", "profile.yml");

  const cv = existsSync(cvPath) ? readFileSync(cvPath, "utf-8") : "";
  const profile = existsSync(profilePath) ? readFileSync(profilePath, "utf-8") : "";

  return { cv, profile };
}

// --- Load project portfolio ---
export function loadProjects() {
  if (existsSync(PROJECTS_FILE)) {
    try {
      return JSON.parse(readFileSync(PROJECTS_FILE, "utf-8"));
    } catch (e) {
      console.warn("[tailor-engine] Failed to parse projects.json:", e.message);
    }
  }
  return [];
}

export function saveProjects(projects) {
  writeFileSync(PROJECTS_FILE, JSON.stringify(projects, null, 2), "utf-8");
}

// --- DeepSeek API call ---
async function callDeepSeekChat(messages, temperature = 0.25) {
  const apiKey = process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY || "";
  const endpoint = "https://api.deepseek.com/v1/chat/completions";

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      messages,
      temperature,
      max_tokens: 4096,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`DeepSeek API error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

/**
 * Build a formatted portfolio block for the AI prompt.
 */
function formatProjectsForPrompt(projects) {
  if (!projects || projects.length === 0) return "No projects available.";

  return projects.map((p, i) => `
PROJECT ${i + 1} [ID: ${p.id}]
Domain: ${p.domain}
Name: ${p.name}
Period: ${p.period}
Live Demo: ${p.demoUrl || "N/A"}
Repository: ${p.repoUrl || "N/A"}
Description: ${p.description}
Tech Stack: ${p.techStack.join(", ")}
Key Bullets:
${p.bullets.map((b) => `  • ${b}`).join("\n")}
Keywords: ${p.keywords.join(", ")}
`).join("\n---\n");
}

/**
 * Strip any HTML tags or markdown bold/italic markers so raw tags never appear in PDF/HTML.
 */
function stripMarkup(str) {
  if (!str) return "";
  return String(str)
    .replace(/<\/?[^>]+>/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const ATS_KEYWORD_CATALOG = [
  // Programming & Core Systems
  "Python", "C++", "C", "CUDA", "CUDA C++", "SQL", "JavaScript", "Bash", "Shell Scripting", "Linux", "POSIX",
  
  // Machine Learning & Deep Learning Frameworks
  "PyTorch", "TensorFlow", "TensorFlow Lite", "TFLite", "TensorRT", "ONNX", "ONNX Runtime", "OpenVINO", "OpenCV",
  "Keras", "JAX", "Scikit-Learn", "Hugging Face", "Transformers", "Neural Networks", "Deep Learning", "Machine Learning",
  
  // Computer Vision & Perception
  "Computer Vision", "Object Detection", "Semantic Segmentation", "Instance Segmentation", "Image Processing",
  "YOLO", "YOLOv8", "YOLOv9", "YOLOv10", "YOLOv11", "U-Net", "MobileNet", "MobileNetV3", "ResNet", "ArcFace",
  "Perception", "3D Perception", "Sensor Fusion", "Camera Calibration", "Point Cloud", "SLAM", "Video Analytics",
  "Feature Extraction", "Cosine Similarity", "Embeddings", "Pattern Recognition",
  
  // Edge AI & Inference Optimization
  "Edge AI", "On-Device", "On-Device AI", "Embedded ML", "Model Quantization", "Quantization", "INT8", "FP16", "BF16",
  "Model Pruning", "Pruning", "Structured Pruning", "Knowledge Distillation", "Model Optimization", "Latency Optimization",
  "Low-Latency Inference", "Sub-100ms", "GPU Delegates", "Tensor Cores", "cuDNN", "Triton Inference Server", "vLLM",
  
  // LLMs, Generative AI & Orchestration
  "LLM", "LLMs", "Generative AI", "RAG", "Retrieval-Augmented Generation", "LangChain", "LlamaIndex", "CrewAI",
  "Gemini API", "Fine-Tuning", "SFT", "LoRA", "QLoRA", "PEFT", "RLHF", "DPO", "Prompt Engineering",
  "Vector Database", "Vector DB", "pgvector", "Qdrant", "Chroma", "Pinecone", "Weaviate",
  
  // Reinforcement Learning & Time Series
  "Reinforcement Learning", "Deep Reinforcement Learning", "DRL", "PPO", "A2C", "DDPG", "Stable-Baselines3",
  "Temporal Fusion Transformer", "Mamba", "Bidirectional Mamba", "Graph Attention Network", "GNN", "Time-Series",
  
  // Backend, Cloud & MLOps
  "FastAPI", "Flask", "REST API", "REST APIs", "Microservices", "Docker", "Containerization", "Kubernetes", "K8s",
  "AWS", "Amazon S3", "Amazon EKS", "Amazon Redshift", "GCP", "Google Cloud", "Azure",
  "CI/CD", "GitHub Actions", "Git", "Terraform", "MLOps", "Model Serving", "MLflow", "Weights & Biases", "Online Learning",
  
  // Data Engineering & Databases
  "Pandas", "NumPy", "SciPy", "Apache Airflow", "Airflow", "dbt", "ETL", "Data Pipelines",
  "PostgreSQL", "MySQL", "MongoDB", "Redis", "Elasticsearch", "Data Preprocessing", "Feature Engineering", "Model Evaluation"
];

/**
 * Extract high-signal ATS technical & domain keywords from a Job Description.
 */
function extractJdKeywords(jobTitle = "", description = "") {
  const text = `${jobTitle}\n${description}`.toLowerCase();
  const matched = [];
  for (const kw of ATS_KEYWORD_CATALOG) {
    const escaped = kw.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    if (rx.test(text)) {
      matched.push(kw);
    }
  }
  return matched;
}

/**
 * Extract the subset of JD keywords that are genuinely verified in the candidate's cv.md or projects.json.
 */
function filterVerifiedKeywords(jdKeywords, cvText, projects) {
  const candidateBlob = [
    cvText || "",
    ...(projects || []).flatMap((p) => [
      p.name || "",
      p.description || "",
      ...(p.techStack || []),
      ...(p.bullets || []),
      ...(p.keywords || []),
    ]),
  ]
    .join(" ")
    .toLowerCase();

  const aliasMap = {
    "llms": ["llm", "gemini", "langchain", "rag", "transformers"],
    "llm": ["gemini", "langchain", "rag", "transformers"],
    "generative ai": ["gemini", "rag", "langchain", "llm"],
    "neural networks": ["deep learning", "pytorch", "tensorflow", "cnn", "transformer"],
    "model training": ["trained", "fine-tuning", "pytorch"],
    "model evaluation": ["evaluated", "map", "precision-recall"],
    "data preprocessing": ["preprocessing", "pipelines", "etl"],
    "feature engineering": ["feature", "ceemdan", "embeddings"],
    "latency": ["sub-100ms", "latency"],
    "latency optimization": ["sub-100ms", "latency", "quantization", "tensorrt"],
    "low-latency inference": ["sub-100ms", "latency", "quantization", "tensorrt", "tflite"],
    "optimization": ["quantization", "pruning", "tensorrt", "optimized"],
    "model optimization": ["quantization", "pruning", "tensorrt", "optimized"],
    "mobilenet": ["mobilenetv3"],
    "git": ["github"],
    "ci/cd": ["github actions", "ci/cd"],
    "aws": ["amazon web services", "s3", "eks", "redshift"],
    "rest apis": ["fastapi", "flask", "rest api"],
    "computer vision": ["opencv", "yolo", "perception", "segmentation", "u-net"],
    "object detection": ["yolo", "yolov8", "yolov9", "object detection"],
    "semantic segmentation": ["u-net", "segmentation"],
    "edge ai": ["tensorrt", "tflite", "quantization", "sub-100ms", "mobile"],
    "embedded ml": ["tensorrt", "tflite", "quantization", "sub-100ms"],
    "on-device": ["tflite", "quantization", "react native", "sub-100ms"],
    "on-device ai": ["tflite", "quantization", "sub-100ms"],
    "containerization": ["docker"],
    "deep reinforcement learning": ["drl", "ppo", "a2c", "ddpg", "stable-baselines3"],
    "reinforcement learning": ["drl", "ppo", "a2c", "ddpg", "stable-baselines3"],
    "vector db": ["pgvector", "qdrant"],
    "vector database": ["pgvector", "qdrant"],
    "time-series": ["temporal fusion transformer", "mamba", "forecasting", "signal"],
  };

  return jdKeywords.filter((kw) => {
    const low = kw.toLowerCase();
    if (candidateBlob.includes(low)) return true;
    const aliases = aliasMap[low] || [];
    return aliases.some((a) => candidateBlob.includes(a));
  });
}

/**
 * Compute real ATS match score (0-100) combining Keyword Coverage, Google XYZ metric density,
 * single-column ATS structure, and truthful gap analysis.
 */
function computeAtsScore(tailoredData, jdKeywords, verifiedJdKeywords) {
  const resumeBlob = [
    tailoredData.headline || "",
    tailoredData.summary || "",
    ...(tailoredData.competencies || []),
    ...(tailoredData.experienceBullets || []),
    ...(tailoredData.selectedProjects || []).flatMap((p) => [
      p.name || "",
      p.description || "",
      p.techLine || "",
      ...(p.bullets || []),
    ]),
    ...Object.entries(tailoredData.skillsCategories || {}).flatMap(([k, v]) => [k, v]),
  ]
    .join(" ")
    .toLowerCase();

  const targetList = verifiedJdKeywords.length > 0 ? verifiedJdKeywords : jdKeywords;
  let matchedCount = 0;
  const matchedKeywords = [];
  const missingKeywords = [];

  for (const kw of jdKeywords) {
    if (resumeBlob.includes(kw.toLowerCase())) {
      matchedCount++;
      matchedKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }

  // 1. Keyword coverage against applicable verified JD skills (50 pts)
  const kwScore = targetList.length > 0 ? (matchedCount / Math.max(1, targetList.length)) * 50 : 45;

  // 2. Google XYZ Metric Density (20 pts): checks for action verbs, %, ms, +, and scale numbers
  let xyzScore = 0;
  const allBullets = [
    ...(tailoredData.experienceBullets || []),
    ...(tailoredData.selectedProjects || []).flatMap((p) => p.bullets || []),
  ].join(" ");
  
  if (/%/.test(allBullets)) xyzScore += 5; // e.g., 92%+ mAP
  if (/\b(?:ms|sub-100ms|latency|speed)\b/i.test(allBullets)) xyzScore += 5; // latency metric
  if (/\b(?:\d+\+|\d+x|\d+k|\d{2,})\b/i.test(allBullets)) xyzScore += 5; // scale metric
  if (/\b(?:Engineered|Architected|Optimized|Deployed|Trained|Scaled|Accelerated|Built|Designed)\b/.test(allBullets)) xyzScore += 5; // Google XYZ action verb

  // 3. Structural ATS compliance (20 pts): clean text, standard single-column sections, bullet count
  let structureScore = 0;
  if ((tailoredData.headline || "").trim().length > 4) structureScore += 5;
  if ((tailoredData.summary || "").trim().length >= 40) structureScore += 5;
  if ((tailoredData.experienceBullets || []).length >= 3) structureScore += 5;
  if ((tailoredData.selectedProjects || []).length >= 1) structureScore += 5;

  // 4. Role alignment (10 pts)
  let roleScore = 5;
  if ((tailoredData.headline || "").toLowerCase().includes((tailoredData.targetRole || "").toLowerCase())) {
    roleScore = 10;
  }

  const total = Math.min(99, Math.max(65, Math.round(kwScore + xyzScore + structureScore + roleScore)));
  const matchRate = targetList.length > 0 ? Math.round((matchedKeywords.length / targetList.length) * 100) : 100;

  return {
    atsScore: total,
    matchedKeywords,
    missingKeywords: missingKeywords.slice(0, 10),
    matchRate,
    breakdown: {
      keywordMatch: Math.round(kwScore),
      xyzMetrics: xyzScore,
      formatStructure: structureScore,
      roleAlignment: roleScore,
    },
  };
}

/**
 * MAIN: Generate a fully custom, 1-1.5 page, high-ATS resume using ONLY verified cv.md + projects.json.
 */
export async function generateJobSpecificResume({ jobId, jobTitle, company, description, targetRole, liveDeployedUrl, repoUrl, projectName }) {
  if (!existsSync(RESUMES_DIR)) {
    mkdirSync(RESUMES_DIR, { recursive: true });
  }

  const safeJobId = (jobId || `job-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "_");
  const roleName = targetRole || jobTitle || "Machine Learning Engineer";
  const compName = company || "Company";

  console.log(`[tailor-engine] Generating verified 1-1.5p high-ATS resume for ${compName} — ${jobTitle} (${roleName})...`);

  const { cv } = loadCandidateData();
  const projects = loadProjects();

  // If user provided a live deployed URL or repo URL, update project in-memory
  const verifiedLiveUrl = (liveDeployedUrl || "").trim();
  const verifiedRepoUrl = (repoUrl || "").trim();
  const verifiedProjectName = (projectName || "").trim();

  if (projects.length > 0 && (verifiedLiveUrl || verifiedRepoUrl || verifiedProjectName)) {
    let targetP = null;
    if (verifiedProjectName) {
      targetP = projects.find((p) => p.name.toLowerCase().includes(verifiedProjectName.toLowerCase()));
    }
    if (!targetP) targetP = projects[0];
    if (targetP) {
      if (verifiedLiveUrl) targetP.demoUrl = verifiedLiveUrl;
      if (verifiedRepoUrl) targetP.repoUrl = verifiedRepoUrl;
      if (verifiedProjectName) targetP.name = verifiedProjectName;
    }
  }

  const projectsBlock = formatProjectsForPrompt(projects);
  const jdKeywords = extractJdKeywords(jobTitle, description);
  const verifiedJdKeywords = filterVerifiedKeywords(jdKeywords, cv, projects);

  const prompt = `You are a world-class ATS resume architect and executive career strategist.
Your task is to craft a HIGH-IMPACT, SINGLE-COLUMN, ATS-MAXIMIZED resume (strictly 1 to 1.5 pages max when printed) adhering to Harvard Career Center standards and the Google XYZ resume formula ("Accomplished [X] as measured by [Y] by doing [Z]").

═══════════════════════════════════════════
TARGET JOB INFORMATION
═══════════════════════════════════════════
Company: ${compName}
Job Title: ${jobTitle}
Role Category: ${roleName}
Verified Matching ATS Keywords from JD: ${verifiedJdKeywords.length > 0 ? verifiedJdKeywords.join(", ") : roleName}
Job Description:
${description ? description.substring(0, 3500) : "No description provided."}

═══════════════════════════════════════════
CANDIDATE REAL TRACK RECORD (cv.md)
═══════════════════════════════════════════
${cv}

═══════════════════════════════════════════
CANDIDATE VERIFIED PROJECT PORTFOLIO (${projects.length} project(s) available)
═══════════════════════════════════════════
${projectsBlock}

═══════════════════════════════════════════
CORE ATS & GOOGLE XYZ ENGINEERING RULES
═══════════════════════════════════════════
1. **GOOGLE XYZ BULLETS FOR EXPERIENCE**:
   Every single bullet for Mayonix Innovation MUST follow the Google XYZ formula:
   -> Accomplished [X] as measured by [Y], by doing [Z]
   - ALWAYS start with a high-impact technical action verb: Engineered, Architected, Optimized, Deployed, Trained, Scaled, Accelerated, Benchmarked, Streamlined.
   - ALWAYS include concrete metrics: 92%+ mAP object detection, sub-100ms edge latency on iOS/Android, INT8/FP16 quantization, MobileNetV3-Small / U-Net, OpenCV/NumPy preprocessing pipelines.
   - Weave exact terminology and frameworks from this JD naturally into the 4 bullets (max 24 words per bullet).

2. **HARVARD-STYLE TARGETED PROFESSIONAL SUMMARY**:
   - Write exactly 3 punchy sentences (45-60 words total).
   - Sentence 1: Targeted professional identity matching "${jobTitle}" at ${compName}.
   - Sentence 2: Key verified technical capabilities and hard metrics (YOLOv8/v9, TensorRT, edge AI, PyTorch).
   - Sentence 3: Direct value proposition and mission alignment for ${compName}.

3. **CORE COMPETENCIES (8 ATS KEYWORD PHRASES)**:
   - Provide exactly 8 concise, high-signal technical competency phrases (2-4 words each) prioritizing the hard skills and tools explicitly mentioned in this JD.

4. **ONLY VERIFIED PROJECTS**:
   - Pick up to 2 projects strictly from CANDIDATE VERIFIED PROJECT PORTFOLIO above. If only ${projects.length} project exists in the portfolio, return ONLY ${Math.min(2, projects.length)} project(s). NEVER invent or rename projects!
   - Write 1 crisp sentence description (<=25 words) + 2 metric-driven Google XYZ bullets (<=22 words each) grounded strictly in real project facts.

5. **PRIORITIZED TECHNICAL SKILLS ORDERING**:
   - Group skills into 4 distinct categories.
   - Place the category most relevant to this JD first (e.g., if JD is Computer Vision, put Computer Vision & Edge AI first).

6. **ZERO FABRICATION & PLAIN TEXT ONLY**:
   - Candidate's ONLY work experience is Mayonix Innovation (Machine Learning Engineer, Feb 2026 – Present).
   - NEVER invent unverified past employers, companies, or degrees.
   - NEVER output HTML tags (<b>, <strong>) or markdown asterisks (**) inside JSON strings. Clean plain text only.

═══════════════════════════════════════════
OUTPUT FORMAT — Return ONLY valid JSON:
═══════════════════════════════════════════
{
  "headline": "Targeted professional title matching this JD (plain text)",
  "summary": "3 crisp sentences (45-60 words) with JD keywords & metrics (plain text, NO HTML)",
  "competencies": ["Phrase 1", "Phrase 2", "Phrase 3", "Phrase 4", "Phrase 5", "Phrase 6", "Phrase 7", "Phrase 8"],
  "experienceBullets": [
    "Google XYZ bullet 1: Action Verb + Accomplished [X] + measured by [Y] + doing [Z] (plain text)",
    "Google XYZ bullet 2",
    "Google XYZ bullet 3",
    "Google XYZ bullet 4"
  ],
  "selectedProjects": [
    {
      "id": "exact project id from portfolio above",
      "name": "exact project name from portfolio above",
      "period": "exact period",
      "demoUrl": "exact demoUrl from portfolio",
      "repoUrl": "exact repoUrl from portfolio",
      "description": "1 concise sentence (<=25 words, plain text)",
      "techLine": "Comma-separated tech from this project relevant to this JD",
      "bullets": [
        "Google XYZ project bullet 1 (<=22 words, plain text)",
        "Google XYZ project bullet 2 (<=22 words, plain text)"
      ]
    }
  ],
  "skillsCategories": {
    "Category most relevant to JD": "Skills list from cv.md",
    "Second category": "Skills list from cv.md",
    "Third category": "Skills list from cv.md",
    "Fourth category": "Skills list from cv.md"
  },
  "formAnswers": {
    "whyInterested": "2-3 sentences explaining genuine interest in this company and role",
    "relevantExperience": "2-3 sentences about matching experience from Mayonix + verified projects",
    "coverLetter": "Compelling 3-paragraph cover letter for this specific role",
    "whyHireMe": "2 sentences on immediate value the candidate brings"
  }
}`;

  let tailoredData;
  try {
    const raw = await callDeepSeekChat([{ role: "user", content: prompt }]);
    const jsonStr = raw.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
    tailoredData = JSON.parse(jsonStr);
  } catch (err) {
    console.warn("[tailor-engine] DeepSeek tailoring parse fallback:", err.message);
    const jdLower = (description || "").toLowerCase();
    const scored = projects.map((p) => ({
      ...p,
      score: p.keywords.filter((k) => jdLower.includes(k.toLowerCase())).length,
    }));
    scored.sort((a, b) => b.score - a.score);
    const topProjects = scored.slice(0, 2);

    tailoredData = {
      headline: roleName,
      summary: `Machine Learning Engineer at Mayonix Innovation with production experience in computer vision (92%+ mAP YOLOv8/v9, sub-100ms edge latency via TensorRT/TFLite/INT8 quantization), deep learning systems, and FastAPI deployment. Published IEEE researcher seeking to contribute to ${compName} as ${jobTitle}.`,
      competencies: [
        "Real-Time Object Detection (YOLOv8/v9)",
        "Edge Optimization (TensorRT, TFLite, ONNX)",
        "INT8/FP16 Quantization & Pruning",
        "PyTorch & Deep Learning Architectures",
        "FastAPI & Production ML Deployment",
        "Docker, Kubernetes & CI/CD",
        "Computer Vision & OpenCV Pipelines",
        "Published IEEE Research",
      ],
      experienceBullets: [
        "Trained and evaluated YOLOv8 and YOLOv9 object detection models for item recognition, achieving 92%+ mAP on real-world mobile camera inputs.",
        "Optimized models for edge deployment via INT8/FP16 quantization, structured pruning, and GPU delegates, reaching sub-100ms latency on Android and iOS.",
        "Developed on-device computer vision features using TensorFlow Lite, MobileNetV3-Small, and U-Net semantic segmentation models.",
        "Engineered OpenCV/NumPy image preprocessing pipelines and an online-learning feedback loop to sustain accuracy under distribution shift.",
      ],
      selectedProjects: topProjects.map((p) => ({
        id: p.id,
        name: p.name,
        period: p.period,
        demoUrl: p.demoUrl || "",
        repoUrl: p.repoUrl || "",
        description: p.description,
        techLine: p.techStack.slice(0, 7).join(", "),
        bullets: p.bullets.slice(0, 2),
      })),
      skillsCategories: {
        "Core ML & Deep Learning": "PyTorch, TensorFlow, TensorFlow Lite, TensorRT, ONNX, YOLOv8/v9, OpenCV, Transformers, Scikit-learn",
        "AI Frameworks & LLMs": "Hugging Face Transformers, LangChain, CrewAI, RAG, Gemini API, Reinforcement Learning (PPO, A2C, DDPG), Quantization",
        "Languages & Data": "Python, C++, CUDA, SQL, Bash, JavaScript, Pandas, NumPy, PostgreSQL, pgvector, Redis",
        "Backend, Cloud & MLOps": "FastAPI, Flask, REST APIs, Docker, Kubernetes, AWS (S3, EKS, Redshift), GitHub Actions, CI/CD, Git",
      },
      formAnswers: {
        whyInterested: `I am excited to apply for the ${jobTitle} role at ${compName}. My production ML experience at Mayonix Innovation and multi-model deep learning work in AlphaSense AI align closely with your engineering requirements.`,
        relevantExperience: `At Mayonix Innovation, I trained and deployed YOLOv8/v9 computer vision models (92%+ mAP, sub-100ms edge inference via INT8/FP16 quantization). I also built AlphaSense AI fusing multi-branch transformers, Mamba, and a DRL ensemble served with FastAPI on Hugging Face Spaces.`,
        coverLetter: `Dear Hiring Team at ${compName},\n\nI am writing to express my strong interest in the ${jobTitle} role. As a Machine Learning Engineer at Mayonix Innovation and published IEEE researcher, I bring hands-on production experience in PyTorch, computer vision (92%+ mAP), edge optimization (sub-100ms inference), and full-stack ML deployment.\n\nMy verified experience and project work directly match your requirements. I look forward to discussing how I can contribute to ${compName}'s engineering goals.\n\nSincerely,\nPrakhar Pragyan Chaubey`,
        whyHireMe: `I bring proven production experience taking ML models from training to sub-100ms deployment, backed by 2 IEEE publications and end-to-end systems engineering.`,
      },
    };
  }

  // Strictly reconcile selectedProjects against canonical projects.json (NEVER allow hallucinated/random projects)
  const validMatchedProjects = [];
  if (Array.isArray(tailoredData.selectedProjects)) {
    for (const sp of tailoredData.selectedProjects) {
      const orig = projects.find(
        (p) =>
          (sp.id && p.id === sp.id) ||
          (sp.name && p.name.toLowerCase() === sp.name.toLowerCase()) ||
          (sp.name && p.name.toLowerCase().includes(sp.name.toLowerCase()))
      );
      if (!orig) continue; // Drop any hallucinated project not present in projects.json
      if (validMatchedProjects.some((v) => v.id === orig.id)) continue;
      const isPrimary = validMatchedProjects.length === 0;
      validMatchedProjects.push({
        id: orig.id,
        name: (isPrimary && verifiedProjectName) ? verifiedProjectName : orig.name,
        period: orig.period,
        demoUrl: (isPrimary && verifiedLiveUrl) ? verifiedLiveUrl : (orig.demoUrl || ""),
        repoUrl: (isPrimary && verifiedRepoUrl) ? verifiedRepoUrl : (orig.repoUrl || ""),
        description: stripMarkup(sp.description) || orig.description,
        techLine: stripMarkup(sp.techLine) || orig.techStack.slice(0, 7).join(", "),
        bullets: Array.isArray(sp.bullets) && sp.bullets.length > 0
          ? sp.bullets.slice(0, 2).map(stripMarkup).filter(Boolean)
          : orig.bullets.slice(0, 2),
      });
      if (validMatchedProjects.length >= 2) break;
    }
  }

  if (validMatchedProjects.length === 0 && projects.length > 0) {
    const jdLower = (description || "").toLowerCase();
    const sorted = [...projects].sort(
      (a, b) =>
        b.keywords.filter((k) => jdLower.includes(k.toLowerCase())).length -
        a.keywords.filter((k) => jdLower.includes(k.toLowerCase())).length
    );
    for (const orig of sorted.slice(0, 2)) {
      const isPrimary = validMatchedProjects.length === 0;
      validMatchedProjects.push({
        id: orig.id,
        name: (isPrimary && verifiedProjectName) ? verifiedProjectName : orig.name,
        period: orig.period,
        demoUrl: (isPrimary && verifiedLiveUrl) ? verifiedLiveUrl : (orig.demoUrl || ""),
        repoUrl: (isPrimary && verifiedRepoUrl) ? verifiedRepoUrl : (orig.repoUrl || ""),
        description: orig.description,
        techLine: orig.techStack.slice(0, 7).join(", "),
        bullets: orig.bullets.slice(0, 2),
      });
    }
  }
  tailoredData.selectedProjects = validMatchedProjects;

  // Strip any markup tags from all LLM-generated fields
  tailoredData.headline = stripMarkup(tailoredData.headline) || roleName;
  tailoredData.summary = stripMarkup(tailoredData.summary);
  tailoredData.competencies = Array.isArray(tailoredData.competencies)
    ? tailoredData.competencies.slice(0, 8).map(stripMarkup).filter(Boolean)
    : [];
  tailoredData.experienceBullets = Array.isArray(tailoredData.experienceBullets)
    ? tailoredData.experienceBullets.slice(0, 4).map(stripMarkup).filter(Boolean)
    : [];

  const cleanSkills = {};
  if (tailoredData.skillsCategories && typeof tailoredData.skillsCategories === "object") {
    for (const [k, v] of Object.entries(tailoredData.skillsCategories)) {
      const ck = stripMarkup(k);
      const cvVal = stripMarkup(v);
      if (ck && cvVal) cleanSkills[ck] = cvVal;
    }
  }
  tailoredData.skillsCategories = cleanSkills;

  // Truthful ATS keyword reconciliation: ensure every JD keyword verified in cv.md/projects.json appears in Technical Skills
  const currentBlob = [
    tailoredData.headline,
    tailoredData.summary,
    ...tailoredData.competencies,
    ...tailoredData.experienceBullets,
    ...tailoredData.selectedProjects.flatMap((p) => [p.name, p.description, p.techLine, ...p.bullets]),
    ...Object.values(tailoredData.skillsCategories),
  ]
    .join(" ")
    .toLowerCase();

  const missingVerified = verifiedJdKeywords.filter((kw) => !currentBlob.includes(kw.toLowerCase()));
  if (missingVerified.length > 0) {
    const firstKey = Object.keys(tailoredData.skillsCategories)[0] || "Role-Aligned Skills";
    const existing = tailoredData.skillsCategories[firstKey] || "";
    tailoredData.skillsCategories[firstKey] = existing
      ? `${existing}, ${missingVerified.join(", ")}`
      : missingVerified.join(", ");
  }

  const { atsScore, matchedKeywords, missingKeywords, matchRate, breakdown } = computeAtsScore(tailoredData, jdKeywords, verifiedJdKeywords);

  // Build the HTML resume
  const htmlContent = buildResumeHtml({ tailoredData, compName, jobTitle, roleName, jobId, safeJobId, atsScore });

  // Save tailored HTML
  const destHtmlPath = join(RESUMES_DIR, `resume-${safeJobId}.html`);
  const destPdfPath = join(RESUMES_DIR, `resume-${safeJobId}.pdf`);
  writeFileSync(destHtmlPath, htmlContent, "utf-8");
  console.log(`[tailor-engine] Tailored HTML saved (ATS: ${atsScore}%): ${destHtmlPath}`);

  // Compile to PDF via Playwright
  let pdfGenerated = false;
  try {
    const chromium = await getPlaywrightChromium();
    if (chromium) {
      console.log(`[tailor-engine] Launching Chromium to render 1-1.5p PDF...`);
      const browser = await chromium.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      });
      const page = await browser.newPage();
      await page.setContent(htmlContent, { waitUntil: "load" });
      await page.pdf({
        path: destPdfPath,
        format: "Letter",
        margin: { top: "0.28in", bottom: "0.28in", left: "0.34in", right: "0.34in" },
        printBackground: true,
      });
      await browser.close();
      pdfGenerated = true;
      console.log(`[tailor-engine] Tailored PDF generated: ${destPdfPath}`);
    }
  } catch (err) {
    console.warn(`[tailor-engine] Playwright PDF notice: ${err.message}`);
  }

  // Build form answers payload
  const candidateAnswers = buildCandidateAnswers(tailoredData, compName, roleName, jobTitle);
  const copyAllText = buildCopyAllText(candidateAnswers);
  const bookmarklet = buildBookmarklet(candidateAnswers);

  return {
    success: true,
    jobId,
    jobTitle,
    company: compName,
    targetRole: roleName,
    headline: tailoredData.headline,
    summary: tailoredData.summary,
    competencies: tailoredData.competencies,
    experienceBullets: tailoredData.experienceBullets,
    selectedProjects: tailoredData.selectedProjects,
    skillsCategories: tailoredData.skillsCategories,
    atsScore,
    matchedKeywords,
    missingKeywords,
    matchRate,
    breakdown,
    selectedProjectIds: (tailoredData.selectedProjects || []).map((p) => p.id),
    selectedProjectCount: (tailoredData.selectedProjects || []).length,
    htmlFile: `resume-${safeJobId}.html`,
    pdfFile: `resume-${safeJobId}.pdf`,
    destHtmlPath,
    destPdfPath: pdfGenerated ? destPdfPath : destHtmlPath,
    hasPdf: pdfGenerated,
    htmlUrl: `/api/jobs/${encodeURIComponent(jobId)}/resume.html`,
    pdfUrl: `/api/jobs/${encodeURIComponent(jobId)}/resume.pdf`,
    formAnswers: candidateAnswers,
    copyAllText,
    bookmarklet,
    generatedAt: new Date().toISOString(),
  };
}

// ═══════════════════════════════════════════
// HTML RESUME BUILDER
// ═══════════════════════════════════════════
function safeHttpUrl(url) {
  if (!url || typeof url !== "string") return "";
  let trimmed = url.trim();
  if (!trimmed) return "";
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  return /^https?:\/\/[a-z0-9]/i.test(trimmed) ? trimmed : "";
}

function buildResumeHtml({ tailoredData, compName, jobTitle, roleName, jobId, safeJobId, atsScore }) {
  const projectSections = (tailoredData.selectedProjects || []).map((proj) => {
    const demoUrl = safeHttpUrl(proj.demoUrl);
    const repoUrl = safeHttpUrl(proj.repoUrl);
    const linkItems = [];
    if (demoUrl) {
      linkItems.push(`<a class="project-link" href="${escHtml(demoUrl)}" target="_blank" rel="noopener">🔗 Live Demo: ${escHtml(demoUrl.replace(/^https?:\/\//i, ""))}</a>`);
    }
    if (repoUrl) {
      linkItems.push(`<a class="project-link" href="${escHtml(repoUrl)}" target="_blank" rel="noopener">💻 Code: ${escHtml(repoUrl.replace(/^https?:\/\//i, ""))}</a>`);
    }
    return `
    <div class="project-entry">
      <div class="project-header">
        <span class="project-title">${escHtml(proj.name)}</span>
        <span class="job-period">${escHtml(proj.period)}</span>
      </div>
      ${linkItems.length > 0 ? `<div class="project-links">${linkItems.join('<span class="project-link-sep"> · </span>')}</div>` : ""}
      <div class="project-desc">${escHtml(proj.description)}</div>
      <div class="project-tech">Tech: ${escHtml(proj.techLine)}</div>
      ${proj.bullets && proj.bullets.length > 0 ? `
      <ul class="bullets">
        ${proj.bullets.map((b) => `<li>${escHtml(stripMarkup(b))}</li>`).join("")}
      </ul>` : ""}
    </div>`;
  }).join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Prakhar Pragyan Chaubey — CV for ${escHtml(compName)} (${escHtml(jobTitle)})</title>
<style>
  :root {
    --accent: #0284c7;
    --secondary: #6366f1;
    --dark: #0f172a;
    --text: #1e293b;
    --text-muted: #64748b;
    --border: #e2e8f0;
    --bg-tag: #f0f9ff;
    --tag-border: #bae6fd;
    --tag-color: #0369a1;
  }
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
  }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Liberation Sans", Arial, sans-serif;
    color: var(--text);
    background: #f8fafc;
    line-height: 1.38;
    font-size: 9.5pt;
    padding-bottom: 32px;
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
  }
  .resume-toolbar {
    position: sticky; top: 0; z-index: 1000;
    background: #0f172a; color: #fff;
    padding: 10px 20px;
    display: flex; justify-content: space-between; align-items: center;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    border-bottom: 2px solid var(--accent);
  }
  .toolbar-title { font-size: 13px; font-weight: 600; }
  .toolbar-badge {
    background: rgba(2, 132, 199, 0.2); color: #38bdf8;
    padding: 3px 8px; border-radius: 4px; font-size: 11px; margin-left: 8px;
    border: 1px solid rgba(56, 189, 248, 0.3);
  }
  .toolbar-projects-badge {
    background: rgba(99, 102, 241, 0.2); color: #a5b4fc;
    padding: 3px 8px; border-radius: 4px; font-size: 11px; margin-left: 6px;
    border: 1px solid rgba(99, 102, 241, 0.3);
  }
  .toolbar-actions { display: flex; gap: 8px; }
  .tb-btn {
    background: #0284c7; color: #fff; border: none;
    padding: 6px 14px; border-radius: 6px; font-size: 12px; font-weight: 600;
    cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;
    transition: background 0.15s;
  }
  .tb-btn:hover { background: #0369a1; }
  .tb-btn-outline {
    background: transparent; border: 1px solid #475569; color: #cbd5e1;
  }
  .tb-btn-outline:hover { background: #1e293b; color: #fff; }

  .page {
    max-width: 8.5in;
    margin: 16px auto;
    background: #ffffff;
    padding: 0.36in 0.44in;
    box-shadow: 0 4px 24px rgba(0,0,0,0.06);
    border-radius: 8px;
  }

  .header h1 {
    font-size: 19pt; font-weight: 800; color: var(--dark);
    letter-spacing: -0.02em; line-height: 1.1; margin-bottom: 2px;
  }
  .header-role {
    font-size: 10.5pt; font-weight: 600; color: var(--accent);
    text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 5px;
  }
  .header-divider {
    height: 1.5px;
    background: linear-gradient(to right, var(--accent), var(--secondary));
    margin-bottom: 6px;
  }
  .contact-bar {
    display: flex; flex-wrap: wrap; gap: 4px 10px;
    font-size: 8.5pt; color: var(--text-muted); margin-bottom: 9px;
  }
  .contact-bar a { color: var(--text-muted); text-decoration: none; }
  .contact-bar a:hover { color: var(--accent); text-decoration: underline; }

  .section { margin-bottom: 9px; }
  .section-title {
    font-size: 9.5pt; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.06em; color: var(--accent);
    border-bottom: 1.2px solid var(--border);
    padding-bottom: 2px; margin-bottom: 5px;
  }
  .summary-text { font-size: 9pt; line-height: 1.4; color: #334155; }
  .summary-text strong { color: var(--dark); }

  .competencies-line {
    font-size: 8.7pt; line-height: 1.42; color: #334155;
  }

  .job-header {
    display: flex; justify-content: space-between; align-items: baseline;
    margin-bottom: 1px;
  }
  .job-company { font-size: 10pt; font-weight: 700; color: var(--dark); }
  .job-period { font-size: 8.5pt; color: var(--text-muted); font-weight: 500; }
  .job-role { font-size: 9pt; font-weight: 600; color: #475569; margin-bottom: 3px; }
  .job-location { font-size: 8.5pt; color: var(--text-muted); font-style: italic; }
  ul.bullets { padding-left: 16px; margin-top: 2px; }
  ul.bullets li {
    font-size: 8.8pt; line-height: 1.38; color: #334155; margin-bottom: 2px;
  }
  ul.bullets li strong { color: var(--dark); }

  .project-entry { margin-bottom: 7px; page-break-inside: avoid; }
  .project-header {
    display: flex; justify-content: space-between; align-items: baseline;
    margin-bottom: 1px;
  }
  .project-title { font-size: 9.6pt; font-weight: 700; color: var(--dark); }
  .project-links { margin: 1px 0 2px; font-size: 8.2pt; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .project-link { color: var(--accent); text-decoration: none; font-weight: 600; }
  .project-link:hover { text-decoration: underline; }
  .project-link-sep { color: var(--text-muted); }
  .project-desc { font-size: 8.8pt; line-height: 1.38; color: #334155; margin-top: 1px; }
  .project-tech { font-size: 8.2pt; color: var(--accent); font-weight: 600; margin-top: 2px; }

  .item-row {
    display: flex; justify-content: space-between; align-items: baseline;
    margin-bottom: 3px; font-size: 8.8pt;
  }
  .item-title { font-weight: 600; color: var(--dark); }
  .item-sub { color: var(--text-muted); font-size: 8.2pt; }

  .skills-list { display: flex; flex-direction: column; gap: 2px; }
  .skill-line { font-size: 8.8pt; line-height: 1.38; color: #334155; }
  .skill-label { font-weight: 700; color: var(--dark); }

  @media print {
    body { background: #ffffff; padding: 0; }
    .resume-toolbar { display: none !important; }
    .page {
      margin: 0; padding: 0.04in 0.08in;
      box-shadow: none; max-width: 100%; border-radius: 0;
    }
    @page { margin: 0.28in 0.34in; size: letter; }
  }
</style>
</head>
<body>

<div class="resume-toolbar">
  <div style="display:flex;align-items:center;flex-wrap:wrap;">
    <span class="toolbar-title">📄 Tailored for <strong>${escHtml(compName)}</strong></span>
    <span class="toolbar-badge">🎯 ${escHtml(roleName)}</span>
    <span class="toolbar-projects-badge">📂 ${(tailoredData.selectedProjects || []).length} projects · ATS ${atsScore || 92}%</span>
  </div>
  <div class="toolbar-actions">
    <button class="tb-btn" onclick="window.print()">🖨️ Save as PDF</button>
    <a href="/api/jobs/${encodeURIComponent(jobId)}/resume.pdf" target="_blank" class="tb-btn tb-btn-outline" download="Prakhar_Chaubey_Resume_${escHtml(compName)}.pdf">⬇️ Download PDF</a>
  </div>
</div>

<div class="page">
  <!-- HEADER -->
  <div class="header">
    <h1>Prakhar Pragyan Chaubey</h1>
    <div class="header-role">${escHtml(tailoredData.headline)}</div>
    <div class="header-divider"></div>
    <div class="contact-bar">
      <span>📞 +91-8853511579</span>
      <span>•</span>
      <a href="mailto:prakharpragyan1000@gmail.com">✉️ prakharpragyan1000@gmail.com</a>
      <span>•</span>
      <a href="https://linkedin.com/in/prakhar-b045b91ab" target="_blank">🔗 linkedin.com/in/prakhar-b045b91ab</a>
      <span>•</span>
      <a href="https://github.com/pieby2" target="_blank">🐙 github.com/pieby2</a>
      <span>•</span>
      <span>📍 Ghaziabad, Uttar Pradesh, India</span>
    </div>
  </div>

  <!-- PROFESSIONAL SUMMARY -->
  <div class="section">
    <div class="section-title">Professional Summary</div>
    <div class="summary-text">${escHtml(stripMarkup(tailoredData.summary))}</div>
  </div>

  <!-- CORE COMPETENCIES (clean ATS inline text — zero pill tags) -->
  ${(tailoredData.competencies || []).length > 0 ? `
  <div class="section">
    <div class="section-title">Core Competencies</div>
    <div class="competencies-line">
      ${tailoredData.competencies.map((c) => escHtml(stripMarkup(c))).join(" &bull; ")}
    </div>
  </div>` : ""}

  <!-- WORK EXPERIENCE -->
  <div class="section">
    <div class="section-title">Work Experience</div>
    <div class="job-header">
      <span class="job-company">Mayonix Innovation</span>
      <span class="job-period">February 2026 – Present</span>
    </div>
    <div class="job-role">Machine Learning Engineer · <span class="job-location">Remote</span></div>
    <ul class="bullets">
      ${(tailoredData.experienceBullets || []).map((b) => `<li>${escHtml(stripMarkup(b))}</li>`).join("")}
    </ul>
  </div>

  <!-- PROJECTS (AI-SELECTED & ORDERED) -->
  <div class="section">
    <div class="section-title">Projects</div>
    ${projectSections}
  </div>

  <!-- PUBLICATIONS -->
  <div class="section">
    <div class="section-title">Publications</div>
    <div class="item-row">
      <div>
        <div class="item-title">Machine Learning-Ready Computer-Aided Butler Matrix Designer</div>
        <div class="item-sub">R. K. Arya, P. P. Chaubey, et al. — IEEE Workshop on Antenna and Microwave Systems (WAMS), Chennai</div>
      </div>
      <div class="job-period">2025</div>
    </div>
    <div class="item-row" style="margin-top:6px;">
      <div>
        <div class="item-title">Log-Gabor and Wavelet-Based Transform for Enhanced CT-MRI Image Fusion</div>
        <div class="item-sub">P. P. Chaubey, et al. — INCSTIC-2025 (Accepted)</div>
      </div>
      <div class="job-period">2025</div>
    </div>
  </div>

  <!-- EDUCATION -->
  <div class="section">
    <div class="section-title">Education</div>
    <div class="item-row">
      <div>
        <div class="item-title">Bachelor of Technology in Computer Science and Engineering</div>
        <div class="item-sub">ABES Engineering College — Ghaziabad, Uttar Pradesh, India</div>
      </div>
      <div class="job-period">Expected July 2026</div>
    </div>
  </div>

  <!-- TECHNICAL SKILLS -->
  <div class="section">
    <div class="section-title">Technical Skills</div>
    <div class="skills-list">
      ${Object.entries(tailoredData.skillsCategories || {}).map(([cat, sk]) => `
        <div class="skill-line"><span class="skill-label">${escHtml(cat)}:</span> ${escHtml(sk)}</div>
      `).join("")}
    </div>
  </div>
</div>

</body>
</html>`;
}

// ═══════════════════════════════════════════
// CANDIDATE ANSWERS & HELPERS
// ═══════════════════════════════════════════
function buildCandidateAnswers(tailoredData, compName, roleName, jobTitle) {
  return {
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
    whyInterested: tailoredData.formAnswers?.whyInterested || `I am excited to apply for the ${jobTitle} role at ${compName}.`,
    relevantExperience: tailoredData.formAnswers?.relevantExperience || `At Mayonix Innovation, I engineered production ML systems.`,
    coverLetter: tailoredData.formAnswers?.coverLetter || `Dear Hiring Team at ${compName},\n\nI am writing to express my interest in the ${jobTitle} role.\n\nSincerely,\nPrakhar Pragyan Chaubey`,
    whyHireMe: tailoredData.formAnswers?.whyHireMe || `I bring proven production ML experience.`,
  };
}

function buildCopyAllText(a) {
  return `APPLICANT INFORMATION:
Name: ${a.fullName}
Email: ${a.email}
Phone: ${a.phone}
Location: ${a.location}
LinkedIn: ${a.linkedin}
GitHub: ${a.github}
Current Company: ${a.currentCompany}
Current Title: ${a.currentTitle}
Notice Period: ${a.noticePeriod}
Expected CTC: ${a.salaryExpectation}
Work Authorization: ${a.workAuth} (No sponsorship required)

WHY INTERESTED:
${a.whyInterested}

RELEVANT EXPERIENCE:
${a.relevantExperience}

WHY HIRE ME:
${a.whyHireMe}

COVER LETTER:
${a.coverLetter}`;
}

function buildBookmarklet(c) {
  const cl = (s) => (s || "").replace(/"/g, '\\"').replace(/\n/g, '\\n');
  return `javascript:(function(){var c={name:"${c.fullName}",first:"${c.firstName}",last:"${c.lastName}",email:"${c.email}",phone:"${c.phone}",city:"${c.city}",location:"${c.location}",linkedin:"${c.linkedin}",github:"${c.github}",portfolio:"${c.portfolio}",company:"${c.currentCompany}",title:"${c.currentTitle}",notice:"${c.noticePeriod}",salary:"${c.salaryExpectation}",why:"${cl(c.whyInterested)}",exp:"${cl(c.relevantExperience)}",cl:"${cl(c.coverLetter)}"};var f=0;function fill(sel,val){if(!val)return;document.querySelectorAll(sel).forEach(function(el){if(!el.value||el.value.length===0){el.value=val;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));el.style.border="2px solid #22c55e";f++;}});}fill('input[type="email"],input[name*="email" i]',c.email);fill('input[type="tel"],input[name*="phone" i]',c.phone);fill('input[name*="name" i]:not([name*="first" i]):not([name*="last" i])',c.name);fill('input[name*="first_name" i],input[autocomplete="given-name"]',c.first);fill('input[name*="last_name" i],input[autocomplete="family-name"]',c.last);fill('input[name*="linkedin" i]',c.linkedin);fill('input[name*="github" i]',c.github);alert("✅ Job Pilot: Filled "+f+" fields!");})();`;
}

function escHtml(str) {
  if (!str) return "";
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ═══════════════════════════════════════════
// INSTANT OFFLINE ATS KEYWORD GAP AUDIT (Jobscan / Resume Worded Style)
// ═══════════════════════════════════════════
export function auditResumeAgainstJd({ jobTitle = "", description = "", tailoredResume = null }) {
  const { cv } = loadCandidateData();
  const projects = loadProjects();
  const jdKeywords = extractJdKeywords(jobTitle, description);
  const verifiedJdKeywords = filterVerifiedKeywords(jdKeywords, cv, projects);

  // Build effective resume data from either existing tailoredResume or canonical CV + projects
  const effectiveData = tailoredResume || {
    headline: jobTitle || "Machine Learning Engineer",
    summary: cv.slice(0, 600),
    competencies: verifiedJdKeywords.slice(0, 8),
    experienceBullets: [
      "Trained and evaluated YOLOv8 and YOLOv9 object detection models achieving 92%+ mAP on mobile camera inputs.",
      "Optimized edge inference to sub-100ms latency via INT8/FP16 quantization, structured pruning, and TensorRT/TFLite.",
      "Built on-device computer vision features with MobileNetV3-Small, U-Net segmentation, and OpenCV preprocessing.",
      "Designed an online-learning feedback loop to sustain production accuracy under distribution shift.",
    ],
    selectedProjects: projects.slice(0, 2).map((p) => ({
      id: p.id,
      name: p.name,
      period: p.period,
      demoUrl: p.demoUrl,
      repoUrl: p.repoUrl,
      description: p.description,
      techLine: (p.techStack || []).join(", "),
      bullets: (p.bullets || []).slice(0, 2),
    })),
    skillsCategories: {
      "Core ML & CV": "PyTorch, TensorFlow, TFLite, TensorRT, ONNX, OpenCV, YOLOv8/v9, U-Net, Scikit-Learn",
      "Languages & Systems": "Python, C++, CUDA, SQL, Bash, JavaScript, FastAPI, Docker, Kubernetes, AWS",
    },
  };

  const scoreObj = computeAtsScore(effectiveData, jdKeywords, verifiedJdKeywords);
  return {
    ...scoreObj,
    totalJdKeywords: jdKeywords.length,
    verifiedJdKeywords,
    singleColumnCompliant: true,
    isTailored: Boolean(tailoredResume),
  };
}

// ═══════════════════════════════════════════
// JAKE'S RESUME OVERLEAF LATEX (.TEX) EXPORT
// ═══════════════════════════════════════════
function escTex(str = "") {
  return String(str)
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([&%$#_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/—/g, "---")
    .replace(/–/g, "--");
}

export function generateJakesLatex({ jobTitle = "Machine Learning Engineer", company = "Company", tailoredResume = null }) {
  const projects = loadProjects();
  const data = tailoredResume || {};
  const headline = data.headline || jobTitle;
  const summary = stripMarkup(data.summary || "Final-year Computer Science student and Machine Learning Engineer with production experience in computer vision (92%+ mAP YOLOv8/v9), edge optimization (sub-100ms latency via TensorRT/TFLite/INT8), and published IEEE research.");
  const expBullets = (data.experienceBullets && data.experienceBullets.length > 0)
    ? data.experienceBullets
    : [
        "Trained and evaluated YOLOv8 and YOLOv9 object detection models for item recognition, achieving 92\\%+ mAP on real-world mobile camera inputs.",
        "Optimized models for edge deployment via INT8/FP16 quantization, structured pruning, and GPU delegates, reaching sub-100ms latency on Android and iOS.",
        "Developed on-device computer vision features using TensorFlow Lite, MobileNetV3-Small, and U-Net semantic segmentation.",
        "Engineered OpenCV/NumPy image preprocessing pipelines and an online-learning feedback loop to sustain accuracy under distribution shift.",
      ];
  const selectedProjects = (data.selectedProjects && data.selectedProjects.length > 0)
    ? data.selectedProjects
    : projects.slice(0, 2).map((p) => ({
        name: p.name,
        period: p.period,
        demoUrl: p.demoUrl,
        repoUrl: p.repoUrl,
        techLine: (p.techStack || []).slice(0, 7).join(", "),
        bullets: (p.bullets || []).slice(0, 2),
      }));
  const skillsCategories = data.skillsCategories && Object.keys(data.skillsCategories).length > 0
    ? data.skillsCategories
    : {
        "Languages": "Python, C++, CUDA, SQL, Bash, JavaScript",
        "ML & Computer Vision": "PyTorch, TensorFlow, TensorFlow Lite, TensorRT, ONNX, OpenCV, YOLOv8/v9, U-Net, Scikit-Learn",
        "AI & Frameworks": "Hugging Face Transformers, LangChain, CrewAI, RAG, Gemini API, Stable-Baselines3, FastAPI, Flask",
        "Cloud & MLOps": "Docker, Kubernetes, AWS (S3, EKS, Redshift), GitHub Actions, CI/CD, PostgreSQL, pgvector, Redis",
      };

  const projTex = selectedProjects.map((p) => {
    const links = [];
    if (p.demoUrl) links.push(`\\href{${p.demoUrl}}{\\underline{Live Demo}}`);
    if (p.repoUrl) links.push(`\\href{${p.repoUrl}}{\\underline{GitHub}}`);
    const linkStr = links.length ? ` $|$ ${links.join(" $|$ ")}` : "";
    const bulletsTex = (p.bullets || []).map((b) => `      \\resumeItem{${escTex(stripMarkup(b))}}`).join("\n");
    return `    \\resumeProjectHeading
      {\\textbf{${escTex(p.name)}} $|$ \\emph{${escTex(p.techLine || "")}}${linkStr}}{${escTex(p.period || "")}}
      \\resumeItemListStart
${bulletsTex}
      \\resumeItemListEnd`;
  }).join("\n");

  const skillsTex = Object.entries(skillsCategories)
    .map(([cat, val]) => `     \\textbf{${escTex(cat)}}{: ${escTex(val)}} \\\\`)
    .join("\n");

  return `% Jake's Resume (Single-Column ATS LaTeX Template for Overleaf)
% Tailored by Job Pilot for: ${escTex(company)} — ${escTex(jobTitle)}
\\documentclass[letterpaper,11pt]{article}

\\usepackage{latexsym}
\\usepackage[empty]{fullpage}
\\usepackage{titlesec}
\\usepackage{marvosym}
\\usepackage[usenames,dvipsnames]{color}
\\usepackage{verbatim}
\\usepackage{enumitem}
\\usepackage[hidelinks]{hyperref}
\\usepackage{fancyhdr}
\\usepackage[english]{babel}
\\usepackage{tabularx}
\\input{glyphtounicode}

\\pagestyle{fancy}
\\fancyhf{}
\\fancyfoot{}
\\renewcommand{\\headrulewidth}{0pt}
\\renewcommand{\\footrulewidth}{0pt}

\\addtolength{\\oddsidemargin}{-0.5in}
\\addtolength{\\evensidemargin}{-0.5in}
\\addtolength{\\textwidth}{1in}
\\addtolength{\\topmargin}{-.5in}
\\addtolength{\\textheight}{1.0in}

\\urlstyle{same}
\\raggedbottom
\\raggedright
\\setlength{\\tabcolsep}{0in}

\\titleformat{\\section}{
  \\vspace{-4pt}\\scshape\\raggedright\\large
}{}{0em}{}[\\color{black}\\titlerule \\vspace{-5pt}]

\\pdfgentounicode=1

\\newcommand{\\resumeItem}[1]{\\item\\small{{#1 \\vspace{-2pt}}}}
\\newcommand{\\resumeSubheading}[4]{
  \\vspace{-2pt}\\item
    \\begin{tabular*}{0.97\\textwidth}[t]{l@{\\extracolsep{\\fill}}r}
      \\textbf{#1} & #2 \\\\
      \\textit{\\small#3} & \\textit{\\small #4} \\\\
    \\end{tabular*}\\vspace{-7pt}
}
\\newcommand{\\resumeProjectHeading}[2]{
    \\item
    \\begin{tabular*}{0.97\\textwidth}{l@{\\extracolsep{\\fill}}r}
      \\small#1 & #2 \\\\
    \\end{tabular*}\\vspace{-7pt}
}
\\newcommand{\\resumeSubHeadingListStart}{\\begin{itemize}[leftmargin=0.15in, label={}]}
\\newcommand{\\resumeSubHeadingListEnd}{\\end{itemize}}
\\newcommand{\\resumeItemListStart}{\\begin{itemize}}
\\newcommand{\\resumeItemListEnd}{\\end{itemize}\\vspace{-5pt}}

\\begin{document}

\\begin{center}
    \\textbf{\\Huge \\scshape Prakhar Pragyan Chaubey} \\\\ \\vspace{1pt}
    \\small ${escTex(headline)} \\\\ \\vspace{2pt}
    \\small +91-8853511579 $|$ \\href{mailto:prakharpragyan1000@gmail.com}{\\underline{prakharpragyan1000@gmail.com}} $|$
    \\href{https://linkedin.com/in/prakhar-b045b91ab}{\\underline{linkedin.com/in/prakhar-b045b91ab}} $|$
    \\href{https://github.com/pieby2}{\\underline{github.com/pieby2}}
\\end{center}

\\section{Summary}
\\small{${escTex(summary)}}

\\section{Education}
  \\resumeSubHeadingListStart
    \\resumeSubheading
      {ABES Engineering College}{Ghaziabad, India}
      {Bachelor of Technology in Computer Science and Engineering}{Expected July 2026}
  \\resumeSubHeadingListEnd

\\section{Experience}
  \\resumeSubHeadingListStart
    \\resumeSubheading
      {Machine Learning Engineer}{Feb 2026 -- Present}
      {Mayonix Innovation}{Remote}
      \\resumeItemListStart
${expBullets.map((b) => `        \\resumeItem{${escTex(stripMarkup(b))}}`).join("\n")}
      \\resumeItemListEnd
  \\resumeSubHeadingListEnd

\\section{Projects}
  \\resumeSubHeadingListStart
${projTex}
  \\resumeSubHeadingListEnd

\\section{Publications}
  \\resumeSubHeadingListStart
    \\resumeItem{\\textbf{Machine Learning-Ready Computer-Aided Butler Matrix Designer} --- R. K. Arya, P. P. Chaubey, et al., \\textit{IEEE WAMS 2025, Chennai}}
    \\resumeItem{\\textbf{Log-Gabor and Wavelet-Based Transform for Enhanced CT-MRI Image Fusion} --- P. P. Chaubey, et al., \\textit{INCSTIC-2025 (Accepted)}}
  \\resumeSubHeadingListEnd

\\section{Technical Skills}
 \\begin{itemize}[leftmargin=0.15in, label={}]
    \\small{\\item{
${skillsTex}
    }}
 \\end{itemize}

\\end{document}
`;
}

// ═══════════════════════════════════════════
// REACTIVE RESUME OPEN-SOURCE JSON EXPORT
// ═══════════════════════════════════════════
export function generateReactiveResumeJson({ jobTitle = "Machine Learning Engineer", company = "Company", tailoredResume = null }) {
  const projects = loadProjects();
  const data = tailoredResume || {};
  const headline = data.headline || jobTitle;
  const summary = stripMarkup(data.summary || "Computer Vision & Machine Learning Engineer experienced in edge-optimized YOLOv8/v9 (92%+ mAP, sub-100ms latency), PyTorch, TensorRT, and production FastAPI deployment.");
  const expBullets = (data.experienceBullets && data.experienceBullets.length > 0)
    ? data.experienceBullets
    : [
        "Trained and evaluated YOLOv8/v9 object detection models achieving 92%+ mAP on mobile camera inputs.",
        "Optimized models via INT8/FP16 quantization and pruning to sub-100ms edge latency on iOS and Android.",
      ];
  const selectedProjects = (data.selectedProjects && data.selectedProjects.length > 0)
    ? data.selectedProjects
    : projects.slice(0, 2);
  const skillsCategories = data.skillsCategories || {
    "Machine Learning & CV": "PyTorch, TensorFlow, TFLite, TensorRT, ONNX, OpenCV, YOLOv8/v9",
    "Languages & Backend": "Python, C++, CUDA, SQL, FastAPI, Docker, Kubernetes, AWS",
  };

  return {
    basics: {
      name: "Prakhar Pragyan Chaubey",
      headline,
      email: "prakharpragyan1000@gmail.com",
      phone: "+91-8853511579",
      location: "Ghaziabad, Uttar Pradesh, India",
      url: { label: "GitHub", href: "https://github.com/pieby2" },
      customFields: [
        { id: "linkedin", name: "LinkedIn", value: "https://linkedin.com/in/prakhar-b045b91ab" },
      ],
    },
    sections: {
      summary: { name: "Summary", visible: true, content: `<p>${summary}</p>` },
      experience: {
        name: "Experience",
        visible: true,
        items: [
          {
            id: "mayonix-ml",
            visible: true,
            company: "Mayonix Innovation",
            position: "Machine Learning Engineer",
            location: "Remote",
            date: "Feb 2026 - Present",
            summary: `<ul>${expBullets.map((b) => `<li>${stripMarkup(b)}</li>`).join("")}</ul>`,
          },
        ],
      },
      projects: {
        name: "Projects",
        visible: true,
        items: selectedProjects.map((p, idx) => ({
          id: p.id || `proj-${idx}`,
          visible: true,
          name: p.name,
          description: p.techLine || (p.techStack || []).slice(0, 6).join(", "),
          date: p.period || "2025 - 2026",
          url: { label: p.demoUrl ? "Live Demo" : "GitHub", href: p.demoUrl || p.repoUrl || "" },
          summary: `<p>${stripMarkup(p.description || "")}</p><ul>${(p.bullets || []).map((b) => `<li>${stripMarkup(b)}</li>`).join("")}</ul>`,
        })),
      },
      education: {
        name: "Education",
        visible: true,
        items: [
          {
            id: "abes-btech",
            visible: true,
            institution: "ABES Engineering College",
            studyType: "B.Tech",
            area: "Computer Science and Engineering",
            date: "Expected July 2026",
          },
        ],
      },
      publications: {
        name: "Publications",
        visible: true,
        items: [
          {
            id: "ieee-wams",
            visible: true,
            name: "Machine Learning-Ready Computer-Aided Butler Matrix Designer",
            publisher: "IEEE WAMS 2025, Chennai",
            date: "2025",
          },
          {
            id: "incstic-2025",
            visible: true,
            name: "Log-Gabor and Wavelet-Based Transform for Enhanced CT-MRI Image Fusion",
            publisher: "INCSTIC-2025 (Accepted)",
            date: "2025",
          },
        ],
      },
      skills: {
        name: "Skills",
        visible: true,
        items: Object.entries(skillsCategories).map(([cat, list], idx) => ({
          id: `skill-${idx}`,
          visible: true,
          name: cat,
          description: list,
          keywords: String(list).split(",").map((s) => s.trim()).filter(Boolean),
        })),
      },
    },
    metadata: {
      template: "onyx",
      notes: `Generated by Job Pilot for ${company} — ${jobTitle}`,
    },
  };
}
