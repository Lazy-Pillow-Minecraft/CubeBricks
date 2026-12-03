// History trees share unchanged records. Compact edits copy their ancestors
// only, leaving other tracks and the model's geometry untouched.
export function animationStatePatch(previous, value, path = [], result = []) {
  if (previous === value) return result;
  if (
    !previous ||
    !value ||
    typeof previous !== 'object' ||
    typeof value !== 'object' ||
    Array.isArray(previous) !== Array.isArray(value)
  ) {
    result.push({ path, value });
    return result;
  }
  if (Array.isArray(value)) {
    if (previous.length !== value.length) {
      let start = 0,
        oldEnd = previous.length,
        newEnd = value.length;
      while (start < oldEnd && start < newEnd && previous[start] === value[start]) start++;
      while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === value[newEnd - 1]) {
        oldEnd--;
        newEnd--;
      }
      result.push({ path, splice: { start, count: oldEnd - start, values: value.slice(start, newEnd) } });
    } else
      for (let index = 0; index < value.length; index++) {
        if (previous[index] !== value[index])
          animationStatePatch(previous[index], value[index], [...path, index], result);
      }
    return result;
  }
  for (const key of Object.keys(previous))
    if (!Object.hasOwn(value, key)) result.push({ path: [...path, key], remove: true });
  for (const key of Object.keys(value))
    if (previous[key] !== value[key] || !Object.hasOwn(previous, key))
      animationStatePatch(previous[key], value[key], [...path, key], result);
  return result;
}

export function applyAnimationStatePatch(previous, patch) {
  if (!patch.length) return previous;
  const copies = new Map();
  const copy = (value) => {
    if (!copies.has(value)) copies.set(value, Array.isArray(value) ? [...value] : { ...value });
    return copies.get(value);
  };
  const write = (target, key, value) =>
    Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
  let result = copy(previous);
  for (const edit of patch) {
    let original = previous,
      target = result;
    for (const key of edit.path.slice(0, -1)) {
      write(target, key, copy(original[key]));
      target = target[key];
      original = original[key];
    }
    const key = edit.path.at(-1);
    if (edit.splice) {
      const array = edit.path.length ? copy(original[key]) : result;
      if (edit.path.length) write(target, key, array);
      array.splice(edit.splice.start, edit.splice.count);
      const values = structuredClone(edit.splice.values);
      for (let offset = 0; offset < values.length; offset += 4096)
        array.splice(edit.splice.start + offset, 0, ...values.slice(offset, offset + 4096));
    } else if (!edit.path.length) result = structuredClone(edit.value);
    else if (edit.remove) delete target[key];
    else write(target, key, structuredClone(edit.value));
  }
  return result;
}

// Cold disk restores have no shared references, but still avoid constructing
// a second copy of every unchanged key while comparing their values.
export function reconcileAnimationState(value, previous) {
  return applyAnimationStatePatch(previous, animationStatePatch(previous, value));
}
