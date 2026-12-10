import { DurableObject } from "cloudflare:workers";

const SITE_ORIGIN = "https://linpuzhou2-gh.github.io";
const SEED_URL = "https://linpuzhou2-gh.github.io/Z-Repository/shared-vocabulary.json";
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_WORDS = 20000;

export class VocabStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
  }

  async read() {
    return (await this.ctx.storage.get("vocabulary")) || { words: null, updatedAt: null };
  }

  async write(words) {
    const state = { words, updatedAt: new Date().toISOString() };
    await this.ctx.storage.put("vocabulary", state);
    return state;
  }
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

function cleanWords(value) {
  if (!Array.isArray(value) || value.length > MAX_WORDS) throw new Error("词库格式无效或条目过多");
  const output = [];
  const seen = new Set();
  for (const item of value) {
    if (!item || typeof item.word !== "string") continue;
    const word = item.word.trim().slice(0, 120);
    if (!word || !/[a-z]/i.test(word)) continue;
    const key = word.toLocaleLowerCase("en");
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({
      word,
      meaning: typeof item.meaning === "string" ? item.meaning.slice(0, 1500) : "",
      definition: typeof item.definition === "string" ? item.definition.slice(0, 3000) : "",
    });
  }
  return output;
}

function json(data, status = 200, origin = "") {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  if (origin === SITE_ORIGIN) {
    headers.set("access-control-allow-origin", SITE_ORIGIN);
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
    headers.set("access-control-allow-headers", "authorization, content-type");
    headers.set("access-control-max-age", "86400");
    headers.set("vary", "Origin");
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin") || "";
    if (url.pathname !== "/api/vocab") return json({ error: "not found" }, 404, origin);
    if (origin && origin !== SITE_ORIGIN) return json({ error: "origin not allowed" }, 403);
    if (request.method === "OPTIONS") {
      if (origin !== SITE_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: {
        "access-control-allow-origin": SITE_ORIGIN,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type",
        "access-control-max-age": "86400",
        "vary": "Origin",
      } });
    }
    if (request.method !== "GET" && request.method !== "POST") return json({ error: "method not allowed" }, 405, origin);

    const store = env.VOCAB_STORE.getByName("shared-public-vocabulary");
    if (request.method === "GET") {
      let state = await store.read();
      if (!Array.isArray(state.words)) {
        try {
          const seedResponse = await fetch(SEED_URL, { cf: { cacheTtl: 0 } });
          if (!seedResponse.ok) throw new Error("seed unavailable");
          const seed = cleanWords(await seedResponse.json());
          state = await store.write(seed);
        } catch {
          return json({ error: "公开词库初始化失败" }, 503, origin);
        }
      }
      return json(state, 200, origin);
    }

    const authorization = request.headers.get("authorization") || "";
    const suppliedToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!env.SYNC_TOKEN || !safeEqual(suppliedToken, env.SYNC_TOKEN)) return json({ error: "同步口令无效" }, 401, origin);
    const length = Number(request.headers.get("content-length") || 0);
    if (length > MAX_BODY_BYTES) return json({ error: "词库文件过大" }, 413, origin);
    let body;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "词库文件过大" }, 413, origin);
      body = JSON.parse(raw);
    } catch {
      return json({ error: "请求内容不是有效 JSON" }, 400, origin);
    }
    try {
      const words = cleanWords(body.words);
      const state = await store.write(words);
      return json({ ok: true, count: state.words.length, updatedAt: state.updatedAt }, 200, origin);
    } catch (error) {
      return json({ error: error.message || "词库格式无效" }, 400, origin);
    }
  },
};

