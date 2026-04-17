// generate-dataset.ts
// Run with: deno run --allow-net --allow-env --allow-write generate-dataset.ts

import { createClient } from "npm:@supabase/supabase-js@2";

// ─── CONFIG ──────────────────────────────────────────────────────────────────

const SUPABASE_URL = "https://ztmmullgyptsfwsucstl.supabase.co";
const SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp0bW11bGxneXB0c2Z3c3Vjc3RsIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MTc1ODU4OCwiZXhwIjoyMDg3MzM0NTg4fQ.DdEdv5WgqZ8GIENUGDTP-RiMZDacA9dkH3acZrzcWck"; // bypasses RLS
const LLM_API_KEY = "eur_LWLfksJ4Wdz8.FXOHRUbUfy3MDDdielx3XY4Qv94fynJg";
const LLM_MODEL = "devstral-2";
const OUTPUT_FILE = "./sanozia-dataset.jsonl";

// Personas: map of name → profile_id (fill these in from your DB)
const PERSONAS: Record<string, string> = {
  Pedro: "58dc5376-c447-4220-bcfd-e168a626edc1",
  Leila: "781e794a-91e1-4080-bd57-1bf80f681ace",
  Omar:  "72a4862b-6b8f-49f9-9640-f61f6977f270",
  Sara:  "b4fe446b-faad-4478-98c9-f16ac729b14a",
  Marc:  "e539a6ef-206c-4c89-bbb1-6fada777c393",
};

// Date ranges to generate per persona
// Each entry is [from, to] — we'll generate one snapshot per range
const DATE_RANGES: [string, string][] = [
  // Monthly ranges
  ["2025-09-01", "2025-09-30"],
  ["2025-10-01", "2025-10-31"],
  ["2025-11-01", "2025-11-30"],
  ["2025-12-01", "2025-12-31"],
  ["2026-01-01", "2026-01-31"],
  ["2026-02-01", "2026-02-28"],
  ["2026-03-01", "2026-03-09"],
  // 3-month ranges
  ["2025-09-01", "2025-11-30"],
  ["2025-10-01", "2025-12-31"],
  ["2025-11-01", "2026-01-31"],
  ["2025-12-01", "2026-02-28"],
  ["2026-01-01", "2026-03-09"],
  // 2-week ranges
  ["2025-09-09", "2025-09-23"],
  ["2025-09-24", "2025-10-07"],
  ["2025-10-08", "2025-10-21"],
  ["2025-10-22", "2025-11-04"],
  ["2025-11-05", "2025-11-18"],
  ["2025-11-19", "2025-12-02"],
  ["2025-12-03", "2025-12-16"],
  ["2025-12-17", "2025-12-31"],
  ["2026-01-01", "2026-01-14"],
  ["2026-01-15", "2026-01-31"],
  ["2026-02-01", "2026-02-14"],
  ["2026-02-15", "2026-02-28"],
];

// ─── HELPERS ─────────────────────────────────────────────────────────────────

