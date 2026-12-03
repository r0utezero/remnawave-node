import { Body, Controller, Get, Ip, Logger, Post, UseFilters, UseGuards } from '@nestjs/common';

import { HttpExceptionFilter } from '@common/exception/http-exception.filter';
import { JwtDefaultGuard } from '@common/guards/jwt-guards';
import { errorHandler } from '@common/helpers/error-handler.helper';
import { CORE_CONTROLLER, CORE_ROUTES } from '@libs/contracts/api';

import { CoreManagerService } from './core-manager.service';
import { StartCoreRequestDto, StartCoreResponseDto, StopCoreResponseDto } from './dtos';

@UseFilters(HttpExceptionFilter)
@UseGuards(JwtDefaultGuard)
@Controller(CORE_CONTROLLER)
export class CoreController {
    private readonly logger = new Logger(CoreController.name);

    constructor(private readonly coreManager: CoreManagerService) {}

    @Post(CORE_ROUTES.START)
    public async startCore(
        @Body() body: StartCoreRequestDto,
        @Ip() ip: string,
    ): Promise<StartCoreResponseDto> {
        const response = await this.coreManager.start(
            body.coreType,
            body.config,
            body.internals,
            ip,
        );
        const data = errorHandler(response);

        return {
            response: data,
        };
    }

    @Get(CORE_ROUTES.STOP)
    public async stopCore(): Promise<StopCoreResponseDto> {
        this.logger.log('Remnawave requested to stop the active core.');

        const response = await this.coreManager.stop({
            withOnlineCheck: false,
            withPluginCleanup: true,
        });
        const data = errorHandler(response);

        return {
            response: data,
        };
    }
}
