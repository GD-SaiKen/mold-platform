import type { CredentialService } from '@/modules/auth/credential.service'

import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

import { prepareMaintenanceReplacement } from './maintenance-replacement'
import { readMaintenanceSnapshot } from './maintenance-snapshot'

async function invalidCredentialSnapshot() {
  const directory = await mkdtemp(join(tmpdir(), 'maintenance-snapshot-'))
  const path = join(directory, 'db.json')
  await writeFile(path, JSON.stringify({
    users: [{ id: 'u1', username: 'u1', name: '用户一', salt: '', passwordHash: 'invalid' }],
    repairs: [],
    attendance: {},
  }), 'utf8')
  return path
}

it('keeps rejecting invalid legacy credentials for check and apply', async () => {
  await expect(readMaintenanceSnapshot(await invalidCredentialSnapshot()))
    .rejects.toThrow('维护平台快照凭据格式无效')
})

it('accepts invalid source credentials when replacement will generate new hashes', async () => {
  const { data } = await readMaintenanceSnapshot(await invalidCredentialSnapshot(), {
    credentialMode: 'replacement',
  })
  const hashNew = vi.fn(async () => 'replacement-hash')

  const prepared = await prepareMaintenanceReplacement(
    data,
    'Aasd1234',
    { hashNew } as unknown as CredentialService,
  )

  expect(hashNew).toHaveBeenCalledWith('Aasd1234')
  expect(prepared.users[0]).toMatchObject({ passwordHash: 'replacement-hash', mustChangePwd: false })
  expect(prepared.users[0]).not.toHaveProperty('salt')
})
