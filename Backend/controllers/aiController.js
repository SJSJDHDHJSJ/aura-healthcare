const { getAiClient, MODEL_NAME } = require('../config/gemini');

function extractJson(text) {
  if (typeof text !== 'string') return null;
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    const objectMatch = cleaned.match(/\{[\s\S]*\}/);
    const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
    const match = objectMatch || arrayMatch;
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function patientContext(user) {
  const questionnaire = user.questionnaire || {};
  const metrics = user.wellnessMetrics || {};
  return {
    ageRange: questionnaire.ageGroup || 'not provided',
    lifeStage: questionnaire.lifeStage || 'not provided',
    goal: questionnaire.primaryGoal || 'general wellness',
    diet: questionnaire.dietaryPreference || 'not provided',
    allergies: questionnaire.allergies || 'none reported',
    fitnessLevel: questionnaire.fitnessLevel || 'not provided',
    accessibilityNeeds: questionnaire.accessibilityNeeds || 'none reported',
    calories: metrics.calories ?? 0,
    hydrationCups: metrics.hydrationCups ?? 0,
    sleepHours: metrics.sleepHours ?? 0,
    steps: metrics.steps ?? 0,
    mood: metrics.mood && metrics.mood !== 'Not logged yet' ? metrics.mood : 'not logged',
  };
}

function aiUnavailable(res) {
  return res.status(503).json({
    error: 'Live AI is unavailable because the Gemini service is not configured.',
  });
}

function getGeminiFailure(error, fallback) {
  const isQuotaError =
    Number(error?.status) === 429 ||
    Number(error?.statusCode) === 429 ||
    error?.message?.includes('RESOURCE_EXHAUSTED') ||
    error?.message?.includes('"code":429');
  return {
    status: isQuotaError ? 429 : 502,
    message: isQuotaError
      ? 'Gemini AI quota is currently exhausted. Please try again later or check the API project quota and billing.'
      : fallback,
  };
}

const chatWithAura = async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) return res.status(400).json({ error: 'Message cannot be empty.' });
  if (message.length > 4000) {
    return res.status(413).json({ error: 'Message must be 4,000 characters or fewer.' });
  }

  const ai = getAiClient();
  if (!ai) return aiUnavailable(res);

  try {
    const context =
      ['user', 'patient'].includes(req.accountUser.role)
        ? patientContext(req.accountUser)
        : { role: 'doctor; do not assume patient-specific data' };
    const stream = await ai.models.generateContentStream({
      model: MODEL_NAME,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `You are AURA, a careful wellness education assistant. Do not diagnose or prescribe. For urgent or severe symptoms, advise seeking professional care.

Use this minimal, non-identifying context only when relevant: ${JSON.stringify(context)}

User question: ${message}`,
            },
          ],
        },
      ],
    });

    res.status(200);
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    let hasResponseText = false;
    for await (const chunk of stream) {
      const text = chunk.text;
      if (text && !res.destroyed) {
        hasResponseText = true;
        res.write(`data: ${JSON.stringify({ text })}\n\n`);
      }
      if (res.destroyed) return;
    }

    if (!hasResponseText) {
      throw new Error('Gemini returned an empty chat response.');
    }

    if (!res.destroyed) {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  } catch (error) {
    console.error('Gemini chat stream failed:', error);
    const failure = getGeminiFailure(error, 'Live AI response failed. Please try again.');
    if (res.headersSent) {
      if (!res.destroyed) {
        res.write(`event: error\ndata: ${JSON.stringify({ error: failure.message })}\n\n`);
        res.end();
      }
      return;
    }
    return res.status(failure.status).json({ error: failure.message });
  }
};

const getDailyInsights = async (req, res) => {
  const ai = getAiClient();
  if (!ai) return aiUnavailable(res);

  try {
    const context = patientContext(req.medicalRecordsUser);
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: `Generate exactly 3 concise, practical wellness insights using this current, non-identifying user context. Do not invent missing measurements. Do not diagnose or prescribe. Return only a JSON array of 3 strings.
${JSON.stringify(context)}`,
    });
    const insights = extractJson(response.text);
    if (
      !Array.isArray(insights) ||
      insights.length !== 3 ||
      insights.some((insight) => typeof insight !== 'string' || !insight.trim())
    ) {
      return res.status(502).json({ error: 'Live AI returned an invalid insights response. Please retry.' });
    }
    return res.status(200).json({ insights });
  } catch (error) {
    console.error('Gemini daily insights failed:', error);
    const failure = getGeminiFailure(error, 'Could not generate live insights. Please try again.');
    return res.status(failure.status).json({ error: failure.message });
  }
};

