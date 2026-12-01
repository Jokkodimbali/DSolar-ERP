import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AccountingController } from './accounting.controller';
import { BankController } from './bank.controller';
import { AccountingService } from '../application/accounting.service';
import { AccountingExportRenderer } from '../infrastructure/accounting-export.renderer';
import { BankService } from '../application/bank.service';
import { AccessGuard } from '../../identity/presentation/access.guard';
import { SESSION_REPOSITORY, TOKEN_SERVICE, USER_REPOSITORY } from '../../identity/application/ports';

describe('Sécurité HTTP de la comptabilité', () => {
  let app: INestApplication;
  const actor = '00000000-0000-4000-8000-000000000001';
  const id = '00000000-0000-4000-8000-000000000002';
  const token = { verifyAccess: jest.fn() };
  const users = { findAccessById: jest.fn() };
  const sessions = { findById: jest.fn() };
  const ledger = { setup: jest.fn(), workspace: jest.fn(), post: jest.fn() };
  const bank = { accounts: jest.fn(), close: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AccountingController, BankController],
      providers: [
        AccessGuard,
        { provide: TOKEN_SERVICE, useValue: token },
        { provide: USER_REPOSITORY, useValue: users },
        { provide: SESSION_REPOSITORY, useValue: sessions },
        { provide: AccountingService, useValue: ledger },
        { provide: AccountingExportRenderer, useValue: { pdf: jest.fn(), xlsx: jest.fn() } },
        { provide: BankService, useValue: bank },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.resetAllMocks();
    token.verifyAccess.mockResolvedValue({ sub: actor, ver: 1, sid: id });
    users.findAccessById.mockResolvedValue({
      id: actor,
      status: 'ACTIVE',
      tokenVersion: 1,
      permissions: ['users.manage'],
    });
    sessions.findById.mockResolvedValue({
      userId: actor,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60000),
    });
    ledger.setup.mockResolvedValue({ accounts: [], periods: [], rules: [], journals: [] });
    ledger.workspace.mockResolvedValue({ accounts: [], periods: [], selectedPeriodId: null, overview: null });
  });

  it.each(['/api/v1/accounting/setup', '/api/v1/accounting/workspace', '/api/v1/accounting/bank/accounts'])(
    'refuse une lecture publique : %s',
    async (path) => {
      await request(app.getHttpServer()).get(path).expect(401);
      expect(ledger.setup).not.toHaveBeenCalled();
      expect(ledger.workspace).not.toHaveBeenCalled();
      expect(bank.accounts).not.toHaveBeenCalled();
    },
  );

  it('refuse les lectures et clôtures d’un magasinier', async () => {
    users.findAccessById.mockResolvedValue({
      id: actor,
      status: 'ACTIVE',
      tokenVersion: 1,
      permissions: ['inventory.read', 'inventory.manage', 'stores.read', 'products.read'],
    });
    await request(app.getHttpServer())
      .get('/api/v1/accounting/workspace')
      .set('Authorization', 'Bearer valid')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Authorization', 'Bearer valid')
      .send({})
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/accounting/bank/statements/' + id + '/close')
      .set('Authorization', 'Bearer valid')
      .expect(403);
    expect(ledger.post).not.toHaveBeenCalled();
    expect(bank.close).not.toHaveBeenCalled();
  });

  it('ne permet aucune saisie manuelle, même à un administrateur', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/accounting/entries')
      .set('Authorization', 'Bearer valid')
      .send({})
      .expect(404);
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('refuse un jeton révoqué et un compte désactivé', async () => {
    users.findAccessById.mockResolvedValue({
      id: actor,
      status: 'ACTIVE',
      tokenVersion: 2,
      permissions: ['users.manage'],
    });
    await request(app.getHttpServer())
      .get('/api/v1/accounting/workspace')
      .set('Authorization', 'Bearer valid')
      .expect(401);
    users.findAccessById.mockResolvedValue({
      id: actor,
      status: 'INACTIVE',
      tokenVersion: 1,
      permissions: ['users.manage'],
    });
    await request(app.getHttpServer())
      .get('/api/v1/accounting/workspace')
      .set('Authorization', 'Bearer valid')
      .expect(401);
    expect(ledger.workspace).not.toHaveBeenCalled();
  });

  it('refuse immédiatement un jeton d’accès après révocation de sa session', async () => {
    sessions.findById.mockResolvedValue({
      userId: actor,
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60000),
    });
    await request(app.getHttpServer())
      .get('/api/v1/accounting/workspace')
      .set('Authorization', 'Bearer valid')
      .expect(401);
    expect(ledger.workspace).not.toHaveBeenCalled();
  });

  it('n’expose pas les mutations du référentiel ni le traitement manuel', async () => {
    const paths = [
      '/api/v1/accounting/rules',
      '/api/v1/accounting/accounts',
      '/api/v1/accounting/accounts/' + id + '/classify',
      '/api/v1/accounting/journals',
      '/api/v1/accounting/periods',
      '/api/v1/accounting/periods/' + id + '/automation',
      '/api/v1/accounting/periods/' + id + '/post-pending',
      '/api/v1/accounting/periods/' + id + '/close',
      '/api/v1/accounting/sources',
    ];
    for (const path of paths) {
      await request(app.getHttpServer()).post(path).set('Authorization', 'Bearer valid').send({}).expect(404);
    }
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('rejette un identifiant invalide avant l’appel du service', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/accounting/bank/statements/not-a-uuid/close')
      .set('Authorization', 'Bearer valid')
      .expect(400);
    expect(bank.close).not.toHaveBeenCalled();
  });

  it('utilise uniquement l’identité authentifiée pour les lectures', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/accounting/workspace?actorId=' + id)
      .set('Authorization', 'Bearer valid')
      .expect(200);
    expect(ledger.workspace).toHaveBeenCalledWith(actor, undefined);
  });
});
