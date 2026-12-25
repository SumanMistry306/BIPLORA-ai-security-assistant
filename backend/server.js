import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import aiHandler from "./ai-http.cjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, ".env") });

const app = express();
const PORT = process.env.PORT || 5000;

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  next();
});

app.use(express.json({ limit: "5mb" }));
app.use(express.static(path.join(__dirname, ".."))); // serve frontend

// ✅ HEALTH
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.all("/api/ai", aiHandler);

app.use((error, req, res, next) => {
  if (error?.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body exceeds the allowed size." });
  }
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body must be valid JSON." });
  }
  next(error);
});

// ✅ START
app.listen(PORT, () => {
  console.log(`[BIPLORA] Server running at http://localhost:${PORT}`);
});