const assert = require("node:assert/strict");
const test = require("node:test");
const { searchOpenMapLocations } = require("../server/location-search");

test("location search rejects too-short queries before calling the provider", async () => {
  let requested = false;
  await assert.rejects(
    searchOpenMapLocations("go", async () => {
      requested = true;
    }),
    { status: 400, code: 'INVALID_LOCATION_QUERY' },
  );
  assert.equal(requested, false);
});

test("location search normalizes OSM place results without exposing coordinates", async () => {
  let requestedUrl;
  const results = await searchOpenMapLocations("Goma test location", async (url, options) => {
    requestedUrl = new URL(url);
    assert.equal(options.headers["Accept-Language"], "fr,en;q=0.8");
    return {
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [29.22, -1.68] },
            properties: {
              name: "Goma",
              city: "Goma",
              state: "Nord-Kivu",
              country: "République démocratique du Congo",
              type: "city",
              osm_id: 123,
            },
          },
          {
            properties: {
              name: "Goma",
              city: "Goma",
              state: "Nord-Kivu",
              country: "République démocratique du Congo",
              type: "boundary",
              osm_id: 456,
            },
          },
          {
            properties: {
              name: "Rue test",
              city: "Goma",
              type: "street",
            },
          },
        ],
      }),
    };
  });

  assert.equal(requestedUrl.searchParams.get("q"), "Goma test location");
  assert.equal(results.length, 1);
  assert.deepEqual(results[0], {
    id: "city:123",
    title: "Goma",
    label: "Goma, Nord-Kivu, République démocratique du Congo",
    city: "Goma",
    province: "Nord-Kivu",
    country: "République démocratique du Congo",
  });
  assert.equal("coordinates" in results[0], false);
});
