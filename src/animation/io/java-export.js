import { ANIMATION_CHANNELS, restChannel } from '../channels.js';
import { channelTransitions } from '../keys/transitions.js';
import { easingFormula } from '../curves/easing.js';
import { customCurveFormula } from '../curves/custom-curve-export.js';
import { drawingDefinition, drawingSpline } from '../curves/drawing-curve.js';
import { combinedValue } from '../curves/curve-program.js';
import { inlineAnimationConstants } from '../molang/numeric-constants.js';
import { createMolangJavaCompiler, javaNumber as number } from '../../common/molang/java.js';
import { molangJavaRuntime } from '../../common/molang/java-runtime.js';
import { javaClassName } from '../../model/formats/modded-java.js';

const quote = JSON.stringify;
const array = (values) =>
  `new double[]{${values.map((value) => (typeof value === 'number' ? number(value) : value)).join(', ')}}`;

export function exportJavaAnimations(clips, groups, filename = 'ModelAnimations', variables = []) {
  const className = javaClassName(filename),
    methods = [],
    drawings = new Map();
  const compiler = createMolangJavaCompiler({
    functionCall: (name, args) => {
      const drawing = drawings.get(name);
      return drawing ? `${drawing.name}(${args[0]})` : null;
    }
  });
  function drawingExpression(curve, axis, u) {
    const definition = drawingDefinition(curve, axis),
      key = JSON.stringify([curve.editorMode, definition]);
    let drawing = [...drawings.values()].find((item) => item.key === key);
    if (!drawing) {
      const name = `drawing${drawings.size}`;
      drawing = { name, key };
      drawings.set(`query.${name}`, drawing);
      const body =
        curve.editorMode === 'bezier'
          ? `return bezier(${number(definition.handles[0][0])}, ${number(definition.handles[0][1])}, ${number(definition.handles[1][0])}, ${number(definition.handles[1][1])}, x);`
          : (() => {
              const { points, second } = drawingSpline(definition);
              for (const [suffix, values] of [
                ['X', points.map((point) => point[0])],
                ['Y', points.map((point) => point[1])],
                ['S', [...second]]
              ])
                methods.push(`    private static final double[] ${name}${suffix} = ${array(values)};`);
              return `return spline(${name}X, ${name}Y, ${name}S, x);`;
            })();
      methods.push(`    private static double ${name}(double x) { ${body} }`);
    }
    return `query.${drawing.name}(${u})`;
  }
  const read = (value, channel, axis, u = 'u') => compiler.compile(value)(u, number(restChannel(channel)[axis]));
  const vector = (key, channel, u = 'u', pre = false) => {
    const values = (pre && key.pre) || key.value,
      uniform = pre && key.pre ? key.uniformPre : key.uniform;
    const factors = (pre && key.pre ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1];
    return [0, 1, 2].map((axis) =>
      uniform ? `(${read(values[0], channel, 0, u)} * ${number(factors[axis])})` : read(values[axis], channel, axis, u)
    );
  };
  const compiledClips = inlineAnimationConstants(clips, variables),
    dispatch = [];
  for (let ci = 0; ci < compiledClips.length; ci++) {
    const clip = compiledClips[ci],
      channels = [];
    for (const group of groups) {
      const track = clip.tracks[group.uid];
      if (!track) continue;
      const names = [];
      for (const channel of ANIMATION_CHANNELS) {
        const keys = track[channel] || [],
          name = `channel${methods.length}`;
        names.push(`${name}(c)`);
        const lines = [];
        if (!keys.length) lines.push(`        return ${array(restChannel(channel))};`);
        else {
          const segments = channelTransitions(track, channel);
          lines.push(`        double frame = c.time * ${number(clip.fps)};`);
          lines.push(
            `        if (frame < ${number(keys[0].frame)}) return ${array(vector(keys[0], channel, '0.0', true))};`
          );
          for (let i = 0; i < keys.length; i++) {
            const left = keys[i],
              right = keys[i + 1];
            lines.push(`        if (frame <= ${number(left.frame)}) return ${array(vector(left, channel, '0.0'))};`);
            if (!right) {
              lines.push(`        return ${array(vector(left, channel, '1.0'))};`);
              break;
            }
            const segment = segments[i];
            lines.push(
              `        if (frame < ${number(right.frame)}) {`,
              `            double u = (frame - ${number(left.frame)}) / ${number(right.frame - left.frame)};`
            );
            const a = vector(left, channel),
              b = vector(right, channel, 'u', true);
            if (segment.type === 'custom') {
              const endpoint = (key, pre = false) => {
                const values = (pre && key.pre) || key.value,
                  uniform = pre && key.pre ? key.uniformPre : key.uniform;
                const factors = (pre && key.pre ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1];
                return [0, 1, 2].map((axis) =>
                  uniform ? combinedValue([values[0]], (own) => `${own}*(${factors[axis]})`) : values[axis]
                );
              };
              const formulas = customCurveFormula(
                segment.curve,
                'query.key_frame_lerp_time',
                endpoint(left),
                endpoint(right, true),
                { drawingExpression }
              );
              lines.push(`            return ${array(formulas.map((source, axis) => read(source, channel, axis)))};`);
            } else if (segment.type === 'catmullrom') {
              const p = vector(keys[i - 1] || left, channel),
                q = vector(keys[i + 2] || right, channel, 'u', true);
              lines.push(
                `            double[] a = ${array(a)}, b = ${array(b)}, p = ${array(p)}, q = ${array(q)};`,
                '            for (int axis = 0; axis < 3; axis++) a[axis] = .5 * (2*a[axis] + (-p[axis]+b[axis])*u + (2*p[axis]-5*a[axis]+4*b[axis]-q[axis])*u*u + (-p[axis]+3*a[axis]-3*b[axis]+q[axis])*u*u*u);',
                '            return a;'
              );
            } else {
              const easing = compiler.compile(
                easingFormula(segment.type, 'query.key_frame_lerp_time', segment.args?.[0])
              )('u', '0.0');
              lines.push(
                `            double progress = ${easing};`,
                `            double[] a = ${array(a)}, b = ${array(b)};`,
                '            for (int axis = 0; axis < 3; axis++) a[axis] += (b[axis] - a[axis]) * progress;',
                '            return a;'
              );
            }
            lines.push('        }');
          }
        }
        methods.push(`    private static double[] ${name}(Context c) {\n${lines.join('\n')}\n    }`);
      }
      channels.push(
        `            transform(target, ${quote(group.uid)}, ${quote(group.name)}, ${names.join(', ')}, weight);`
      );
    }
    const weight = compiler.compile(clip.native?.animation?.blend_weight ?? 1)('0.0', '1.0');
    dispatch.push(
      `        case ${quote(clip.name)}: {\n            c.time = ${clip.loop === 'loop' && clip.length > 0 ? `((seconds % ${number(clip.length / clip.fps)}) + ${number(clip.length / clip.fps)}) % ${number(clip.length / clip.fps)}` : clip.loop === 'hold' ? `clamp(seconds, 0, ${number(clip.length / clip.fps)})` : `seconds > ${number(clip.length / clip.fps)} ? 0 : Math.max(0, seconds)`};\n            double weight = ${weight};\n${channels.join('\n')}\n            return;\n        }`
    );
  }
  return `// Generated by CubeBricks. Time is in seconds; translations are model pixels, rotations are degrees.\n// PoseTarget receives CB editor-space offsets; apply on top of each part's rest pose.\n// Minecraft ModelPart: position/rotation X,Y change sign; rotations convert to radians.\n// Supply external query/context values through Environment. No Molang interpreter is needed.\npublic final class ${className} {\n    private ${className}() {}\n    public interface PoseTarget { void transform(String uid, String name, double[] position, double[] rotation, double[] scale); }\n    public static void apply(String animation, double seconds, Context c, PoseTarget target) {\n        switch (animation) {\n${dispatch.join('\n')}\n        default: throw new IllegalArgumentException("Unknown animation: " + animation);\n        }\n    }\n${molangJavaRuntime}\n${drawingJavaHelpers}\n${methods.join('\n\n')}\n${compiler.source()}\n}\n`;
}

