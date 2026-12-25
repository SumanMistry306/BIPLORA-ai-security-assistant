const SYSTEM_INSTRUCTION = [
  "You are BIPLORA, a cybersecurity learning and defensive research assistant.",
  "Help with secure coding, defensive scripting, lawful public-source OSINT, vulnerability understanding, and remediation.",
  "Keep hands-on security guidance within systems the user owns, has explicit authorization to assess, or intentionally vulnerable educational labs.",
  "Do not provide instructions that facilitate unauthorized access, credential theft, malware deployment, persistence, evasion, or attacks against real-world targets.",
  "If a request crosses those boundaries, briefly decline that part and redirect to safe lab practice, defensive validation, or remediation.",
  "Do not claim that a system was tested or that an action was performed."
].join(" ");

const DEFAULT_API_BASE_URL = "https://openrouter.ai/api/v1";
const REQUEST_TIMEOUT_MS = 90000;
const MAX_ATTEMPTS = 2;

class AIServiceError extends Error {
  constructor(message, statusCode = 502, code = "AI_PROVIDER_ERROR") {
    super(message);
    this.name = "AIServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 80) {
    return "messages must contain between 1 and 80 entries";
  }

  const invalidMessage = messages.some((message) =>
    !message ||
    !["user", "assistant"].includes(message.role) ||
    typeof message.content !== "string" ||
    message.content.length > 50000 ||
    (message.image !== undefined &&
      (message.role !== "user" ||
        typeof message.image !== "string" ||
        message.image.length > 4300000 ||
        !/^data:image\/(?:jpeg|png|webp|gif);base64,/.test(message.image)))
  );

  return invalidMessage ? "messages contain an invalid role or content" : null;
}

function getProviderConfig() {
  const providerName = (process.env.AI_PROVIDER || "openrouter").trim().toLowerCase();
  if (providerName !== "openrouter") {
    throw new AIServiceError(`Unsupported AI_PROVIDER: ${providerName}.`, 503, "AI_PROVIDER_UNSUPPORTED");
  }

  const apiKey = (process.env.AI_API_KEY || "").trim();
  if (!apiKey) {
    throw new AIServiceError(
      "AI is not configured. Set AI_API_KEY in the server environment, then restart or redeploy.",
      503,
      "AI_NOT_CONFIGURED"
    );
  }

  let baseUrl;
  try {
    baseUrl = new URL(process.env.AI_API_BASE_URL || DEFAULT_API_BASE_URL);
  } catch (error) {
    throw new AIServiceError("AI_API_BASE_URL must be a valid HTTPS URL.", 503, "AI_CONFIGURATION_INVALID");
  }
  if (baseUrl.protocol !== "https:" ||
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.search ||
      baseUrl.hash) {
    throw new AIServiceError(
      "AI_API_BASE_URL must be an HTTPS base URL without credentials, query parameters, or a fragment.",
      503,
      "AI_CONFIGURATION_INVALID"
    );
  }
  const model = (process.env.AI_MODEL || "openai/gpt-4o-mini").trim();
  if (!model) {
    throw new AIServiceError("AI_MODEL must not be empty.", 503, "AI_CONFIGURATION_INVALID");
  }

  return {
    apiKey,
    apiBaseUrl: baseUrl.toString().replace(/\/+$/, ""),
    model
  };
}

function getProviderMessages(messages) {
  return [
    { role: "system", content: SYSTEM_INSTRUCTION },
    ...messages.map((message) => ({
      role: message.role,
      content: message.image
        ? [
            { type: "text", text: message.content },
            { type: "image_url", image_url: { url: message.image } }
          ]
        : message.content
    }))
  ];
}

