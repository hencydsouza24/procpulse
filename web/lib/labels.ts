/** Each set of labels without the ones they all share, which only take room. */
export function distinctLabels(sets: string[]) {
  const parts = sets.map(labels => labels.split(', '));
  return parts.map(all => (sets.length > 1 ? all.filter(label => !parts.every(other => other.includes(label))) : all).join(', '));
}
