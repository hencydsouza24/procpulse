// What traces and metrics have in common in OpenTelemetry's JSON.
export const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])
/** Nanoseconds since 1970 do not fit a plain number exactly. */
export const nanos = (value: unknown) => (/^\d+$/.test(String(value)) ? BigInt(value as string) : 0n)
/** The value inside OpenTelemetry's typed wrapper. */
export const plain = (value: any): unknown =>
  value?.stringValue ?? value?.intValue ?? value?.doubleValue ?? value?.boolValue
  ?? (value?.arrayValue ? list(value.arrayValue.values).map(plain) : value?.kvlistValue ? Object.fromEntries(list(value.kvlistValue.values).map(v => [v?.key, plain(v?.value)])) : undefined)

export const entriesOf = (attributes: unknown) =>
  list(attributes).filter(a => a?.key && plain(a.value) !== undefined).map(a => [String(a.key), String(plain(a.value))] as const)

export function attributesOf(attributes: unknown) {
  const found = new Map(entriesOf(attributes))
  /** The first of these names that is set; conventions changed over the years. */
  return (...names: string[]) => {
    for (const name of names) if (found.has(name)) return found.get(name)!
    return ''
  }
}

export const serviceOf = (group: any) => (attributesOf(group?.resource?.attributes)('service.name') || 'unknown').slice(0, 100)
