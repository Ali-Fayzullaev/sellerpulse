import { Controller, Get } from '@nestjs/common';
import { healthResponse, type HealthResponse } from '@sellerpulse/shared';

@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return healthResponse('api');
  }
}
