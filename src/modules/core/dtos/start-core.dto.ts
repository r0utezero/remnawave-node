import { createZodDto } from 'nestjs-zod';

import { StartCoreCommand, StopCoreCommand } from '@libs/contracts/commands';

export class StartCoreRequestDto extends createZodDto(StartCoreCommand.RequestSchema) {}
export class StartCoreResponseDto extends createZodDto(StartCoreCommand.ResponseSchema) {}
export class StopCoreResponseDto extends createZodDto(StopCoreCommand.ResponseSchema) {}
