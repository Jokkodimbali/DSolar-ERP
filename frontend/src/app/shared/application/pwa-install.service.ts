import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly window = inject(DOCUMENT).defaultView;
  private deferredPrompt: InstallPromptEvent | null = null;
  private readonly destroy = inject(DestroyRef);
  readonly canInstall = signal(false);

  constructor() {
    if (!this.window) return;

    this.window.addEventListener('beforeinstallprompt', this.capturePrompt);
    this.window.addEventListener('appinstalled', this.clearPrompt);
    this.destroy.onDestroy(() => {
      this.window?.removeEventListener('beforeinstallprompt', this.capturePrompt);
      this.window?.removeEventListener('appinstalled', this.clearPrompt);
    });
  }

  async install(): Promise<void> {
    const prompt = this.deferredPrompt;
    if (!prompt) return;

    try {
      await prompt.prompt();
      await prompt.userChoice;
    } finally {
      this.clearPrompt();
    }
  }

  private readonly capturePrompt = (event: Event): void => {
    const prompt = event as InstallPromptEvent;
    prompt.preventDefault();
    this.deferredPrompt = prompt;
    this.canInstall.set(true);
  };

  private readonly clearPrompt = (): void => {
    this.deferredPrompt = null;
    this.canInstall.set(false);
  };
}
