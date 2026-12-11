// supabase/functions/gcal-pull/index.ts
// Versão corrigida em 10/12/2026 (aprovada por Felipe): "remarcado" eliminado como status.
// - Mudança de horário no mesmo evento mantém "agendado" (já era assim).
// - Evento sumido do Google: emparelhamento ampliado — 1º mesmo dia + mesmo nome;
//   2º mesmo nome + mesmo horário, em até 30 dias, só com candidato único.
// - Sem emparelhamento: marca "cancelado" (evento apagado no Google), nunca "remarcado".
// - Proteção: só linhas "agendado" entram no tratamento de desaparecidos; realizado,
//   faltou e falta_abonada nunca são remarcados nem movidos pelo sync.
// - Backup da versão anterior: index.ts.deployed-2026-12-10.bak
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SA_EMAIL = Deno.env.get("GOOGLE_SA_EMAIL")!;
const SA_PRIVATE_KEY = Deno.env.get("GOOGLE_SA_PRIVATE_KEY")!.replace(/\\n/g, "\n");

const CALENDARS: Record<string, string> = {
  "f0b33215de85395c61d3d13ea61c788c953a359077d5ad5ea4e0ad35635c9a3b@group.calendar.google.com": "Elizabeth",
  "18c0ad93414adaabc69cfd338d8b105e26486c05db8520dbab49484c7beb6678@group.calendar.google.com": "Bruna",
  "427eff86ead2ca4df2e87601835f44bec1843748a8710ade46f7592b304141e4@group.calendar.google.com": "Juliana",
  "63a65afe18b0eae93102f725f9b0b380525be026785fd6778ba85dba74e5a99a@group.calendar.google.com": "Wilianne",
};

function log(msg: string) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

function normalizaNome(titulo: string): string {
  return (titulo || "")
    .replace(/,?\s*\d{1,2}:\d{2}$/, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function nomesMatch(nome1: string, nome2: string): boolean {
  if (!nome1 || !nome2) return false;
  if (nome1 === nome2) return true;
  const primeiro1 = nome1.split(/\s+/)[0];
  const primeiro2 = nome2.split(/\s+/)[0];
  if (primeiro1 && primeiro2 && primeiro1 === primeiro2 && primeiro1.length >= 3) return true;
  if (nome1.length >= 5 && nome2.length >= 5) {
    if (nome1.includes(nome2) || nome2.includes(nome1)) return true;
  }
  return false;
}

async function getGoogleAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: SA_EMAIL,
    scope: "https://www.googleapis.com/auth/calendar.readonly",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  };
  const encode = (obj: object) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const header = encode({ alg: "RS256", typ: "JWT" });
  const payload = encode(claim);
  const signingInput = `${header}.${payload}`;

  const pemBody = SA_PRIVATE_KEY
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");
  const keyData = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", keyData.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false, ["sign"]
  );

  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const sigB64 = btoa(String.fromCharCode(...new Uint8Array(sig)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const jwt = `${signingInput}.${sigB64}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha ao obter token Google: ${res.status} - ${errText}`);
  }

  const data = await res.json();
  if (!data.access_token) throw new Error("Sem access_token");
  return data.access_token;
}

