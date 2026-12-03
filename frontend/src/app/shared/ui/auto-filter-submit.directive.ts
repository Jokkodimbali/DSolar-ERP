import { booleanAttribute, Directive, ElementRef, HostListener, inject, Input } from '@angular/core';
import type { OnChanges, OnDestroy } from '@angular/core';

/** Debounces search fields and applies select filters without an extra button click. */
@Directive({
  selector: 'form[appAutoFilter]',
  standalone: true,
})
export class AutoFilterSubmitDirective implements OnChanges, OnDestroy {
  @Input({ transform: booleanAttribute }) appAutoFilterBusy = false;
  @Input() appAutoFilterDelay = 150;

  private readonly element = inject<ElementRef<HTMLFormElement>>(ElementRef);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = false;

  ngOnChanges(): void {
    if (this.pending && !this.appAutoFilterBusy && this.timer === null) this.schedule(0);
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }

  @HostListener('input', ['$event'])
  onInput(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || (event instanceof InputEvent && event.isComposing)) return;
    if (
      ![
        'search',
        'text',
        'email',
        'tel',
        'url',
        'number',
        'date',
        'datetime-local',
        'month',
        'week',
        'time',
      ].includes(target.type)
    ) {
      return;
    }
    this.schedule(this.appAutoFilterDelay);
  }

  @HostListener('compositionend', ['$event'])
  onCompositionEnd(event: CompositionEvent): void {
    if (event.target instanceof HTMLInputElement) this.schedule(this.appAutoFilterDelay);
  }

  @HostListener('change', ['$event'])
  onChange(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement || target instanceof HTMLInputElement)) return;
    if (
      target instanceof HTMLInputElement &&
      !['checkbox', 'radio', 'date', 'datetime-local', 'month', 'week', 'time'].includes(target.type)
    ) {
      return;
    }
    this.schedule(0);
  }

  @HostListener('submit', ['$event'])
  onSubmit(event: SubmitEvent): void {
    event.preventDefault();
    this.clearTimer();
    if (!this.appAutoFilterBusy) this.pending = false;
  }

  private schedule(delay: number): void {
    this.pending = true;
    this.clearTimer();
    this.timer = setTimeout(
      () => {
        this.timer = null;
        if (this.appAutoFilterBusy) return;
        this.pending = false;
        this.element.nativeElement.requestSubmit();
      },
      Math.max(0, delay),
    );
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
