import Line, {WIDTH} from './Line.tsx';

export default function Sparkline({values, label}: {values: number[]; label: string}) {
  return (
    <svg viewBox={`0 0 ${WIDTH} 24`} width="100%" height={24} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.length > 1 && <Line values={values} height={24} />}
    </svg>
  );
}
