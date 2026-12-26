(() => {
  "use strict";
  const api = globalThis.VW.model;
  const {check, item} = api._io;
  const supportedRequired = new Set([
    "KHR_materials_clearcoat", "KHR_materials_unlit", "KHR_materials_specular", "KHR_materials_ior",
    "KHR_materials_transmission", "KHR_materials_emissive_strength", "KHR_materials_sheen",
    "KHR_texture_transform", "EXT_texture_webp"
  ]);
  const imageType = /^image\/(png|jpeg|webp)$/i;
  const dataImage = /^data:(image\/(?:png|jpeg|webp));base64,/i;
  const embeddedImageURI = uri => typeof uri === "string" && dataImage.test(uri);
  function validateImages(doc) {
    for (const image of doc.images || []) {
      if (image.uri != null) {
        // Only interactive imports can ask for companion files. Archives and
        // native builds still require a self-contained model.
        if (!embeddedImageURI(image.uri)) throw Object.assign(
          new Error("检测到外部贴图或无效图片，请把 PNG、JPEG 或 WebP 贴图嵌入 GLB。"),
          {code:"GLB_IMAGE_REFERENCE"});
      } else {
        item(doc.bufferViews, image.bufferView, "内嵌图片");
      }
    }
  }
  function image(model, i) {
    if (i == null) return null;
    const doc = model.document;
    const img = item(doc.images, i, "图片");
    if (img.uri) {
      const [prefix, type] = img.uri.match(dataImage);
      const raw = atob(img.uri.slice(prefix.length));
      return new Blob([Uint8Array.from(raw, c => c.charCodeAt(0))], {type});
    }
    if (!imageType.test(img.mimeType)) return null;
    const view = item(doc.bufferViews, img.bufferView, "图片");
    const start = view.byteOffset ?? 0;
    return new Blob([model._source.binary.subarray(start, start + view.byteLength)], {type: img.mimeType});
  }
  function parse(input) {
    const source = api._io.read(input);
    const {doc, binary} = source, space = api._space;
    check(doc.nodes?.length && doc.meshes?.length, "GLB 不包含可预览的车辆网格。");
    for (const extension of doc.extensionsRequired || []) {
      check(supportedRequired.has(extension), "暂不支持必需扩展 " + extension + "，请使用无压缩的静态 GLB。");
    }
    validateImages(doc);
    const read = api._io.accessorReader(doc, binary);
    const parts = [], warnings = new Set(), bounds = space.emptyBounds();
    let triangles = 0, vertices = 0, noNormals = 0, noUV = 0;
    const activeMeshes = new Set();
    const scene = doc.scenes?.[doc.scene ?? 0];
    if (doc.scenes?.length > 1) warnings.add("模型含多个场景，仅编辑默认场景。");
    if (doc.animations?.length) warnings.add("预览使用初始静态姿态，未播放动画。");
    space.walk(doc, (nodeIndex, node, world, frame, path) => {
      const mesh = item(doc.meshes, node.mesh, "模型");
      const name = String(node.name || mesh.name || ("部件 " + (nodeIndex + 1)));
      // Exporters often leave the part name on an assembly above a generic
      // mesh node. Keep the nearest first, independent of the GLB filename.
      const ancestorNames = path.slice(-8).reverse();
      check(Array.isArray(mesh.primitives) && mesh.primitives.length, "网格缺少绘制分区。");
      activeMeshes.add(node.mesh);
      mesh.primitives.forEach((prim, primitiveIndex) => {
        check(!prim.targets?.length, "暂不支持形变目标，请导入静态模型。");
        const positionIndex = prim.attributes?.POSITION;
        const positionData = item(doc.accessors, positionIndex, "顶点位置");
        check(positionData.componentType === 5126, "请导入使用浮点顶点坐标的 GLB。");
        const count = positionData.count;
        const indexCount = prim.indices == null ? count : item(doc.accessors, prim.indices, "索引").count;
        const nTriangles = (prim.mode ?? 4) === 4 ? indexCount/3 : indexCount-2;
        check(parts.length < 30000 && vertices+count <= 8_000_000 && triangles+nTriangles <= 8_000_000,
          "单次预览上限为 3 万个分件、800 万个顶点和 800 万个三角面，请先简化模型。");
        const positions = read(positionIndex, "VEC3");
        const indices = space.triangleList(prim.mode ?? 4,
          prim.indices == null ? null : read(prim.indices, "SCALAR", true), count, frame.flipped);
        const partBounds = space.transformPositions(positions, world);
        space.extend(bounds, partBounds);
        const normalData = prim.attributes.NORMAL == null ? null : read(prim.attributes.NORMAL, "VEC3");
        const normals = space.normals(normalData, positions, indices, frame.inverse);
        const surface = api._materials.details(doc, prim, name, path.slice(1).join(" "), read, count, warnings);
        if (!normalData) noNormals++;
        if (!surface.uv) noUV++;
        const part = {
          id: "n" + nodeIndex + "p" + primitiveIndex, name, ancestorNames, nodeIndex, meshIndex: node.mesh, primitiveIndex,
          bounds: partBounds, triangles: indices.length/3, vertices: count, positions, normals, indices, ...surface
        };
        Object.defineProperty(part, "_inverse", {value: frame.inverse});
        Object.defineProperty(part, "_flipped", {value: frame.flipped});
        Object.defineProperty(part, "_world", {value: world});
        parts.push(part);
        triangles += part.triangles;
        vertices += count;
      });
    });
    check(parts.length > 0, "默认场景中没有可用的车辆分件。");
    if (noNormals) warnings.add(noNormals + " 个分件无原始法线，已仅为预览生成法线。");
    if (noUV) warnings.add(noUV + " 个分件无主色 UV，使用图案前需确认贴图坐标。");
    // A shared ancestor may describe an animation track above the entire vehicle.
    // Do not bind a full-width shell to that ancestor's door.
    const span=(b,i)=>b[i+3]-b[i];
    for(const part of parts)if(part.role==="车门"&&part.reason==="上级节点匹配车门"&&
      [0,2].every(i=>span(part.bounds,i)>.55*span(bounds,i))){
      part.role="车身";part.reason="跨车身区域，需在拆组中确认车门";
    }
    const model = {
      name: String(scene?.name || doc.nodes[scene?.nodes?.[0]]?.name || ""),
      bounds, parts, triangles, vertices, meshCount: activeMeshes.size,
      materialCount: doc.materials?.length || 0, textureCount: doc.textures?.length || 0,
      warnings: [...warnings], document: doc
    };
    Object.defineProperty(model, "_source", {value: source});
    return model;
  }
  Object.assign(api, {parse, image, embeddedImageURI});
})();
