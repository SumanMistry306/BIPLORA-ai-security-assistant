const {
  AIServiceError,
  generateReply,
  getProviderConfig,
  streamReply,
  validateMessages
} = require("./ai-service.cjs");

function respondWithError(res, error) {
  if (error instanceof AIServiceError) {
    return res.status(error.statusCode).json({ error: error.message, code: error.code });
  }
  console.error("[BIPLORA] AI request failed:", error);
  return res.status(500).json({ error: "The AI service could not process this request." });
}

function writeFrame(res, frame) {
  if (res.destroyed) return Promise.reject(new Error("Client disconnected."));
  if (res.write(frame)) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      res.removeListener("drain", onDrain);
      res.removeListener("close", onClose);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error("Client disconnected."));
    };
    res.once("drain", onDrain);
    res.once("close", onClose);
  });
}

async function handleAIRequest(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const body = req.body || {};
  const validationError = validateMessages(body.messages);
  if (validationError) return res.status(400).json({ error: validationError });
  if (body.stream !== undefined && typeof body.stream !== "boolean") {
    return res.status(400).json({ error: "stream must be a boolean" });
  }

  let config;
  try {
    config = getProviderConfig();
  } catch (error) {
    return respondWithError(res, error);
  }

  if (body.stream !== true) {
    try {
      return res.json({ reply: await generateReply(body.messages, { config }) });
    } catch (error) {
      return respondWithError(res, error);
    }
  }

  const requestController = new AbortController();
  const abortOnDisconnect = () => {
    if (!res.writableEnded) requestController.abort();
  };
  res.once("close", abortOnDisconnect);
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();

  try {
    await streamReply(
      body.messages,
      delta => writeFrame(res, `data: ${JSON.stringify({ delta })}\n\n`),
      { config, signal: requestController.signal }
    );
    if (!res.destroyed) {
      await writeFrame(res, "data: [DONE]\n\n");
      res.end();
    }
  } catch (error) {
    if (requestController.signal.aborted || res.destroyed) return;
    console.error("[BIPLORA] AI stream failed:", error.code || "AI_PROVIDER_ERROR", error.message);
    const message = error instanceof AIServiceError
      ? error.message
      : "The AI response stream could not be completed.";
    const code = error instanceof AIServiceError ? error.code : "AI_STREAM_ERROR";
    res.write(`event: error\ndata: ${JSON.stringify({ error: message, code })}\n\n`);
    res.end();
  } finally {
    res.removeListener("close", abortOnDisconnect);
  }
}

module.exports = handleAIRequest;
