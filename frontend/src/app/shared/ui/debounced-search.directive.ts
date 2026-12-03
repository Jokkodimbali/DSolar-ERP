import {
  booleanAttribute,
  Directive,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Input,
  Output,
} from '@angular/core';
import type { OnChanges, OnDestroy } from '@angular/core';

/** Emits the latest search term after typing pauses, then retries after active requests finish. */
@Directive({
  selector: 'input[appDebouncedSearch]',
  standalone: true,
})
export class DebouncedSearchDirective implements OnChanges, OnDestroy {
  @Input({ transform: booleanAttribute }) appDebouncedSearchBusy = false;
  @Input() appDebouncedSearchDelay = 150;
  @Output() readonly debouncedSearch = new EventEmitter<string>();

  private readonly element = inject<ElementRef<HTMLInputElement>>(ElementRef);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = false;
  private latestValue = '';

  ngOnChanges(): void {
    if (this.pending && !this.appDebouncedSearchBusy && this.timer === null) this.schedule(0);
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }

  @HostListener('input', ['$event'])
  onInput(event: Event): void {
    if (event instanceof InputEvent && event.isComposing) return;
    this.latestValue = this.element.nativeElement.value;
    this.pending = true;
    this.schedule(this.appDebouncedSearchDelay);
  }

  @HostListener('compositionend')
  onCompositionEnd(): void {
    this.latestValue = this.element.nativeElement.value;
    this.pending = true;
    this.schedule(this.appDebouncedSearchDelay);
  }

  @HostListener('keydown.enter', ['$event'])
  onEnter(event: Event): void {
    event.preventDefault();
    this.latestValue = this.element.nativeElement.value;
    this.pending = true;
    this.schedule(0);
  }

  @HostListener('blur', ['$event'])
  onBlur(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof HTMLButtonElement) || event.relatedTarget.type === 'submit') return;
    this.pending = false;
    this.clearTimer();
  }

  private schedule(delay: number): void {
    this.clearTimer();
    this.timer = setTimeout(
      () => {
        this.timer = null;
        if (this.appDebouncedSearchBusy) return;
        this.pending = false;
        this.debouncedSearch.emit(this.latestValue);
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
