// Fixture for scoped builds.
const empty = Object.freeze({ status: 'idle', uploads: [], materials: [], packs: [], error: null });
const refuse = async () => { throw Object.assign(new Error('Fixture client'), { code: 'INTERNAL' }); };

export function createMaterialsClient() {
  return {
    getState: () => empty, subscribe: () => () => {}, setRoom() {}, addFiles: refuse, paste: refuse, retry: refuse,
    remove: refuse, clear: refuse, patchItem: refuse, reparseItem: refuse, reviewItem: refuse, preparePack: refuse,
    patchPack: refuse, regenerateVariant: refuse, pageImageUrl: () => '',
  };
}
