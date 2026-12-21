export async function readStorageInfo(storage, getUsage) {
  // Safari 16.4 predates StorageManager.estimate(); an unknown quota must not block downloads.
  const estimate = typeof storage?.estimate === 'function' ? await storage.estimate() : null;
  const usage = await getUsage();
  if (!estimate) {
    return { quota: null, usage, available: null, percentageUsed: null };
  }
  return {
    quota: estimate.quota,
    usage,
    available: estimate.quota - usage,
    percentageUsed: Math.round((usage / estimate.quota) * 100),
  };
}

export function hasInsufficientStorage(storageInfo, totalSize) {
  return storageInfo.available != null && storageInfo.available < totalSize * 1.1;
}
