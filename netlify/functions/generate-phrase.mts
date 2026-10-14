import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getStore } from '@netlify/blobs';

const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const PROJECT_ID = "promosentry";
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

const TIME_ZONE = "America/Mexico_City";
const DAILY_LIMIT_PER_USER = 3;
const MAX_WORDS = 15;
const ALLOWED_ORIGINS = new Set([
  "https://aguilainventario.netlify.app",
  "http://localhost:3000",
  "http://localhost:8888",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:8888"
]);

const MODELS = [
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant"
];

const SYSTEM_PROMPT = `Eres el asistente motivacional de Aguila Inventario Pro.
Genera UNA frase motivacional para un promotor de inventario en Mexico.
Reglas:
- Maximo 15 palabras, frase completa (no la dejes a medias).
- No repitas ni parafrasees las frases recientes que se te indiquen.
- Sin comillas, sin hashtags, sin explicaciones.
- Tono mexicano, profesional, directo y positivo.
- Si hay nombre, usalo naturalmente.
- Si hay inventario, menciona orden, anaquel, stock o tienda de forma breve.
- Responde solo la frase.`;

type PhraseRequest = {
  userName?: string;
  hourOfDay?: number;
  dayOfWeek?: string;
  date?: string;
  weather?: string;
  temperature?: number | string;
  humidity?: number | string;
  city?: string;
  saint?: string;
  stockCount?: number | string;
  outOfStockCount?: number | string;
  tone?: string;
  recentPhrases?: string[];
};

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function mexicoNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    hourCycle: "h23"
  }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value || "";
  return { dateKey: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24 };
}

// Límite por usuario y día (hora de México) en Netlify Blobs. Si Blobs falla, no se bloquea al usuario.
async function consumeDailyQuota(uid: string): Promise<boolean> {
  try {
    const store = getStore({ name: "phrase-quota", consistency: "strong" });
    const key = `${mexicoNow().dateKey}/${uid}`;
    const current = Number((await store.get(key)) || 0);
    if (current >= DAILY_LIMIT_PER_USER) return false;
    await store.set(key, String(current + 1));
    return true;
  } catch (error: any) {
    console.warn("Cuota no disponible (Blobs):", error?.message);
    return true;
  }
}

