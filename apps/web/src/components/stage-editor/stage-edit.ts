import type { MoldStage, StageField, StagePatch } from '@/api/molds'

export function stagePatch(stage: MoldStage, draft: Partial<Pick<MoldStage, StageField>>): StagePatch | null {
  const values = Object.fromEntries(stage.writableFields.flatMap((key) =>
    draft[key] !== undefined && draft[key] !== stage[key] ? [[key, draft[key]]] : [],
  ))
  return Object.keys(values).length ? { version: stage.version, ...values } : null
}
