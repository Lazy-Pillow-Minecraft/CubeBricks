// Keep fixes to upstream host functions here, rather than editing the vendored
// interpreter. Its die_roll helpers do not advance their loop counters.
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
    'math.random': (low, high) => low + random() * (high - low),
    'math.random_integer': integer,
    'math.die_roll': (count, low, high) => roll(count, low, high, false),
    'math.die_roll_integer': (count, low, high) => roll(count, low, high, true),
    'math.lerp_rotate': (from, to, amount) => from + (((to - from) % 360 + 540) % 360 - 180) * Math.max(0, Math.min(1, amount))
  });
}
