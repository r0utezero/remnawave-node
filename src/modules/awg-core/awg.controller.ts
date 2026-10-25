import { Body, Controller, Get, Ip, Logger, Post, UseFilters, UseGuards } from '@nestjs/common';

import { HttpExceptionFilter } from '@common/exception/http-exception.filter';
import { JwtDefaultGuard } from '@common/guards/jwt-guards';
import { errorHandler } from '@common/helpers/error-handler.helper';
import { AWG_CONTROLLER, AWG_ROUTES } from '@libs/contracts/api';

import { AwgService } from './awg.service';
import { StartAwgRequestDto, StartAwgResponseDto, StopAwgResponseDto } from './dtos';

@UseFilters(HttpExceptionFilter)
@UseGuards(JwtDefaultGuard)
@Controller(AWG_CONTROLLER)
export class AwgController {
    private readonly logger = new Logger(AwgController.name);

    constructor(private readonly awgService: AwgService) {}

    @Post(AWG_ROUTES.START)
    public async startAwg(
        @Body() body: StartAwgRequestDto,
        @Ip() ip: string,
    ): Promise<StartAwgResponseDto> {
        const response = await this.awgService.start(body, ip);
        const data = errorHandler(response);

        return {
            response: data,
        };
    }

    @Get(AWG_ROUTES.STOP)
    public async stopAwg(): Promise<StopAwgResponseDto> {
        this.logger.log('Remnawave requested to stop AmneziaWG.');

        const response = await this.awgService.stop();
        const data = errorHandler(response);

        return {
            response: data,
        };
    }
}
