import { Logger } from '@nestjs/common';
import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';

import { XrayCoreDriver } from '../../xray-core.driver';
import { RemoveOutboundCommand } from './remove-outbound.command';

/** Removes an Xray outbound at runtime (used by the torrent blocker plugin). */
@CommandHandler(RemoveOutboundCommand)
export class RemoveOutboundHandler implements ICommandHandler<RemoveOutboundCommand> {
    public readonly logger = new Logger(RemoveOutboundHandler.name);

    constructor(private readonly xrayCoreDriver: XrayCoreDriver) {}

    async execute(command: RemoveOutboundCommand) {
        try {
            await this.xrayCoreDriver.removeOutbound(command.tag);

            return;
        } catch (error) {
            this.logger.error(error);
            return;
        }
    }
}
