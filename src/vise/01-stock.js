// Cross-check the currently loaded game catalog, including collisions with stock LOD names.
(() => {
  "use strict";
  const vw = globalThis.VW;
  const vise = vw.vise;
  let source = null, keys;
  function isStockId(id) {
    return vise.validId(id) && !!vw.stock?.complete && vw.stock.has(id);
  }
  function reservedId(id) {
    if (!vw.stock?.complete || !vise.validId(id)) return true;
    if (source !== vw.stock) {
      keys = new Set(vw.stock.ids.map(vise.metaKey));
      source = vw.stock;
    }
    return keys.has(vise.metaKey(id)) || /^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(id) ||
      isStockId(id) || isStockId(id.replace(/_(?:mid|hi)$/,"")) ||
      isStockId(id+"_mid") || isStockId(id+"_hi");
  }
  Object.assign(vise,{isStockId,reservedId});
})();