async function validateToken(authHeader: string | null) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.split("Bearer ")[1];

  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${PROJECT_ID}`,
      audience: PROJECT_ID,
    });
    return payload;
  } catch (error: any) {
    console.error("❌ Error validando token:", error.message);
    return null;
  }
}

export default async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers });

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json({ error: "Origen no permitido." }, 403);
  }

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== "POST") {
    return json({ error: "Metodo no permitido. Usa POST." }, 405);
  }

  // VALIDACIÓN DE SEGURIDAD REAL
  const payload = await validateToken(req.headers.get("authorization"));
  if (!payload) {
    return json({ error: "No autorizado. Token inválido o expirado." }, 401);
  }

  const uid = String(payload.sub || payload.user_id || "");
  if (!uid || !(await consumeDailyQuota(uid))) {
    return json({ error: "RATE_LIMIT_EXCEEDED", message: "Limite diario de frases alcanzado." }, 429);
  }

  const body = await readJson(req);
  const context = normalizeContext(body);
  const apiKey = getEnv("GROQ_API_KEY") || getEnv("GEMMA_API_KEY");

  if (!apiKey) {
    return json({
      phrase: buildServerFallback(context),
      source: "netlify-fallback-no-api-key"
    });
  }

  const userPrompt = buildUserPrompt(context);
  let lastError = "";

  for (const model of MODELS) {
    try {
      const response = await fetch(GROQ_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userPrompt }
          ],
          temperature: 0.85,
          max_tokens: 60,
          top_p: 0.9
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        lastError = errorData?.error?.message || `HTTP ${response.status}`;
        continue;
      }

      const data = await response.json();
      const phrase = cleanPhrase(data?.choices?.[0]?.message?.content);
      const recentNorm = context.recentPhrases.map(normalizeForCompare);

      if (isValidPhrase(phrase) && !recentNorm.includes(normalizeForCompare(phrase))) {
        return json({
          phrase,
          source: `netlify-groq-${model.split("/").pop()}`,
          generatedAt: new Date().toISOString()
        });
      }

      // Frase larga, vacia o repetida: se rechaza y se intenta con el siguiente modelo
      lastError = "Respuesta vacia, larga o repetida";
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Error desconocido";
    }
  }

  return json({
    phrase: buildServerFallback(context),
    source: "netlify-fallback-provider-error",
    providerError: lastError
  });
};

async function readJson(req: Request): Promise<PhraseRequest> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function getEnv(name: string) {
  const netlifyValue = (globalThis as any).Netlify?.env?.get?.(name);
  const processValue = (globalThis as any).process?.env?.[name];
  return netlifyValue || processValue || "";
}

function normalizeContext(body: PhraseRequest) {
  const hour = Number(body.hourOfDay);

  return {
    userName: sanitize(body.userName) || "Campeon",
    hourOfDay: Number.isFinite(hour) && hour >= 0 && hour <= 23 ? hour : mexicoNow().hour,
    dayOfWeek: sanitize(body.dayOfWeek),
    date: sanitize(body.date),
    weather: sanitize(body.weather),
    temperature: sanitize(body.temperature),
    humidity: sanitize(body.humidity),
    city: sanitize(body.city) || "Mexico",
    saint: sanitize(body.saint),
    stockCount: sanitize(body.stockCount),
    outOfStockCount: sanitize(body.outOfStockCount),
    tone: sanitize(body.tone) || "motivacional",
    recentPhrases: (Array.isArray(body.recentPhrases) ? body.recentPhrases : [])
      .slice(0, 5)
      .map(p => sanitize(p))
      .filter(Boolean)
  };
}

function buildUserPrompt(context: ReturnType<typeof normalizeContext>) {
  const greeting = getGreeting(context.hourOfDay);
  const parts = [
    `Nombre: ${context.userName}.`,
    `Saludo: ${greeting}.`,
    context.dayOfWeek ? `Dia: ${context.dayOfWeek}.` : "",
    context.date ? `Fecha: ${context.date}.` : "",
    context.city ? `Ciudad: ${context.city}.` : "",
    context.weather ? `Clima: ${context.weather}.` : "",
    context.temperature ? `Temperatura: ${context.temperature} C.` : "",
    context.humidity ? `Humedad: ${context.humidity}%.` : "",
    context.saint ? `Santo del dia: ${context.saint}.` : "",
    context.stockCount ? `Productos con stock: ${context.stockCount}.` : "",
    context.outOfStockCount ? `Productos agotados: ${context.outOfStockCount}.` : "",
    `Tono: ${context.tone}.`
  ].filter(Boolean);

  const avoid = context.recentPhrases.length
    ? ` Evita repetir o parafrasear estas frases recientes: ${context.recentPhrases.map(p => `"${p}"`).join("; ")}.`
    : "";

  return `${parts.join(" ")}${avoid} Genera una frase corta (maximo ${MAX_WORDS} palabras) para iniciar su jornada.`;
}

function getGreeting(hour: number) {
  if (hour >= 18) return "buenas noches";
  if (hour >= 12) return "buenas tardes";
  return "buenos dias";
}

function sanitize(value: unknown) {
  return String(value || "")
    .replace(/[<>{}[\]\\\/`$]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

function cleanPhrase(value: unknown) {
  let phrase = String(value || "")
    .replace(/^["']+|["']+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (phrase && !/[.!?]$/.test(phrase)) {
    phrase += ".";
  }

  return phrase;
}

function isValidPhrase(phrase: string) {
  const words = phrase.split(/\s+/).filter(Boolean);
  return words.length >= 5 && words.length <= MAX_WORDS && !phrase.includes("\n");
}

function normalizeForCompare(text: string) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildServerFallback(context: ReturnType<typeof normalizeContext>) {
  const name = context.userName || "Campeon";
  const greeting = getGreeting(context.hourOfDay);
  const hasStock = Number(context.stockCount || 0) > 0;
  const hasOut = Number(context.outOfStockCount || 0) > 0;

  if (hasOut) {
    return `${capitalize(greeting)}, ${name}: ordena prioridades y recupera esos anaqueles hoy.`;
  }

  if (hasStock) {
    return `${capitalize(greeting)}, ${name}: tu stock listo impulsa una gran jornada.`;
  }

  return `${capitalize(greeting)}, ${name}: cada anaquel ordenado suma valor hoy.`;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
