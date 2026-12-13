/** Run the legacy loader if the optional V2 loader rejects. */
export async function runFeedWithFallback(loadV2, loadLegacy, onV2Error = () => {}) {
  try {
    return { value: await loadV2(), usedFallback: false };
  } catch (error) {
    onV2Error(error);
    return { value: await loadLegacy(error), usedFallback: true };
  }
}
