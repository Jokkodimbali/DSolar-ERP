import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { EXPENSES, ExpenseCriteria, ExpensePayment, ExpensesPort, NewExpense } from './expenses.port';
import { validateExpenseProofFile, type UploadedExpenseProof } from './expense-proof-validation';

@Injectable()
export class ExpensesService {
  constructor(@Inject(EXPENSES) private readonly repository: ExpensesPort) {}

  private required(value: string, max: number) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
      throw new BadRequestException('Texte invalide.');
    return value.trim();
  }

  categories(actor: string) {
    return this.repository.categories(actor);
  }

  createCategory(name: string, actor: string) {
    return this.repository.createCategory(this.required(name, 100), actor);
  }

  renameCategory(id: string, name: string, actor: string) {
    return this.repository.renameCategory(id, this.required(name, 100), actor);
  }

  list(actor: string, storeId?: string) {
    return this.repository.list(actor, storeId);
  }

  search(actor: string, query: ExpenseCriteria) {
    return this.repository.search(actor, query);
  }

  create(input: NewExpense, actor: string, proofFile?: UploadedExpenseProof) {
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(input.amount) || Number(input.amount) <= 0)
      throw new BadRequestException('Montant invalide.');
    const taxAmount = input.taxAmount?.trim() || '0';
    if (!/^\d{1,16}(\.\d{1,2})?$/.test(taxAmount) || Number(taxAmount) >= Number(input.amount))
      throw new BadRequestException('La TVA doit être inférieure au montant TTC de la dépense.');
    const proof = proofFile ? validateExpenseProofFile(proofFile) : null;
    return this.repository.create(
      { ...input, taxAmount, description: this.required(input.description, 500) },
      actor,
      proof
        ? {
            fileName: proof.fileName,
            mimeType: proof.mimeType,
            sizeBytes: proof.sizeBytes,
            sha256: createHash('sha256').update(proof.data).digest('hex'),
            data: proof.data,
          }
        : undefined,
    );
  }

  approve(id: string, actor: string) {
    return this.repository.approve(id, actor);
  }

  pay(id: string, input: ExpensePayment, actor: string) {
    if (input.method === 'CASH' ? !input.sessionId : !!input.sessionId)
      throw new BadRequestException('Session de caisse incompatible avec le mode de règlement.');
    const reference = input.reference?.trim();
    if (input.method !== 'CASH' && !reference)
      throw new BadRequestException('Référence externe obligatoire.');
    return this.repository.pay(id, { ...input, reference }, actor);
  }

  cancel(id: string, reason: string, actor: string) {
    return this.repository.cancel(id, this.required(reason, 500), actor);
  }

  refund(id: string, reason: string, actor: string) {
    return this.repository.refund(id, this.required(reason, 500), actor);
  }

  summary(actor: string, storeId?: string) {
    return this.repository.summary(actor, storeId);
  }

  proofs(expenseId: string, actor: string) {
    return this.repository.proofs(expenseId, actor);
  }

  async downloadProof(expenseId: string, proofId: string, actor: string) {
    const proof = await this.repository.proofForDownload(expenseId, proofId, actor);
    if (!proof) throw new NotFoundException('Justificatif de dépense introuvable.');
    const data = Buffer.from(proof.data);
    const sha256 = createHash('sha256').update(data).digest('hex');
    if (data.length !== proof.sizeBytes || sha256 !== proof.sha256)
      throw new InternalServerErrorException('L’intégrité de ce justificatif ne peut pas être vérifiée.');
    return { ...proof, data };
  }
}