function safeText(s: unknown): string {
  return typeof s === "string" ? s : "";
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

// ─── DENSE TIMELINE (same as edge function) ──────────────────────────────────

const BLOOD_CODES: Record<string, number> = {
  none: 0, traces: 1, light: 1, moderate: 2, heavy: 3, importante: 3,
};
const MUCUS_CODES: Record<string, number> = {
  none: 0, light: 1, moderate: 2, heavy: 3,
};
const EFFORT_CODES: Record<string, number> = {
  easy: 0, normal: 1, hard: 2,
};

const TIMELINE_LEGEND = `
# LÉGENDE TIMELINE
# Format : datetime|TYPE|champs...
# Types : S=Selle, C=Consommation, F=Feeling, T=Traitement
# Selle   : datetime|S|c{bristol}|b{sang}|m{mucus}|e{effort}|d{durée_min}|p{douleur}|u{urgence}[|note]
#   sang/mucus : 0=aucun 1=traces/léger 2=modéré 3=important
#   effort     : 0=facile 1=normal 2=difficile
#   urgence    : 0=non 1=oui 2=très urgent
# Consommation: datetime|C|{aliment}|{mode_prep}[|effets]
# Feeling     : datetime|F|{humeur}[|{symptômes}][|note]
# Traitement  : datetime|T|{nom}|{dose}
`.trim();

function encodeStoolEvent(s: any): string {
  const dt = safeText(s?.date);
  const time = safeText(s?.time ?? "").slice(0, 5);
  const datetime = time ? `${dt}T${time}` : dt;
  const c = Number(s?.consistency ?? 0) || 0;
  const b = BLOOD_CODES[safeText(s?.blood).toLowerCase()] ?? 0;
  const m = MUCUS_CODES[safeText(s?.mucus).toLowerCase()] ?? 0;
  const e = EFFORT_CODES[safeText(s?.evacuation_effort).toLowerCase()] ?? 1;
  const d = Number(s?.duration_minutes ?? 0) || 0;
  const p = Number(s?.pain ?? 0) || 0;
  const u = Number(s?.urgency ?? 0) || 0;
  const note = safeText(s?.notes);
  return `${datetime}|S|c${c}|b${b}|m${m}|e${e}|d${d}|p${p}|u${u}${note ? `|${note}` : ""}`;
}

function encodeConsumptionEvent(c: any): string {
  const dt = safeText(c?.date);
  const time = safeText(c?.time ?? "").slice(0, 5);
  const datetime = time ? `${dt}T${time}` : dt;
  const food = safeText(c?.consumption ?? "?");
  const prep = safeText(c?.prep_mode ?? "");
  const effects = safeText(c?.after_effects ?? "");
  return `${datetime}|C|${food}${prep ? `|${prep}` : ""}${effects ? `|effets:${effects}` : ""}`;
}

function encodeFeelingEvent(f: any): string {
  const dt = safeText(f?.date);
  const time = safeText(f?.time ?? "").slice(0, 5);
  const datetime = time ? `${dt}T${time}` : dt;
  const mood = safeText(f?.global_feeling ?? "?");
  const syms: any[] = Array.isArray(f?.symptoms) ? f.symptoms : [];
  const symStr = syms.map((s: any) => {
    const name = safeText(s?.name ?? s);
    const intensity = Number(s?.intensity ?? 0) || 0;
    return intensity > 0 ? `${name}(${intensity})` : name;
  }).join("+");
  const note = safeText(f?.notes ?? "");
  return `${datetime}|F|${mood}${symStr ? `|${symStr}` : ""}${note ? `|${note}` : ""}`;
}

function encodeTreatmentEvent(t: any): string {
  const dt = safeText(t?.start_date ?? "");
  const name = safeText(t?.name ?? "?");
  const dose = safeText(t?.dosage ?? "");
  return `${dt}|T|${name}${dose ? `|${dose}` : ""}`;
}

function buildDenseTimeline(snapshot: any): string {
  const events: { datetime: string; line: string }[] = [];

  for (const s of (snapshot?.stools ?? [])) {
    const dt = safeText(s?.date);
    const time = safeText(s?.time ?? "").slice(0, 5);
    events.push({ datetime: `${dt}T${time || "00:00"}`, line: encodeStoolEvent(s) });
  }
  for (const c of (snapshot?.consumptions ?? [])) {
    const dt = safeText(c?.date);
    const time = safeText(c?.time ?? "").slice(0, 5);
    events.push({ datetime: `${dt}T${time || "00:00"}`, line: encodeConsumptionEvent(c) });
  }
  for (const f of (snapshot?.feelings ?? [])) {
    const dt = safeText(f?.date);
    const time = safeText(f?.time ?? "").slice(0, 5);
    events.push({ datetime: `${dt}T${time || "00:00"}`, line: encodeFeelingEvent(f) });
  }
  for (const t of (snapshot?.treatments ?? [])) {
    const dt = safeText(t?.start_date ?? "");
    events.push({ datetime: `${dt}T00:00`, line: encodeTreatmentEvent(t) });
  }

  events.sort((a, b) => a.datetime.localeCompare(b.datetime));
  return events.map(e => e.line).join("\n");
}

// ─── COMPACT SNAPSHOT (same logic as edge function) ──────────────────────────

function compactSnapshot(snapshot: any) {
  const stools: any[] = snapshot?.stools ?? [];
  const consumptions: any[] = snapshot?.consumptions ?? [];
  const feelings: any[] = snapshot?.feelings ?? [];

  const getWeekKey = (dateStr: string) => {
    const d = new Date(dateStr);
    const day = d.getUTCDay();
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((day + 6) % 7));
    return monday.toISOString().slice(0, 10);
  };

  let stoolsTotal = 0, painMax = 0, consistencySum = 0, consistencyCount = 0;
  let bloodDays = 0, mucusDays = 0, urgencyHighDays = 0;
  const feelingCounts: Record<string, number> = {};
  const consumptionByType: Record<string, number> = {};
  const symptomsAgg: Record<string, { count: number; sum: number; max: number }> = {};
  const weeklyMap: Record<string, any> = {};

  for (const s of stools) {
    stoolsTotal++;
    const pain = Number(s?.pain ?? 0) || 0;
    if (pain > painMax) painMax = pain;
    const cons = Number(s?.consistency ?? 0);
    if (cons > 0) { consistencySum += cons; consistencyCount++; }
    if (s?.blood && s.blood !== "none") bloodDays++;
    if (s?.mucus && s.mucus !== "none") mucusDays++;
    if (Number(s?.urgency ?? 0) >= 2) urgencyHighDays++;

    const date = safeText(s?.date);
    if (date) {
      const wk = getWeekKey(date);
      if (!weeklyMap[wk]) weeklyMap[wk] = {
        week: wk, stool_count: 0, pain_max: 0,
        consistency_sum: 0, consistency_count: 0,
        blood_days: 0, mucus_days: 0, urgency_high_days: 0,
        feeling_counts: {}, symptom_days: {}, after_effects: [],
      };
      const w = weeklyMap[wk];
      w.stool_count++;
      if (pain > w.pain_max) w.pain_max = pain;
      if (cons > 0) { w.consistency_sum += cons; w.consistency_count++; }
      if (s?.blood && s.blood !== "none") w.blood_days++;
      if (s?.mucus && s.mucus !== "none") w.mucus_days++;
      if (Number(s?.urgency ?? 0) >= 2) w.urgency_high_days++;
    }
  }

  for (const f of feelings) {
    const gf = safeText(f?.global_feeling);
    if (gf) feelingCounts[gf] = (feelingCounts[gf] ?? 0) + 1;
    const syms: any[] = f?.symptoms ?? [];
    for (const sym of syms) {
      const name = safeText(sym?.name);
      const intensity = Number(sym?.intensity ?? 0) || 0;
      const mx = intensity;
      if (!symptomsAgg[name]) symptomsAgg[name] = { count: 0, sum: 0, max: 0 };
      symptomsAgg[name].count++;
      symptomsAgg[name].sum += intensity;
      if (mx > symptomsAgg[name].max) symptomsAgg[name].max = mx;
    }
    const date = safeText(f?.date);
    if (date) {
      const wk = getWeekKey(date);
      if (weeklyMap[wk]) {
        const w = weeklyMap[wk];
        if (gf) w.feeling_counts[gf] = (w.feeling_counts[gf] ?? 0) + 1;
        for (const sym of syms) {
          const name = safeText(sym?.name);
          if (name) w.symptom_days[name] = (w.symptom_days[name] ?? 0) + 1;
        }
      }
    }
  }

  for (const c of consumptions) {
    const type = safeText(c?.type ?? "unknown");
    consumptionByType[type] = (consumptionByType[type] ?? 0) + 1;
    const date = safeText(c?.date);
    if (date) {
      const wk = getWeekKey(date);
      if (weeklyMap[wk]) {
        const ae = safeText(c?.after_effects);
        if (ae) weeklyMap[wk].after_effects.push(`${c.consumption ?? "?"}→${ae}`);
      }
    }
  }

  const weekly_breakdown = Object.values(weeklyMap)
    .sort((a: any, b: any) => a.week.localeCompare(b.week))
    .map((w: any) => ({
      week_start: w.week,
      stool_count: w.stool_count,
      stool_per_day_avg: +(w.stool_count / 7).toFixed(1),
      consistency_avg: w.consistency_count > 0
        ? +(w.consistency_sum / w.consistency_count).toFixed(1) : null,
      pain_max: w.pain_max,
      blood_days: w.blood_days,
      mucus_days: w.mucus_days,
      urgency_high_days: w.urgency_high_days,
      dominant_feeling: Object.entries(w.feeling_counts as Record<string,number>)
        .sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      top_symptoms: Object.entries(w.symptom_days as Record<string,number>)
        .sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([name, days]) => ({ name, days })),
      notable_after_effects: w.after_effects.slice(0, 5),
    }));

  const topSymptoms = Object.entries(symptomsAgg)
    .map(([name, v]) => ({
      name,
      count: v.count,
      avg_intensity: v.count > 0 ? v.sum / v.count : 0,
      max_intensity: v.max,
    }))
    .sort((a, b) => b.avg_intensity - a.avg_intensity)
    .slice(0, 15);

  const timeline = buildDenseTimeline(snapshot);

  return {
    meta: snapshot?.meta ?? null,
    patient: snapshot?.patient ?? {},
    signature_questionnaire: snapshot?.signature_questionnaire ?? null,
    treatments: snapshot?.treatments ?? [],
    summary: {
      stools_total: stoolsTotal,
      stools_per_day_avg: stoolsTotal / Math.max(1, (snapshot?.stools ?? []).length),
      consistency_avg_overall: consistencyCount > 0 ? consistencySum / consistencyCount : null,
      pain_max: painMax,
      blood_days: bloodDays,
      mucus_days: mucusDays,
      urgency_high_days: urgencyHighDays,
      global_feeling_mode: Object.entries(feelingCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      consumptions_by_type: consumptionByType,
      top_symptoms: topSymptoms,
    },
    weekly_breakdown,
    timeline,
  };
}

