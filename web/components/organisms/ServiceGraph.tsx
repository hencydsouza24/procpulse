import {useState} from 'react';
import {useNavigate} from 'react-router';
import {VStack} from '@astryxdesign/core/Stack';
import type {MapEdge, MapNode} from '@/api/types.ts';
import {millis, partName, share} from '@/lib/format.ts';
import {arrangeMap} from '@/lib/graph.ts';

const NODE = {width: 210, height: 58};
const GAP = {x: 90, y: 22};
/** A wide map shrinks to fit, but only while it can be read; after that it scrolls. */
const MIN_SCALE = 0.75;
/** One failure in a million calls is not trouble. */
const TROUBLE = 0.01;
const isTroubled = ({failed, count}: {failed: number; count: number}) => failed / count >= TROUBLE;
const MARGIN = 6;
const MAX_NAME = 23;
const short = (name: string) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name);
const FILLS: Record<string, string> = {
  app: 'var(--color-data-categorical-blue)',
  database: 'var(--color-data-categorical-brown)',
  external: 'var(--color-data-categorical-purple)',
};

/** Apps and what they call, callers on the left. Pointing at one leaves only its own connections. */
export default function ServiceGraph({nodes, edges}: {nodes: MapNode[]; edges: MapEdge[]}) {
  const navigate = useNavigate();
  const [focused, setFocused] = useState<string>();
  const {places, rows, columns} = arrangeMap(nodes, edges);
  const inColumn = (column: number) => [...places.values()].filter(at => at.column === column).length;
  const corner = (id: string) => {
    const {column, row} = places.get(id)!;
    // Shorter columns sit in the middle of the tallest.
    return {x: MARGIN + column * (NODE.width + GAP.x), y: MARGIN + (row + (rows - inColumn(column)) / 2) * (NODE.height + GAP.y)};
  };
  const width = 2 * MARGIN + columns * NODE.width + (columns - 1) * GAP.x;
  const height = 2 * MARGIN + rows * NODE.height + (rows - 1) * GAP.y;
  const near = new Set(edges.filter(e => e.from === focused || e.to === focused).flatMap(e => [e.from, e.to]));
  const faded = (isRelated: boolean) => ({opacity: focused && !isRelated ? 0.2 : 1, transition: 'opacity var(--duration-fast) var(--ease-standard)'});
  const busiest = Math.max(...edges.map(e => e.count));

  return (
    <VStack style={{overflowX: 'auto'}}>
      <svg viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Service map. The table below lists the same connections." style={{flexShrink: 0, width: '100%', minWidth: width * MIN_SCALE, maxWidth: width, fontFamily: 'var(--font-family-body)', fontSize: 'var(--text-supporting-size)'}}>
        <defs>
          {['border-emphasized', 'error'].map(color => (
            <marker key={color} id={`arrow-${color}`} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={8} markerHeight={8} markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 8 4 0 8z" fill={`var(--color-${color})`} />
            </marker>
          ))}
        </defs>
        {edges.map(e => {
          const [a, b] = [corner(e.from), corner(e.to)];
          const [x1, y1, x2, y2] = [a.x + NODE.width, a.y + NODE.height / 2, b.x, b.y + NODE.height / 2];
          const bend = Math.max(Math.abs(x2 - x1) / 2, GAP.x / 2);
          const color = isTroubled(e) ? 'error' : 'border-emphasized';
          return (
            <path key={`${e.from} ${e.to}`} d={`M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`} fill="none" stroke={`var(--color-${color})`}
              strokeWidth={1.5 + (3 * Math.log1p(e.count)) / Math.log1p(busiest)} markerEnd={`url(#arrow-${color})`} style={faded(e.from === focused || e.to === focused)}>
              <title>{`${partName(e.from)} to ${partName(e.to)}: ${e.count.toLocaleString()} calls, ${share(e)} failed, 95% under ${millis(e.p95)}`}</title>
            </path>
          );
        })}
        {nodes.map(n => {
          const {x, y} = corner(n.id);
          const [kind] = n.id.split(' ');
          const name = partName(n.id);
          const href = `/requests?service=${encodeURIComponent(name)}`;
          const events = {onPointerEnter: () => setFocused(n.id), onPointerLeave: () => setFocused(undefined), onFocus: () => setFocused(n.id), onBlur: () => setFocused(undefined)};
          const box = (
            <g transform={`translate(${x} ${y})`}>
              <title>{name}</title>
              <rect width={NODE.width} height={NODE.height} rx={10} fill="var(--color-background-card)" stroke={`var(--color-${isTroubled(n) ? 'error' : 'border-emphasized'})`} strokeWidth={focused === n.id ? 2.5 : 1} />
              <rect x={14} y={16} width={10} height={10} rx={kind === 'app' ? 2 : 5} fill={FILLS[kind]} />
              <text x={32} y={25} fill="var(--color-text-primary)" style={{fontSize: 'var(--text-body-size)', fontWeight: 600}}>{short(name)}</text>
              <text x={14} y={45} fill="var(--color-text-secondary)">{n.count.toLocaleString()} {kind === 'app' ? 'requests' : 'calls'}{n.failed > 0 && `, ${share(n)} failed`}</text>
            </g>
          );
          const style = faded(n.id === focused || near.has(n.id));
          return kind === 'app' ? (
            <a key={n.id} href={href} style={style} {...events} onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              void navigate(href);
            }}>{box}</a>
          ) : <g key={n.id} style={style} {...events}>{box}</g>;
        })}
      </svg>
    </VStack>
  );
}
