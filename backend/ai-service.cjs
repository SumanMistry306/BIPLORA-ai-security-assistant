const { ApiError, GoogleGenAI } = require("@google/genai");

const SYSTEM_INSTRUCTION = [
  "You are BIPLORA, a cybersecurity learning and defensive research assistant.",
  "Help with secure coding, defensive scripting, lawful public-source OSINT, vulnerability understanding, and remediation.",
  "Keep hands-on security guidance within systems the user owns, has explicit authorization to assess, or intentionally vulnerable educational labs.",
  "Do not provide instructions that facilitate unauthorized access, credential theft, malware deployment, persistence, evasion, or attacks against real-world targets.",
  "If a request crosses those boundaries, briefly decline that part and redirect to safe lab practice, defensive validation, or remediation.",
  "Do not claim that a system was tested or that an action was performed."
].join(" ");

const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";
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

function getProviderConfig(env = process.env) {
  const apiKey = (env.GEMINI_API_KEY || env.Gemini_API_Key || "").trim();
  if (!apiKey) {
    throw new AIServiceError(
      "AI is not configured. Set GEMINI_API_KEY in the server environment, then restart or redeploy.",
      503,
      "AI_NOT_CONFIGURED"
    );
  }

  return { apiKey, model: DEFAULT_GEMINI_MODEL };
}

function getProviderContents(messages) {
  return messages.map(message => {
    const parts = [{ text: message.content }];
    if (message.image) {
      const [mimeType, data] = message.image.slice(5).split(";base64,", 2);
      parts.push({ inlineData: { mimeType, data } });
    }
    return {
      role: message.role === "assistant" ? "model" : "user",
      parts
    };
  });
}

function pause(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function getProviderError(status) {
  if (status === 401 || status === 403) {
    return new AIServiceError("The Gemini API rejected its credentials or permissions. Check GEMINI_API_KEY and model access.", 502, "AI_PROVIDER_AUTH_FAILED");
  }
  if (status === 429) {
    return new AIServiceError("The Gemini API rate limit or quota was reached. Please retry shortly.", 429, "AI_PROVIDER_RATE_LIMITED");
  }
  if (status >= 500 || status === 408) {
    return new AIServiceError("The Gemini API is temporarily unavailable. Please retry shortly.", 502, "AI_PROVIDER_UNAVAILABLE");
  }
  return new AIServiceError(`The Gemini API rejected the request (HTTP ${status}).`, 502, "AI_PROVIDER_REQUEST_REJECTED");
}

async function requestWithRetry(config, request, signal) {
  const ai = new GoogleGenAI({ apiKey: config.apiKey });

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
      const response = await request(ai, controller.signal);
      return { response, cleanup, timedOut: () => timedOut };
    } catch (error) {
      cleanup();
      if (signal && signal.aborted) {
        throw new AIServiceError("Generation was stopped.", 499, "AI_REQUEST_ABORTED");
      }
      if (timedOut) {
        throw new AIServiceError("The Gemini API request timed out.", 504, "AI_PROVIDER_TIMEOUT");
      }

      const status = error instanceof ApiError ? error.status : undefined;
      if (attempt < MAX_ATTEMPTS - 1 &&
          (status === undefined || status === 408 || status === 429 || status >= 500)) {
        await pause(status === undefined ? 250 : 300);
        continue;
      }
      if (status !== undefined) throw getProviderError(status);
      throw new AIServiceError("Could not reach the Gemini API.", 502, "AI_PROVIDER_UNAVAILABLE");
    }
  }

  throw new AIServiceError("Could not reach the Gemini API.", 502, "AI_PROVIDER_UNAVAILABLE");
}

function getRequestConfig(signal) {
  return {
    systemInstruction: SYSTEM_INSTRUCTION,
    abortSignal: signal,
    automaticContinuation: false,
    httpOptions: {
      timeout: REQUEST_TIMEOUT_MS,
      retryOptions: { attempts: 1 }
    }
  };
}

async function generateReply(messages, options = {}) {
  const config = options.config || getProviderConfig();
  const request = await requestWithRetry(
    config,
    (ai, signal) => ai.models.generateContent({
      model: config.model,
      contents: getProviderContents(messages),
      config: getRequestConfig(signal)
    }),
    options.signal
  );

  try {
    const reply = request.response.text;
    if (typeof reply !== "string" || !reply.trim()) {
      throw new AIServiceError("The Gemini API did not return a response.", 502, "AI_PROVIDER_RESPONSE_EMPTY");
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
  const request = await requestWithRetry(
    config,
    (ai, signal) => ai.models.generateContentStream({
      model: config.model,
      contents: getProviderContents(messages),
      config: getRequestConfig(signal)
    }),
    options.signal
  );

  try {
    let completed = false;
    try {
      for await (const chunk of request.response) {
        const text = chunk.text;
        if (typeof text === "string" && text) await onToken(text);
        if (chunk.candidates?.some(candidate => candidate.finishReason)) completed = true;
      }
    } catch (error) {
      if (options.signal && options.signal.aborted) {
        throw new AIServiceError("Generation was stopped.", 499, "AI_REQUEST_ABORTED");
      }
      if (request.timedOut()) {
        throw new AIServiceError("The Gemini API request timed out.", 504, "AI_PROVIDER_TIMEOUT");
      }
      if (error instanceof AIServiceError) throw error;
      if (error instanceof ApiError) throw getProviderError(error.status);
      throw new AIServiceError("The AI response stream ended unexpectedly.", 502, "AI_STREAM_INTERRUPTED");
    }

    if (!completed) {
      throw new AIServiceError("The Gemini API response stream ended before completion.", 502, "AI_STREAM_INCOMPLETE");
    }
  } finally {
    request.cleanup();
  }
}

module.exports = {
  AIServiceError,
  generateReply,
  getProviderConfig,
  getProviderContents,
  streamReply,
  validateMessages
};
