import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { SessionService } from '../application/session.service';
import { ProfileApi } from '../infrastructure/profile.api';
import type { PublicIdentity } from '../domain/auth.contract';

@Component({
  selector: 'app-profile-page',
  imports: [ReactiveFormsModule, PageHeaderComponent, FeedbackComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      eyebrow="MON ESPACE"
      heading="Mon compte"
      description="Modifiez votre nom et votre adresse électronique. Le mot de passe actuel confirme les changements."
    />
    <app-feedback [message]="loading() ? 'Vérification du compte…' : ''" />
    <app-feedback [message]="error()" kind="error" />
    <app-feedback [message]="success()" kind="success" />
    @if (identity(); as user) {
      <section class="panel">
        <h2>Informations personnelles</h2>
        <form [formGroup]="form" (ngSubmit)="save()" class="profile-form">
          <label class="ui-field">
            Nom complet
            <input formControlName="fullName" maxlength="180" autocomplete="name" required />
            @if (form.controls.fullName.touched && form.controls.fullName.hasError('required')) {
              <small class="field-error">Le nom complet est obligatoire.</small>
            } @else if (form.controls.fullName.touched && form.controls.fullName.hasError('minlength')) {
              <small class="field-error">Saisissez au moins 2 caractères.</small>
            }
          </label>
          <label class="ui-field">
            Adresse électronique
            <input formControlName="email" type="email" maxlength="254" autocomplete="email" required />
            @if (form.controls.email.touched && form.controls.email.hasError('required')) {
              <small class="field-error">L’adresse électronique est obligatoire.</small>
            } @else if (form.controls.email.touched && form.controls.email.hasError('email')) {
              <small class="field-error">Saisissez une adresse électronique valide.</small>
            }
          </label>
          <label class="ui-field">
            Mot de passe actuel
            <input
              formControlName="currentPassword"
              type="password"
              maxlength="1024"
              autocomplete="current-password"
              required
            />
            @if (form.controls.currentPassword.touched && form.controls.currentPassword.invalid) {
              <small class="field-error">Le mot de passe actuel est obligatoire pour confirmer.</small>
            }
          </label>
          <h3>Changer de mot de passe</h3>
          <p class="muted small">Laissez ces champs vides pour conserver votre mot de passe actuel.</p>
          <label class="ui-field">
            Nouveau mot de passe
            <input
              formControlName="newPassword"
              type="password"
              minlength="6"
              maxlength="1024"
              autocomplete="new-password"
            />
            @if (form.controls.newPassword.touched && form.controls.newPassword.hasError('minlength')) {
              <small class="field-error">Le nouveau mot de passe doit contenir au moins 6 caractères.</small>
            }
          </label>
          <label class="ui-field">
            Confirmer le nouveau mot de passe
            <input
              formControlName="confirmNewPassword"
              type="password"
              minlength="6"
              maxlength="1024"
              autocomplete="new-password"
            />
            @if (
              form.controls.confirmNewPassword.touched &&
              form.controls.confirmNewPassword.hasError('minlength')
            ) {
              <small class="field-error">Saisissez au moins 6 caractères.</small>
            }
          </label>
          <app-feedback [message]="passwordError()" kind="error" />
          <div class="ui-actions">
            <button class="primary" type="submit" [disabled]="loading() || saving()">
              {{ saving() ? 'Enregistrement…' : 'Enregistrer les modifications' }}
            </button>
          </div>
        </form>
      </section>
      <section class="panel">
        <h2>Accès au compte</h2>
        <dl class="metrics">
          <div>
            <dt>Magasins affectés</dt>
            <dd>{{ user.magasinsAutorises.length }}</dd>
          </div>
        </dl>
        <h3>Autorisations effectives</h3>
        @if (!user.permissions.length) {
          <p class="muted">Aucune permission attribuée.</p>
        }
        <ul class="permission-list">
          @for (permission of user.permissions; track permission) {
            <li>{{ permission }}</li>
          }
        </ul>
        <p class="muted small">Les droits et les magasins affectés sont gérés par votre administrateur.</p>
      </section>
    }
  `,
  styles: `
    .profile-form {
      display: grid;
      gap: 1rem;
      max-width: 42rem;
    }
    .field-error {
      color: var(--danger, #a52222);
    }
  `,
})
export class ProfilePage {
  private readonly api = inject(ProfileApi);
  private readonly session = inject(SessionService);
  private readonly destroy = inject(DestroyRef);
  readonly identity = signal<PublicIdentity | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly passwordError = signal('');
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
      validators: [Validators.minLength(6), Validators.maxLength(1024)],
    }),
    confirmNewPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.minLength(6), Validators.maxLength(1024)],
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
