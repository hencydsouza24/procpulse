// Turns the two profile formats of V8 into one tree that a flame chart can draw.

/** Whose code it is: yours, an installed package's, or Node's own. */
export type Origin = 'app' | 'package' | 'node';
export type Frame = {name: string; place: string; origin: Origin; self: number; total: number; children: Frame[]};
export type Hot = Omit<Frame, 'children'>;
export type FlameProfile = {unit: 'ms' | 'bytes'; root: Frame; total: number; idle: number; top: Hot[]};

type CallFrame = {functionName: string; url: string; lineNumber: number};
type CpuProfile = {nodes: {id: number; callFrame: CallFrame; children?: number[]}[]; samples: number[]; timeDeltas: number[]; startTime: number; endTime: number};
type HeapNode = {callFrame: CallFrame; selfSize: number; children: HeapNode[]};

function frame({functionName, url, lineNumber}: CallFrame, self: number, children: Frame[]): Frame {
  const file = url.replace(/^file:\/\//, '');
  return {
    name: functionName || '(anonymous)',
    place: file && `${file}:${lineNumber + 1}`,
    origin: !file || file.startsWith('node:') ? 'node' : file.includes('/node_modules/') ? 'package' : 'app',
    self,
    total: children.reduce((sum, c) => sum + c.total, self),
    // The biggest first, and nothing that took no time.
    children: children.filter(c => c.total > 0).sort((a, b) => b.total - a.total),
  };
}

function fromCpu({nodes, samples, timeDeltas, startTime, endTime}: CpuProfile) {
  const time = new Map<number, number>();
  // Delta i is the time before sample i: a sample lasts until the next one, the last until the end.
  const last = endTime - startTime - timeDeltas.reduce((a, b) => a + b, 0);
  samples.forEach((id, i) => time.set(id, (time.get(id) ?? 0) + Math.max(timeDeltas[i + 1] ?? last, 0) / 1000));
  const byId = new Map(nodes.map(n => [n.id, n]));
  let idle = 0;
  const build = (id: number): Frame[] => {
    const node = byId.get(id)!;
    const self = time.get(id) ?? 0;
    if (node.callFrame.functionName === '(idle)') {
      idle += self;
      return [];
    }
    return [frame(node.callFrame, self, (node.children ?? []).flatMap(build))];
  };
  const [root] = build(nodes[0].id);
  return {root, idle};
}

const fromHeap = (node: HeapNode): Frame => frame(node.callFrame, node.selfSize, node.children.map(fromHeap));

/** Every function once, by what it used itself. */
function hottest(root: Frame) {
  const functions = new Map<string, Hot>();
  const visit = ({children, ...f}: Frame, above: string[]) => {
    const key = `${f.name} ${f.place}`;
    const seen = functions.get(key) ?? {...f, self: 0, total: 0};
    functions.set(key, seen);
    seen.self += f.self;
    // Inside itself, its total is already counted.
    if (!above.includes(key)) seen.total += f.total;
    children.forEach(c => visit(c, [...above, key]));
  };
  root.children.forEach(c => visit(c, []));
  return [...functions.values()].filter(f => f.self > 0).sort((a, b) => b.self - a.self);
}

export function readProfile(text: string): FlameProfile {
  let data: Partial<CpuProfile & {head: HeapNode}> | null = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Reported below, like any other content that is not a profile.
  }
  if (data?.nodes?.length && data.samples && data.timeDeltas) {
    const {root, idle} = fromCpu(data as CpuProfile);
    return {unit: 'ms', root, idle, total: root.total, top: hottest(root)};
  }
  if (data?.head?.callFrame) {
    const root = fromHeap(data.head);
    return {unit: 'bytes', root, idle: 0, total: root.total, top: hottest(root)};
  }
  throw new Error('This is not a CPU or heap profile.');
}
