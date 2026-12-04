import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultLocationVisibility, locationFieldsForSave } from '../client/src/lib/profileLocation.js';

test('location visibility defaults on unless an explicit opt-out was saved', () => {
  assert.equal(defaultLocationVisibility(undefined), true);
  assert.equal(defaultLocationVisibility(null), true);
  assert.equal(defaultLocationVisibility(false), false);
  assert.equal(defaultLocationVisibility(true), true);
});

test('an empty default-on location is not persisted before a zone is supplied', () => {
  assert.deepEqual(locationFieldsForSave({
    location_city: '',
    location_province: '',
    location_country: '',
    location_visible: true,
  }), {});
});

test('an explicit opt-out remains persistable without a location', () => {
  assert.deepEqual(locationFieldsForSave({
    location_city: '',
    location_province: '',
    location_country: '',
    location_visible: false,
  }), {
    location_city: null,
    location_province: null,
    location_country: null,
    location_visible: false,
  });
});

test('a supplied zone is persisted with the selected visibility', () => {
  assert.deepEqual(locationFieldsForSave({
    location_city: ' Goma ',
    location_province: '',
    location_country: ' RDC ',
    location_visible: true,
  }), {
    location_city: 'Goma',
    location_province: null,
    location_country: 'RDC',
    location_visible: true,
  });
});
