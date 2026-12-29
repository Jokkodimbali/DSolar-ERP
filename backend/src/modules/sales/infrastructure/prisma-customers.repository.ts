import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { duplicateTaxId } from '../../../shared/unique-conflict';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { CustomerCreationKey, CustomerInput, CustomersRepository } from '../application/customers.port';
import { commercialScope } from './commercial-scope';
import { assertNewCustomer } from './customer-duplicate';

@Injectable()
export class PrismaCustomersRepository implements CustomersRepository {
  constructor(private readonly prisma: PrismaService) {}
  async list(actorId: string) {
    const scope = await commercialScope(this.prisma, actorId);
    return this.prisma.customer.findMany({ where: scope, orderBy: { name: 'asc' } });
  }
  async find(id: string, actorId: string) {
    const scope = await commercialScope(this.prisma, actorId);
    return this.prisma.customer.findFirst({
      where: { id, ...scope },
      include: { commercial: { select: { id: true, fullName: true } } },
    });
  }
  async create(input: CustomerInput, actorId: string, operation?: CustomerCreationKey) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const scope = await commercialScope(tx, actorId);
        if (operation)
          await tx.idempotencyKey.create({ data: { key: operation.key, operation: 'CUSTOMER_CREATE' } });
        await assertNewCustomer(tx, input, scope);
        const created = await tx.customer.create({
          data: { ...input, commercialId: scope.commercialId ?? null },
        });
        await tx.auditLog.create({
          data: { actorId, action: 'CUSTOMER_CREATED', entityType: 'Customer', entityId: created.id },
        });
        if (operation)
          await tx.idempotencyKey.update({
            where: { key: operation.key },
            data: { response: { id: created.id, fingerprint: operation.fingerprint } },
          });
        return created;
      });
    } catch (error: unknown) {
      const taken = duplicateTaxId(error);
      if (taken) throw taken;
      if (!operation || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
        throw error;
      const existing = await this.prisma.idempotencyKey.findUnique({ where: { key: operation.key } });
      const response = existing?.response;
      if (
        existing?.operation !== 'CUSTOMER_CREATE' ||
        !response ||
        typeof response !== 'object' ||
        Array.isArray(response) ||
        response['fingerprint'] !== operation.fingerprint ||
        typeof response['id'] !== 'string'
      )
        throw new ConflictException('Clé de création déjà utilisée avec des données différentes.');
      const customer = await this.find(response['id'], actorId);
      if (!customer) throw new ConflictException('Client associé à cette opération introuvable.');
      return customer;
    }
  }
  async update(id: string, input: Partial<CustomerInput>, actorId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const scope = await commercialScope(tx, actorId);
        const current = await tx.customer.findFirst({ where: { id, ...scope } });
        if (!current) throw new NotFoundException('Client introuvable.');
        await assertNewCustomer(tx, { ...current, ...input }, scope, current);
        const updated = await tx.customer.update({ where: { id, ...scope }, data: input });
        await tx.auditLog.create({
          data: { actorId, action: 'CUSTOMER_UPDATED', entityType: 'Customer', entityId: id },
        });
        return updated;
      });
    } catch (error: unknown) {
      const taken = duplicateTaxId(error);
      if (taken) throw taken;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
        throw new NotFoundException('Client introuvable.');
      throw error;
    }
  }
}
