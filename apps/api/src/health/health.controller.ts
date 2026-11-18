import { Controller, Get } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, ConnectionStates } from 'mongoose';

export interface HealthResponse {
  status: 'ok';
  db: 'up' | 'down';
}

@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get()
  check(): HealthResponse {
    const isUp = this.connection.readyState === ConnectionStates.connected;
    return { status: 'ok', db: isUp ? 'up' : 'down' };
  }
}
