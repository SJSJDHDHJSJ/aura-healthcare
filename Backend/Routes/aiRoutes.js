const express = require('express');
const router = express.Router();
const upload = require('../middleware/uploadMiddleware');
const {
  requireAccountAuth,
  requireMedicalRecordsAuth,
} = require('../middleware/medicalRecordsAuth');
const {
  chatWithAura,
  getDailyInsights,
  generateRecipes,
  scanFoodWithAi,
} = require('../controllers/aiController');
const { getConfigurationError, MODEL_NAME } = require('../config/gemini');
router.get('/health', (req, res) => {
  const configurationError = getConfigurationError();
  res.status(configurationError ? 503 : 200).json({
    status: configurationError ? 'configuration-required' : 'ok',
    geminiConfigured: !configurationError,
    model: MODEL_NAME,
    ...(configurationError ? { error: configurationError } : {}),
  });
});
router.post('/chat', requireAccountAuth, chatWithAura);
router.get('/daily-insights', requireMedicalRecordsAuth, getDailyInsights);

router.post('/recipes', requireMedicalRecordsAuth, generateRecipes);
router.post('/scan-food', requireMedicalRecordsAuth, upload.single('image'), scanFoodWithAi);

module.exports = router;
