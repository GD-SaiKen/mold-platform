export const moldRoles = ['开发', '模设计', '模编程', '模钳工'] as const
export const moldStatuses = ['在制', '已完工', '已交付', '封存', '报废'] as const
export const stageFields = ['planDate', 'startDate', 'completeDate', 'progress'] as const
export type StageField = typeof stageFields[number]

const definitions = [
  ['S10', '模具设计评审', '模设计'],
  ['S20', '订料清单', '模设计'],
  ['S21', '模具图', '模设计'],
  ['S30', '到料', '模钳工'],
  ['S31', '备料·钻孔', '模钳工'],
  ['S35', '编程（模仁）', '模编程'],
  ['S36', '编程（电极）', '模编程'],
  ['S40', '模仁CNC粗加工', '模编程'],
  ['S42', '热处理', '模编程'],
  ['S60', '精磨/研磨', '模钳工'],
  ['S44', '模仁CNC精加工', '模编程'],
  ['S45', '电极订料', '模编程'],
  ['S46', '电极备料', '模编程'],
  ['S47', '电极CNC', '模编程'],
  ['S51', '检测（电极）', '模编程'],
  ['S55', 'WEDM/EDM线割放电', '模编程'],
  ['S50', '检测（模仁）', '模编程'],
  ['S70', '配模抛光', '模钳工'],
  ['S80', '模具完成', '模钳工'],
  ['S90', '试模打样', '模钳工'],
  ['S95', '交付/结案', '模钳工'],
] as const

export const stageDefinitions = definitions.map(([code, name, role], index) => ({
  code, name, role, position: index + 1,
}))
