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
  apiKey: "test-key",
  apiBaseUrl: "https://provider.test/v1",
  model: "test/model"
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

test("returns an explicit 503 when provider credentials are missing", async () => {
  const previousKey = process.env.AI_API_KEY;
  delete process.env.AI_API_KEY;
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
  } finally {
    if (previousKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previousKey;
  }
});

test("requires provider base URLs to use HTTPS and omit embedded credentials", () => {
  const previousKey = process.env.AI_API_KEY;
  const previousBaseUrl = process.env.AI_API_BASE_URL;
  process.env.AI_API_KEY = "test-key";

  try {
    process.env.AI_API_BASE_URL = "http://provider.test/v1";
    assert.throws(getProviderConfig, error =>
      error instanceof AIServiceError && error.code === "AI_CONFIGURATION_INVALID");
    process.env.AI_API_BASE_URL = "https://user:pass@provider.test/v1";
    assert.throws(getProviderConfig, error =>
      error instanceof AIServiceError && error.code === "AI_CONFIGURATION_INVALID");
  } finally {
    if (previousKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previousKey;
    if (previousBaseUrl === undefined) delete process.env.AI_API_BASE_URL;
    else process.env.AI_API_BASE_URL = previousBaseUrl;
  }
});

test("parses SSE events split across arbitrary network chunks", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  const events = [
    'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
    "data: [DONE]\n\n"
  ].join("");
  const encoded = new TextEncoder().encode(events);
  global.fetch = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoded.slice(0, 17));
      controller.enqueue(encoded.slice(17, 61));
      controller.enqueue(encoded.slice(61));
      controller.close();
    }
  }), { status: 200 });

  const tokens = [];
  await streamReply(validMessages, token => tokens.push(token), { config });
  assert.deepEqual(tokens, ["Hello", " world"]);
});

test("retries one temporary provider failure", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    if (calls === 1) return new Response("", { status: 503 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "Recovered" } }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  assert.equal(await generateReply(validMessages, { config }), "Recovered");
  assert.equal(calls, 2);
});

test("maps invalid provider credentials without retrying", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response("", { status: 401 });
  };

  await assert.rejects(
    generateReply(validMessages, { config }),
    error => error instanceof AIServiceError &&
      error.code === "AI_PROVIDER_AUTH_FAILED" &&
      error.statusCode === 502
  );
  assert.equal(calls, 1);
});

test("rejects an incomplete provider stream", async t => {
  const previousFetch = global.fetch;
  t.after(() => {
    global.fetch = previousFetch;
  });
  global.fetch = async () => new Response(
    'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
    { status: 200 }
  );

  await assert.rejects(
    streamReply(validMessages, () => {}, { config }),
    error => error instanceof AIServiceError && error.code === "AI_STREAM_INCOMPLETE"
  );
});
