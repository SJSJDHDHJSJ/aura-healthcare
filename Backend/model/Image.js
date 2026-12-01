const mongoose = require('mongoose');

const imageSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: true,
    },
    public_id: {
      type: String,
      required: true,
    },
    uploadedBy: {
      type: String,
      default: 'Guest',
    },
    mealName: {
      type: String,
      default: '',
    },
    detectedNutrition: {
      type: Object,
      default: {},
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Image', imageSchema);
