import { Global, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { AwgCoreDriver } from '../awg-core/awg-core.driver';
import { AwgModule } from '../awg-core/awg.module';
import { XrayCoreDriver } from '../xray-core/xray-core.driver';
import { XrayModule } from '../xray-core/xray.module';
import { COMMANDS } from './commands';
import { CoreManagerService } from './core-manager.service';
import { CORE_DRIVERS } from './core.constants';
import { CoreController } from './core.controller';
import { ICoreDriver } from './interfaces/core-driver.interface';
import { XrayLegacyController } from './xray-legacy.controller';

/**
 * Registry of cores available on this node. A new core module only has to
 * export its `ICoreDriver` and be listed here.
 */
@Global()
@Module({
    imports: [CqrsModule, XrayModule, AwgModule],
    providers: [
        {
            provide: CORE_DRIVERS,
            useFactory: (...drivers: ICoreDriver[]): ICoreDriver[] => drivers,
            inject: [XrayCoreDriver, AwgCoreDriver],
        },
        CoreManagerService,
        ...COMMANDS,
    ],
    controllers: [CoreController, XrayLegacyController],
    exports: [CoreManagerService],
})
export class CoreModule {}
