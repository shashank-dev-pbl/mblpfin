import { createHmac, timingSafeEqual } from "node:crypto";
import { fromMeta } from "./phone";

const GRAPH = "https://graph.facebook.com/v21.0";

export function verifySignature(rawBody: string, header: string | null, appSecret?: string): boolean {
  const secret = appSecret ?? process.env.WHATSAPP_APP_SECRET;
  if (!secret || !header || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(header.slice(7), "hex");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type InboundEvent = {
  message_id: string;
  from_e164: string;
  kind: "text" | "audio" | "button" | "unsupported";
  text?: string;
  button_id?: string;
  media_id?: string;
  timestamp?: number;
};

/** Flatten Meta's webhook payload to message events; delivery statuses are ignored. */
export function parseMeta(body: unknown): InboundEvent[] {
  const out: InboundEvent[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = (change as { value?: { messages?: unknown[] } })?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const m of messages as Record<string, any>[]) {
        const from = typeof m.from === "string" ? fromMeta(m.from) : null;
        if (!m.id || !from) continue;
        const base = { message_id: String(m.id), from_e164: from, timestamp: Number(m.timestamp) || undefined };
        if (m.type === "text" && typeof m.text?.body === "string") {
          out.push({ ...base, kind: "text", text: m.text.body });
        } else if (m.type === "interactive" && (m.interactive?.button_reply?.id || m.interactive?.list_reply?.id)) {
          const reply = m.interactive.button_reply ?? m.interactive.list_reply;
          out.push({ ...base, kind: "button", button_id: String(reply.id) });
        } else if (m.type === "audio" && m.audio?.id) {
          out.push({ ...base, kind: "audio", media_id: String(m.audio.id) });
        } else {
          out.push({ ...base, kind: "unsupported" });
        }
      }
    }
  }
  return out;
}

function token(): string {
  const t = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!t) throw new Error("WHATSAPP_ACCESS_TOKEN not set");
  return t;
}

/**
 * Meta intermittently refuses sends from a newly approved number with #131037 (display name
 * approval) while its servers catch up. The same send usually succeeds a moment later, so that
 * one error is retried a couple of times. Every other error fails immediately.
 */
export const DISPLAY_NAME_RETRIES = 2;
export const RETRY_DELAY_MS = 600;

async function send(toE164: string, message: Record<string, unknown>): Promise<void> {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!phoneId) throw new Error("WHATSAPP_PHONE_NUMBER_ID not set");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: toE164.replace(/\D/g, ""), ...message }),
    });
    if (res.ok) return;
    const { error } = await res.json().catch(() => ({ error: undefined }));
    if (error?.code === 131037 && attempt < DISPLAY_NAME_RETRIES) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      continue;
    }
    throw new Error(`WhatsApp send failed: ${res.status} ${error?.code ?? ""} ${error?.message ?? ""}`);
  }
}

export async function sendText(toE164: string, body: string): Promise<void> {
  await send(toE164, { type: "text", text: { body } });
}

export type Button = { id: string; title: string };

/**
 * Up to 3 options are shown as reply buttons; more open as a radio-button list (max 10).
 * Both are free inside the 24h window.
 */
export async function sendButtons(toE164: string, body: string, buttons: Button[]): Promise<void> {
  const interactive =
    buttons.length <= 3
      ? {
          type: "button",
          body: { text: body },
          action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
        }
      : {
          type: "list",
          body: { text: body },
          action: { button: "Choose wallet", sections: [{ rows: buttons.map((b) => ({ id: b.id, title: b.title.slice(0, 24) })) }] },
        };
  await send(toE164, { type: "interactive", interactive });
}

/** Two calls: media id -> url, then url -> bytes. Held in memory only. */
export async function downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mime: string }> {
  const meta = await fetch(`${GRAPH}/${encodeURIComponent(mediaId)}`, {
    headers: { Authorization: `Bearer ${token()}` },
  });
  if (!meta.ok) throw new Error(`Media lookup failed: ${meta.status}`);
  const { url, mime_type } = (await meta.json()) as { url?: string; mime_type?: string };
  if (!url) throw new Error("Media url missing");
  const file = await fetch(url, { headers: { Authorization: `Bearer ${token()}` } });
  if (!file.ok) throw new Error(`Media download failed: ${file.status}`);
  return { buffer: Buffer.from(await file.arrayBuffer()), mime: mime_type ?? "audio/ogg" };
}
