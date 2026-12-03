const MAX_VERTICES = 32760;

function take(ranges, cursor, limit) {
  const result = [];
  while (cursor.index < ranges.length && limit > 0) {
    const range = ranges[cursor.index],
      count = Math.min(limit, range.count - cursor.offset);
    if (count) result.push({ start: range.start + cursor.offset, count });
    cursor.offset += count;
    limit -= count;
    if (cursor.offset === range.count) {
      cursor.index++;
      cursor.offset = 0;
    }
  }
  return result;
}
const count = (ranges) => ranges.reduce((sum, range) => sum + range.count, 0);

function upload(renderer, source, members, key, boneKey) {
  const size = members.reduce((sum, member) => sum + member[key].count, 0);
  const data = new Float32Array(size * 12),
    bones = new Float32Array(size);
  for (let bone = 0; bone < members.length; bone++) {
    const member = members[bone],
      range = member[key];
    let offset = range.start * 12;
    for (const part of member[`${key}Sources`]) {
      const first = part.start * 12,
        last = (part.start + part.count) * 12;
      data.set(source.subarray ? source.subarray(first, last) : source.slice(first, last), offset);
      offset += part.count * 12;
    }
    bones.fill(bone, range.start, range.start + range.count);
  }
  const gl = renderer.gl,
    buffer = gl.createBuffer(),
    boneBuffer = gl.createBuffer();
  renderer.uploadBuffer(buffer, data, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, boneBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, bones, gl.STATIC_DRAW);
  return { [key]: buffer, [boneKey]: boneBuffer, [`${key}Count`]: size };
}

// A batch has bounded vertex storage as well as bounded bone count. Even one
// enormous group is split into idle jobs instead of monopolising a frame.
export function* buildAnimationBatches(renderer, source, entries) {
  let members = [],
    triangles = 0,
    edges = 0;
  const finish = () => {
    const batch = {
      members,
      matrices: new Float32Array(renderer.animationPaletteSize * 16),
      version: 0,
      ...upload(renderer, source.triangles, members, 'triangles', 'triangleBones'),
      ...upload(renderer, source.edges, members, 'edges', 'edgeBones')
    };
    for (const member of members)
      member.entry.segments.push({ batch, triangles: member.triangles, edges: member.edges });
    members = [];
    triangles = edges = 0;
    return batch;
  };
  for (const entry of entries) {
    entry.segments = [];
    const triangleCursor = { index: 0, offset: 0 },
      edgeCursor = { index: 0, offset: 0 };
    while (triangleCursor.index < entry.triangleRanges.length || edgeCursor.index < entry.edgeRanges.length) {
      if (members.length === renderer.animationPaletteSize || triangles === MAX_VERTICES || edges === MAX_VERTICES)
        yield finish();
      const triangleSources = take(entry.triangleRanges, triangleCursor, MAX_VERTICES - triangles);
      const edgeSources = take(entry.edgeRanges, edgeCursor, MAX_VERTICES - edges);
      const member = {
        entry,
        trianglesSources: triangleSources,
        edgesSources: edgeSources,
        triangles: { start: triangles, count: count(triangleSources) },
        edges: { start: edges, count: count(edgeSources) }
      };
      members.push(member);
      triangles += member.triangles.count;
      edges += member.edges.count;
    }
  }
  if (members.length) yield finish();
}

function append(ranges, range) {
  if (!range.count) return;
  const last = ranges.at(-1);
  if (last && last.start + last.count === range.start) last.count += range.count;
  else ranges.push({ ...range });
}

export function drawAnimationBatches(
  renderer,
  batches,
  camera,
  matrix,
  options,
  { surfaces = true, outlines = true } = {}
) {
  const wire = camera.renderMode === 'wireframe',
    selection = camera.selectedUids;
  const selectionKey = wire ? '' : [...(selection || [])].join('|');
  for (const batch of batches) {
    let changed = false,
      windingChanged = false;
    for (let i = 0; i < batch.members.length; i++) {
      const member = batch.members[i];
      if (member.version === member.entry.version) continue;
      member.version = member.entry.version;
      changed = true;
      batch.matrices.set(member.entry.matrix, i * 16);
      if (member.reflected !== member.entry.reflected) {
        windingChanged = true;
        member.reflected = member.entry.reflected;
      }
    }
    if (changed) {
      batch.version++;
    }
    const runKey = `${wire}:${options.cull}:${selectionKey}`;
    if (!batch.runs || windingChanged || batch.runKey !== runKey) {
      batch.runKey = runKey;
      batch.runs = [];
      let run = null;
      const flush = () => {
        if (run) batch.runs.push(run);
        run = null;
      };
      for (const member of batch.members) {
        const reflected = options.cull && member.entry.reflected;
        if (run && run.reflected !== reflected) flush();
        run ||= { reflected, ranges: [] };
        append(run.ranges, wire ? member.edges : member.triangles);
        if (
          !wire &&
          member.entry.ancestors.some((uid) => selection?.has(uid)) &&
          member.entry.segments.at(-1).batch === batch
        ) {
          flush();
          batch.runs.push({ outline: member.entry });
        }
      }
      flush();
    }
    for (const run of batch.runs) {
      if (run.outline) {
        if (!outlines) continue;
        // Keep outlines between the same groups as the ordinary renderer.
        // Later geometry must still be able to cover an earlier group's edge.
        for (const segment of run.outline.segments)
          renderer.drawBuffer(segment.batch.edges, segment.edges.count, renderer.gl.LINES, matrix, {
            depthWrite: false,
            cull: false,
            renderMode: 0,
            colorOverride: [...renderer.selectionOutline, 1],
            ranges: [segment.edges],
            animationBatch: {
              matrices: segment.batch.matrices,
              boneBuffer: segment.batch.edgeBones,
              batch: segment.batch,
              version: segment.batch.version
            }
          });
      } else if (surfaces && run.ranges.length) {
        renderer.drawBuffer(
          wire ? batch.edges : batch.triangles,
          count(run.ranges),
          wire ? renderer.gl.LINES : renderer.gl.TRIANGLES,
          matrix,
          {
            ...options,
            depthWrite: !options.blend,
            flipWinding: run.reflected,
            ranges: run.ranges,
            animationBatch: {
              matrices: batch.matrices,
              boneBuffer: wire ? batch.edgeBones : batch.triangleBones,
              batch,
              version: batch.version
            }
          }
        );
      }
    }
  }
}

export function releaseAnimationBatches(renderer, batches) {
  if (batches?.includes(renderer.lastAnimationBatch)) renderer.lastAnimationBatch = null;
  for (const batch of batches || [])
    for (const key of ['triangles', 'edges', 'triangleBones', 'edgeBones']) renderer.gl.deleteBuffer(batch[key]);
}