async function fetchEvents(calendarId: string, token: string, timeMin: string, timeMax: string) {
  const params = new URLSearchParams({
    singleEvents: "true",
    maxResults: "2500",
    timeMin: timeMin,
    timeMax: timeMax,
  });

  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Erro GCal: ${res.status} - ${errBody}`);
  }

  const data = await res.json();
  return data.items ?? [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });

  try {
    const START_TIME = Date.now();
    log("🚀 gcal-pull iniciada");

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    const bodyText = await req.text().catch(() => "");
    const body = bodyText ? JSON.parse(bodyText) : {};

    const now = new Date();
    const fallbackMin = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const fallbackMax = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();

    const timeMin = body.timeMin || fallbackMin;
    const timeMax = body.timeMax || fallbackMax;

    const token = await getGoogleAccessToken();
    log("✅ Token obtido");

    let totalSynced = 0;
    let totalUpdated = 0;
    let totalCancelados = 0;
    let totalInseridos = 0;
    const errors: string[] = [];

    for (const [calendarId, profissionalNome] of Object.entries(CALENDARS)) {
      const CAL_START = Date.now();
      try {
        log(`⏱️ [${profissionalNome}] INICIANDO`);

        const { data: prof } = await supabase
          .from("profissionais")
          .select("id")
          .ilike("nome", `%${profissionalNome}%`)
          .eq("ativo", true)
          .maybeSingle();

        if (!prof) {
          log(`❌ [${profissionalNome}] Não encontrada`);
          errors.push(`Profissional "${profissionalNome}" não encontrada`);
          continue;
        }

        const events = await fetchEvents(calendarId, token, timeMin, timeMax);
        const validGoogleEvents = events.filter((e: any) => e.status !== "cancelled" && (e.start?.dateTime || e.start?.date));
        const validGoogleEventIds = new Set(validGoogleEvents.map((e: any) => e.id));
        log(`📊 [${profissionalNome}] ${validGoogleEvents.length} eventos do Google`);

        const { data: dbEventsInWindow } = await supabase
          .from("atendimentos")
          .select("id, google_event_id, status, data_inicio, data_fim, paciente_id, nome_paciente_livre")
          .eq("profissional_id", prof.id)
          .gte("data_inicio", timeMin)
          .lte("data_inicio", timeMax)
          .not("google_event_id", "is", null);

        const googleEventById = new Map<string, any>();
        validGoogleEvents.forEach((e: any) => googleEventById.set(e.id, e));

        // 🔥 ATUALIZAR eventos que continuam no Google (mesmo ID) mas mudaram de horário
        let updatedStillInGoogle = 0;
        for (const dbEvent of dbEventsInWindow || []) {
          const gEvent = googleEventById.get(dbEvent.google_event_id);
          if (!gEvent) continue;

          const startRaw = gEvent.start?.dateTime ?? gEvent.start?.date;
          const endRaw = gEvent.end?.dateTime ?? gEvent.end?.date;
          const novoInicio = new Date(startRaw).toISOString();
          const novoFim = endRaw ? new Date(endRaw).toISOString() : null;

          const antigoInicio = new Date(dbEvent.data_inicio).getTime();
          const mudouHorario = antigoInicio !== new Date(novoInicio).getTime();

          const titulo = (gEvent.summary ?? "").trim();
          const nomePaciente = titulo.replace(/,?\s*\d{1,2}:\d{2}$/, "").trim() || titulo;
          const mudouNome = !dbEvent.paciente_id && dbEvent.nome_paciente_livre !== nomePaciente;

          if (!mudouHorario && !mudouNome) continue;

          const updates: any = { last_synced_at: new Date().toISOString() };
          if (mudouHorario) {
            updates.data_inicio = novoInicio;
            updates.data_fim = novoFim;
          }
          if (mudouNome) {
            updates.nome_paciente_livre = nomePaciente || null;
          }

          await supabase.from("atendimentos").update(updates).eq("id", dbEvent.id);
          updatedStillInGoogle++;
        }

        if (updatedStillInGoogle > 0) {
          log(`⏱️ [${profissionalNome}] ${updatedStillInGoogle} atualizados (mesmo ID)`);
          totalUpdated += updatedStillInGoogle;
        }

        // Classificar desaparecidos
        // Só "agendado" entra aqui: realizado, faltou e falta_abonada nunca são
        // movidos nem remarcados pelo sync, mesmo que o evento suma do Google.
        const eventsDisappeared: any[] = [];
        if (dbEventsInWindow) {
          for (const dbEvent of dbEventsInWindow) {
            if (!validGoogleEventIds.has(dbEvent.google_event_id)
              && dbEvent.status === "agendado") {
              eventsDisappeared.push(dbEvent);
            }
          }
        }

        // Buscar nomes dos pacientes vinculados
        const pacienteIds = [
          ...new Set(eventsDisappeared.filter(e => e.paciente_id).map(e => e.paciente_id))
        ];
        const nomePacientePorId = new Map<string, string>();
        if (pacienteIds.length > 0) {
          const { data: pacientesData } = await supabase
            .from("pacientes")
            .select("id, nome")
            .in("id", pacienteIds);
          (pacientesData || []).forEach((p: any) => nomePacientePorId.set(p.id, p.nome));
        }

        const idsNoBanco = new Set((dbEventsInWindow || []).map(e => e.google_event_id));
        const newGoogleEvents = validGoogleEvents.filter(e => !idsNoBanco.has(e.id));

        // EMPARELHAMENTO
        // Passo 1: mesmo dia + mesmo nome (comportamento anterior, mantido).
        // Passo 2: mesmo nome + mesmo horário (HH:MM), em até 30 dias, só quando
        // houver UM único candidato. É o caso do paciente movido para outro dia:
        // a linha antiga é atualizada com o novo evento, sem criar duplicata e
        // sem virar "remarcado". Sem candidato único, não emparelha.
        const matchedPairs: Array<{ dbEvent: any; googleEvent: any }> = [];
        const usedDbIds = new Set<string>();
        const usedGoogleIds = new Set<string>();

        const nomeDoEvento = (dbEvent: any) => normalizaNome(
          dbEvent.nome_paciente_livre
            || (dbEvent.paciente_id ? nomePacientePorId.get(dbEvent.paciente_id) : null)
            || "",
        );

        for (const dbEvent of eventsDisappeared) {
          const dbDay = (dbEvent.data_inicio || "").split("T")[0];
          const dbName = nomeDoEvento(dbEvent);
          if (!dbName) continue;

          for (const gEvent of newGoogleEvents) {
            if (usedGoogleIds.has(gEvent.id)) continue;
            const gStart = gEvent.start?.dateTime ?? gEvent.start?.date;
            const gDay = new Date(gStart).toISOString().split("T")[0];
            const gName = normalizaNome(gEvent.summary ?? "");

            if (dbDay === gDay && nomesMatch(dbName, gName)) {
              matchedPairs.push({ dbEvent, googleEvent: gEvent });
              usedDbIds.add(dbEvent.id);
              usedGoogleIds.add(gEvent.id);
              break;
            }
          }
        }

        for (const dbEvent of eventsDisappeared) {
          if (usedDbIds.has(dbEvent.id)) continue;
          const dbName = nomeDoEvento(dbEvent);
          if (!dbName) continue;
          const dbTime = new Date(dbEvent.data_inicio).toISOString().slice(11, 16);
          const dbMillis = new Date(dbEvent.data_inicio).getTime();

          const candidatos = newGoogleEvents.filter((gEvent: any) => {
            if (usedGoogleIds.has(gEvent.id)) return false;
            const gStart = gEvent.start?.dateTime ?? gEvent.start?.date;
            const gMillis = new Date(gStart).getTime();
            if (Math.abs(gMillis - dbMillis) > 30 * 24 * 60 * 60 * 1000) return false;
            if (new Date(gStart).toISOString().slice(11, 16) !== dbTime) return false;
            return nomesMatch(dbName, normalizaNome(gEvent.summary ?? ""));
          });

          if (candidatos.length === 1) {
            matchedPairs.push({ dbEvent, googleEvent: candidatos[0] });
            usedDbIds.add(dbEvent.id);
            usedGoogleIds.add(candidatos[0].id);
          }
        }

        // ATUALIZAR OS PARES EMPARELHADOS
        for (const { dbEvent, googleEvent } of matchedPairs) {
          const startRaw = googleEvent.start?.dateTime ?? googleEvent.start?.date;
          const endRaw = googleEvent.end?.dateTime ?? googleEvent.end?.date;
          const dataInicio = new Date(startRaw).toISOString();
          const dataFim = endRaw ? new Date(endRaw).toISOString() : null;

          await supabase
            .from("atendimentos")
            .update({
              google_event_id: googleEvent.id,
              data_inicio: dataInicio,
              data_fim: dataFim,
              last_synced_at: new Date().toISOString(),
            })
            .eq("id", dbEvent.id);

          totalUpdated++;
        }

        if (matchedPairs.length > 0) {
          log(`✨ [${profissionalNome}] ${matchedPairs.length} emparelhados`);
        }

        // MARCAR COMO CANCELADO os não emparelhados
        // O evento foi apagado no Google sem reposição: é cancelamento, não
        // remarcação. "remarcado" não é mais escrito por esta função.
        const stillUnmatched = eventsDisappeared.filter(e => !usedDbIds.has(e.id));
        if (stillUnmatched.length > 0) {
          for (let i = 0; i < stillUnmatched.length; i += 50) {
            await supabase
              .from("atendimentos")
              .update({ status: "cancelado" })
              .in("id", stillUnmatched.slice(i, i + 50).map(e => e.id));
          }
          totalCancelados += stillUnmatched.length;
          log(`❌ [${profissionalNome}] ${stillUnmatched.length} cancelados (evento apagado no Google)`);
        }

        // INSERIR OS NOVOS
        const toInsert = newGoogleEvents.filter(e => !usedGoogleIds.has(e.id));

        if (toInsert.length > 0) {
          const novos: any[] = [];
          for (const event of toInsert) {
            const startRaw = event.start?.dateTime ?? event.start?.date;
            const endRaw = event.end?.dateTime ?? event.end?.date;
            const dataInicio = new Date(startRaw).toISOString();
            const dataFim = endRaw ? new Date(endRaw).toISOString() : null;

            const titulo = (event.summary ?? "").trim();
            const nomePaciente = titulo.replace(/,?\s*\d{1,2}:\d{2}$/, "").trim() || titulo;

            novos.push({
              profissional_id: prof.id,
              data_inicio: dataInicio,
              data_fim: dataFim,
              status: "agendado",
              tipo: "Plano",
              google_event_id: event.id,
              nome_paciente_livre: nomePaciente || null,
              last_synced_at: new Date().toISOString(),
            });
          }

          for (const evt of novos) {
            const { error: insertError } = await supabase
              .from("atendimentos")
              .upsert(evt, { onConflict: "google_event_id", ignoreDuplicates: true });

            if (insertError) {
              errors.push(`[${profissionalNome}] ${insertError.message}`);
            } else {
              totalInseridos++;
            }
          }
          log(`✅ [${profissionalNome}] ${novos.length} novos`);
        }

        totalSynced += validGoogleEvents.length;

        const CAL_ELAPSED = ((Date.now() - CAL_START) / 1000).toFixed(1);
        log(`⏱️ [${profissionalNome}] OK em ${CAL_ELAPSED}s`);
      } catch (err: any) {
        log(`🔥 [${profissionalNome}] ERRO: ${err.message}`);
        errors.push(`[${profissionalNome}]: ${err.message}`);
      }
    }

    const TOTAL_ELAPSED = ((Date.now() - START_TIME) / 1000).toFixed(1);
    log(`✅ OK em ${TOTAL_ELAPSED}s. Synced: ${totalSynced}, Att: ${totalUpdated}, Canc: ${totalCancelados}, Ins: ${totalInseridos}`);

    return new Response(JSON.stringify({
      ok: true,
      synced: totalSynced,
      atualizados: totalUpdated,
      cancelados: totalCancelados,
      remarcados: 0,
      inseridos: totalInseridos,
      errors,
      total_elapsed_seconds: parseFloat(TOTAL_ELAPSED),
    }), {
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error(`🔥 Erro geral:`, err);
    return new Response(JSON.stringify({ ok: false, error: err.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
});
