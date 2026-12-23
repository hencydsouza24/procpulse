export const WIDTH = 300;

function path(values: number[], height: number) {
  const min = Math.min(...values, 0);
  const span = Math.max(...values, 1) - min;
  return values
    .map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(values.length - 1, 1)) * WIDTH},${height - 2 - ((v - min) / span) * (height - 4)}`)
    .join('');
}

export default function Line({values, height}: {values: number[]; height: number}) {
  return (
    <path d={path(values, height)} fill="none" stroke="var(--color-data-categorical-blue)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
  );
}
