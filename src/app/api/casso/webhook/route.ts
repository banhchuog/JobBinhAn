import { createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { initSchema, upsertCassoTransactions, upsertSetting } from "@/lib/db";
import { getTransactions, normalizeCassoTransaction, isIncomingTransaction } from "@/lib/casso";

type WebhookPayload = Record<string, unknown>;

function normalizeSecret(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/^['"]|['"]$/g, "") : "";
}

function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 6) return `${value.slice(0, 1)}***${value.slice(-1)}`;
  return `${value.slice(0, 3)}***${value.slice(-3)}`;
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function normalizeSignature(value: string): string {
  return value.trim().replace(/^sha(1|256|512)=/i, "").trim();
}

function buildSignatureCandidates(rawBody: string, secret: string, providedSignatureValue?: string): string[] {
  const algorithms: Array<"sha1" | "sha256" | "sha512"> = ["sha256", "sha512", "sha1"];
  
  let timestamps: string[] = [];
  if (providedSignatureValue) {
    const tMatch = providedSignatureValue.match(/t=([^,]+)/);
    if (tMatch) timestamps.push(tMatch[1]);
  }
  
  const bases = [rawBody];
  for (const t of timestamps) {
    bases.push(`${t}.${rawBody}`);
    bases.push(`${t}${rawBody}`);
    bases.push(`${t}|${rawBody}`);
    bases.push(`${rawBody}${t}`);
  }

  const candidates = algorithms.flatMap((algorithm) => {
    return bases.flatMap(base => {
      const hex = createHmac(algorithm, secret).update(base).digest("hex");
      const base64 = createHmac(algorithm, secret).update(base).digest("base64");
      return [hex, base64];
    });
  });
  return Array.from(new Set(candidates.map((c) => c.trim())));
}

function getProvidedSignature(req: NextRequest): { source: string; value: string } | null {
  const headersToCheck = [
    "x-casso-signature",
    "x-signature",
    "signature",
    "x-webhook-signature",
  ];

  for (const headerName of headersToCheck) {
    const value = req.headers.get(headerName);
    if (value?.trim()) return { source: `header:${headerName}`, value: value.trim() };
  }

  return null;
}

function collectPayloadSecrets(value: unknown, path = "body", depth = 0): Array<{ source: string; value: string }> {
  if (depth > 4 || value == null) return [];
  if (typeof value === "string") return [];

  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectPayloadSecrets(item, `${path}[${index}]`, depth + 1));
  }

  if (typeof value !== "object") return [];

  const entries = Object.entries(value as Record<string, unknown>);
  const ownMatches = entries.flatMap(([key, entryValue]) => {
    const normalizedKey = key.toLowerCase();
    const normalizedValue = normalizeSecret(entryValue);
    const isSecretLike = /(secure|secret|token|api[_-]?key|authorization)/i.test(normalizedKey);
    return isSecretLike && normalizedValue ? [{ source: `${path}.${key}`, value: normalizedValue }] : [];
  });

  const nestedMatches = entries.flatMap(([key, entryValue]) => collectPayloadSecrets(entryValue, `${path}.${key}`, depth + 1));
  return [...ownMatches, ...nestedMatches];
}

function collectProvidedSecrets(req: NextRequest, payload?: WebhookPayload): Array<{ source: string; value: string }> {
  const headerMatches = Array.from(req.headers.entries()).flatMap(([key, value]) => {
    const normalizedKey = key.toLowerCase();
    if (normalizedKey === "authorization") {
      const auth = normalizeSecret(value.replace(/^(Bearer|Apikey|API-KEY)\s+/i, ""));
      return auth ? [{ source: `header:${key}`, value: auth }] : [];
    }
    if (!/(secure|secret|token|api[_-]?key)/i.test(normalizedKey)) return [];
    const normalizedValue = normalizeSecret(value);
    return normalizedValue ? [{ source: `header:${key}`, value: normalizedValue }] : [];
  });

  const queryMatches = ["key", "token", "secret", "secureToken", "secure_token"].flatMap((key) => {
    const value = normalizeSecret(req.nextUrl.searchParams.get(key));
    return value ? [{ source: `query:${key}`, value }] : [];
  });

  const bodyMatches = payload ? collectPayloadSecrets(payload) : [];
  return [...headerMatches, ...queryMatches, ...bodyMatches];
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    message: "Casso webhook is ready",
    webhookUrl: "/api/casso/webhook",
    expectedSecretEnv: "CASSO_WEBHOOK_SECRET",
  });
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const payload = rawBody ? JSON.parse(rawBody) : {};

    const expectedSecret = process.env.CASSO_WEBHOOK_SECRET?.trim() ?? "";
    if (!expectedSecret) {
      return NextResponse.json(
        { error: "Chưa cấu hình CASSO_WEBHOOK_SECRET trong Railway" },
        { status: 503 }
      );
    }

    const payloadObject = payload && typeof payload === "object" ? (payload as WebhookPayload) : undefined;
    const providedSecrets = collectProvidedSecrets(req, payloadObject);
    const matchedSecret = providedSecrets.find((candidate) => safeEqual(candidate.value, expectedSecret));
    const providedSignature = getProvidedSignature(req);
    const signatureCandidates = providedSignature ? buildSignatureCandidates(rawBody, expectedSecret, providedSignature.value) : [];
    const matchedSignature = providedSignature
      ? signatureCandidates.find((candidate) => providedSignature.value.includes(candidate))
      : null;

    if (!matchedSecret && !matchedSignature) {
      return NextResponse.json(
        {
          error: "Sai key bảo mật webhook",
          debug: {
            sources: providedSecrets.map((candidate) => ({
              source: candidate.source,
              value: maskSecret(candidate.value),
            })),
            signature: providedSignature
              ? {
                  source: providedSignature.source,
                  value: providedSignature.value,
                  length: providedSignature.value.length,
                }
              : null,
            headerNames: Array.from(req.headers.keys()),
          },
        },
        { status: 401 }
      );
    }

    const rawTransactions = getTransactions(payload);
    const transactions = rawTransactions
      .map(normalizeCassoTransaction)
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    const invalidIncoming = rawTransactions.filter((item) =>
      isIncomingTransaction(item) && !normalizeCassoTransaction(item)
    ).length;

    await initSchema();
    const saved = await upsertCassoTransactions(transactions);
    const aepMatched = transactions.filter((item) => item.isAep).length;
    await upsertSetting("casso_webhook_status", {
      receivedAt: new Date().toISOString(), saved, aepMatched, invalidIncoming,
    });
    if (invalidIncoming > 0) {
      // Ask Casso to retry malformed incoming data, instead of acknowledging it
      // as saved. Valid records remain durable and replays are idempotent.
      return NextResponse.json({ success: false, ok: false, saved, invalidIncoming }, { status: 422 });
    }
    return NextResponse.json({ success: true, ok: true, saved, aepMatched });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi không xác định";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
