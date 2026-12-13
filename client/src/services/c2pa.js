let toolkitPromise;

async function loadToolkit() {
  if (!toolkitPromise) {
    toolkitPromise = import('@contentauth/toolkit')
      .then(async (toolkit) => {
        if (typeof toolkit.default !== 'function' || typeof toolkit.getManifestStoreFromArrayBuffer !== 'function') {
          throw new Error('Le toolkit C2PA ne fournit pas son API d’inspection.');
        }
        await toolkit.default();
        return toolkit;
      })
      .catch((error) => {
        toolkitPromise = null;
        throw error;
      });
  }
  return toolkitPromise;
}

function validationDetails(items) {
  return Array.isArray(items)
    ? items.map((item) => ({
        code: String(item?.code || 'validation.unknown'),
        explanation: item?.explanation || null,
      }))
    : [];
}

export function normalizeC2PAInspectionResult(report) {
  if (
    report &&
    typeof report === 'object' &&
    !report.manifest_store &&
    !report.manifests &&
    (report.hasC2PA !== undefined || report.provenance || report.source)
  ) {
    const storedReport = report.raw || report.manifest_store || {};
    const storedManifestStore = storedReport.manifest_store || storedReport;
    const storedValidation =
      storedManifestStore.validation_results?.activeManifest ||
      storedReport.validation_results?.activeManifest ||
      {};
    const storedFailures = validationDetails(storedValidation.failure);
    const storedInformation = validationDetails(storedValidation.informational);
    const storedSuccesses = validationDetails(storedValidation.success);
    const signatureValidated = storedSuccesses.some(
      (item) => item.code.toLowerCase() === 'claimsignature.validated',
    );
    return {
      ...report,
      hasC2PA: report.hasC2PA ?? Boolean(report.provenance || report.source),
      validation: report.validation || {
        status: storedFailures.length > 0 ? 'invalid' : signatureValidated ? 'valid' : 'unknown',
        failures: storedFailures,
        informational: storedInformation,
        successes: storedSuccesses,
      },
      raw: report.raw || null,
    };
  }

  const manifestStore = report?.manifest_store || report || {};
  const activeManifestId =
    manifestStore.active_manifest || Object.keys(manifestStore.manifests || {})[0] || null;
  const manifest = activeManifestId ? manifestStore.manifests?.[activeManifestId] || null : null;
  const actions = (Array.isArray(manifest?.assertions) ? manifest.assertions : []).flatMap((assertion) =>
    Array.isArray(assertion?.data?.actions)
      ? assertion.data.actions.map((action) => ({
          action: action?.action || null,
          digitalSourceType: action?.digitalSourceType || null,
          when: action?.when || null,
          description: action?.description || null,
          softwareAgent: action?.softwareAgent || null,
        }))
      : [],
  );
  const generatorInfo = Array.isArray(manifest?.claim_generator_info)
    ? manifest.claim_generator_info[0]
    : null;
  const claimGenerator = manifest?.claim_generator || generatorInfo?.name || null;
  const activeValidation = manifestStore.validation_results?.activeManifest || {};
  const failures = validationDetails(activeValidation.failure);
  const informational = validationDetails(activeValidation.informational);
  const successes = validationDetails(activeValidation.success);
  const signatureValidated = successes.some((item) => item.code.toLowerCase() === 'claimsignature.validated');
  const status = failures.length > 0 ? 'invalid' : signatureValidated ? 'valid' : 'unknown';
  const signatureInfo = manifest?.signature_info || {};
  const aiSignals = [
    claimGenerator,
    ...actions.map((action) => action.digitalSourceType),
    ...actions.map((action) => action.action),
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  const isAI = aiSignals.some(
    (value) =>
      value.includes('artificial intelligence') ||
      value.includes('ai generated') ||
      value.includes('ai-generated') ||
      value.includes('trainedalgorithmicmedia') ||
      value.includes('generative') ||
      value.includes('firefly') ||
      value.includes('openai') ||
      value.includes('midjourney') ||
      value.includes('stable diffusion') ||
      value.includes('dall-e'),
  );

  if (!manifest) {
    return {
      hasC2PA: false,
      isAI: false,
      provenance: null,
      source: null,
      validation: { status: 'unknown', failures: [], informational: [], successes: [] },
      raw: report || null,
    };
  }

  return {
    hasC2PA: true,
    isAI,
    provenance: {
      issuer: signatureInfo.issuer || null,
      tool: claimGenerator,
      createdAt: actions.find((action) => action.when)?.when || signatureInfo.time || manifest.metadata?.dateTime || null,
      model: generatorInfo?.version || null,
      actionHistory: actions,
    },
    source: {
      activeManifestId,
      manifestId: manifest.instance_id || null,
      vendor: manifest.vendor || null,
      format: manifest.format || null,
      title: manifest.title || null,
      claimGenerator,
    },
    validation: { status, failures, informational, successes },
    raw: report || manifestStore,
  };
}

export async function inspectC2PAFile(file) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return { hasC2PA: false, status: 'error', error: 'Le fichier ne peut pas être lu par le navigateur.' };
  }

  try {
    const toolkit = await loadToolkit();
    const report = await toolkit.getManifestStoreFromArrayBuffer(
      await file.arrayBuffer(),
      file.type || 'application/octet-stream',
      null,
    );
    const result = normalizeC2PAInspectionResult(report);
    return { ...result, status: result.hasC2PA ? 'present' : 'absent', error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/JumbfNotFound|no JUMBF data found/i.test(message)) {
      return {
        hasC2PA: false,
        status: 'absent',
        error: null,
        isAI: false,
        provenance: null,
        source: null,
        validation: { status: 'unknown', failures: [], informational: [], successes: [] },
      };
    }
    return { hasC2PA: false, status: 'error', error: message };
  }
}
