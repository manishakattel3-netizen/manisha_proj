
import { GoogleGenAI, Type } from "@google/genai";
import { FinanceStore } from "../types";

// Helper function to get AI instance with correct initialization
const getAi = () => new GoogleGenAI({ apiKey: process.env.API_KEY });

/**
 * Generates personalized financial advice for the Nepali economy using Gemini 3 Flash.
 */
export const getFinancialAdvice = async (data: FinanceStore): Promise<string> => {
  try {
    const ai = getAi();
    
    const prompt = `
      Act as a senior financial advisor in Nepal. Analyze this portfolio and provide 3 short, easy-to-understand tips in English, but tailored for the Nepali economy (NEPSE trends, interest rates in Nepal, and inflation).
      
      DATA:
      - SIPs: ${data.sips.length} plans
      - NEPSE Stocks: ${data.stocks.length} scripts
      - Gold/Silver: ${data.preciousMetals.length} holdings
      - Bank Deposits: ${data.deposits.length} entries
      - Retirement (CIT/SSF): ${data.pensionFunds.length} accounts
      
      Focus on: Diversification between bank interest and equity, the value of gold in Nepali culture, and long-term compounding. Keep it very simple.
    `;

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
    });

    // Extract text directly from response.text property
    return response.text || "Add some data to get personalized Nepali wealth advice!";
  } catch (error) {
    console.error("Financial advice error:", error);
    return "AI Coach is currently offline. Please check back later.";
  }
};

/**
 * Parses stock transaction text using Gemini 3 Flash and a defined response schema.
 */
export const parseStockText = async (text: string): Promise<any[]> => {
  try {
    const ai = getAi();
    
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Extract stock transaction details from the following text. The text could be a trade confirmation SMS, a copy-paste from NEPSE/MeroShare, or an Excel-like snippet. 
      Return an array of objects with: symbol (uppercase), units (number), price (number), and side ('buy' or 'sell').
      
      Text: "${text}"`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              symbol: { type: Type.STRING },
              units: { type: Type.NUMBER },
              price: { type: Type.NUMBER },
              side: { type: Type.STRING, description: "'buy' or 'sell'" }
            },
            required: ["symbol", "units", "price", "side"]
          }
        }
      }
    });

    // Use response.text to get the JSON string
    const result = JSON.parse(response.text || "[]");
    return result;
  } catch (error) {
    console.error("Failed to parse text:", error);
    return [];
  }
};

/**
 * Extracts precious metal details from a bill image using Gemini 3 Flash vision.
 */
export const parseGoldBillImage = async (base64Data: string, mimeType: string): Promise<any> => {
  try {
    const ai = getAi();
    
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: {
        parts: [
          {
            inlineData: {
              data: base64Data,
              mimeType: mimeType,
            },
          },
          {
            text: "Extract precious metal (Gold/Silver) purchase details from this bill image. Return a single JSON object with: type ('Gold' or 'Silver'), tola (number), lal (number), buyingPricePerTola (number), and makingCharge (number). Focus on the weight and rate fields common in Nepali jewelry bills.",
          },
        ],
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING, description: "'Gold' or 'Silver'" },
            tola: { type: Type.NUMBER },
            lal: { type: Type.NUMBER },
            buyingPricePerTola: { type: Type.NUMBER },
            makingCharge: { type: Type.NUMBER }
          },
          required: ["type", "tola", "lal", "buyingPricePerTola", "makingCharge"]
        }
      }
    });

    return JSON.parse(response.text || "{}");
  } catch (error) {
    console.error("Failed to parse image:", error);
    return null;
  }
};

/**
 * Parses daily expense text (SMS, CSV, Excel copy-paste) using Gemini 3 Flash.
 */
export const parseExpenseText = async (text: string): Promise<any[]> => {
  try {
    const ai = getAi();
    
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Extract daily expense details from the following text. The text could be a bank transaction SMS, a CSV export, or an Excel snippet. 
      Return an array of objects with: date (YYYY-MM-DD), amount (number), category (one of: 'Food', 'Rent', 'Travel', 'Shopping', 'Utilities', 'Health', 'Entertainment', 'Other'), description (string), and optional bankName (string).
      
      Text: "${text}"`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              date: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              category: { type: Type.STRING },
              description: { type: Type.STRING },
              bankName: { type: Type.STRING }
            },
            required: ["date", "amount", "category", "description"]
          }
        }
      }
    });

    return JSON.parse(response.text || "[]");
  } catch (error) {
    console.error("Failed to parse expense text:", error);
    return [];
  }
};
