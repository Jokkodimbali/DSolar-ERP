import { Component, ChangeDetectionStrategy, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { SessionService } from '../application/session.service';
import { errorMessage } from '../../../core/api/http-error';
import { PwaInstallService } from '../../../shared/application/pwa-install.service';
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ` <main class="login-layout">
    <section class="login-panel" aria-labelledby="login-title">
      <form class="login-card" [formGroup]="form" (ngSubmit)="submit()">
        <header class="login-heading">
          <div class="login-brand">
            <span class="login-brand-logo">
              <img src="/d-solar-and-agri.svg" alt="Logo D-Solar and Agri" />
            </span>
            <span class="login-brand-name">D-Solar <strong>ERP</strong></span>
          </div>
          <p class="login-eyebrow">ESPACE SÉCURISÉ</p>
          <h1 id="login-title">Connexion</h1>
          <p>Accédez à votre espace de gestion D-Solar and Agri.</p>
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
              placeholder="Saisissez votre mot de passe"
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
        <button class="login-submit" type="submit" [disabled]="busy()">
          {{ busy() ? 'Connexion en cours…' : 'Se connecter' }}
          @if (!busy()) {
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
          }
        </button>
        @if (pwaInstall.canInstall()) {
          <button class="login-install" type="button" (click)="pwaInstall.install()">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3v12m-5-5 5 5 5-5M4 21h16" />
            </svg>
            Installer l’application
          </button>
        }
        <p class="login-footer">
          Accès réservé à l'équipe <span>·</span> Besoin d'aide ? Contactez votre administrateur.
        </p>
      </form>
    </section>
  </main>`,
  styles: `
    .login-layout {
      min-height: 100dvh;
      width: 100%;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      place-items: center;
      padding: clamp(20px, 5vh, 52px) 18px;
      position: relative;
      overflow: hidden;
      background: #f1f6f3;
    }
    .login-install {
      display: flex;
      width: 100%;
      min-height: 42px;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin-top: 12px;
      padding: 0 14px;
      color: #075e58;
      border: 1px solid #c8ddd4;
      border-radius: 10px;
      background: #fff;
      font-size: 0.82rem;
      font-weight: 700;
      cursor: pointer;
    }
    .login-install:hover {
      background: #e7f4f0;
    }
    .login-install:focus-visible {
      outline: 3px solid #8bc5ae;
      outline-offset: 3px;
    }
    .login-install svg {
      width: 18px;
      height: 18px;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .login-layout::before {
      content: '';
      position: absolute;
      inset: 0 0 auto;
      height: 6px;
      background: #075e58;
    }
    .login-panel {
      width: 100%;
      display: grid;
      place-items: center;
      position: relative;
    }
    .login-card {
      width: min(100%, 460px);
      padding: clamp(26px, 4vw, 42px);
      border: 1px solid #dce9e3;
      border-radius: 24px;
      background: #fff;
      box-shadow: 0 22px 56px #17343c12;
    }
    .login-heading {
      display: grid;
      justify-items: center;
      text-align: center;
      margin-bottom: 30px;
    }
    .login-brand {
      display: grid;
      place-items: center;
      gap: 6px;
      margin-bottom: 18px;
    }
    .login-brand-logo {
      display: grid;
      width: 112px;
      height: 72px;
      place-items: center;
      overflow: hidden;
      border: 1px solid #edf2ef;
      border-radius: 14px;
      background: #fff;
    }
    .login-brand-logo img {
      display: block;
      width: 100%;
      height: 100%;
      padding: 4px;
      object-fit: contain;
    }
    .login-brand-name {
      color: #193b35;
      font-size: 0.76rem;
      font-weight: 780;
      letter-spacing: 0.045em;
    }
    .login-brand-name strong {
      color: #0d766e;
    }
    .login-eyebrow {
      margin: 0 0 7px;
      color: #0d766e !important;
      font-size: 0.66rem !important;
      font-weight: 800;
      letter-spacing: 0.12em;
    }
    .login-heading h1 {
      margin: 0 0 8px;
      color: #193b35;
      font-size: 1.9rem;
      font-weight: 780;
      line-height: 1.1;
      letter-spacing: -0.04em;
    }
    .login-heading p {
      margin: 0;
      color: #637a72;
      font-size: 0.9rem;
      line-height: 1.5;
    }
    .login-fields {
      display: grid;
      gap: 10px;
    }
    .login-fields > label,
    .password-label label {
      margin: 0;
      color: #34564d;
      font-size: 0.82rem;
      font-weight: 700;
    }
    .login-fields > input,
    .password-control input {
      width: 100%;
      min-width: 0;
      height: 50px;
      padding: 0 14px;
      color: #193b35;
      border: 1px solid #d7e4de;
      border-radius: 10px;
      outline: none;
      background: #fbfdfc;
      font-size: 0.9rem;
      transition:
        border-color 150ms ease,
        box-shadow 150ms ease;
    }
    .login-fields > input:focus,
    .password-control input:focus {
      border-color: #5ca58e;
      box-shadow: 0 0 0 3px #dcefe7;
    }
    .password-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 8px;
    }
    .login-help {
      color: #0d766e;
      font-size: 0.7rem;
      font-weight: 700;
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
      right: 5px;
      display: grid;
      place-items: center;
      width: 40px;
      height: 100%;
      padding: 0;
      color: #55736a;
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
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 50px;
      margin-top: 22px;
      padding: 0 16px;
      border: 0;
      border-radius: 10px;
      background: #0d766e;
      color: white;
      box-shadow: 0 5px 13px #0d766e24;
      cursor: pointer;
      font-size: 0.9rem;
      font-weight: 750;
      gap: 10px;
      transition:
        background-color 140ms ease,
        box-shadow 140ms ease,
        transform 140ms ease;
    }
    .login-submit:hover:not(:disabled) {
      transform: translateY(-1px);
      background: #075e58;
      box-shadow: 0 7px 16px #075e5824;
    }
    .login-submit:focus-visible,
    .password-toggle:focus-visible {
      outline: 3px solid #8bc5ae;
      outline-offset: 3px;
    }
    .login-submit:disabled {
      cursor: wait;
      opacity: 0.7;
    }
    .login-footer {
      margin: 22px 0 0;
      color: #657a72;
      text-align: center;
      font-size: 0.73rem;
      line-height: 1.55;
    }
    .login-footer span {
      margin: 0 5px;
      color: #9eb5aa;
    }
    .field-error {
      margin: 2px 0 5px;
    }
    @media (max-width: 520px) {
      .login-layout {
        padding: 22px 14px;
      }
      .login-card {
        padding: 28px 22px;
        border-radius: 18px;
      }
      .login-heading {
        margin-bottom: 24px;
      }
      .login-heading h1 {
        font-size: 1.7rem;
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
  readonly pwaInstall = inject(PwaInstallService);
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
