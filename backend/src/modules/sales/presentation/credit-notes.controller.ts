import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { AccessGuard, RequireAdmin, RequirePermissions } from '../../identity/presentation/access.guard';
import { CreditNotesService } from '../application/credit-notes.service';
import { CustomerReturnDto } from './customer-return.dto';
import { IssueCreditNoteDto, PreviewCreditNoteDto } from './issue-credit-note.dto';

@ApiTags('Avoirs')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('invoices/:invoiceId/credit-notes')
export class CreditNotesController {
  constructor(private readonly creditNotes: CreditNotesService) {}

  @Get()
  @RequirePermissions('sales.read')
  list(@Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string) {
    return this.creditNotes.list(invoiceId, actorId);
  }

  @Get('returns/options')
  @RequirePermissions('sales.manage')
  @RequireAdmin()
  returnOptions(@Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string) {
    return this.creditNotes.returnOptions(invoiceId, actorId);
  }

  @Post('returns')
  @RequirePermissions('sales.manage')
  @RequireAdmin()
  @SuccessMessage('Retour client enregistré.')
  customerReturn(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUserId() actorId: string,
    @Body() input: CustomerReturnDto,
  ) {
    return this.creditNotes.customerReturn(invoiceId, actorId, input);
  }

  @Post('preview')
  @RequirePermissions('sales.manage')
  @RequireAdmin()
  preview(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUserId() actorId: string,
    @Body() input: PreviewCreditNoteDto,
  ) {
    return this.creditNotes.preview(invoiceId, actorId, input.lines);
  }

  @Post()
  @RequirePermissions('sales.manage')
  @RequireAdmin()
  @SuccessMessage('Avoir client émis.')
  issue(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUserId() actorId: string,
    @Body() input: IssueCreditNoteDto,
  ) {
    return this.creditNotes.issue(
      invoiceId,
      actorId,
      input.amount,
      input.reason,
      input.lines,
      input.operationKey,
    );
  }
}