// ─── PROMPT BUILDER (same as edge function) ──────────────────────────────────

function buildAiPrompt(compact: any): string {
  const { timeline, ...compactWithoutTimeline } = compact;
  return `
You are generating a clinician-ready PDF report summary for an IBD/MICI tracking app.

Return ONLY valid JSON (no markdown, no extra text).

Schema:
{
  "language": "fr",
  "title": "string (short, clear and informative)",
  "executive_summary": "string (detailed paragraph, 5-8 lines, structured and insightful)",
  "key_patterns": ["string", "string", "string", "..."],
  "red_flags": ["string", "string", "..."],
  "suggestions_for_clinician": ["string", "string", "string", "..."],
  "disclaimer": "string (must include: Ceci ne remplace pas un avis médical.)",
  "confidence": number (0.0 to 1.0)
}

Rules:
- Write in clear, professional, clinician-friendly French.
- Be slightly more detailed than a typical short summary.
- Highlight evolution over time (not just averages).
- Use the timeline to identify temporal patterns, correlations, and variations.
- Mention notable fluctuations, peaks, or recurring symptoms.
- Do NOT diagnose. Do NOT prescribe. Use cautious and observational language.
- If blood appears repeatedly or symptoms worsen: suggest consulting a clinician.
- Mention the selected date range.
- Avoid redundancy, but provide meaningful insight.

Guidelines for content richness:
- executive_summary should be a well-structured paragraph (not too short).
- key_patterns can include up to 5–6 items if relevant.
- red_flags can include up to 3–4 items.
- suggestions_for_clinician can include up to 4–5 actionable observations.

## Résumé et contexte patient
${JSON.stringify(compactWithoutTimeline)}

## Timeline chronologique complète (format dense)
${TIMELINE_LEGEND}

${timeline ?? "(aucune donnée)"}
`.trim();
}

