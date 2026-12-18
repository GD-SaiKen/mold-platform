/** Rebase only replaces untouched fields; the user's edited values survive. */
export function rebaseDraft(draft: Record<string, string>, baseline: Record<string, string>, latest: Record<string, string>) {
  for (const key of Object.keys(latest)) if (draft[key] === baseline[key]) draft[key] = latest[key]!
  return { ...latest }
}
