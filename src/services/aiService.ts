import { AIAuditResponse, AIConfig, ChatMessage, ProjectState } from '../types/architecture';
import { getCADMetrics } from '../utils/cadCompiler';
import { computeScores, getIdealCoord, makeMatrixKey } from '../utils/vastuEngine';

export const GROQ_ACTIVE_MODELS_2026 = [
  { id: 'openai/gpt-oss-120b', name: 'GPT OSS 120B', speed: '~500 tps', tier: 'Production', desc: 'Best architectural & spatial reasoning' },
  { id: 'qwen/qwen3.8-27b', name: 'Qwen 3.8 27B', speed: '~450 tps', tier: 'Preview', desc: 'Fast structured JSON & Vastu/climate critique' },
  { id: 'openai/gpt-oss-20b', name: 'GPT OSS 20B', speed: '~1000 tps', tier: 'Production', desc: 'Ultra-fast instant layout iterations' },
];

export function loadAIConfig(): AIConfig {
  const localKey = (localStorage.getItem('archistudio_groq_key') || '').trim();
  const envKey = (import.meta.env.VITE_GROQ_API_KEY || '').trim();
  const localModel = (localStorage.getItem('archistudio_groq_model') || '').trim();
  const envModel = (import.meta.env.VITE_GROQ_MODEL || '').trim();
  const fallbackModel = (import.meta.env.VITE_GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b').trim();
  const baseUrl = (localStorage.getItem('archistudio_ai_base_url') || import.meta.env.VITE_AI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');

  const apiKey = localKey || envKey;
  const source: AIConfig['source'] = localKey ? 'localStorage' : envKey ? 'env' : 'none';
  const model = localModel || envModel || 'openai/gpt-oss-120b';

  return { apiKey, model, fallbackModel, baseUrl, source };
}

export function saveAIConfigOverrides(key: string, model: string, baseUrl: string) {
  if (key.trim()) localStorage.setItem('archistudio_groq_key', key.trim());
  else localStorage.removeItem('archistudio_groq_key');
  localStorage.setItem('archistudio_groq_model', model.trim() || 'openai/gpt-oss-120b');
  if (baseUrl.trim()) localStorage.setItem('archistudio_ai_base_url', baseUrl.trim());
  else localStorage.removeItem('archistudio_ai_base_url');
}

function formatHttpError(status: number, body: string): string {
  if (status === 401) {
    return 'HTTP 401 Unauthorized — Invalid or expired Groq API key. Check your key in .env (restart npm run dev) or AI Settings.';
  }
  if (status === 404) {
    return `HTTP 404 Not Found — Model ID may be deprecated or endpoint URL wrong. Try openai/gpt-oss-120b or openai/gpt-oss-20b.`;
  }
  if (status === 429) {
    return 'HTTP 429 Rate Limit — Quota hit temporarily. Retrying fallback model or wait a few seconds.';
  }
  return `HTTP ${status}: ${body.slice(0, 180)}`;
}

export async function testAIConnection(cfg: { apiKey: string; model: string; baseUrl: string }): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
  const key = cfg.apiKey.trim();
  if (!key) {
    return { ok: false, message: 'No API key entered. Leave blank to use built-in local architectural solver, or paste a gsk_... key.' };
  }
  const base = (cfg.baseUrl || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const t0 = performance.now();
  try {
    const res = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, message: formatHttpError(res.status, txt), latencyMs: ms };
    }
    const json = await res.json();
    const ids: string[] = Array.isArray(json?.data) ? json.data.map((m: { id: string }) => m.id) : [];
    const hasSelected = ids.includes(cfg.model);
    return {
      ok: true,
      latencyMs: ms,
      message: hasSelected
        ? `Connected in ${ms}ms! Model "${cfg.model}" is active (${ids.length} models visible).`
        : `Key valid (${ms}ms), ${ids.length} models available. Tip: verify "${cfg.model}" is enabled in your Groq Console.`,
    };
  } catch (err) {
    return { ok: false, message: `Network/CORS error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function callGroqChat(
  cfg: AIConfig,
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  jsonMode: boolean,
  maxTokens = 1600
): Promise<{ content: string; modelUsed: string }> {
  const tryModel = async (modelId: string) => {
    const payload: Record<string, unknown> = {
      model: modelId,
      temperature: 0.35,
      max_completion_tokens: maxTokens,
      messages,
    };
    if (jsonMode) payload.response_format = { type: 'json_object' };
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const txt = await res.text();
      const error = new Error(formatHttpError(res.status, txt)) as Error & { status?: number };
      error.status = res.status;
      throw error;
    }
    const data = await res.json();
    return {
      content: data?.choices?.[0]?.message?.content || '',
      modelUsed: modelId,
    };
  };

  try {
    return await tryModel(cfg.model);
  } catch (err: unknown) {
    const st = (err as { status?: number })?.status;
    if ((st === 404 || st === 429) && cfg.fallbackModel && cfg.fallbackModel !== cfg.model) {
      return await tryModel(cfg.fallbackModel);
    }
    throw err;
  }
}

export async function optimizeAndAuditWithAI(
  project: ProjectState,
  cfg: AIConfig,
  mode: 'bubbles' | 'cad_audit'
): Promise<AIAuditResponse> {
  if (!cfg.apiKey) {
    return runLocalSolver(project, mode, 'Built-in Kerala Vastu & Climate Solver (No API key)');
  }

  const metrics = getCADMetrics(project.cad);
  const activeLinks = project.rooms.flatMap((a, i) =>
    project.rooms.slice(i + 1).flatMap((b) => {
      const rel = project.matrix[makeMatrixKey(a.id, b.id)];
      return rel ? [`${a.name} <-> ${b.name}: ${rel === 'S' ? 'Strong' : rel === 'W' ? 'Weak' : 'Isolate'}`] : [];
    })
  );

  const systemPrompt = `You are a Principal Tropical Kerala Architect, Structural Planner, and Vastu Shastra Consultant.
Analyze the user's residential project with engineering precision.
Return ONLY valid JSON (no markdown fences) matching:
{
  "summary": "2 concise sentences on zoning, daylight, structure, and orientation",
  "vastuScore": 0-100,
  "climateScore": 0-100,
  "circulationScore": 0-100,
  "structuralScore": 0-100,
  "highlights": ["3 concise specific strengths referencing actual room names/dimensions"],
  "warnings": ["2-3 specific conflicts, west-sun exposures, >5m structural spans, or missing ventilation"],
  "suggestions": ["3 actionable pro CAD drafting tips (wall thickness, chajja overhang, openings, columns)"],
  "roomPositions": {
    "<room_id>": { "x": 0.12_to_0.88, "y": 0.12_to_0.88, "reason": "short note" }
  }
}
Coordinate frame: x=0 West, x=1 East, y=0 North, y=1 South. Keep locked rooms near their lock sector. Respect Vastu ONLY when vastuEnabled is true.`;

  const userSummary = {
    mode,
    site: {
      location: project.site.location,
      plotM: `${project.site.plotWidthM} x ${project.site.plotLengthM}`,
      houseM: `${project.site.houseWidthM} x ${project.site.houseLengthM}`,
      frontFacing: project.site.frontFacing,
      boundaries: project.site.boundaries,
      wind: project.site.windDirection,
      westSun: project.site.westSunIntensity,
      setbacks: project.site.setbacks,
    },
    principles: {
      vastuEnabled: project.site.vastuEnabled,
      courtyardEnabled: project.site.courtyardEnabled,
      westBufferEnabled: project.site.westBufferEnabled,
      crossVentilationPriority: project.site.crossVentilationPriority,
    },
    clientNotes: project.site.clientNotes,
    rooms: project.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      zone: r.zone,
      targetSqFt: r.targetSqFt,
      lock: r.lock,
      needsWindow: r.needsWindow,
      x: Number(r.x.toFixed(2)),
      y: Number(r.y.toFixed(2)),
    })),
    relationshipMatrix: activeLinks,
    cadMetrics: metrics,
  };

  try {
    const { content, modelUsed } = await callGroqChat(
      cfg,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(userSummary) },
      ],
      true,
      1800
    );
    const parsed = JSON.parse(content);
    return {
      summary: parsed.summary || 'Architectural evaluation complete.',
      vastuScore: Number(parsed.vastuScore) || 84,
      climateScore: Number(parsed.climateScore) || 86,
      circulationScore: Number(parsed.circulationScore) || 85,
      structuralScore: Number(parsed.structuralScore) || (metrics.longSpans.length ? 72 : 90),
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      roomPositions: parsed.roomPositions || undefined,
      providerLabel: `Groq • ${modelUsed}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const fallback = runLocalSolver(project, mode, 'Local Solver Fallback');
    fallback.warnings.unshift(`AI Error (${msg}) — used built-in solver.`);
    return fallback;
  }
}

export async function chatWithArchitectAI(
  project: ProjectState,
  history: ChatMessage[],
  userPrompt: string,
  cfg: AIConfig
): Promise<{ text: string; providerLabel: string }> {
  const metrics = getCADMetrics(project.cad);
  if (!cfg.apiKey) {
    return {
      providerLabel: 'Local Copilot (No API Key)',
      text: `Add your Groq API key in **.env** (\`VITE_GROQ_API_KEY\`) or **AI Settings** to enable live LLM Q&A.\n\n**Live Project Snapshot:**\n• Built-up est.: **${metrics.estBuiltUpSqFt} sq.ft** (Carpet ${metrics.carpetSqFt} sq.ft)\n• Walls: **${metrics.extWallM}m** Ext (230mm), **${metrics.cavWallM}m** Cavity (300mm), **${metrics.intWallM}m** Int (115mm)\n• Columns: **${metrics.colCount}** RCC (~${metrics.colConcreteM3} m³)\n• Openings: **${metrics.doorCount} Doors / ${metrics.windowCount} Windows / ${metrics.archCount} Arches**\n• Span Alerts: ${metrics.longSpans.length ? metrics.longSpans.join(', ') : 'All bays ≤ 5.0m (economical slab spans)'}`,
    };
  }

  const systemPrompt = `You are a concise, practical Principal Kerala Architect & Structural Engineer collaborating with the user inside ArchiStudio Elite.
Use bullet points with exact metric numbers (mm/m/sq.ft). Refer directly to the user's current project data below.
Project: ${project.site.projectName} (${project.site.location}), House ${project.site.houseWidthM}×${project.site.houseLengthM}m, Front=${project.site.frontFacing}, Vastu=${project.site.vastuEnabled ? 'ON' : 'OFF'}, WestBuffer=${project.site.westBufferEnabled ? 'ON' : 'OFF'}, Wind=${project.site.windDirection}.
Rooms: ${project.rooms.map((r) => `${r.name} (${r.targetSqFt}sf, ${r.lock})`).join(', ')}.
CAD Metrics: Carpet ${metrics.carpetSqFt} sq.ft, ExtWall ${metrics.extWallM}m, CavityWall ${metrics.cavWallM}m, IntWall ${metrics.intWallM}m, Columns ${metrics.colCount}, LongSpans: ${metrics.longSpans.join('; ') || 'None >5m'}.`;

  const msgs: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.text })),
    { role: 'user', content: userPrompt },
  ];

  try {
    const { content, modelUsed } = await callGroqChat(cfg, msgs, false, 900);
    return { text: content, providerLabel: `Groq • ${modelUsed}` };
  } catch (err) {
    return {
      providerLabel: 'Error',
      text: `⚠️ Could not reach Groq AI: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function runLocalSolver(project: ProjectState, _mode: 'bubbles' | 'cad_audit', label: string): AIAuditResponse {
  const placed: { x: number; y: number }[] = [];
  const roomPositions: Record<string, { x: number; y: number; reason?: string }> = {};

  project.rooms.forEach((r, idx) => {
    if (r.lock !== 'FREE') {
      const target = getIdealCoord(r, project.site.vastuEnabled, project.site.westBufferEnabled, project.site.northAngle);
      roomPositions[r.id] = { x: target.x, y: target.y, reason: `Locked ${r.lock}` };
      placed.push(target);
      return;
    }
    const base = getIdealCoord(r, project.site.vastuEnabled, project.site.westBufferEnabled, project.site.northAngle);
    let tx = base.x;
    let ty = base.y;
    let tries = 0;
    while (placed.some((p) => Math.hypot(p.x - tx, p.y - ty) < 0.14) && tries < 14) {
      const a = (idx * 1.65 + tries * 0.85) % (Math.PI * 2);
      tx = Math.min(0.86, Math.max(0.14, base.x + Math.cos(a) * 0.13));
      ty = Math.min(0.86, Math.max(0.14, base.y + Math.sin(a) * 0.13));
      tries++;
    }
    placed.push({ x: tx, y: ty });
    roomPositions[r.id] = {
      x: Number(tx.toFixed(2)),
      y: Number(ty.toFixed(2)),
      reason: project.site.vastuEnabled ? 'Vastu + Tropical Zone' : 'Climate Buffer Solver',
    };
  });

  const nextRooms = project.rooms.map((r) => ({
    ...r,
    x: roomPositions[r.id]?.x ?? r.x,
    y: roomPositions[r.id]?.y ?? r.y,
  }));
  const scores = computeScores(nextRooms, project.site.vastuEnabled, project.site.northAngle);
  const metrics = getCADMetrics(project.cad);

  return {
    summary: project.site.vastuEnabled
      ? `Balanced ${project.rooms.length} spaces for ${project.site.location} using Vastu Padam rules (SE fire, SW master, open center) and SW→NE monsoon cross-ventilation.`
      : `Optimized in Tropical Modernist mode: utility & stair cores shield West sun while living/dining open directly to cool breezes and courtyard stack flow.`,
    vastuScore: scores.vastuScore,
    climateScore: scores.climateScore,
    circulationScore: 88,
    structuralScore: metrics.longSpans.length === 0 ? 92 : Math.max(62, 92 - metrics.longSpans.length * 9),
    highlights: [
      `Est. built-up ${metrics.estBuiltUpSqFt} sq.ft across ${project.cad.rooms.length} drafted zones with ${metrics.colCount} RCC columns.`,
      project.site.westBufferEnabled
        ? 'West thermal buffer active — staircase/toilets reduce afternoon heat penetration.'
        : 'Open West facade — consider 300mm cavity wall or terracotta jali screen.',
      `Roof overhang set to ${Math.round(project.cad.roofOverhangM * 1000)}mm for monsoon rain protection.`,
    ],
    warnings: [
      ...(metrics.longSpans.length ? [`Long grid spans detected: ${metrics.longSpans.join(', ')}. Consider an intermediate column or deeper beam.`] : []),
      ...(project.site.setbacks.front < 3.0 ? [`Front setback ${project.site.setbacks.front}m is below typical 3.0m road frontage.`] : []),
    ],
    suggestions: [
      'Use 230mm laterite/Porotherm blocks on West walls and 115mm partitions internally.',
      'Place 450mm high lintel ventilators in Living/Dining opposite Courtyard for continuous stack exhaust.',
      'Review Stage 3 grid bays & flip door swings so bedrooms open neatly against walls.',
    ],
    roomPositions,
    providerLabel: label,
  };
}
