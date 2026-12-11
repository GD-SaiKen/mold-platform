import { createHash, timingSafeEqual } from 'node:crypto'
import { BadRequestException, Injectable } from '@nestjs/common'
import bcrypt from 'bcryptjs'

const prehashedPrefix = 'bcrypt-sha256:'

function prehash(password: string): string {
  return createHash('sha256').update(password).digest('base64')
}

@Injectable()
export class CredentialService {
  async verify(password: string, hash: string, legacySalt: string | null): Promise<boolean> {
    if (!legacySalt) {
      if (hash.startsWith(prehashedPrefix)) return bcrypt.compare(prehash(password), hash.slice(prehashedPrefix.length))
      return !bcrypt.truncates(password) && await bcrypt.compare(password, hash)
    }
    const calculated = createHash('sha256').update(legacySalt + ':' + password).digest()
    const stored = Buffer.from(hash, 'hex')
    return stored.length === calculated.length && timingSafeEqual(stored, calculated)
  }

  async hashNew(password: string): Promise<string> {
    if (password.length < 8 || bcrypt.truncates(password)) {
      throw new BadRequestException('密码至少 8 个字符且不超过 72 字节')
    }
    return this.hash(password)
  }

  async hash(password: string): Promise<string> {
    if (!bcrypt.truncates(password)) return bcrypt.hash(password, 12)
    return prehashedPrefix + await bcrypt.hash(prehash(password), 12)
  }
}
