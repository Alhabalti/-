import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

async function startServer() {
  const app = express();
  const PORT = 3000;
  const LM_STUDIO_BASE_URL = process.env.LM_STUDIO_BASE_URL || "http://127.0.0.1:1234";
  const LM_STUDIO_MODEL = process.env.LM_STUDIO_MODEL || "google/gemma-4-e2b";

  // Increase payload limit because PDFs can be large
  app.use(express.json({ limit: '50mb' }));

  // Proxy the extracted text to the local LM Studio OpenAI-compatible API.
  app.post("/api/analyze-pdf", async (req, res) => {
    try {
      const { pdfText, fileName } = req.body;

      if (!pdfText || !fileName) {
        return res.status(400).json({ error: "Missing pdfText or fileName in request body." });
      }

      const prompt = `You are an intelligent document analyzer and organizer.
Please analyze the extracted text from the PDF named "${fileName}".
Extract key details and return valid JSON only with exactly these keys:
documentType, issuer, documentDate, suggestedFilename, suggestedFolderName.

Suggested folder structure should be organized. Examples: "Invoices/Telekom", "Contracts/Housing", "Reminders". Avoid deep nesting.
If a date is found but no specific day, just use year and month for formatting.
If the issuer is unidentifiable, use "General".

Make sure the suggested filename is clean, safe for filesystems, ends with .pdf, and follows a consistent format like:
[Issuer]_[Type]_[Year-Month].pdf

Return JSON only.`;

      const response = await fetch(`${LM_STUDIO_BASE_URL}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: LM_STUDIO_MODEL,
          messages: [
            {
              role: "system",
              content: "Return only valid JSON with the keys documentType, issuer, documentDate, suggestedFilename, suggestedFolderName.",
            },
            {
              role: "user",
              content: `${prompt}\n\nExtracted text:\n${pdfText}`,
            },
          ],
          temperature: 0.1,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return res.status(response.status).json({
          error: `LM Studio request failed: HTTP ${response.status}`,
          details: errorText,
        });
      }

      const data = await response.json();
      const rawContent = data?.choices?.[0]?.message?.content;

      if (!rawContent) {
        return res.status(500).json({ error: "LM Studio returned an empty response." });
      }

      let analysisText = String(rawContent).trim();
      analysisText = analysisText.replace(/```json|```/g, '').trim();

      let analysisResult;
      try {
        analysisResult = JSON.parse(analysisText);
      } catch (parseErr) {
        console.error("Failed to parse LM Studio response as JSON", analysisText);
        return res.status(500).json({ error: "Invalid JSON response from LM Studio" });
      }

      res.json(analysisResult);
    } catch (error: any) {
      console.error("Error analyzing PDF via LM Studio:", error);
      res.status(500).json({ error: error.message || "Failed to analyze document via LM Studio" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
