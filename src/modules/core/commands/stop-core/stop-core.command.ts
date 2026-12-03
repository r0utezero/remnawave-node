import type { IStopCoreOptions } from '../../core-manager.service';

import { Command } from '@nestjs/cqrs';

/** Stops the active core, whichever it is. */
export class StopCoreCommand extends Command<void> {
    constructor(public readonly args: IStopCoreOptions) {
        super();
    }
}
