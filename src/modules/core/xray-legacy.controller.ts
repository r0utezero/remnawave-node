import { Body, Controller, Get, Ip, Logger, Post, UseFilters, UseGuards } from '@nestjs/common';

import { HttpExceptionFilter } from '@common/exception/http-exception.filter';
import { JwtDefaultGuard } from '@common/guards/jwt-guards';
import { errorHandler } from '@common/helpers/error-handler.helper';
import { XRAY_CONTROLLER, XRAY_ROUTES } from '@libs/contracts/api';
import { CORE_TYPE } from '@libs/contracts/constants';

import { CoreManagerService } from './core-manager.service';
import {
    GetNodeHealthCheckResponseDto,
    StartXrayRequestDto,
    StartXrayResponseDto,
    StopXrayResponseDto,
} from './dtos';

/**
 * Routes used by panels without multi-core support. Start always targets Xray,
 * stop and health check apply to the active core.
 */
@UseFilters(HttpExceptionFilter)
@UseGuards(JwtDefaultGuard)
@Controller(XRAY_CONTROLLER)
export class XrayLegacyController {
    private readonly logger = new Logger(XrayLegacyController.name);

    constructor(private readonly coreManager: CoreManagerService) {}

    @Post(XRAY_ROUTES.START)
    public async startXray(
        @Body() body: StartXrayRequestDto,
        @Ip() ip: string,
    ): Promise<StartXrayResponseDto> {
        const response = await this.coreManager.start(
            CORE_TYPE.XRAY,
            body.xrayConfig,
            body.internals,
            ip,
        );
        const data = errorHandler(response);

        return {
            response: data,
        };
    }

    @Get(XRAY_ROUTES.STOP)
    public async stopXray(): Promise<StopXrayResponseDto> {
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

    @Get(XRAY_ROUTES.NODE_HEALTH_CHECK)
    public async getNodeHealthCheck(): Promise<GetNodeHealthCheckResponseDto> {
        const data = errorHandler(this.coreManager.getNodeHealthCheck());

        return {
            response: data,
        };
    }
}
