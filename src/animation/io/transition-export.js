import { Molang } from '../../vendor/molang/molang.js';
import { easingFormula, EASING_TYPES } from '../curves/easing.js';
import { channelTransitions } from '../keys/transitions.js';
import { combinedValue, replaceLerpTime } from '../curves/curve-program.js';
import { customCurveFormula } from '../curves/custom-curve-export.js';

const number = (value) => String(Number(Number(value).toPrecision(14)));
const parser = () => new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
const simple = (value) => typeof value === 'number' || !/[;]|\breturn\b/i.test(value);

// Multiply the returned value, not the statements in a user's Molang program.
// A return in a conditional block must receive the same compensation.
function weightedValue(value, weight) {
  if (weight === '0') return 0;
  if (typeof value === 'number' && value === 0) return 0;
  if (simple(value)) return `((${value})*(${weight}))`;
  const ast = parser().parse(value),
    pending = [ast];
  while (pending.length) {
    const node = pending.pop();
    if (node.type === 'ReturnExpression') {
      const source = node.allExpressions[0].toString();
      node.toString = () => `return ((${source})*(${weight}))`;
    } else pending.push(...node.allExpressions);
  }
  return ast.toString();
}

function validate(segments) {
  for (const segment of segments)
    if (segment.type !== 'custom' && !EASING_TYPES.includes(segment.type))
      throw Error('ui.animation-unsupported-interpolation');
}
const progress = (left, right, fps) =>
  `((query.anim_time-${number(left.frame / fps)})/${number((right.frame - left.frame) / fps)})`;

// Gecko splits a program at every semicolon before parsing its expressions.
// Emit conditional assignments at the top level, never semicolons or returns
// inside {...}. This also preserves early returns in source endpoint programs.
function geckoChoice(choices) {
  const sources = choices
    .map((choice) => choice.value)
    .join(' ')
    .toLowerCase()
    .replace(/\bt\./g, 'temp.');
  let prefix = 'temp.cbe_';
  while (sources.includes(prefix)) prefix += 'x';
  const result = `${prefix}result`,
    done = `${prefix}done`,
    code = [`${result}=0;${done}=0;`];
  let branch = 0;
  function lower(node, condition) {
    if (node.type === 'VoidExpression') return;
    const guard = `((${condition})&&!${done})`,
      children = node.allExpressions;
    if (node.type === 'StatementExpression') {
      for (const child of children) lower(child, condition);
      return;
    }
    if (node.type === 'GroupExpression' && node.toString().startsWith('{')) {
      lower(children[0], condition);
      return;
    }
    if (node.type === 'ReturnExpression') {
      code.push(`${guard}?(${result}=(${children[0]})):0;${guard}?(${done}=1):0;`);
      return;
    }
    if (node.type === 'TernaryExpression') {
      const name = `${prefix}branch${branch++}`,
        active = `${name}_active`;
      // Cache the parent guard once. Repeating every enclosing guard for every
      // assignment makes normalized custom-curve programs grow exponentially.
      code.push(`${active}=${guard};${name}=${active}?(${children[0]}):0;`);
      lower(children[1], name);
      if (children[2]) lower(children[2], `(${active}&&!${name})`);
      return;
    }
    if (/Loop|ForEach|Break|Continue/.test(node.type)) throw Error('ui.animation-gecko-expression-unsupported');
    code.push(`${guard}?(${node}):0;`);
  }
  for (const { value, condition } of choices) {
    if (simple(value) && !/[{}]/.test(String(value))) code.push(`((${condition})&&!${done})?(${result}=(${value})):0;`);
    else lower(parser().parse(value), condition);
  }
  code.push(`return ${result};`);
  return checkLength(code.join(''));
}

function geckoValue(value) {
  return simple(value) && !/[{}]/.test(String(value)) ? value : geckoChoice([{ value, condition: '1' }]);
}

function geckoSides(raw, incoming, outgoing, stamp) {
  const values = [raw, incoming, outgoing];
  if (values.every((value) => simple(value) && !/[{}]/.test(String(value))))
    return checkLength(`(query.anim_time==${stamp}?(${raw}):(query.anim_time<${stamp}?(${incoming}):(${outgoing})))`);
  return geckoChoice([
    { value: raw, condition: `query.anim_time==${stamp}` },
    { value: incoming, condition: `query.anim_time<${stamp}` },
    { value: outgoing, condition: `query.anim_time>${stamp}` }
  ]);
}

function checkLength(source) {
  if (source.length > 16384) throw Error('ui.animation-curve-export-too-large');
  return source;
}

