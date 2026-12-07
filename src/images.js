const sharp = require('sharp');
const multer = require('multer');
const { flash } = require('./helpers');

// Keep memory use low on small hosting plans.
sharp.cache(false);
sharp.concurrency(1);

const MAX_FILE_MB = 15;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 20, fields: 400 },
  fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
});

// Wraps a multer middleware so upload problems come back to the form as a
// readable message instead of an error page.
function withUploads(middleware) {
  return (req, res, next) => {
    middleware(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? `One of the photos is larger than ${MAX_FILE_MB} MB. Take a smaller photo or reduce its size and try again.`
        : err.code === 'LIMIT_FILE_COUNT'
          ? 'Too many photos at once. Upload up to 20 at a time.'
          : 'The photos could not be uploaded. Please try again.';
      if (!req.session) return next(err);
      flash(req, 'error', message);
      res.redirect(req.get('referer') || '/');
    });
  };
}

// Resizes a photo for storage and makes a square thumbnail.
async function processImage(file) {
  try {
    const base = sharp(file.buffer, { failOn: 'none' }).rotate();
    const full = await base.clone()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base.clone()
      .resize({ width: 400, height: 400, fit: 'cover' })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer();
    return {
      mime: 'image/jpeg',
      data: full.data,
      thumb,
      width: full.info.width,
      height: full.info.height,
      bytes: full.data.length,
    };
  } catch (err) {
    const e = new Error(`"${file.originalname}" could not be read as a photo. Use a JPG or PNG image.`);
    e.userFacing = true;
    throw e;
  }
}

async function processImages(files) {
  const out = [];
  for (const f of files || []) out.push({ field: f.fieldname, ...(await processImage(f)) });
  return out;
}

async function savePhoto(db, img, { equipmentId = null, checkoutId = null, checkoutItemId = null, context = 'general', caption = null, userId = null }) {
  const { rows } = await db.query(
    `INSERT INTO photos (equipment_id, checkout_id, checkout_item_id, context, caption,
                         mime, data, thumb, width, height, bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [equipmentId, checkoutId, checkoutItemId, context, caption,
      img.mime, img.data, img.thumb, img.width, img.height, img.bytes, userId]
  );
  return rows[0].id;
}

module.exports = { upload, withUploads, processImages, savePhoto };
