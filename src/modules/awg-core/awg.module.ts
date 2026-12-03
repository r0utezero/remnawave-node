import { Module } from '@nestjs/common';

import { InternalModule } from '../internal/internal.module';
import { AwgCliService } from './awg-cli.service';
import { AwgCoreDriver } from './awg-core.driver';

@Module({
    imports: [InternalModule],
    providers: [AwgCoreDriver, AwgCliService],
    exports: [AwgCoreDriver],
})
export class AwgModule {}
