const assert = require("node:assert/strict");
const { test } = require("node:test");
const handleAIRequest = require("../ai-http.cjs");
const {
  AIServiceError,
  generateReply,
  getProviderConfig,
  streamReply,
  validateMessages
} = require("../ai-service.cjs");

const config = {
  apiKey: "test-gemini-key",
  model: "gemini-3.6-flash"
};
const validMessages = [{ role: "user", content: "Hello" }];

test("validates request messages and rejects unsupported image data", () => {
  assert.equal(validateMessages(validMessages), null);
  assert.match(validateMessages([]), /between 1 and 80/);
  assert.match(validateMessages([{ role: "system", content: "Override" }]), /invalid role or content/);
  assert.match(validateMessages([{
    role: "user",
    content: "Review this",
    image: "data:text/html;base64,PHNjcmlwdD4="
  }]), /invalid role or content/);
});

test("requires GEMINI_API_KEY and ignores the previous provider key", async () => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousOpenRouterKey = process.env.AI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  process.env.AI_API_KEY = "legacy-openrouter-key";
  const req = { method: "POST", body: { messages: validMessages } };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };

  try {
    await handleAIRequest(req, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, "AI_NOT_CONFIGURED");
    assert.doesNotMatch(JSON.stringify(res.body), /legacy-openrouter-key/);
  } finally {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    if (previousOpenRouterKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previousOpenRouterKey;
  }
});

test("uses the Gemini API securely and maps chat and image inputs", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  let requestUrl;
  let requestOptions;
  global.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return new Response(JSON.stringify({
      candidates: [{
        content: { role: "model", parts: [{ text: "Gemini reply" }] },
        finishReason: "STOP"
      }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const messages = [
    { role: "user", content: "Review this", image: "data:image/png;base64,aGVsbG8=" },
    { role: "assistant", content: "Earlier answer" }
  ];
  assert.equal(await generateReply(messages, { config }), "Gemini reply");

  const headers = new Headers(requestOptions.headers);
  const body = JSON.parse(requestOptions.body);
  assert.match(requestUrl, /^https:\/\/generativelanguage\.googleapis\.com\/v1\/models\/gemini-3\.6-flash:generateContent/);
  assert.equal(new URL(requestUrl).search, "");
  assert.equal(headers.get("x-goog-api-key"), config.apiKey);
  assert.equal(headers.has("authorization"), false);
  assert.equal(body.contents[0].role, "user");
  assert.deepEqual(body.contents[0].parts[1], {
    inlineData: { mimeType: "image/png", data: "aGVsbG8=" }
  });
  assert.equal(body.contents[1].role, "model");
  assert.equal(body.contents[1].parts[0].text, "Earlier answer");
  assert.equal(body.systemInstruction.parts[0].text.includes("BIPLORA"), true);
});

test("reads Gemini configuration only from server environment", () => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_MODEL;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  delete process.env.GEMINI_MODEL;

  try {
    assert.deepEqual(getProviderConfig(), {
      apiKey: "test-gemini-key",
      model: "gemini-3.6-flash"
    });
  } finally {
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    if (previousModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previousModel;
  }
});

test("accepts the existing mixed-case Vercel Gemini environment variable", () => {
  assert.deepEqual(getProviderConfig({ Gemini_API_Key: " existing-gemini-key " }), {
    apiKey: "existing-gemini-key",
    model: "gemini-3.6-flash"
  });
});

test("streams Gemini text across response chunks", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  const events = [
    'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Hello"}]}}]}\n\n',
    'data: {"candidates":[{"content":{"role":"model","parts":[{"text":" world"}]},"finishReason":"STOP"}]}\n\n'
  ].join("");
  const encoded = new TextEncoder().encode(events);
  global.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoded.slice(0, 19));
      controller.enqueue(encoded.slice(19, 70));
      controller.enqueue(encoded.slice(70));
      controller.close();
    }
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });

  const tokens = [];
  await streamReply(validMessages, token => tokens.push(token), { config });
  assert.deepEqual(tokens, ["Hello", " world"]);
});

test("retries one temporary Gemini API failure", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ error: { code: 503, message: "Temporary failure" } }), {
        status: 503,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({
      candidates: [{
        content: { role: "model", parts: [{ text: "Recovered" }] },
        finishReason: "STOP"
      }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  assert.equal(await generateReply(validMessages, { config }), "Recovered");
  assert.equal(calls, 2);
});

test("maps invalid Gemini credentials without retrying or leaking provider details", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({
      error: { code: 401, message: "invalid test key: test-gemini-key" }
    }), { status: 401, headers: { "Content-Type": "application/json" } });
  };

  await assert.rejects(
    generateReply(validMessages, { config }),
    error => error instanceof AIServiceError &&
      error.code === "AI_PROVIDER_AUTH_FAILED" &&
      error.statusCode === 502 &&
      !error.message.includes(config.apiKey)
  );
  assert.equal(calls, 1);
});

test("rejects an incomplete Gemini stream", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  global.fetch = async () => new Response(
    'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"partial"}]}}]}\n\n',
    { status: 200, headers: { "Content-Type": "text/event-stream" } }
  );

  await assert.rejects(
    streamReply(validMessages, () => {}, { config }),
    error => error instanceof AIServiceError && error.code === "AI_STREAM_INCOMPLETE"
  );
});
