const SEARCH_URL = "https://photon.komoot.io/api/";
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const CACHE = new Map();
const CITY_TYPES = new Set(["city", "town", "village", "municipality", "hamlet", "locality"]);
const REGION_TYPES = new Set(["state", "province", "region", "county", "district", "state_district"]);

function createLocationError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function asText(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 80);
}

function uniqueParts(parts) {
  const seen = new Set();
  return parts.filter(Boolean).filter((part) => {
    const key = part.toLocaleLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeFeature(feature, index) {
  const properties = feature?.properties || {};
  const type = asText(properties.type).toLowerCase();
  if (type === "house" || type === "street") return null;

  const name = asText(properties.name);
  const city = asText(
    properties.city
    || properties.locality
    || properties.municipality
    || (CITY_TYPES.has(type) ? name : ""),
  );
  const province = asText(
    properties.state
    || properties.region
    || properties.province
    || properties.state_district
    || properties.county
    || properties.district
    || (REGION_TYPES.has(type) ? name : ""),
  );
  const country = asText(properties.country || (type === "country" ? name : ""));
  if (!city && !province && !country) return null;

  const title = name || city || province || country;
  const label = uniqueParts([title, city, province, country]).join(", ");
  const id = [
    asText(properties.osm_key) || type || "place",
    String(properties.osm_id || properties.osm_value || `${title}-${index}`),
  ].join(":");

  return { id, title, label, city, province, country };
}

async function searchOpenMapLocations(query, fetchImpl = fetch) {
  const normalizedQuery = String(query || "").trim().replace(/\s+/g, " ");
  if (normalizedQuery.length < 3 || normalizedQuery.length > 120) {
    throw createLocationError("Saisissez entre 3 et 120 caractères pour rechercher un lieu.", 400, "INVALID_LOCATION_QUERY");
  }

  const cacheKey = normalizedQuery.toLocaleLowerCase();
  const cached = CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (cached) CACHE.delete(cacheKey);

  const url = new URL(SEARCH_URL);
  url.searchParams.set("q", normalizedQuery);
  url.searchParams.set("lang", "fr");
  url.searchParams.set("limit", "10");

  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "Accept-Language": "fr,en;q=0.8",
        "User-Agent": "XERA1/1.0 (+https://xera1.xyz; profile location search)",
      },
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    throw createLocationError("Le service de recherche de lieux est momentanément indisponible.", 502, "LOCATION_SEARCH_UNAVAILABLE");
  }
  if (!response.ok) {
    throw createLocationError("Le service de recherche de lieux est momentanément indisponible.", 502, "LOCATION_SEARCH_UNAVAILABLE");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw createLocationError("Réponse invalide du service de recherche de lieux.", 502, "LOCATION_SEARCH_INVALID_RESPONSE");
  }
  if (!Array.isArray(payload?.features)) {
    throw createLocationError("Réponse invalide du service de recherche de lieux.", 502, "LOCATION_SEARCH_INVALID_RESPONSE");
  }

  const seenLabels = new Set();
  const results = [];
  for (const [index, feature] of payload.features.entries()) {
    const result = normalizeFeature(feature, index);
    if (!result) continue;
    const labelKey = result.label.toLocaleLowerCase();
    if (seenLabels.has(labelKey)) continue;
    seenLabels.add(labelKey);
    results.push(result);
    if (results.length === 6) break;
  }
  CACHE.set(cacheKey, { results, expiresAt: Date.now() + CACHE_TTL_MS });
  if (CACHE.size > CACHE_MAX_ENTRIES) {
    const oldestKey = CACHE.keys().next().value;
    if (oldestKey) CACHE.delete(oldestKey);
  }
  return results;
}

module.exports = { searchOpenMapLocations };
