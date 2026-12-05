import { Module } from '@nestjs/common';
import { AgentFactory } from './agent.factory.js';

@Module({
  providers: [AgentFactory],
  exports: [AgentFactory],
})
export class MastraModule {}