const drawingJavaHelpers = `
    private static void transform(PoseTarget target, String uid, String name, double[] position, double[] rotation, double[] scale, double weight) {
        if (weight != 1) for (int axis = 0; axis < 3; axis++) {
            position[axis] *= weight; rotation[axis] *= weight; scale[axis] = 1 + (scale[axis] - 1) * weight;
        }
        target.transform(uid, name, position, rotation, scale);
    }
    private static double cubic(double a, double b, double t) { return 3*(1-t)*(1-t)*t*a + 3*(1-t)*t*t*b + t*t*t; }
    private static double bezier(double ax, double ay, double bx, double by, double x) {
        if (x <= 0 || x >= 1) return 0;
        double low = 0, high = 1;
        for (int i = 0; i < 36; i++) { double t = (low+high)/2; if (cubic(ax, bx, t) < x) low=t; else high=t; }
        double t = (low+high)/2; return 3*(1-t)*(1-t)*t*ay + 3*(1-t)*t*t*by;
    }
    private static double spline(double[] x, double[] y, double[] second, double u) {
        if (u <= 0 || u >= 1) return 0;
        int n = x.length;
        int low=0, high=n-1;
        while (high-low>1) { int middle=(low+high)/2; if (x[middle]>u) high=middle; else low=middle; }
        double width=x[high]-x[low], a=(x[high]-u)/width, b=(u-x[low])/width;
        return a*y[low]+b*y[high]+((a*a*a-a)*second[low]+(b*b*b-b)*second[high])*width*width/6;
    }
`;