// ─── LLM CALL ────────────────────────────────────────────────────────────────

async function callLLM(prompt: string): Promise<any> {
  const resp = await fetch("https://api.eurouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${LLM_API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://sanozia.app",
      "X-Title": "Sanozia",
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
    }),
  });

  if (!resp.ok) {
    const details = await resp.text();
    throw new Error(`LLM failed (${resp.status}): ${details}`);
  }

  const json = await resp.json();
  const text = json?.choices?.[0]?.message?.content ?? "";
  const cleaned = String(text).trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const parsed = JSON.parse(cleaned);
  parsed.confidence = clamp01(Number(parsed.confidence ?? 0));
  return parsed;
}

// ─── VALIDATOR ───────────────────────────────────────────────────────────────

function validateOutput(output: any): boolean {
  if (typeof output !== "object" || output === null) return false;
  if (typeof output.title !== "string" || output.title.trim() === "") return false;
  if (typeof output.executive_summary !== "string" || output.executive_summary.length < 50) return false;
  if (!Array.isArray(output.key_patterns) || output.key_patterns.length === 0) return false;
  if (!Array.isArray(output.red_flags)) return false;
  if (!Array.isArray(output.suggestions_for_clinician) || output.suggestions_for_clinician.length === 0) return false;
  if (typeof output.disclaimer !== "string") return false;
  if (!output.disclaimer.includes("Ceci ne remplace pas un avis médical")) return false;
  if (typeof output.confidence !== "number") return false;
  return true;
}

