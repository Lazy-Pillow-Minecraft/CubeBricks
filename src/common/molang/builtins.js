// Keep fixes to upstream host functions here, rather than editing the vendored
// interpreter. Its die_roll helpers do not advance their loop counters.
const sineQuadrants = [0, 1, 0, -1],
  cosineQuadrants = [1, 0, -1, 0];
export function molangSin(degrees) {
  const quadrant = degrees / 90;
  return degrees % 90 === 0 && Number.isSafeInteger(quadrant)
    ? sineQuadrants[((quadrant % 4) + 4) % 4]
    : Math.sin(degrees * (Math.PI / 180));
}
export function molangCos(degrees) {
  const quadrant = degrees / 90;
  return degrees % 90 === 0 && Number.isSafeInteger(quadrant)
    ? cosineQuadrants[((quadrant % 4) + 4) % 4]
    : Math.cos(degrees * (Math.PI / 180));
}

export function installMolangBuiltins(environment, random, charge) {
  const integer = (low, high) => Math.floor(low + random() * (high - low + 1));
  const roll = (count, low, high, integral) => {
    count = Math.max(0, Math.floor(count));
    if (!Number.isFinite(count) || count > 1024) throw Error('Molang roll limit exceeded');
    charge(count);
    let value = 0;
    for (let i = 0; i < count; i++) value += integral ? integer(low, high) : low + random() * (high - low);
    return value;
  };
  Object.assign(environment, {
    // Exact quadrants have exact results. Small nonzero angles stay nonzero:
    // roots must not amplify sin(180)'s rounding residue into a false span.
    'math.sin': molangSin,
    'math.cos': molangCos,
    'math.random': (low, high) => low + random() * (high - low),
    'math.random_integer': integer,
    'math.die_roll': (count, low, high) => roll(count, low, high, false),
    'math.die_roll_integer': (count, low, high) => roll(count, low, high, true),
    'math.inverse_lerp': (start, end, value) => (start === end ? 0 : (value - start) / (end - start)),
    'math.lerp_rotate': (from, to, amount) =>
      from + (((((to - from) % 360) + 540) % 360) - 180) * Math.max(0, Math.min(1, amount))
  });
}
