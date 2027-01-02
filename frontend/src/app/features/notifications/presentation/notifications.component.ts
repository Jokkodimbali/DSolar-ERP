import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { defer, EMPTY, finalize, NEVER, repeat, retry, switchMap, tap } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { DismissOutsideDirective } from '../../../shared/ui/dismiss-outside.directive';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import {
  notificationLink,
  type NotificationFeed,
  type NotificationItem,
} from '../domain/notification.contract';
import { NotificationsApi } from '../infrastructure/notifications.api';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { plural } from '../../../shared/ui/plural.pipe';
import { ToastService } from '../../../shared/ui/toast.service';

@Component({
  selector: 'app-notifications',
  imports: [RouterLink, DismissOutsideDirective, FeedbackComponent, EmptyStateComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.css',
})
export class NotificationsComponent {
  private readonly api = inject(NotificationsApi);
  private readonly preferences = inject(ApplicationPreferencesService);
  private readonly session = inject(SessionService);
  private readonly destroy = inject(DestroyRef);
  private readonly toasts = inject(ToastService);
  private readonly seenNotificationIds = new Set<string>();
  private audioContext: AudioContext | null = null;
  private seenSessionEpoch = -1;
  readonly feed = signal<NotificationFeed | null>(null);
  readonly open = signal(false);
  readonly triggerLabel = computed(() => {
    const current = this.feed();
    const unread = current?.enabled ? current.unread : 0;
    if (!unread) return 'Notifications';
    return `Notifications : ${unread > 99 ? '99+' : unread} ${plural(unread, 'non lue')}`;
  });
  readonly busy = signal(false);
  readonly connectionError = signal('');
  readonly mutationError = signal('');
  readonly success = signal('');
  private readonly generation = signal(0);

  constructor() {
    if (typeof window !== 'undefined') {
      const unlockAudio = () => {
        window.removeEventListener('pointerdown', unlockAudio);
        window.removeEventListener('keydown', unlockAudio);
        this.prepareAudio();
      };
      window.addEventListener('pointerdown', unlockAudio);
      window.addEventListener('keydown', unlockAudio);
      this.destroy.onDestroy(() => {
        window.removeEventListener('pointerdown', unlockAudio);
        window.removeEventListener('keydown', unlockAudio);
        if (this.audioContext) void this.audioContext.close();
      });
    }
    effect((cleanup) => {
      const epoch = this.session.sessionVersion();
      const authenticated = this.session.authenticated();
      const preferencesReady = this.preferences.ready();
      const notificationsEnabled = this.preferences.current().notificationsEnabled;
      this.generation();
      if (!authenticated) {
        this.feed.set(null);
        this.open.set(false);
        this.seenNotificationIds.clear();
        this.seenSessionEpoch = epoch;
        return;
      }
      if (!preferencesReady) return;
      if (!notificationsEnabled) {
        this.feed.set({ enabled: false, unread: 0, items: [] });
        this.open.set(false);
        this.connectionError.set('');
        return;
      }
      let receivedFirstFeed = false;
      const accept = (feed: NotificationFeed): void => {
        if (this.session.sessionVersion() !== epoch || !this.session.authenticated()) return;
        if (this.seenSessionEpoch !== epoch) {
          this.seenSessionEpoch = epoch;
          this.seenNotificationIds.clear();
        }
        const fresh = feed.items.filter((item) => !item.read && !this.seenNotificationIds.has(item.id));
        const newStockAlerts = fresh.filter(
          (item) =>
            ['LOW_STOCK', 'OUT_OF_STOCK'].includes(item.action),
        );
        const newSiteOrders = fresh.filter((item) => item.action === 'SITE_ORDER_FOR_COMMERCIAL');
        for (const item of feed.items) this.seenNotificationIds.add(item.id);
        if (feed.enabled) {
          if (receivedFirstFeed && fresh.length) this.playChime();
          for (const item of newStockAlerts) {
            this.toasts.show('info', item.title, 'feedback', {
              persistent: true,
              dedupeKey: `stock-alert:${item.id}`,
            });
          }
          for (const item of newSiteOrders) {
            this.toasts.show('info', item.title, 'feedback', {
              persistent: true,
              dedupeKey: `site-order:${item.id}`,
            });
          }
        }
        receivedFirstFeed = true;
        this.feed.set(feed);
        this.connectionError.set('');
      };
      const connection = defer(() => this.api.feed())
        .pipe(
          tap(accept),
          switchMap((feed) => {
            if (!feed.enabled) return NEVER;
            const token = this.session.accessToken();
            return token && this.session.sessionVersion() === epoch ? this.api.stream(token) : EMPTY;
          }),
          tap({
            next: accept,
            error: () =>
              this.connectionError.set('Connexion aux notifications interrompue. Reconnexion automatique…'),
          }),
          retry({ delay: 5000 }),
          repeat({ delay: 1000 }),
        )
        .subscribe();
      cleanup(() => connection.unsubscribe());
    });
  }

  private prepareAudio(): void {
    if (typeof window === 'undefined' || !('AudioContext' in window)) return;
    try {
      this.audioContext ??= new AudioContext();
      if (this.audioContext.state === 'suspended') void this.audioContext.resume();
    } catch {
      // Le navigateur peut refuser la sortie audio.
    }
  }

  private playChime(): void {
    this.prepareAudio();
    if (!this.audioContext || this.audioContext.state !== 'running') return;
    const oscillator = this.audioContext.createOscillator();
    const volume = this.audioContext.createGain();
    const start = this.audioContext.currentTime;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(740, start);
    oscillator.frequency.setValueAtTime(990, start + 0.13);
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.16, start + 0.025);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
    oscillator.connect(volume);
    volume.connect(this.audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.4);
  }

  link(item: NotificationItem) {
    return notificationLink(item, (...permissions) => this.session.can(...permissions));
  }

  opened(item: NotificationItem): void {
    this.open.set(false);
    if (!item.read) this.mark(item.id);
  }

  dismiss(reason: 'outside' | 'escape', trigger: HTMLButtonElement): void {
    this.open.set(false);
    if (reason === 'escape') trigger.focus();
  }

  date(value: string): string {
    return new Intl.DateTimeFormat('fr-SN', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: this.preferences.timeZone(),
    }).format(new Date(value));
  }

  mark(id?: string): void {
    if (this.busy() || !this.session.authenticated() || !this.feed()?.enabled) return;
    const epoch = this.session.sessionVersion();
    this.busy.set(true);
    this.mutationError.set('');
    this.success.set('');
    this.api
      .mark(id)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (message) => {
          if (epoch !== this.session.sessionVersion()) return;
          const current = this.feed();
          if (current) {
            this.feed.set({
              ...current,
              unread: id ? Math.max(0, current.unread - 1) : 0,
              items: current.items.map((item) => (id && item.id !== id ? item : { ...item, read: true })),
            });
          }
          this.success.set(message);
          this.generation.update((value) => value + 1);
        },
        error: (error: unknown) => this.mutationError.set(errorMessage(error)),
      });
  }
}
