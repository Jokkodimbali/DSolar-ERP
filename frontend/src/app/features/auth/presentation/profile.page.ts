import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../application/session.service';
import { ProfileApi } from '../infrastructure/profile.api';
import type { PublicIdentity } from '../domain/auth.contract';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';

@Component({
  selector: 'app-profile-page',
  imports: [PageHeaderComponent, ReactiveFormsModule, FeedbackComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.css',
})
export class ProfilePage {
  private readonly api = inject(ProfileApi);
  private readonly session = inject(SessionService);
  readonly canManageAccount = computed(() => this.session.can('users.manage'));
  private readonly destroy = inject(DestroyRef);
  readonly identity = signal<PublicIdentity | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly passwordError = signal('');
  readonly showCurrentPassword = signal(false);
  readonly showNewPassword = signal(false);
  readonly showConfirmNewPassword = signal(false);
  readonly form = new FormGroup({
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(180)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(254)],
    }),
    currentPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(1024)],
    }),
    newPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.minLength(12), Validators.maxLength(1024)],
    }),
    confirmNewPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.minLength(12), Validators.maxLength(1024)],
    }),
  });

  constructor() {
    this.load();
  }

  private applyIdentity(identity: PublicIdentity, epoch: number): boolean {
    if (!this.session.updateIdentity(epoch, identity)) return false;
    this.identity.set(identity);
    this.form.reset({
      fullName: identity.nomComplet,
      email: identity.email,
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    });
    return true;
  }

  private load(): void {
    if (this.loading()) return;
    const epoch = this.session.sessionVersion();
    this.error.set('');
    this.loading.set(true);
    this.api
      .me()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (identity) => this.applyIdentity(identity, epoch),
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  save(): void {
    if (!this.canManageAccount()) return;
    this.error.set('');
    this.success.set('');
    this.passwordError.set('');
    this.form.markAllAsTouched();
    if (this.loading() || this.saving() || this.form.invalid) return;
    const newPassword = this.form.controls.newPassword.value;
    const confirmNewPassword = this.form.controls.confirmNewPassword.value;
    if (newPassword || confirmNewPassword) {
      if (!newPassword || !confirmNewPassword) {
        this.passwordError.set('Saisissez et confirmez le nouveau mot de passe.');
        return;
      }
      if (newPassword !== confirmNewPassword) {
        this.passwordError.set('La confirmation du nouveau mot de passe ne correspond pas.');
        return;
      }
    }
    const changingPassword = newPassword.length > 0;
    const epoch = this.session.sessionVersion();
    this.saving.set(true);
    this.api
      .updateMe(this.form.getRawValue())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (identity) => {
          if (this.applyIdentity(identity, epoch)) {
            this.success.set(
              changingPassword
                ? 'Vos informations ont été mises à jour. Les autres sessions ont été déconnectées.'
                : 'Vos informations ont été mises à jour.',
            );
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
