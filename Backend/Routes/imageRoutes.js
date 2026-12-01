const express = require('express');
const router = express.Router();
const upload = require('../middleware/uploadMiddleware');
const { requireMedicalRecordsAuth } = require('../middleware/medicalRecordsAuth');
const {
  uploadImage,
  getAllImages,
  getImageById,
  deleteImage,
} = require('../controllers/imageController');
router.post('/upload', requireMedicalRecordsAuth, upload.single('image'), uploadImage);
router.get('/', requireMedicalRecordsAuth, getAllImages);
router.get('/:id', requireMedicalRecordsAuth, getImageById);
router.delete('/:id', requireMedicalRecordsAuth, deleteImage);

module.exports = router;
