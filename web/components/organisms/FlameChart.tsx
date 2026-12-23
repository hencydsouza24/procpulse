import {useState, type KeyboardEvent} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {FlameProfile, Frame, Origin} from '@/lib/profile.ts';

const ROW = 24;
/** Narrower than this share of the chart, a box cannot be seen or clicked. */
const MIN_SHARE = 0.002;
export const ORIGINS: Record<Origin, {label: string; color: string}> = {
  app: {label: 'Your code', color: 'var(--color-data-categorical-blue)'},
  package: {label: 'Packages', color: 'var(--color-data-categorical-brown)'},
  node: {label: 'Node.js', color: 'var(--color-data-categorical-cyan)'},
};

type Box = {frame: Frame; path: Frame[]; depth: number; left: number; share: number};

/** Every box worth drawing, top row first. */
function boxes(root: Frame) {
  const found: Box[] = [];
  const place = (frame: Frame, path: Frame[], left: number) => {
    const share = frame.total / root.total;
    if (share < MIN_SHARE) return;
    found.push({frame, path, depth: path.length, left, share});
    let next = left;
    for (const child of frame.children) {
      place(child, [...path, frame], next);
      next += child.total / root.total;
    }
  };
  place(root, [], 0);
  return found;
}

/** Callers above, what they call below. Width is the share of the total; choosing a box zooms into it. */
export default function FlameChart({profile, format}: {profile: FlameProfile; format: (value: number) => string}) {
  // From the whole profile down to the zoomed box.
  const [zoom, setZoom] = useState<Frame[]>([profile.root]);
  const [hovered, setHovered] = useState<Frame>();
  const root = zoom.at(-1)!;
  const drawn = boxes(root);
  const rows = Math.max(...drawn.map(b => b.depth)) + 1;
  const shown = hovered ?? root;
  const nameOf = (frame: Frame) => (frame === profile.root ? 'Everything' : frame.name);
  const percent = (frame: Frame) => `${((100 * frame.total) / profile.total).toFixed(1)}%`;

  return (
    <Card>
      <VStack gap={3}>
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={3} wrap="wrap">
            {Object.values(ORIGINS).map(({label, color}) => (
              <HStack key={label} gap={1} vAlign="center">
                <svg width={10} height={10} aria-hidden><rect width={10} height={10} rx={2} fill={color} /></svg>
                <Text type="supporting">{label}</Text>
              </HStack>
            ))}
          </HStack>
          <Button label="Show everything" size="sm" variant="secondary" isDisabled={zoom.length === 1} onClick={() => setZoom([profile.root])} />
        </HStack>
        <VStack gap={0}>
          <Text weight="semibold" maxLines={1}>{nameOf(shown)}</Text>
          <Text type="supporting" color="secondary" maxLines={1}>{format(shown.total)}, {percent(shown)} · itself {format(shown.self)}{shown.place && ` · ${shown.place}`}</Text>
        </VStack>
        <svg width="100%" height={rows * ROW} role="group" aria-label="Flame chart. The table below lists the same functions." onPointerLeave={() => setHovered(undefined)}>
          {drawn.map(({frame, path, depth, left, share}, i) => {
            const open = () => setZoom([...zoom.slice(0, -1), ...path, frame]);
            return (
              <svg key={i} x={`${left * 100}%`} y={depth * ROW} width={`${share * 100}%`} height={ROW}>
                <g role="button" tabIndex={0} aria-label={`${nameOf(frame)}, ${format(frame.total)}`} cursor="pointer" onClick={open} onPointerEnter={() => setHovered(frame)} onFocus={() => setHovered(frame)}
                  onKeyDown={(event: KeyboardEvent) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    open();
                  }}>
                  <rect width="100%" height={ROW} fill={frame === profile.root ? 'var(--color-border)' : ORIGINS[frame.origin].color} fillOpacity={frame === hovered ? 0.7 : 0.4} stroke="var(--color-background-card)" />
                  {share > 0.03 && <text x={6} y={ROW / 2} dominantBaseline="central" fontSize="var(--text-supporting-size)" fill="var(--color-text-primary)">{nameOf(frame)}</text>}
                </g>
              </svg>
            );
          })}
        </svg>
      </VStack>
    </Card>
  );
}
