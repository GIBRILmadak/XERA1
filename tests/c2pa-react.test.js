const assert = require('node:assert/strict');
const { test } = require('node:test');

test('normalizes toolkit asset reports and exposes signature validation', async () => {
  const { normalizeC2PAInspectionResult } = await import('../client/src/services/c2pa.js');
  const result = normalizeC2PAInspectionResult({
    manifest_store: {
      active_manifest: 'manifest-1',
      manifests: {
        'manifest-1': {
          claim_generator: 'Adobe Firefly',
          claim_generator_info: [{ name: 'Adobe Firefly', version: '4.0' }],
          signature_info: { issuer: 'Example signer' },
          assertions: [{
            data: {
              actions: [{
                action: 'c2pa.created',
                digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
                when: '2026-12-03T10:00:00Z',
              }],
            },
          }],
        },
      },
      validation_results: {
        activeManifest: {
          success: [{ code: 'claimSignature.validated' }],
          failure: [],
          informational: [],
        },
      },
    },
  });

  assert.equal(result.hasC2PA, true);
  assert.equal(result.isAI, true);
  assert.equal(result.validation.status, 'valid');
  assert.equal(result.provenance.issuer, 'Example signer');
  assert.equal(result.provenance.tool, 'Adobe Firefly');
  assert.equal(result.provenance.createdAt, '2026-12-03T10:00:00Z');
});

test('does not present a failed signature or an empty report as verified', async () => {
  const { normalizeC2PAInspectionResult } = await import('../client/src/services/c2pa.js');
  const invalid = normalizeC2PAInspectionResult({
    manifest_store: {
      active_manifest: 'manifest-1',
      manifests: { 'manifest-1': { claim_generator: 'Camera' } },
      validation_results: {
        activeManifest: {
          success: [],
          failure: [{ code: 'claimSignature.mismatch' }],
          informational: [],
        },
      },
    },
  });
  const absent = normalizeC2PAInspectionResult({ manifest_store: { manifests: {} } });

  assert.equal(invalid.validation.status, 'invalid');
  assert.equal(absent.hasC2PA, false);
  assert.equal(absent.validation.status, 'unknown');
});

test('preserves the original media bytes when C2PA inspection requires it', async () => {
  const { LIMITS, prepareUpload } = await import('../client/src/lib/compress.js');
  const file = { type: 'image/jpeg', size: 1024, name: 'camera.jpg' };
  const prepared = await prepareUpload(file, { preserveOriginal: true });

  assert.equal(prepared.file, file);
  assert.equal(prepared.compressed, false);
  await assert.rejects(
    prepareUpload({ ...file, size: LIMITS.videoMaxBytes + 1 }, { preserveOriginal: true }),
    /doit être conservé sans modification/,
  );
});
