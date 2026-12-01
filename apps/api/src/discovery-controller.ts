import { Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { positiveId, read, requireUser } from './access.js';
import { discoverySidebar, openNews } from './discovery.js';

@Controller('api/discovery')
export class DiscoveryController {
  @Get('sidebar')
  async sidebar(@Req() request: Request) {
    return discoverySidebar((await requireUser(request)).id);
  }

  @Post('news/:id/open')
  async news(@Req() request: Request, @Param('id') id: string) {
    return openNews((await requireUser(request)).id,read(positiveId,id));
  }
}
