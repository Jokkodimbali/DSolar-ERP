import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty as SwaggerField, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { AccessGuard, RequireAdmin, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { CommercialWorkspaceService } from '../application/commercial-workspace.service';
import { CALENDAR_DAY } from '../application/calendar-day';

const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
const AMOUNT = /^(?:0|[1-9]\d{0,14})(?:\.\d{1,2})?$/;

class CommercialDashboardQueryDto {
  @Matches(MONTH) @SwaggerField({ type: String, example: '2027-01' }) month!: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  commercialId?: string;
}
class CommercialGoalDto {
  @Matches(MONTH) @SwaggerField({ type: String, example: '2027-01' }) month!: string;
  @Matches(AMOUNT) @SwaggerField({ type: String, example: '5000000' }) revenue!: string;
  @IsInt() @Min(0) @Max(100000) @SwaggerField({ type: Number, example: 20 }) sales!: number;
  @Matches(AMOUNT) @SwaggerField({ type: String, example: '4000000' }) collected!: string;
}
class CommercialAssignmentDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) commercialId!: string;
}
class CommercialReminderDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) customerId!: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) orderId?: string;
  @Matches(CALENDAR_DAY) @SwaggerField({ type: String, example: '2027-01-15' }) dueAt!: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) note!: string;
}
class CommercialDueDateDto {
  @Matches(CALENDAR_DAY) @SwaggerField({ type: String, example: '2027-01-31' }) dueAt!: string;
}

@ApiTags('Portefeuille commercial')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('commercial')
export class CommercialWorkspaceController {
  constructor(private readonly service: CommercialWorkspaceService) {}

  @Get('dashboard')
  @RequirePermissions('sales.read')
  dashboard(@CurrentUserId() actorId: string, @Query() query: CommercialDashboardQueryDto) {
    return this.service.dashboard(actorId, query.month, query.commercialId);
  }

  @Put('goals/:commercialId')
  @RequirePermissions('sales.manage')
  @RequireAdmin()
  @SuccessMessage('Objectifs enregistrés.')
  goal(
    @CurrentUserId() actorId: string,
    @Param('commercialId', ParseUUIDPipe) commercialId: string,
    @Body() input: CommercialGoalDto,
  ) {
    return this.service.setGoal(actorId, commercialId, input);
  }

  @Put('customers/:id/responsible')
  @RequirePermissions('sales.manage')
  @RequireAdmin()
  @SuccessMessage('Client attribué au commercial.')
  assign(
    @CurrentUserId() actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CommercialAssignmentDto,
  ) {
    return this.service.assignCustomer(actorId, id, input.commercialId);
  }

  @Post('reminders')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Relance programmée.')
  reminder(@CurrentUserId() actorId: string, @Body() input: CommercialReminderDto) {
    return this.service.createReminder(actorId, input);
  }

  @Patch('reminders/:id/complete')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Relance terminée.')
  complete(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.completeReminder(actorId, id);
  }

  @Patch('orders/:id/due')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Échéance enregistrée.')
  due(
    @CurrentUserId() actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: CommercialDueDateDto,
  ) {
    return this.service.setPaymentDueAt(actorId, id, input.dueAt);
  }
}