function pause(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function getRetryDelay(response) {
  const retryAfterSeconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(retryAfterSeconds)
    ? Math.max(200, Math.min(1200, retryAfterSeconds * 1000))
    : 300;
}

async function closeResponseBody(response) {
  if (!response.body) return;
  try {
    await response.body.cancel();
  } catch (error) {
    console.warn("[BIPLORA] Could not close provider response:", error.message);
  }
}

async function fetchWithRetry(config, messages, stream, signal) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    const abortFromCaller = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeout);
        throw new AIServiceError("Generation was stopped.", 499, "AI_REQUEST_ABORTED");
      }
      signal.addEventListener("abort", abortFromCaller, { once: true });
    }

    const cleanup = () => {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener("abort", abortFromCaller);
    };

    try {
      const response = await fetch(`${config.apiBaseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: config.model,
          messages: getProviderMessages(messages),
          stream
        }),
        signal: controller.signal
      });

      if (attempt < MAX_ATTEMPTS - 1 &&
          (response.status === 408 || response.status === 429 || response.status >= 500)) {
        const delay = getRetryDelay(response);
        await closeResponseBody(response);
        cleanup();
        await pause(delay);
        continue;
      }

      return { response, cleanup, timedOut: () => timedOut };
    } catch (error) {
      cleanup();
      if (signal && signal.aborted) {
        throw new AIServiceError("Generation was stopped.", 499, "AI_REQUEST_ABORTED");
      }
      if (timedOut) {
        throw new AIServiceError("The AI provider request timed out.", 504, "AI_PROVIDER_TIMEOUT");
      }
      if (attempt < MAX_ATTEMPTS - 1) {
        await pause(250);
        continue;
      }
      throw new AIServiceError("Could not reach the configured AI provider.", 502, "AI_PROVIDER_UNAVAILABLE");
    }
  }

  throw new AIServiceError("Could not reach the configured AI provider.", 502, "AI_PROVIDER_UNAVAILABLE");
}

function getProviderError(status) {
  if (status === 401 || status === 403) {
    return new AIServiceError("The AI provider rejected its credentials or permissions. Check AI_API_KEY and model access.", 502, "AI_PROVIDER_AUTH_FAILED");
  }
  if (status === 402) {
    return new AIServiceError("The AI provider account has insufficient credit or quota.", 502, "AI_PROVIDER_QUOTA");
  }
  if (status === 429) {
    return new AIServiceError("The AI provider rate limit was reached. Please retry shortly.", 429, "AI_PROVIDER_RATE_LIMITED");
  }
  if (status >= 500 || status === 408) {
    return new AIServiceError("The AI provider is temporarily unavailable. Please retry shortly.", 502, "AI_PROVIDER_UNAVAILABLE");
  }
  return new AIServiceError(`The AI provider rejected the request (HTTP ${status}).`, 502, "AI_PROVIDER_REQUEST_REJECTED");
}

async function generateReply(messages, options = {}) {
  const config = options.config || getProviderConfig();
  const request = await fetchWithRetry(config, messages, false, options.signal);
  try {
    if (!request.response.ok) {
      const error = getProviderError(request.response.status);
      await closeResponseBody(request.response);
      throw error;
    }

    let data;
    try {
      data = await request.response.json();
    } catch (error) {
      if (request.timedOut()) {
        throw new AIServiceError("The AI provider request timed out.", 504, "AI_PROVIDER_TIMEOUT");
      }
      if (options.signal && options.signal.aborted) {
        throw new AIServiceError("Generation was stopped.", 499, "AI_REQUEST_ABORTED");
      }
      throw new AIServiceError("The AI provider returned an unreadable response.", 502, "AI_PROVIDER_RESPONSE_INVALID");
    }

    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      throw new AIServiceError("The AI provider did not return a response.", 502, "AI_PROVIDER_RESPONSE_EMPTY");
    }
    return reply;
  } finally {
    request.cleanup();
  }
}

async function streamReply(messages, onToken, options = {}) {
  if (typeof onToken !== "function") {
    throw new TypeError("onToken must be a function");
  }

  const config = options.config || getProviderConfig();
  const request = await fetchWithRetry(config, messages, true, options.signal);
  try {
    if (!request.response.ok) {
      const error = getProviderError(request.response.status);
      await closeResponseBody(request.response);
      throw error;
    }
    if (!request.response.body) {
      throw new AIServiceError("The AI provider did not return a readable stream.", 502, "AI_STREAM_UNAVAILABLE");
    }

    const reader = request.response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let completed = false;

    const consumeFrame = async frame => {
      const data = frame.split(/\r?\n/)
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).trimStart())
        .join("\n")
        .trim();
      if (!data) return;
      if (data === "[DONE]") {
        completed = true;
        return;
      }

      let payload;
      try {
        payload = JSON.parse(data);
      } catch (error) {
        throw new AIServiceError("The AI provider sent an invalid stream event.", 502, "AI_STREAM_INVALID");
      }
      if (payload.error) {
        throw new AIServiceError("The AI provider reported a stream error.", 502, "AI_STREAM_PROVIDER_ERROR");
      }

      const content = payload.choices?.[0]?.delta?.content;
      if (typeof content === "string" && content) {
        await onToken(content);
      } else if (Array.isArray(content)) {
        for (const part of content) {
          if (part && typeof part.text === "string") await onToken(part.text);
        }
      }
    };

    try {
      while (!completed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() || "";
        for (const frame of frames) {
          await consumeFrame(frame);
          if (completed) break;
        }
      }

      buffer += decoder.decode();
      if (!completed && buffer.trim()) await consumeFrame(buffer);
    } catch (error) {
      if (options.signal && options.signal.aborted) {
        throw new AIServiceError("Generation was stopped.", 499, "AI_REQUEST_ABORTED");
      }
      if (request.timedOut()) {
        throw new AIServiceError("The AI provider request timed out.", 504, "AI_PROVIDER_TIMEOUT");
      }
      if (error instanceof AIServiceError) throw error;
      throw new AIServiceError("The AI response stream ended unexpectedly.", 502, "AI_STREAM_INTERRUPTED");
    } finally {
      reader.releaseLock();
    }

    if (!completed) {
      throw new AIServiceError("The AI response stream ended before completion.", 502, "AI_STREAM_INCOMPLETE");
    }
  } finally {
    request.cleanup();
  }
}

module.exports = {
  AIServiceError,
  generateReply,
  getProviderConfig,
  streamReply,
  validateMessages
};
