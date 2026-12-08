import { BootstrapService } from './bootstrap.service';
import { BootstrapRepository } from './bootstrap.port';
import { PasswordService } from './ports';

describe('BootstrapService', () => {
  const repository: jest.Mocked<BootstrapRepository> = { initialize: jest.fn() };
  const passwords: jest.Mocked<PasswordService> = { hash: jest.fn(), verify: jest.fn() };
  const service = new BootstrapService(repository, passwords);

  beforeEach(() => jest.resetAllMocks());

  it('refuse un mot de passe faible avant de calculer le hash', async () => {
    await expect(service.initialize('admin@example.sn', 'Admin', 'MotDePasse12')).rejects.toThrow(
      'Le mot de passe initial doit comporter entre 16 et 1 024 caractères.',
    );
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(repository.initialize).not.toHaveBeenCalled();
  });

  it('hache un mot de passe suffisamment long avant son enregistrement', async () => {
    passwords.hash.mockResolvedValue('argon-hash');
    repository.initialize.mockResolvedValue('created');

    await expect(service.initialize(' ADMIN@EXAMPLE.SN ', ' Admin ', 'MotDePasseFort16')).resolves.toBe(
      'created',
    );
    expect(passwords.hash).toHaveBeenCalledWith('MotDePasseFort16');
    expect(repository.initialize).toHaveBeenCalledWith('admin@example.sn', 'Admin', 'argon-hash');
  });
});
