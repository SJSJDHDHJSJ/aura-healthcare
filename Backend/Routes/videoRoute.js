const express = require('express');
const twilio = require('twilio');
const { requireAccountAuth } = require('../middleware/medicalRecordsAuth');

const router = express.Router();
router.post('/ice-servers', requireAccountAuth, async (req, res) => {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    return res.status(503).json({
      error: 'Video relay is not configured. Ask the administrator to add Twilio credentials.',
    });
  }

  try {
    const client = twilio(accountSid, authToken);
    const token = await client.tokens.create();
    return res.status(200).json({ iceServers: token.iceServers || [] });
  } catch (error) {
    console.error('Failed to create TURN credentials:', error.message);
    return res.status(502).json({
      error: 'Could not prepare the secure media relay. Try again shortly.',
    });
  }
});

module.exports = router;
