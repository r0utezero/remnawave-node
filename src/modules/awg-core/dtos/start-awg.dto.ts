import { createZodDto } from 'nestjs-zod';

import { StartAwgCommand } from '@libs/contracts/commands';

export class StartAwgRequestDto extends createZodDto(StartAwgCommand.RequestSchema) {}
export class StartAwgResponseDto extends createZodDto(StartAwgCommand.ResponseSchema) {}
