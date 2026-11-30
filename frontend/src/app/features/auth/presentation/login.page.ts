import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { SessionService } from '../application/session.service';
import { errorMessage } from '../../../core/api/http-error';
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ` <main class="login-layout">
    <section class="login-panel" aria-labelledby="login-title">
      <form class="login-card" [formGroup]="form" (ngSubmit)="submit()">
        <header class="login-heading">
          <span class="login-key" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <circle cx="8" cy="15" r="4.25" />
              <path d="m11.2 11.8 8.3-8.3 2 2-2.3 2.3 1.5 1.5-2.2 2.2-1.5-1.5-2.8 2.8" />
            </svg>
          </span>
          <h1 id="login-title">Connexion</h1>
          <p>Bienvenue sur D-Solar and Agri.</p>
        </header>
        <div class="login-fields">
          <label for="email">Adresse électronique</label>
          <input
            id="email"
            type="email"
            autocomplete="username"
            formControlName="email"
            placeholder="nom@entreprise.sn"
          />
          @if (form.controls.email.touched && form.controls.email.invalid) {
            <p class="field-error">Saisissez une adresse électronique valide (254 caractères maximum).</p>
          }
          <div class="password-label">
            <label for="password">Mot de passe</label>
            <span
              class="login-help"
              aria-label="Pour réinitialiser votre mot de passe, contactez votre administrateur"
            >
              Aide ?
            </span>
          </div>
          <div class="password-control">
            <input
              id="password"
              [type]="revealPassword() ? 'text' : 'password'"
              autocomplete="current-password"
              formControlName="password"
            />
            <button
              class="password-toggle"
              type="button"
              [attr.aria-label]="revealPassword() ? 'Masquer le mot de passe' : 'Afficher le mot de passe'"
              [attr.aria-pressed]="revealPassword()"
              (click)="revealPassword.set(!revealPassword())"
            >
              @if (revealPassword()) {
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M3 3 21 21M10.6 10.7a2 2 0 0 0 2.7 2.7" />
                  <path
                    d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.4 0 9 7 9 7a16 16 0 0 1-3.1 3.8M6.2 6.3C3.9 8 3 12 3 12s3.6 7 9 7c1.1 0 2.1-.3 3-.7"
                  />
                </svg>
              } @else {
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M3 12s3.6-7 9-7 9 7 9 7-3.6 7-9 7-9-7-9-7Z" />
                  <circle cx="12" cy="12" r="2.5" />
                </svg>
              }
            </button>
          </div>
          @if (form.controls.password.touched && form.controls.password.invalid) {
            <p class="field-error">Le mot de passe est obligatoire (1 024 caractères maximum).</p>
          }
        </div>
        @if (notice()) {
          <p class="field-error" role="status">{{ notice() }}</p>
        }
        @if (error()) {
          <p class="field-error" role="alert">{{ error() }}</p>
        }
        <button class="primary login-submit" type="submit" [disabled]="busy()">
          {{ busy() ? 'Connexion en cours…' : 'Se connecter' }}
          @if (!busy()) {
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
          }
        </button>
        <p class="login-footer">
          Accès réservé à l'équipe <span>·</span> Besoin d'aide ? Contactez votre administrateur.
        </p>
      </form>
    </section>
  </main>`,
  styles: `
    .login-layout {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 28px 18px;
      background: #f5f4f1;
    }
    .login-panel {
      width: 100%;
      display: grid;
      place-items: center;
    }
    .login-card {
      width: min(100%, 512px);
      padding: 48px;
      border: 1px solid #edf0f4;
      border-radius: 40px;
      background: #fff;
      box-shadow: 0 20px 42px #1720330b;
    }
    .login-heading {
      display: grid;
      justify-items: center;
      text-align: center;
      margin-bottom: 46px;
    }
    .login-key {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      margin-bottom: 24px;
      color: white;
      border-radius: 16px;
      background: #d41450;
      box-shadow: 0 8px 15px #d4145024;
    }
    .login-key svg {
      width: 25px;
      height: 25px;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .login-heading h1 {
      margin: 0 0 10px;
      font-size: 2.25rem;
      line-height: 1.1;
      letter-spacing: -0.055em;
    }
    .login-heading p {
      margin: 0;
      color: #64748b;
      font-size: 1rem;
    }
    .login-fields {
      display: grid;
      gap: 9px;
    }
    .login-fields > label,
    .password-label label {
      margin: 0;
      color: #8291a7;
      font-size: 0.74rem;
      font-weight: 650;
      letter-spacing: 0.035em;
      text-transform: uppercase;
    }
    .login-fields > input,
    .password-control input {
      width: 100%;
      min-width: 0;
      height: 58px;
      padding: 0 19px;
      color: #172033;
      border: 1px solid #dce5f2;
      border-radius: 16px;
      outline: none;
      background: #e8effc;
      font-size: 0.98rem;
      transition:
        border-color 150ms ease,
        box-shadow 150ms ease;
    }
    .login-fields > input:focus,
    .password-control input:focus {
      border-color: #9cb4dc;
      box-shadow: 0 0 0 3px #dce8fb;
    }
    .password-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 15px;
    }
    .login-help {
      color: #d41450;
      font-size: 0.67rem;
      font-weight: 700;
      text-transform: uppercase;
    }
    .password-control {
      position: relative;
    }
    .password-control input {
      padding-right: 52px;
    }
    .password-toggle {
      position: absolute;
      top: 0;
      right: 10px;
      display: grid;
      place-items: center;
      width: 40px;
      height: 100%;
      padding: 0;
      color: #899bb4;
      border: 0;
      background: transparent;
      cursor: pointer;
    }
    .password-toggle svg,
    .login-submit svg {
      width: 19px;
      height: 19px;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .login-submit {
      width: 100%;
      min-height: 53px;
      margin-top: 30px;
      border: 0;
      border-radius: 15px;
      background: #171d2d;
      color: white;
      box-shadow: 0 9px 15px #171d2d12;
      font-size: 0.9rem;
      gap: 10px;
    }
    .login-submit:hover:not(:disabled) {
      background: #242d43;
    }
    .login-footer {
      margin: 29px 0 0;
      color: #64748b;
      text-align: center;
      font-size: 0.78rem;
      line-height: 1.6;
    }
    .login-footer span {
      margin: 0 5px;
      color: #c4cbd5;
    }
    .field-error {
      margin: 2px 0 5px;
    }
    @media (max-width: 520px) {
      .login-layout {
        padding: 18px 14px;
      }
      .login-card {
        padding: 36px 24px;
        border-radius: 30px;
      }
      .login-heading {
        margin-bottom: 36px;
      }
      .login-heading h1 {
        font-size: 2rem;
      }
      .login-footer span {
        display: none;
      }
      .login-footer {
        max-width: 260px;
        margin-inline: auto;
      }
    }
  `,
})
export class LoginPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  readonly notice = this.session.notice;
  readonly revealPassword = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(1024)]],
  });
  submit(): void {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.error.set('');
    this.revealPassword.set(false);
    this.busy.set(true);
    this.session
      .login(this.form.getRawValue())
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          this.form.controls.password.reset();
          void this.router.navigateByUrl(
            this.session.can('sales.read', 'users.manage') ? '/tableau-de-bord' : '/',
          );
        },
        error: (error: unknown) => {
          this.form.controls.password.reset();
          this.error.set(errorMessage(error));
        },
      });
  }
}
