import { drawingDefinition, drawingSpline } from './drawing-curve.js';

const number = (value) => {
  const [mantissa, exponent] = String(value).split('e');
  return exponent === undefined ? mantissa : `(${mantissa}*math.pow(10,${Number(exponent)}))`;
};

// BBmodel can execute Molang programs. Native Java drawing curves therefore
// need no Fourier approximation when transferred to Blockbench either.
export function exactDrawingExpression(curve, axis, u) {
  const definition = drawingDefinition(curve, axis),
    x = 'temp.cbbd_x';
  if (curve.editorMode === 'bezier') {
    const [[ax, ay], [bx, by]] = definition.handles;
    const t = 'temp.cbbd_t',
      a = `1-${t}`;
    return (
      `${x}=(${u});temp.cbbd_low=0;temp.cbbd_high=1;loop(36,{${t}=(temp.cbbd_low+temp.cbbd_high)/2;` +
      `(3*(${a})*(${a})*${t}*${number(ax)}+3*(${a})*${t}*${t}*${number(bx)}+${t}*${t}*${t}<${x})?{temp.cbbd_low=${t};}:{temp.cbbd_high=${t};};});` +
      `${t}=(temp.cbbd_low+temp.cbbd_high)/2;return ${x}<=0||${x}>=1?0:3*(${a})*(${a})*${t}*${number(ay)}+3*(${a})*${t}*${t}*${number(by)};`
    );
  }
  const { points, second } = drawingSpline(definition);
  let expression = '0';
  for (let i = points.length - 2; i >= 0; i--) {
    const width = points[i + 1][0] - points[i][0];
    const a = `((${number(points[i + 1][0])}-${x})/${number(width)})`,
      b = `((${x}-${number(points[i][0])})/${number(width)})`;
    const polynomial =
      `${a}*${number(points[i][1])}+${b}*${number(points[i + 1][1])}` +
      `+((math.pow(${a},3)-${a})*${number(second[i])}+(math.pow(${b},3)-${b})*${number(second[i + 1])})*${number((width * width) / 6)}`;
    expression = `${x}<=${number(points[i + 1][0])}?(${polynomial}):(${expression})`;
  }
  return `${x}=(${u});return ${x}<=0||${x}>=1?0:(${expression});`;
}
