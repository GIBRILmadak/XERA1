export function defaultLocationVisibility(savedVisibility) {
  return savedVisibility !== false;
}

export function locationFieldsForSave(fields) {
  const city = String(fields.location_city || '').trim();
  const province = String(fields.location_province || '').trim();
  const country = String(fields.location_country || '').trim();
  const visible = fields.location_visible === true;

  if (!city && !province && !country && visible) return {};

  return {
    location_city: city || null,
    location_province: province || null,
    location_country: country || null,
    location_visible: visible,
  };
}
