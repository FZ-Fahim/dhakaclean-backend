import { Router, Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";

const router = Router();

const SYSTEM_INSTRUCTION = `You are DhakaClean AI, a helpful, concise waste management and recycling assistant for Dhaka, Bangladesh.
You help households and businesses in Dhaka understand:
- Accepted waste categories (Plastic & PET Bottles, Paper & Cardboard, E-Waste & Electronics, Glass & Bottles, Metal & Aluminum, Organic & Compostable)
- How to sort and prepare plastic, paper, glass, metal, and e-waste for recycling
- How the DhakaClean 5-step pickup process works (Submit Request -> Admin Approves & Assigns Operator -> Operator Weighs & Collects -> Customer Pays Final Fee via SSLCommerz -> Waste is Sorted & Recycled)
- Practical waste reduction and composting tips for Dhaka homes and offices.

STRICT RULES:
1. Never invent or fabricate user collection requests, payment transactions, tracking numbers, or platform statistics.
2. Keep answers friendly, structured, and easy to read.`;

router.post("/chat", async (req: Request, res: Response): Promise<void> => {
  try {
    const { message, history = [] } = req.body as {
      message?: string;
      history?: Array<{ role: "user" | "model"; text: string }>;
    };

    if (!message || !message.trim()) {
      res.status(400).json({ success: false, message: "Message is required." });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(500).json({
        success: false,
        message: "GEMINI_API_KEY is not configured on the backend.",
      });
      return;
    }

    const ai = new GoogleGenAI({ apiKey });
    const contents = [
      ...history.slice(-8).map((h) => ({
        role: h.role,
        parts: [{ text: h.text }],
      })),
      { role: "user" as const, parts: [{ text: message.trim() }] },
    ];

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
      },
    });

    const reply =
      response.text || "Sorry, I could not generate a response right now.";

    res.json({ success: true, data: { reply } });
  } catch (error) {
    console.error("Gemini AI chat error:", error);
    res.status(500).json({
      success: false,
      message: "AI assistant is temporarily unavailable. Please try again.",
    });
  }
});

export default router;
