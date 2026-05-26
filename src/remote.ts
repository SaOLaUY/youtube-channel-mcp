import "dotenv/config";
import express from "express";
import { createServer } from "./server.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.json({
    ok: true,
    service: "youtube-channel-mcp",
    endpoints: {
      health: "/health",
      sse: "/sse",
      messages: "/messages"
    }
  });
});

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "youtube-channel-mcp"
  });
});

let transport: SSEServerTransport | null = null;

app.get("/sse", async (_req, res) => {
  try {
    const server = createServer();
    transport = new SSEServerTransport("/messages", res);
    await server.connect(transport);
  } catch (error) {
    console.error("Failed to open SSE connection:", error);
    if (!res.headersSent) {
      res.status(500).json({
        error: true,
        message: error instanceof Error ? error.message : "Unknown SSE error"
      });
    }
  }
});

app.post("/messages", async (req, res) => {
  try {
    if (!transport) {
      return res.status(400).json({
        error: true,
        message: "No active SSE transport"
      });
    }

    await transport.handlePostMessage(req, res);
  } catch (error) {
    console.error("Failed to handle SSE message:", error);
    if (!res.headersSent) {
      res.status(500).json({
        error: true,
        message: error instanceof Error ? error.message : "Unknown message error"
      });
    }
  }
});

app.listen(port, () => {
  console.log(`Remote MCP SSE server listening on http://localhost:${port}`);
});