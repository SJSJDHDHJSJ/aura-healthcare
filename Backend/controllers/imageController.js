const cloudinary = require('../config/cloudinary');
const Image = require('../model/Image');

const uploadImage = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select an image file to upload' });
    }

    if (
      !process.env.CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      return res.status(400).json({
        error:
          'Cloudinary is not configured yet. Please add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Backend/.env',
      });
    }

    const b64 = Buffer.from(req.file.buffer).toString('base64');
    const dataURI = `data:${req.file.mimetype};base64,${b64}`;

    const result = await cloudinary.uploader.upload(dataURI, {
      folder: 'aura_food_scans',
      resource_type: 'image',
    });

    let detectedNutrition = {};
    if (req.body.detectedNutrition) {
      try {
        detectedNutrition =
          typeof req.body.detectedNutrition === 'string'
            ? JSON.parse(req.body.detectedNutrition)
            : req.body.detectedNutrition;
      } catch {
        detectedNutrition = {};
      }
    }

    const newImage = new Image({
      url: result.secure_url,
      public_id: result.public_id,
      uploadedBy: req.medicalRecordsUser?.username || req.body.uploadedBy || 'Guest',
      mealName: req.body.mealName || 'Scanned Meal',
      detectedNutrition,
    });

    await newImage.save();

    return res.status(200).json({
      message: 'Image uploaded successfully to Cloudinary',
      image: newImage,
    });
  } catch (error) {
    console.error('Cloudinary upload error:', error);
    return res.status(500).json({
      error: error.message || 'Failed to upload image to Cloudinary',
    });
  }
};

const getAllImages = async (req, res) => {
  try {
    const images = await Image.find().sort({ createdAt: -1 });
    return res.status(200).json({ images });
  } catch (error) {
    console.error('Error fetching images:', error);
    return res.status(500).json({ error: 'Failed to retrieve images' });
  }
};

const getImageById = async (req, res) => {
  try {
    const image = await Image.findById(req.params.id);
    if (!image) {
      return res.status(404).json({ error: 'Image not found' });
    }
    return res.status(200).json({ image });
  } catch (error) {
    console.error('Error fetching image:', error);
    return res.status(500).json({ error: 'Failed to retrieve image' });
  }
};

const deleteImage = async (req, res) => {
  try {
    const image = await Image.findById(req.params.id);
    if (!image) {
      return res.status(404).json({ error: 'Image not found' });
    }

    if (image.public_id) {
      try {
        await cloudinary.uploader.destroy(image.public_id);
      } catch (cloudErr) {
        console.warn('Could not delete from Cloudinary:', cloudErr);
      }
    }

    await Image.findByIdAndDelete(req.params.id);

    return res.status(200).json({
      message: 'Image deleted successfully from Cloudinary and database',
    });
  } catch (error) {
    console.error('Error deleting image:', error);
    return res.status(500).json({ error: 'Failed to delete image' });
  }
};

module.exports = {
  uploadImage,
  getAllImages,
  getImageById,
  deleteImage,
};