function segmentSides(keys, segment, index, fps, curveOptions) {
  const left = keys[index],
    right = keys[index + 1],
    u = progress(left, right, fps);
  const a = left.value.map((value) => replaceLerpTime(value, u));
  const b = (right.pre || right.value).map((value) => replaceLerpTime(value, u));
  if (segment.type === 'custom') {
    const values = customCurveFormula(segment.curve, u, a, b, curveOptions);
    return { start: values, end: values };
  }
  if (segment.type === 'linear') return { start: a, end: b };
  if (segment.type === 'catmullrom') {
    const p0 = (keys[index - 1]?.value || a).map((value) => replaceLerpTime(value, u)),
      next = keys[index + 2];
    const p3 = (next?.pre || next?.value || b).map((value) => replaceLerpTime(value, u));
    // Factoring the four spline weights cancels the native linear weights
    // without division, including both interval boundaries.
    const neighbour = `(-.5*(${u})*(1-(${u})))`;
    return {
      start: a.map((value, axis) =>
        combinedValue([value, p0[axis]], (own, other) => `${own}*(1+(${u})-1.5*(${u})*(${u}))+${other}*${neighbour}`)
      ),
      end: b.map((value, axis) =>
        combinedValue([value, p3[axis]], (own, other) => `${own}*(.5+2*(${u})-1.5*(${u})*(${u}))+${other}*${neighbour}`)
      )
    };
  }
  const e = easingFormula(segment.type, u, replaceLerpTime(segment.args?.[0], u));
  const startWeight = `((${u})<=0||(${u})>=1?1:(1-(${e}))/(1-(${u})))`;
  const endWeight = segment.type === 'hold' ? '0' : `((${u})<=0||(${u})>=1?1:(${e})/(${u}))`;
  return {
    start: a.map((value) => weightedValue(value, startWeight)),
    end: b.map((value) => weightedValue(value, endWeight))
  };
}

export function writeTransitionChannel(
  track,
  channel,
  fps,
  encode,
  gecko = false,
  { explicitTime = false, linearOnly = false, curveOptions } = {}
) {
  const keys = track[channel],
    segments = channelTransitions(track, channel);
  validate(segments);
  const splineOnly =
    !linearOnly &&
    segments.length &&
    segments.every((segment) => segment.type === 'catmullrom') &&
    keys.every((key) => !key.pre);
  if (
    gecko &&
    (keys.some((key) => key.pre || JSON.stringify(key.value).toLowerCase().includes('key_frame_lerp_time')) ||
      segments.some(
        (segment) =>
          ['hold', 'custom'].includes(segment.type) ||
          JSON.stringify(segment.args || [])
            .toLowerCase()
            .includes('key_frame_lerp_time')
      ))
  ) {
    const sides = segments.map((segment, index) => segmentSides(keys, segment, index, fps));
    return Object.fromEntries(
      keys.map((key, index) => {
        const value = key.value.map((raw, axis) => {
          // One vector supplies independent incoming/outgoing expressions. No
          // synthetic timestamps, so neighbouring intervals retain their length.
          const incoming = sides[index - 1]?.end[axis] ?? replaceLerpTime((key.pre || key.value)[axis], '0');
          const outgoing = sides[index]?.start[axis] ?? replaceLerpTime(raw, '1');
          return geckoSides(replaceLerpTime(raw, '0'), incoming, outgoing, number(key.frame / fps));
        });
        return [number(key.frame / fps), { vector: encode(value), easing: 'linear' }];
      })
    );
  }
  if (gecko)
    return Object.fromEntries(
      keys.map((key, index) => {
        const segment = segments[index - 1];
        return [
          number(key.frame / fps),
          {
            vector: encode(key.value.map(geckoValue)),
            ...(segment
              ? {
                  easing: segment.type,
                  ...(segment.args?.length ? { easingArgs: segment.args } : {})
                }
              : {})
          }
        ];
      })
    );
  const result = keys.map((key) => ({ pre: encode(key.pre || key.value), post: encode(key.value) }));
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (segment.type === 'linear' && !explicitTime) continue;
    if (segment.type === 'hold' && !explicitTime) {
      result[index + 1].pre = encode(keys[index].value);
      continue;
    }
    if (splineOnly) {
      result[index].lerp_mode = 'catmullrom';
      continue;
    }
    const sides = segmentSides(keys, segment, index, fps, curveOptions);
    result[index].post = encode(sides.start.map((value) => (typeof value === 'string' ? checkLength(value) : value)));
    result[index + 1].pre = encode(sides.end.map((value) => (typeof value === 'string' ? checkLength(value) : value)));
  }
  return Object.fromEntries(
    result.map((entry, index) => {
      const key = keys[index];
      if (!key.pre && !entry.lerp_mode && JSON.stringify(entry.pre) === JSON.stringify(entry.post))
        return [number(key.frame / fps), entry.post];
      return [number(key.frame / fps), entry];
    })
  );
}
