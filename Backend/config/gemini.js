const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { GoogleGenAI } = require('@google/genai');

const MODEL_NAME =
  (process.env.GEMINI_MODEL && process.env.GEMINI_MODEL.trim()) ||
  'gemini-3.5-flash-lite';

let aiClient = null;
let initError = null;

function getApiKey() {
  return process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '';
}

function getConfigurationError() {
  const key = getApiKey();
  if (!key || key === 'your_gemini_api_key_here') {
    return 'GEMINI_API_KEY is not configured in Backend/.env.';
  }
  if (initError) {
    return initError;
  }
  return null;
}

function getAiClient() {
  if (aiClient) return aiClient;
  const key = getApiKey();
  if (!key || key === 'your_gemini_api_key_here') return null;

  try {
    const useVertexAi = process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';
    const options = useVertexAi ? { vertexai: true, apiKey: key } : { apiKey: key };
    aiClient = new GoogleGenAI(options);
    initError = null;
    return aiClient;
  } catch (err) {
    initError = err?.message || 'Error initializing GoogleGenAI client.';
    console.error('Error initializing GoogleGenAI client:', err);
    return null;
  }
}

async function verifyGeminiConnection() {
  const configError = getConfigurationError();
  if (configError) {
    return { ok: false, error: configError };
  }

  const ai = getAiClient();
  if (!ai) {
    return {
      ok: false,
      error: getConfigurationError() || 'Gemini AI client is not initialized.',
    };
  }

  try {
    if (typeof ai.models?.countTokens === 'function') {
      await ai.models.countTokens({
        model: MODEL_NAME,
        contents: 'ping',
      });
    } else if (typeof ai.models?.get === 'function') {
      await ai.models.get({ model: MODEL_NAME });
    }
    return { ok: true, model: MODEL_NAME };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Unable to verify Gemini API connection.',
    };
  }
}

module.exports = {
  getAiClient,
  getConfigurationError,
  verifyGeminiConnection,
  MODEL_NAME,
};
