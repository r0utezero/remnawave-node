import { createZodDto } from 'nestjs-zod';

import { StopAwgCommand } from '@libs/contracts/commands';

export class StopAwgResponseDto extends createZodDto(StopAwgCommand.ResponseSchema) {}
