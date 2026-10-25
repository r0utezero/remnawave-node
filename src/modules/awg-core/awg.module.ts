import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { InternalModule } from '../internal/internal.module';
import { AwgCliService } from './awg-cli.service';
import { AwgController } from './awg.controller';
import { AwgService } from './awg.service';

@Module({
    imports: [InternalModule, CqrsModule],
    providers: [AwgService, AwgCliService],
    controllers: [AwgController],
    exports: [AwgService],
})
export class AwgModule {}
