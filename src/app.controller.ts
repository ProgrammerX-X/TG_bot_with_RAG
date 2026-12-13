import { Controller, Get } from '@nestjs/common';
import { BotService } from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: BotService) {}

}
