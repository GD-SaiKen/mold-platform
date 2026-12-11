import { Module } from '@nestjs/common'
import { AuthModule } from '@/modules/auth/auth.module'
import { UsersRepository } from './persistence/users.repository'
import { UsersController } from './users.controller'
import { UsersService } from './users.service'

@Module({
  imports: [AuthModule],
  controllers: [UsersController],
  providers: [UsersService, UsersRepository],
  exports: [UsersService],
})
export class UsersModule {}
