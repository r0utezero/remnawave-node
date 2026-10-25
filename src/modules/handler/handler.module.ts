import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { AwgModule } from '../awg-core/awg.module';
import { COMMANDS } from './commands';
import { HandlerController } from './handler.controller';
import { HandlerService } from './handler.service';
@Module({
    imports: [CqrsModule, AwgModule],
    controllers: [HandlerController],
    providers: [HandlerService, ...COMMANDS],
})
export class HandlerModule {}
