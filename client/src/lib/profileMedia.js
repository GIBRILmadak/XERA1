const RASTER_PROFILE_PHOTO_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

export function isGifProfilePhoto(file) {
  const type = String(file?.type || '').toLowerCase();
  return type === 'image/gif' || /\.gif$/i.test(file?.name || '');
}

export function isSupportedProfilePhoto(file, allowGif = false) {
  if (!file) return false;
  if (isGifProfilePhoto(file)) return allowGif;
  return RASTER_PROFILE_PHOTO_TYPES.includes(String(file.type || '').toLowerCase());
}

export function profilePhotoAccept(allowGif = false) {
  return [...RASTER_PROFILE_PHOTO_TYPES, ...(allowGif ? ['image/gif'] : [])].join(',');
}
