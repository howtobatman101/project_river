// config.js — env-based configuration for all adapters.

export const CONFIG = {
  OLLAMA_URL: process.env.OLLAMA_URL || "http://localhost:11434",
  OLLAMA_MODEL: process.env.OLLAMA_MODEL || "llama3.2:1b",
  DUERELAY_INGEST_URL: process.env.DUERELAY_INGEST_URL || "http://localhost:8080/v1/webhooks/inbox",
  DUERELAY_INGEST_KEY: process.env.DUERELAY_INGEST_KEY || "",
  CLASSIFY_TIMEOUT_MS: 3000,
  CLASSIFY_CONCURRENCY: 5,
  CLASSIFY_QUEUE_MAX: 50,
};
