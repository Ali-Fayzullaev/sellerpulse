import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { connectShopSchema, type ConnectShopInput, type ShopResponse } from '@sellerpulse/shared';
import { AuthGuard, CurrentUserId } from '../auth/auth.guard.js';
import { ZodValidationPipe } from '../core/zod-validation.pipe.js';
import { ShopsService } from './shops.service.js';

const uuid = new ParseUUIDPipe({ version: '4', errorHttpStatusCode: 404 });

@Controller('shops')
@UseGuards(AuthGuard)
export class ShopsController {
  constructor(private readonly shops: ShopsService) {}

  @Get()
  list(@CurrentUserId() userId: string): Promise<ShopResponse[]> {
    return this.shops.list(userId);
  }

  @Get(':id')
  get(@CurrentUserId() userId: string, @Param('id', uuid) id: string): Promise<ShopResponse> {
    return this.shops.get(userId, id);
  }

  @Post()
  connect(
    @CurrentUserId() userId: string,
    @Body(new ZodValidationPipe(connectShopSchema)) body: ConnectShopInput,
  ): Promise<ShopResponse> {
    return this.shops.connect(userId, body);
  }

  @Delete(':id')
  @HttpCode(204)
  disconnect(@CurrentUserId() userId: string, @Param('id', uuid) id: string): Promise<void> {
    return this.shops.disconnect(userId, id);
  }
}
