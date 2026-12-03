import { Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { InternalModule } from '../internal/internal.module';
import { COMMANDS } from './commands';
import { CoreLoaderService } from './core-loader.service';
import { GeodataService } from './geodata.service';
import { XrayCoreDriver } from './xray-core.driver';
import { XrayProcessService } from './xray-process.service';
import { XrayService } from './xray.service';

@Module({
    imports: [InternalModule, CqrsModule],
    providers: [
        XrayService,
        XrayCoreDriver,
        XrayProcessService,
        GeodataService,
        CoreLoaderService,
        ...COMMANDS,
    ],
    exports: [XrayService, XrayCoreDriver],
})
export class XrayModule implements OnModuleDestroy {
    private readonly logger = new Logger(XrayModule.name);

    constructor(private readonly xrayService: XrayService) {}

    async onModuleDestroy() {
        this.logger.log('Destroying module.');

        await this.xrayService.killAllXrayProcesses();
    }
}
