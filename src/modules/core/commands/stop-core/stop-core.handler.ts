import { Logger } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';

import { CoreManagerService } from '../../core-manager.service';
import { StopCoreCommand } from './stop-core.command';

@CommandHandler(StopCoreCommand)
export class StopCoreHandler implements ICommandHandler<StopCoreCommand> {
    public readonly logger = new Logger(StopCoreHandler.name);

    constructor(private readonly coreManager: CoreManagerService) {}

    async execute(command: StopCoreCommand) {
        try {
            await this.coreManager.stop(command.args);

            return;
        } catch (error) {
            this.logger.error(error);
            return;
        }
    }
}