// ─── MAIN ────────────────────────────────────────────────────────────────────

async function main() {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  const results: string[] = [];
  let successCount = 0;
  let skipCount = 0;
  let errorCount = 0;

  console.log(`\n🚀 Starting dataset generation`);
  console.log(`   Personas : ${Object.keys(PERSONAS).join(", ")}`);
  console.log(`   Ranges   : ${DATE_RANGES.length} per persona`);
  console.log(`   Total    : up to ${Object.keys(PERSONAS).length * DATE_RANGES.length} examples\n`);

  for (const [personaName, profileId] of Object.entries(PERSONAS)) {
    console.log(`\n👤 Persona: ${personaName}`);

    for (const [from, to] of DATE_RANGES) {
      const label = `${personaName} [${from} → ${to}]`;

      try {
        // 1. Fetch snapshot
        const { data: snapshot, error: snapErr } = await supabase.rpc("snapshot_builder", {
          p_profile_id: profileId,
          p_d_from: from,
          p_d_to: to,
        });

        if (snapErr) {
          console.warn(`  ⚠️  Snapshot failed for ${label}: ${snapErr.message}`);
          skipCount++;
          continue;
        }

        // 2. Check data isn't empty
        const stoolCount = (snapshot?.stools ?? []).length;
        const feelingCount = (snapshot?.feelings ?? []).length;
        if (stoolCount === 0 && feelingCount === 0) {
          console.log(`  ⏭️  Skipping ${label} — no data`);
          skipCount++;
          continue;
        }

        // 3. Build prompt
        const compact = compactSnapshot(snapshot);
        const instruction = buildAiPrompt(compact);

        // 4. Call LLM
        console.log(`  🤖 Calling LLM for ${label} (${stoolCount} stools, ${feelingCount} feelings)...`);
        const output = await callLLM(instruction);

        // 5. Validate
        if (!validateOutput(output)) {
          console.warn(`  ❌ Invalid output for ${label} — skipping`);
          errorCount++;
          continue;
        }

        // 6. Save as JSONL line
        const example = {
          instruction,
          output: JSON.stringify(output),
          meta: {
            persona: personaName,
            profile_id: profileId,
            from,
            to,
            stool_count: stoolCount,
            feeling_count: feelingCount,
          },
        };

        results.push(JSON.stringify(example));
        successCount++;
        console.log(`  ✅ ${label} — saved (example #${successCount})`);

        // Small delay to avoid rate limiting
        await new Promise(r => setTimeout(r, 1000));

      } catch (err: any) {
        console.error(`  ❌ Error for ${label}: ${err.message}`);
        errorCount++;
      }
    }
  }

  // Write output file
  await Deno.writeTextFile(OUTPUT_FILE, results.join("\n"));

  console.log(`\n─────────────────────────────────────`);
  console.log(`✅ Done!`);
  console.log(`   Saved    : ${successCount} examples → ${OUTPUT_FILE}`);
  console.log(`   Skipped  : ${skipCount} (no data)`);
  console.log(`   Errors   : ${errorCount}`);
  console.log(`─────────────────────────────────────\n`);
}

main().catch(console.error);