const generateRecipes = async (req, res) => {
  const ai = getAiClient();
  if (!ai) return aiUnavailable(res);

  const rawPantry = Array.isArray(req.body.pantryItems) ? req.body.pantryItems : [];
  if (
    rawPantry.length > 40 ||
    rawPantry.some((item) => typeof item !== 'string' || item.trim().length > 100)
  ) {
    return res.status(400).json({ error: 'Pantry items must be text with up to 100 characters each.' });
  }

  try {
    const context = patientContext(req.medicalRecordsUser);
    const pantryItems = rawPantry.map((item) => item.trim()).filter(Boolean);
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: `Create exactly 3 realistic, safe recipe suggestions based on this non-identifying wellness context and pantry. Strictly avoid listed allergens. Never claim these are medical treatment. Return only a JSON array with objects shaped as {"title":"...","kcal":400,"prep":"20 minutes","ingredients":"...","substitution":"..."}.
Context: ${JSON.stringify(context)}
Pantry: ${JSON.stringify(pantryItems)}`,
    });
    const recipes = extractJson(response.text);
    if (
      !Array.isArray(recipes) ||
      recipes.length !== 3 ||
      recipes.some(
        (recipe) =>
          !recipe ||
          typeof recipe.title !== 'string' ||
          typeof recipe.ingredients !== 'string' ||
          typeof recipe.prep !== 'string' ||
          typeof recipe.substitution !== 'string' ||
          !Number.isFinite(Number(recipe.kcal))
      )
    ) {
      return res.status(502).json({ error: 'Live AI returned an invalid recipe response. Please retry.' });
    }
    return res.status(200).json({
      recipes: recipes.map((recipe) => ({
        title: recipe.title.trim(),
        kcal: Number(recipe.kcal),
        prep: recipe.prep.trim(),
        ingredients: recipe.ingredients.trim(),
        substitution: recipe.substitution.trim(),
      })),
    });
  } catch (error) {
    console.error('Gemini recipe generation failed:', error);
    const failure = getGeminiFailure(error, 'Could not generate live recipes. Please try again.');
    return res.status(failure.status).json({ error: failure.message });
  }
};

const scanFoodWithAi = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Please upload a food image to scan.' });
  }
  if (!['user', 'patient'].includes(req.medicalRecordsUser.role)) {
    return res.status(403).json({ error: 'Food scanning is available to patient accounts.' });
  }

  const ai = getAiClient();
  if (!ai) return aiUnavailable(res);

  try {
    const context = patientContext(req.medicalRecordsUser);
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: [
        {
          inlineData: {
            mimeType: req.file.mimetype,
            data: req.file.buffer.toString('base64'),
          },
        },
        `Analyze only the food visible in this image. Estimates are approximate; do not infer ingredients that cannot be seen. Consider this non-identifying context and avoid recommending listed allergens: ${JSON.stringify({
          diet: context.diet,
          allergies: context.allergies,
        })}
Return only strict JSON with this shape:
{"mealName":"...","items":[{"id":1,"name":"...","grams":150,"kcal":250,"protein":24,"carbs":10,"fat":12}],"micronutrients":"...","aiObservation":"...","allergenWarning":"..."}
Return at least one visible item. All numeric nutrition fields must be non-negative numbers.`,
      ],
    });
    const result = extractJson(response.text);
    const itemsValid =
      result &&
      Array.isArray(result.items) &&
      result.items.length > 0 &&
      result.items.every(
        (item) =>
          item &&
          typeof item.name === 'string' &&
          item.name.trim() &&
          ['grams', 'kcal', 'protein', 'carbs', 'fat'].every(
            (field) => Number.isFinite(Number(item[field])) && Number(item[field]) >= 0
          )
      );
    if (
      !itemsValid ||
      typeof result.mealName !== 'string' ||
      typeof result.micronutrients !== 'string' ||
      typeof result.aiObservation !== 'string' ||
      typeof result.allergenWarning !== 'string'
    ) {
      return res.status(502).json({ error: 'Live AI could not confidently analyze this image. Please try another photo.' });
    }

    const items = result.items.map((item, index) => ({
      id: index + 1,
      name: item.name.trim(),
      grams: Number(item.grams),
      kcal: Number(item.kcal),
      protein: Number(item.protein),
      carbs: Number(item.carbs),
      fat: Number(item.fat),
    }));
    return res.status(200).json({
      source: 'gemini-live',
      mealName: result.mealName.trim(),
      items,
      totalKcal: items.reduce((total, item) => total + item.kcal, 0),
      micronutrients: result.micronutrients.trim(),
      aiObservation: result.aiObservation.trim(),
      allergenWarning: result.allergenWarning.trim(),
    });
  } catch (error) {
    console.error('Gemini food analysis failed:', error);
    const failure = getGeminiFailure(error, 'Live food analysis failed. Please try again.');
    return res.status(failure.status).json({ error: failure.message });
  }
};

module.exports = {
  chatWithAura,
  getDailyInsights,
  generateRecipes,
  scanFoodWithAi,
};
